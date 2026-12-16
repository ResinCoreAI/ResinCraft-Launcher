//! The stream panel over the game: a transparent, click-through, always-on-top window (label "stream", the renderer's
//! pages/StreamPanel.tsx) with the chat and alert pop-ups, in the corner of the game's window the streamer picked.
//!
//! Windows: it follows the game like the in-game mod store (overlay.rs): it shows while a game started from the launcher
//! is the window in front, sits in that window's corner (`overlay::win::place` gives the game's visible rect), and hides
//! when another program comes in front. It never takes the focus. Its hotkey (Ctrl+Shift+L at first) shows or hides it
//! while the game is in front, through a low-level keyboard hook like the store's, installed only while a game runs.
//! "Show on stream" off: `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)`, so OBS and every other capture leave it
//! out; on: `WDA_NONE`.
//!
//! macOS and Linux: no game-window tracking (overlay.rs is Windows only), so the panel sits in that corner of the main
//! monitor while a game runs. macOS keeps it out of captures with `NSWindow.sharingType = none` (Tauri's content
//! protection); Linux can't, and Settings says so.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

use super::{settings_now, StreamSettings};

/// The panel window's label (capabilities/default.json lets it use the launcher's IPC).
pub const LABEL: &str = "stream";
/// Space between the panel and the game window's edge, in CSS pixels.
const MARGIN: f64 = 16.0;
/// With no game for this long, the window goes (its memory back to the PC).
const KEEP: Duration = Duration::from_secs(30);

/// The streamer hid the panel with its hotkey.
static HIDDEN: AtomicBool = AtomicBool::new(false);
/// Settings changed: place it again at once.
static DIRTY: AtomicBool = AtomicBool::new(true);

/// Settings changed (corner, size, show on stream…).
pub fn changed() {
    DIRTY.store(true, Ordering::SeqCst);
}

/// Starts following the games.
pub fn init() {
    let _ = std::thread::Builder::new().name("stream-panel".into()).spawn(track);
    #[cfg(windows)]
    {
        let _ = std::thread::Builder::new().name("stream-keys".into()).spawn(win::keys);
    }
}

/// Whether the panel should exist at all: streaming and the panel on, and a game running.
fn wanted(s: &StreamSettings) -> bool {
    s.enabled && s.panel.enabled && !crate::game::launch::game_processes().is_empty()
}

/// The panel's rectangle in physical pixels inside `area` (the game's window or a monitor): (x, y, width, height).
pub fn panel_rect(area: (i32, i32, i32, i32), corner: &str, width: u32, height: u32, scale: f64) -> (i32, i32, u32, u32) {
    let (ax, ay, aw, ah) = area;
    let margin = (MARGIN * scale).round() as i32;
    let w = ((width as f64 * scale).round() as i32).min(aw - 2 * margin).max(1);
    let h = ((height as f64 * scale).round() as i32).min(ah - 2 * margin).max(1);
    let x = if corner.ends_with("left") { ax + margin } else { ax + aw - margin - w };
    let y = if corner.starts_with("top") { ay + margin } else { ay + ah - margin - h };
    (x, y, w as u32, h as u32)
}

fn build(app: &tauri::AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(w) = app.get_webview_window(LABEL) {
        return Some(w);
    }
    // pages/StreamPanel.tsx instead of the whole launcher.
    let builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into())).initialization_script("window.__RESIN_STREAM__ = true;");
    // WebView2 (Windows) only: every window must start with the same arguments.
    #[cfg(windows)]
    let builder = builder.additional_browser_args(crate::webview::BROWSER_ARGS);
    let built = builder
        .use_https_scheme(true)
        .title("ResinCraft stream")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focusable(false)
        .focused(false)
        .visible(false)
        .build();
    match built {
        Ok(w) => {
            // Clicks go through to the game.
            let _ = w.set_ignore_cursor_events(true);
            DIRTY.store(true, Ordering::SeqCst);
            Some(w)
        }
        Err(e) => {
            eprintln!("[stream] couldn't open the stream panel: {e}");
            None
        }
    }
}

/// Keeps captures (OBS) from seeing the panel unless "Show on stream" is on.
fn set_capture(w: &tauri::WebviewWindow, show_on_stream: bool) {
    #[cfg(windows)]
    win::set_affinity(w, show_on_stream);
    #[cfg(target_os = "macos")]
    let _ = w.set_content_protected(!show_on_stream);
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = (w, show_on_stream);
}

/// The panel's loop: every quarter second, where it should be (or that it shouldn't be).
fn track() {
    let mut shown: Option<(i32, i32, u32, u32)> = None;
    let mut capture: Option<bool> = None;
    let mut last_game = Instant::now();
    let mut games_checked = Instant::now() - Duration::from_secs(10);
    let mut any_game = false;
    loop {
        std::thread::sleep(Duration::from_millis(250));
        let Some(app) = crate::core::ctx::app() else { continue };
        let s = settings_now();
        // Reading the running games walks every process: every 2 seconds is enough.
        if games_checked.elapsed() >= Duration::from_secs(2) || DIRTY.load(Ordering::SeqCst) {
            games_checked = Instant::now();
            any_game = wanted(&s);
            // TikTok actions' pause key works with the panel off too.
            #[cfg(windows)]
            win::refresh_games(any_game || (s.enabled && crate::stream::tiktok::settings_now().actions && !crate::game::launch::game_processes().is_empty()));
        }
        if !any_game {
            if let Some(w) = app.get_webview_window(LABEL) {
                if shown.take().is_some() {
                    let _ = w.hide();
                }
                if last_game.elapsed() >= KEEP {
                    let _ = w.destroy();
                    capture = None;
                }
            }
            HIDDEN.store(false, Ordering::SeqCst);
            continue;
        }
        last_game = Instant::now();
        let place = where_to(&s);
        let dirty = DIRTY.swap(false, Ordering::SeqCst);
        let Some(rect) = place else {
            if shown.take().is_some() {
                if let Some(w) = app.get_webview_window(LABEL) {
                    let _ = w.hide();
                }
            }
            continue;
        };
        let Some(w) = build(app) else { continue };
        if capture != Some(s.panel.show_on_stream) || dirty {
            set_capture(&w, s.panel.show_on_stream);
            capture = Some(s.panel.show_on_stream);
        }
        let scale = w.scale_factor().unwrap_or(1.0);
        let (x, y, width, height) = panel_rect(rect, &s.panel.corner, s.panel.width, s.panel.height, scale);
        if shown != Some((x, y, width, height)) || dirty {
            let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
            let _ = w.set_size(tauri::PhysicalSize::new(width, height));
            if shown.is_none() {
                let _ = w.show();
                let _ = w.set_always_on_top(true);
            }
            shown = Some((x, y, width, height));
        }
    }
}

/// The area the panel goes in now; None: hidden (no game in front, or hidden with the hotkey).
fn where_to(_s: &StreamSettings) -> Option<(i32, i32, i32, i32)> {
    if HIDDEN.load(Ordering::SeqCst) {
        return None;
    }
    #[cfg(windows)]
    {
        win::game_in_front()
    }
    #[cfg(not(windows))]
    {
        let app = crate::core::ctx::app()?;
        let m = app.primary_monitor().ok().flatten()?;
        let (p, size) = (m.position(), m.size());
        Some((p.x, p.y, size.width as i32, size.height as i32))
    }
}

/// Whether `hwnd` is the panel's window (the store's stray-window sweep leaves it alone).
#[cfg(windows)]
pub fn is_panel(hwnd: isize) -> bool {
    crate::core::ctx::app().and_then(|a| a.get_webview_window(LABEL)).and_then(|w| w.hwnd().ok()).is_some_and(|h| h.0 as isize == hwnd)
}

#[cfg(windows)]
mod win {
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use std::sync::Mutex;
    use std::time::Duration;

    use windows62::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows62::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows62::Win32::System::Threading::GetCurrentThreadId;
    use windows62::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_CONTROL, VK_MENU, VK_SHIFT};
    use windows62::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, GetAncestor, GetForegroundWindow, GetMessageW, GetWindowThreadProcessId, PostThreadMessageW, SetWindowDisplayAffinity,
        SetWindowsHookExW, UnhookWindowsHookEx, GA_ROOT, HC_ACTION, KBDLLHOOKSTRUCT, MSG, WDA_EXCLUDEFROMCAPTURE, WDA_NONE, WM_APP, WM_KEYDOWN, WM_SYSKEYDOWN,
    };

    use super::HIDDEN;
    use crate::overlay::{parse, Hotkey};

    /// The running games' processes (a wrapper's Java included), read every 2 seconds by the panel's loop.
    static GAMES: Mutex<Vec<u32>> = Mutex::new(Vec::new());
    static KEY: Mutex<Option<Hotkey>> = Mutex::new(None);
    /// TikTok actions' pause hotkey (while actions are on).
    static PAUSE: Mutex<Option<Hotkey>> = Mutex::new(None);
    /// A hotkey's key is held: its repeats and its release go nowhere.
    static HELD: AtomicBool = AtomicBool::new(false);
    /// The hook's thread, while the hook is in.
    static THREAD: AtomicU32 = AtomicU32::new(0);
    const WM_NO_GAMES: u32 = WM_APP + 51;

    pub fn refresh_games(any: bool) {
        let mut pids = Vec::new();
        if any {
            for g in crate::game::launch::game_processes() {
                pids.extend(crate::game::window::tree(g.pid));
            }
        }
        *GAMES.lock().unwrap() = pids;
        let s = super::settings_now();
        *KEY.lock().unwrap() = parse(&s.panel.key);
        let t = crate::stream::tiktok::settings_now();
        *PAUSE.lock().unwrap() = if s.enabled && t.actions { parse(&t.pause_key) } else { None };
    }

    /// The game's visible rect when one of the running games is the window in front.
    pub fn game_in_front() -> Option<(i32, i32, i32, i32)> {
        let game = front_game()?;
        let (r, _) = crate::overlay::win::place(game)?;
        Some((r.left, r.top, r.right - r.left, r.bottom - r.top))
    }

    fn front_game() -> Option<isize> {
        // Safety: plain Win32 queries about the foreground window.
        unsafe {
            let fg = GetForegroundWindow();
            if fg.0.is_null() {
                return None;
            }
            let root = GetAncestor(fg, GA_ROOT);
            let root = if root.0.is_null() { fg } else { root };
            let mut pid = 0u32;
            GetWindowThreadProcessId(root, Some(&mut pid));
            GAMES.lock().unwrap().contains(&pid).then_some(root.0 as isize)
        }
    }

    pub fn set_affinity(w: &tauri::WebviewWindow, show_on_stream: bool) {
        let Ok(h) = w.hwnd() else { return };
        let affinity = if show_on_stream { WDA_NONE } else { WDA_EXCLUDEFROMCAPTURE };
        // Safety: a plain Win32 call on this process's own window. Before Windows 10 2004 WDA_EXCLUDEFROMCAPTURE fails
        // and the panel stays capturable.
        if let Err(e) = unsafe { SetWindowDisplayAffinity(HWND(h.0 as *mut _), affinity) } {
            eprintln!("[stream] couldn't set the panel's capture setting: {e}");
        }
    }

    fn needed() -> bool {
        !GAMES.lock().unwrap().is_empty() && (KEY.lock().unwrap().is_some() || PAUSE.lock().unwrap().is_some())
    }

    /// The hotkey's thread: a low-level keyboard hook only while a game runs (and the panel has a hotkey).
    pub fn keys() {
        // Safety: plain Win32 calls on this thread's own hook and message queue.
        unsafe {
            THREAD.store(GetCurrentThreadId(), Ordering::SeqCst);
            loop {
                while !needed() {
                    std::thread::sleep(Duration::from_secs(1));
                }
                let module = GetModuleHandleW(None).ok().map(Into::into);
                let Ok(hook) = SetWindowsHookExW(windows62::Win32::UI::WindowsAndMessaging::WH_KEYBOARD_LL, Some(on_key), module, 0) else {
                    std::thread::sleep(Duration::from_secs(5));
                    continue;
                };
                // Nothing slow on this thread (Windows drops a hook that keeps keys waiting): another one says when
                // the games are gone.
                let thread = THREAD.load(Ordering::SeqCst);
                std::thread::spawn(move || loop {
                    std::thread::sleep(Duration::from_secs(2));
                    if !needed() {
                        let _ = PostThreadMessageW(thread, WM_NO_GAMES, WPARAM(0), LPARAM(0));
                        break;
                    }
                });
                let mut msg = MSG::default();
                while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                    if msg.message == WM_NO_GAMES {
                        break;
                    }
                    DispatchMessageW(&msg);
                }
                let _ = UnhookWindowsHookEx(hook);
                HELD.store(false, Ordering::SeqCst);
            }
        }
    }

    fn modifiers_match(key: Hotkey) -> bool {
        // Safety: reads the keyboard state; no pointers.
        let held = |vk: u16| unsafe { GetAsyncKeyState(vk as i32) } < 0;
        held(VK_CONTROL.0) == key.ctrl && held(VK_SHIFT.0) == key.shift && held(VK_MENU.0) == key.alt
    }

    /// Only the panel's hotkey and TikTok actions' pause key, only with a game in front; quick, since Windows drops a
    /// slow hook.
    unsafe extern "system" fn on_key(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        if code == HC_ACTION as i32 {
            // Safety: for WH_KEYBOARD_LL, lparam points at a KBDLLHOOKSTRUCT for the call's duration.
            let k = unsafe { &*(lparam.0 as *const KBDLLHOOKSTRUCT) };
            let panel = (*KEY.lock().unwrap()).filter(|key| key.vk == k.vkCode).map(|key| (key, false));
            let pause = (*PAUSE.lock().unwrap()).filter(|key| key.vk == k.vkCode).map(|key| (key, true));
            if let Some((key, is_pause)) = panel.filter(|(key, _)| modifiers_match(*key)).or(pause.filter(|(key, _)| modifiers_match(*key))).or(panel).or(pause) {
                let down = matches!(wparam.0 as u32, WM_KEYDOWN | WM_SYSKEYDOWN);
                if !down {
                    if HELD.swap(false, Ordering::SeqCst) {
                        return LRESULT(1);
                    }
                } else if HELD.load(Ordering::SeqCst) {
                    return LRESULT(1);
                } else if modifiers_match(key) && front_game().is_some() {
                    HELD.store(true, Ordering::SeqCst);
                    if is_pause {
                        crate::stream::tiktok::toggle_pause();
                    } else {
                        HIDDEN.fetch_xor(true, Ordering::SeqCst);
                    }
                    return LRESULT(1);
                }
            }
        }
        unsafe { CallNextHookEx(None, code, wparam, lparam) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_panel_sits_in_its_corner() {
        let game = (100, 50, 1920, 1080);
        assert_eq!(panel_rect(game, "top-right", 340, 420, 1.0), (100 + 1920 - 16 - 340, 66, 340, 420));
        assert_eq!(panel_rect(game, "top-left", 340, 420, 1.0), (116, 66, 340, 420));
        assert_eq!(panel_rect(game, "bottom-left", 340, 420, 1.0), (116, 50 + 1080 - 16 - 420, 340, 420));
        // 150 % scaling: CSS pixels to physical ones, margin too.
        assert_eq!(panel_rect((0, 0, 2560, 1440), "bottom-right", 300, 400, 1.5), (2560 - 24 - 450, 1440 - 24 - 600, 450, 600));
        // A small game window: the panel never spills out of it.
        let (x, y, w, h) = panel_rect((0, 0, 400, 300), "top-right", 900, 1200, 1.0);
        assert_eq!((x, y, w, h), (16, 16, 368, 268));
    }
}
