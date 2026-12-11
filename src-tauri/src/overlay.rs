//! The in-game mod store: a launcher window over the running game, like Steam's overlay. While a game started from
//! the launcher runs, its hotkey (Settings → Game → In-game mod store, Ctrl+Shift+M at first) opens a borderless,
//! always-on-top window on the game's window with the Modrinth browser for that instance (pages/Overlay.tsx). The same
//! hotkey or Esc closes it and gives the game its focus back. Nothing goes into the game itself: mods install into
//! the instance's folder, and the restart card or live mods (game/livemods.rs) take it from there.
//!
//! Windows only for now: a low-level keyboard hook, installed only while a game runs, notices the hotkey and swallows
//! it only while the game (or the store) is the window in front, so other programs keep the keys. While the store's
//! WebView has the focus Windows doesn't pass keys to the hook, so the store's page listens for the hotkey too. A game
//! in exclusive fullscreen minimises itself when another window takes the focus (GLFW does that); it is put back when
//! the store closes, and the store says that windowed play keeps the game visible behind it.

use anyhow::{bail, Result};
use serde::Serialize;
use serde_json::Value;

use crate::core::router::{done, json};
use crate::core::Args;

/// The store window's label (capabilities/default.json lets it use the launcher's IPC).
pub const LABEL: &str = "overlay";
/// The hotkey a new install starts with: Minecraft leaves Ctrl+Shift+M alone (Shift+Tab, Steam's, cycles chat
/// suggestions backwards).
pub const DEFAULT_KEY: &str = "Ctrl+Shift+M";

/// Which game the store is open for.
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    pub instance_id: String,
    pub run_id: String,
    /// The game's window filled its screen: in exclusive fullscreen Windows minimises it while the store is open.
    pub fullscreen: bool,
    /// The game started with live mods (game/livemods.rs): mods added now load into it without a restart.
    pub live: bool,
}

/// A hotkey from Settings, such as "Ctrl+Shift+M": modifiers and one key, joined with "+".
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hotkey {
    pub ctrl: bool,
    pub shift: bool,
    pub alt: bool,
    /// The key's Windows virtual-key code.
    pub vk: u32,
}

/// Reads a hotkey; None for an empty or unknown one (the store then has no hotkey). A key needs Ctrl or Alt, except
/// the function keys, so typing in the game never opens the store.
pub fn parse(text: &str) -> Option<Hotkey> {
    let mut key = Hotkey { ctrl: false, shift: false, alt: false, vk: 0 };
    for part in text.split('+').map(str::trim).filter(|p| !p.is_empty()) {
        match part.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => key.ctrl = true,
            "shift" => key.shift = true,
            "alt" => key.alt = true,
            _ if key.vk != 0 => return None,
            _ => key.vk = vk_of(part)?,
        }
    }
    let function_key = (0x70..=0x87).contains(&key.vk);
    (key.vk != 0 && (key.ctrl || key.alt || function_key)).then_some(key)
}

/// Virtual-key codes of the keys Settings can record (the names are pages/Overlay.tsx's `keyName`).
fn vk_of(name: &str) -> Option<u32> {
    let up = name.to_ascii_uppercase();
    let b = up.as_bytes();
    if b.len() == 1 && (b[0].is_ascii_uppercase() || b[0].is_ascii_digit()) {
        return Some(b[0] as u32);
    }
    if let Some(n) = up.strip_prefix('F').and_then(|n| n.parse::<u32>().ok()) {
        return (1..=24).contains(&n).then_some(0x6F + n);
    }
    if let Some(n) = up.strip_prefix("NUM").and_then(|n| n.parse::<u32>().ok()) {
        return (n <= 9).then_some(0x60 + n);
    }
    Some(match up.as_str() {
        "TAB" => 0x09,
        "SPACE" => 0x20,
        "PAGEUP" => 0x21,
        "PAGEDOWN" => 0x22,
        "END" => 0x23,
        "HOME" => 0x24,
        "INSERT" => 0x2D,
        "DELETE" => 0x2E,
        "PAUSE" => 0x13,
        "`" | "BACKQUOTE" => 0xC0,
        _ => return None,
    })
}

pub async fn handle(channel: &str, _args: Args) -> Result<Value> {
    match channel {
        "overlay:state" => json(current()),
        "overlay:close" => {
            close(true);
            done()
        }
        _ => bail!("Unknown request: {channel}"),
    }
}

/// Starts watching for games (and the hotkey while one runs).
pub fn init() {
    #[cfg(windows)]
    {
        let _ = std::thread::Builder::new().name("overlay-keys".into()).spawn(win::run);
    }
}

/// The game the store is open for, if it is open.
pub fn current() -> Option<Target> {
    #[cfg(windows)]
    {
        win::OPEN.lock().unwrap().as_ref().map(|o| o.target.clone())
    }
    #[cfg(not(windows))]
    {
        None
    }
}

/// Closes the store; `give_back`: the game gets the focus again (and comes back from minimised).
pub fn close(give_back: bool) {
    #[cfg(windows)]
    win::close(give_back);
    #[cfg(not(windows))]
    let _ = give_back;
}

/// The store window lost the focus: to another program (Alt+Tab) it closes, without pulling the game back.
pub fn focus_changed(focused: bool) {
    #[cfg(windows)]
    win::focus_changed(focused);
    #[cfg(not(windows))]
    let _ = focused;
}

#[cfg(windows)]
pub(crate) mod win {
    use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
    use std::sync::Mutex;
    use std::time::Duration;

    use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
    use windows62::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows62::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows62::Win32::Graphics::Gdi::{GetMonitorInfoW, IntersectRect, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows62::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows62::Win32::System::Threading::{AttachThreadInput, GetCurrentProcessId, GetCurrentThreadId};
    use windows62::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_CONTROL, VK_MENU, VK_SHIFT};
    use windows62::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, CallNextHookEx, DispatchMessageW, EnumWindows, GetAncestor, GetClassNameW, GetForegroundWindow, GetMessageW, GetWindowLongW, GetWindowRect,
        GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible, PostThreadMessageW, SetForegroundWindow, SetWindowPos, SetWindowsHookExW, ShowWindow,
        UnhookWindowsHookEx, GA_ROOT, GWL_EXSTYLE, HC_ACTION, HWND_TOPMOST, KBDLLHOOKSTRUCT, MSG, SWP_SHOWWINDOW, SW_HIDE, SW_RESTORE, WH_KEYBOARD_LL, WM_APP,
        WM_KEYDOWN, WM_SYSKEYDOWN, WS_EX_TOPMOST,
    };

    use super::{parse, Hotkey, Target, DEFAULT_KEY, LABEL};
    use crate::core::events::emit;

    /// The store as it is open: for which game, and that game's window (to give the focus back to).
    pub struct Open {
        pub target: Target,
        game: isize,
    }
    pub static OPEN: Mutex<Option<Open>> = Mutex::new(None);

    /// Every process of every running game (a wrapper's Java included), with its instance and run.
    static GAMES: Mutex<Vec<(u32, String, String)>> = Mutex::new(Vec::new());
    static KEY: Mutex<Option<Hotkey>> = Mutex::new(None);
    /// The hotkey's key is held: its repeats and its release go nowhere.
    static HELD: AtomicBool = AtomicBool::new(false);
    /// The hotkey's thread (it pumps the hook's messages).
    static THREAD: AtomicU32 = AtomicU32::new(0);
    /// What the hook saw in front when the hotkey went down: a game window, or the store (0).
    static PRESSED: Mutex<Option<(isize, String, String)>> = Mutex::new(None);
    /// The store window, while it is shown.
    static SHOWN: Mutex<Option<isize>> = Mutex::new(None);
    /// A store is being opened. Building its window takes a moment with the game still in front, so a second press of
    /// the hotkey then would build a second window: only one is the launcher's "overlay", and the other stays on top
    /// of the game for good. Presses while one opens are ignored.
    static OPENING: AtomicBool = AtomicBool::new(false);
    /// Counts openings, so a store hidden a while ago is let go only if it wasn't opened since.
    static OPENINGS: AtomicU64 = AtomicU64::new(0);
    /// A closed store's window stays this long for a quick reopen, then goes (its memory back to the game).
    const KEEP: Duration = Duration::from_secs(90);
    const WM_HOTKEY_HIT: u32 = WM_APP + 41;
    const WM_GAMES_ENDED: u32 = WM_APP + 42;

    fn hwnd(h: isize) -> HWND {
        HWND(h as *mut _)
    }

    /// Reads the running games and the hotkey again; false when there's nothing to watch for.
    fn refresh() -> bool {
        let key = parse(&crate::core::settings::overlay_key().unwrap_or_else(|| DEFAULT_KEY.into()));
        *KEY.lock().unwrap() = key;
        let mut games = Vec::new();
        // Turned off in Settings: no need to know the games' processes.
        if key.is_none() {
            GAMES.lock().unwrap().clear();
            return false;
        }
        for g in crate::game::launch::game_processes() {
            for pid in crate::game::window::tree(g.pid) {
                games.push((pid, g.instance_id.clone(), g.run_id.clone()));
            }
        }
        let any = !games.is_empty();
        *GAMES.lock().unwrap() = games;
        any
    }

    pub fn run() {
        // Safety: plain Win32 calls on this thread's own hook, timer and message queue.
        unsafe {
            THREAD.store(GetCurrentThreadId(), Ordering::SeqCst);
            loop {
                // No game (or no hotkey): no hook, so no key anywhere passes through ResinCraft.
                while !refresh() {
                    std::thread::sleep(Duration::from_secs(1));
                }
                let module = GetModuleHandleW(None).ok().map(Into::into);
                let Ok(hook) = SetWindowsHookExW(WH_KEYBOARD_LL, Some(on_key), module, 0) else {
                    std::thread::sleep(Duration::from_secs(5));
                    continue;
                };
                // Windows silently drops a low-level hook that keeps a key waiting too long, so this thread does
                // nothing slow: another one reads the running games (every process on the PC) and says when they end.
                let thread = THREAD.load(Ordering::SeqCst);
                std::thread::spawn(move || loop {
                    std::thread::sleep(Duration::from_secs(2));
                    if !refresh() {
                        // A plain message to the hook's thread; no pointers.
                        let _ = PostThreadMessageW(thread, WM_GAMES_ENDED, WPARAM(0), LPARAM(0));
                        break;
                    }
                });
                let mut msg = MSG::default();
                while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                    match msg.message {
                        WM_GAMES_ENDED => break,
                        WM_HOTKEY_HIT => {
                            if let Some((game, instance, run)) = PRESSED.lock().unwrap().take() {
                                std::thread::spawn(move || if game == 0 { close(true) } else { open(game, instance, run) });
                            }
                        }
                        _ => {
                            DispatchMessageW(&msg);
                        }
                    }
                }
                let _ = UnhookWindowsHookEx(hook);
                HELD.store(false, Ordering::SeqCst);
                // The games have ended: the store goes with them.
                close(false);
                if let Some(w) = crate::core::ctx::app().and_then(|a| a.get_webview_window(LABEL)) {
                    let _ = w.destroy();
                }
            }
        }
    }

    /// The keyboard hook: only the hotkey, only with a game or the store in front. It must stay quick (Windows drops
    /// a slow hook), so the store opens on another thread.
    unsafe extern "system" fn on_key(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        if code == HC_ACTION as i32 {
            // Safety: for WH_KEYBOARD_LL, lparam points at a KBDLLHOOKSTRUCT for the call's duration.
            let k = unsafe { &*(lparam.0 as *const KBDLLHOOKSTRUCT) };
            let key = *KEY.lock().unwrap();
            if let Some(key) = key.filter(|key| key.vk == k.vkCode) {
                let down = matches!(wparam.0 as u32, WM_KEYDOWN | WM_SYSKEYDOWN);
                if !down {
                    if HELD.swap(false, Ordering::SeqCst) {
                        return LRESULT(1);
                    }
                } else if HELD.load(Ordering::SeqCst) {
                    return LRESULT(1);
                } else if modifiers_match(key) {
                    if let Some(hit) = in_front() {
                        HELD.store(true, Ordering::SeqCst);
                        *PRESSED.lock().unwrap() = Some(hit);
                        let _ = unsafe { PostThreadMessageW(THREAD.load(Ordering::SeqCst), WM_HOTKEY_HIT, WPARAM(0), LPARAM(0)) };
                        return LRESULT(1);
                    }
                }
            }
        }
        unsafe { CallNextHookEx(None, code, wparam, lparam) }
    }

    fn modifiers_match(key: Hotkey) -> bool {
        // Safety: reads the keyboard state; no pointers.
        let held = |vk: u16| unsafe { GetAsyncKeyState(vk as i32) } < 0;
        held(VK_CONTROL.0) == key.ctrl && held(VK_SHIFT.0) == key.shift && held(VK_MENU.0) == key.alt
    }

    /// The window in front, if the hotkey is for it: a running game's (with its instance and run), or the store (0).
    fn in_front() -> Option<(isize, String, String)> {
        // Safety: plain Win32 queries about the foreground window.
        unsafe {
            let fg = GetForegroundWindow();
            if fg.0.is_null() {
                return None;
            }
            let root = GetAncestor(fg, GA_ROOT);
            let root = if root.0.is_null() { fg } else { root };
            if SHOWN.lock().unwrap().is_some_and(|s| s == root.0 as isize) {
                return Some((0, String::new(), String::new()));
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(root, Some(&mut pid));
            let games = GAMES.lock().unwrap();
            let (_, instance, run) = games.iter().find(|(p, _, _)| *p == pid)?;
            Some((root.0 as isize, instance.clone(), run.clone()))
        }
    }

    /// The game window's place on screen, and whether it fills its monitor (fullscreen). The stream panel
    /// (stream/window.rs) sits in its corner.
    pub(crate) fn place(game: isize) -> Option<(RECT, bool)> {
        // Safety: plain Win32 queries with locals that outlive them.
        unsafe {
            let mut r = RECT::default();
            GetWindowRect(hwnd(game), &mut r).ok()?;
            let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
            let monitor = MonitorFromWindow(hwnd(game), MONITOR_DEFAULTTONEAREST);
            let known = GetMonitorInfoW(monitor, &mut info).as_bool();
            let full = known && r == info.rcMonitor;
            // A minimised window sits far off screen: then the store covers that monitor.
            if IsIconic(hwnd(game)).as_bool() {
                return Some((info.rcMonitor, full));
            }
            if full || !known {
                return Some((r, full));
            }
            // A window's rect has invisible resize borders around what is drawn; the frame bounds don't.
            let mut drawn = RECT::default();
            if DwmGetWindowAttribute(hwnd(game), DWMWA_EXTENDED_FRAME_BOUNDS, &mut drawn as *mut RECT as *mut _, std::mem::size_of::<RECT>() as u32).is_ok() {
                r = drawn;
            }
            // A window pushed partly off screen or under the taskbar: the store stays where it can be seen.
            let mut seen = RECT::default();
            if IntersectRect(&mut seen, &r, &info.rcWork).as_bool() && seen.right - seen.left >= 400 && seen.bottom - seen.top >= 300 {
                r = seen;
            }
            Some((r, full))
        }
    }

    /// Whether the game's Java started with the live mods agent. Settings say what the next start gets; this game
    /// got what they said when it started.
    fn live(game: isize) -> bool {
        use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
        let mut pid = 0u32;
        // Safety: a plain Win32 query with a local that outlives it.
        unsafe { GetWindowThreadProcessId(hwnd(game), Some(&mut pid)) };
        if pid == 0 {
            return false;
        }
        let pid = Pid::from_u32(pid);
        let mut sys = System::new();
        sys.refresh_processes_specifics(ProcessesToUpdate::Some(&[pid]), true, ProcessRefreshKind::nothing().with_cmd(UpdateKind::Always));
        sys.process(pid).is_some_and(|p| {
            p.cmd().iter().any(|a| {
                let a = a.to_string_lossy();
                a.starts_with("-javaagent:") && a.contains("live-mods.jar")
            })
        })
    }

    fn open(game: isize, instance_id: String, run_id: String) {
        if OPENING.swap(true, Ordering::SeqCst) {
            return;
        }
        show_store(game, instance_id, run_id);
        OPENING.store(false, Ordering::SeqCst);
    }

    fn show_store(game: isize, instance_id: String, run_id: String) {
        let Some(app) = crate::core::ctx::app() else { return };
        let Some((rect, fullscreen)) = place(game) else { return };
        let target = Target { instance_id, run_id, fullscreen, live: live(game) };
        OPENINGS.fetch_add(1, Ordering::SeqCst);
        let window = match app.get_webview_window(LABEL) {
            Some(w) => w,
            None => {
                let builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
                    // pages/Overlay.tsx instead of the whole launcher.
                    .initialization_script("window.__RESIN_OVERLAY__ = true;")
                    .additional_browser_args(crate::webview::BROWSER_ARGS)
                    .use_https_scheme(true)
                    .title("ResinCraft")
                    .decorations(false)
                    .transparent(true)
                    .shadow(false)
                    .always_on_top(true)
                    .skip_taskbar(true)
                    .resizable(false)
                    .visible(false);
                match builder.build() {
                    Ok(w) => w,
                    Err(e) => {
                        eprintln!("[overlay] couldn't open the in-game store: {e}");
                        return;
                    }
                }
            }
        };
        *OPEN.lock().unwrap() = Some(Open { target: target.clone(), game });
        emit("overlay", target);
        let (width, height) = ((rect.right - rect.left).max(400), (rect.bottom - rect.top).max(300));
        let _ = window.set_position(tauri::PhysicalPosition::new(rect.left, rect.top));
        let _ = window.set_size(tauri::PhysicalSize::new(width as u32, height as u32));
        let _ = window.show();
        let _ = window.set_always_on_top(true);
        if let Ok(h) = window.hwnd() {
            let h = h.0 as isize;
            *SHOWN.lock().unwrap() = Some(h);
            hide_strays(Some(h));
            // Tauri shows the window later, on its own thread; a hidden window can't take the focus, so it is shown
            // (on top, in place) right here first.
            // Safety: a plain Win32 call on the store's own window.
            let _ = unsafe { SetWindowPos(hwnd(h), Some(HWND_TOPMOST), rect.left, rect.top, width, height, SWP_SHOWWINDOW) };
            bring_to_front(h);
        }
        let _ = window.set_focus();
    }

    /// Windows lets only the program in front take the focus; the game is, so this thread borrows its input state.
    fn bring_to_front(h: isize) {
        // Safety: plain Win32 calls; the thread input is detached again before returning.
        unsafe {
            let fg = GetForegroundWindow();
            let theirs = GetWindowThreadProcessId(fg, None);
            let mine = GetCurrentThreadId();
            let attached = theirs != 0 && theirs != mine && AttachThreadInput(mine, theirs, true).as_bool();
            let _ = BringWindowToTop(hwnd(h));
            let _ = SetForegroundWindow(hwnd(h));
            if attached {
                let _ = AttachThreadInput(mine, theirs, false);
            }
        }
    }

    pub fn close(give_back: bool) {
        let open = OPEN.lock().unwrap().take();
        SHOWN.lock().unwrap().take();
        hide_strays(None);
        let Some(app) = crate::core::ctx::app() else { return };
        if let Some(w) = app.get_webview_window(LABEL) {
            let _ = w.hide();
            let opening = OPENINGS.load(Ordering::SeqCst);
            std::thread::spawn(move || {
                std::thread::sleep(KEEP);
                if OPENINGS.load(Ordering::SeqCst) == opening && OPEN.lock().unwrap().is_none() {
                    if let Some(w) = crate::core::ctx::app().and_then(|a| a.get_webview_window(LABEL)) {
                        let _ = w.destroy();
                    }
                }
            });
        }
        let Some(open) = open.filter(|_| give_back) else { return };
        // Safety: plain Win32 calls on the game's window, checked to still exist.
        unsafe {
            let game = hwnd(open.game);
            if !IsWindow(Some(game)).as_bool() {
                return;
            }
            if IsIconic(game).as_bool() {
                let _ = ShowWindow(game, SW_RESTORE);
            }
            let _ = SetForegroundWindow(game);
        }
    }

    /// Hides every store window of this launcher but `keep`: one left over from an older build that could open two
    /// at once stays on top of the game otherwise, and closing it (Alt+F4 included) only reached the other. The
    /// store is the launcher's only always-on-top window besides the stream panel (stream/window.rs), so it's every
    /// visible topmost "Tauri Window" of this process but that panel.
    fn hide_strays(keep: Option<isize>) {
        struct Find {
            me: u32,
            keep: isize,
            found: Vec<isize>,
        }
        unsafe extern "system" fn each(h: HWND, l: LPARAM) -> windows62::core::BOOL {
            // Safety: l is the &mut Find passed below, alive for the whole EnumWindows call.
            let find = unsafe { &mut *(l.0 as *mut Find) };
            let mut pid = 0u32;
            // Safety: plain Win32 queries about a window EnumWindows handed over.
            unsafe {
                GetWindowThreadProcessId(h, Some(&mut pid));
                if pid == find.me && h.0 as isize != find.keep && !crate::stream::window::is_panel(h.0 as isize) && IsWindowVisible(h).as_bool() && GetWindowLongW(h, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 != 0 {
                    let mut class = [0u16; 32];
                    let n = GetClassNameW(h, &mut class).max(0) as usize;
                    if String::from_utf16_lossy(&class[..n]) == "Tauri Window" {
                        find.found.push(h.0 as isize);
                    }
                }
            }
            true.into()
        }
        // Safety: a plain Win32 query.
        let me = unsafe { GetCurrentProcessId() };
        let mut find = Find { me, keep: keep.unwrap_or(0), found: Vec::new() };
        // Safety: the callback only reads windows and writes into `find`, which outlives the call.
        let _ = unsafe { EnumWindows(Some(each), LPARAM(&mut find as *mut Find as isize)) };
        for h in find.found {
            // Safety: a plain Win32 call on one of this process's own windows.
            let _ = unsafe { ShowWindow(hwnd(h), SW_HIDE) };
        }
    }

    pub fn focus_changed(focused: bool) {
        if focused || OPEN.lock().unwrap().is_none() {
            return;
        }
        let opening = OPENINGS.load(Ordering::SeqCst);
        std::thread::spawn(move || {
            // Focus moves about while the window is being shown; only a store still in the background closes.
            std::thread::sleep(Duration::from_millis(250));
            let front = SHOWN.lock().unwrap().is_some_and(|s| {
                // Safety: a plain Win32 query.
                let fg = unsafe { GetForegroundWindow() };
                fg.0 as isize == s
            });
            if !front && OPENINGS.load(Ordering::SeqCst) == opening {
                close(false);
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_hotkeys() {
        assert_eq!(parse("Ctrl+Shift+M"), Some(Hotkey { ctrl: true, shift: true, alt: false, vk: 0x4D }));
        assert_eq!(parse("alt + f10"), Some(Hotkey { ctrl: false, shift: false, alt: true, vk: 0x79 }));
        assert_eq!(parse("F7"), Some(Hotkey { ctrl: false, shift: false, alt: false, vk: 0x76 }));
        assert_eq!(parse("Ctrl+Num5").map(|k| k.vk), Some(0x65));
        assert_eq!(parse("Ctrl+`").map(|k| k.vk), Some(0xC0));
        // Plain keys and Shift+key would fire while typing in the game's chat.
        assert_eq!(parse("M"), None);
        assert_eq!(parse("Shift+Tab"), None);
        assert_eq!(parse(""), None);
        assert_eq!(parse("Ctrl+M+K"), None);
        assert_eq!(parse("Ctrl+Banana"), None);
    }
}
