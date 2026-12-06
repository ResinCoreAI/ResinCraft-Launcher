//! The launcher's WebView2 memory: what it starts with, and giving memory back while nobody looks at the window.

/// Every window's WebView2 must start with the same arguments (a second set fails to open): this is
/// `additionalBrowserArgs` in tauri.conf.json. Tauri's default `--disable-features` list plus V8's smaller-heap
/// mode, which takes about 30 % off the launcher's idle memory.
#[cfg(windows)]
pub const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --js-flags=--optimize-for-size";

/// Asks WebView2 to trim the page's memory (`low`: a game took over, the window went to the tray or behind another
/// program) or to the level for using it (`false`). That level is low as well while Settings → Appearance → Free
/// memory while hidden is on (`lean_in_use`). An older WebView2 without the setting just stays as it is.
#[cfg(windows)]
pub fn set_low_memory(low: bool) {
    use tauri::Manager;
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL};
    use windows_core::Interface;

    let low = low || lean_in_use();
    let Some(window) = crate::core::ctx::app().and_then(|a| a.get_webview_window("main")) else { return };
    let _ = window.with_webview(move |w| unsafe {
        let level = if low { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
        if let Some(core) = w.controller().CoreWebView2().ok().and_then(|c| c.cast::<ICoreWebView2_19>().ok()) {
            let _ = core.SetMemoryUsageTargetLevel(level);
        }
    });
}

#[cfg(not(windows))]
pub fn set_low_memory(_low: bool) {}

/// The launcher's own page may use the microphone and the camera without WebView2's grey "wants to use your
/// cameras" box, like any desktop app: they only turn on when the player presses a button for them (a call, a voice
/// message), and Windows still shows its own camera and microphone marks. Other addresses keep WebView2's question,
/// and so do the plugin-site and download windows (other webviews).
#[cfg(windows)]
pub fn allow_own_media() {
    use tauri::Manager;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PERMISSION_KIND, COREWEBVIEW2_PERMISSION_KIND_CAMERA, COREWEBVIEW2_PERMISSION_KIND_MICROPHONE, COREWEBVIEW2_PERMISSION_STATE_ALLOW,
    };
    use webview2_com::{take_pwstr, PermissionRequestedEventHandler};

    let Some(window) = crate::core::ctx::app().and_then(|a| a.get_webview_window("main")) else { return };
    let _ = window.with_webview(|w| unsafe {
        let Ok(core) = w.controller().CoreWebView2() else { return };
        let mut token = Default::default();
        let _ = core.add_PermissionRequested(
            &PermissionRequestedEventHandler::create(Box::new(|_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                args.PermissionKind(&mut kind)?;
                if kind != COREWEBVIEW2_PERMISSION_KIND_MICROPHONE && kind != COREWEBVIEW2_PERMISSION_KIND_CAMERA {
                    return Ok(());
                }
                let mut uri = windows_core::PWSTR::null();
                args.Uri(&mut uri)?;
                if is_own_page(&take_pwstr(uri)) {
                    args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
                }
                Ok(())
            })),
            &mut token,
        );
    });
    no_browser_screen_picker(&window);
}

/// Screen share always goes through the launcher's own picker (screenshare.rs); WebView2's "Choose what to share with
/// tauri.localhost" box must never show. If anything in the page still asks the browser for the screen
/// (`getDisplayMedia`), the request is turned down before that box opens. Older WebView2 runtimes don't have the
/// event; the page doesn't ask there either (voiceCall.ts).
#[cfg(windows)]
fn no_browser_screen_picker(window: &tauri::WebviewWindow) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_27;
    use webview2_com::ScreenCaptureStartingEventHandler;
    use windows_core::Interface;

    let _ = window.with_webview(|w| unsafe {
        let Some(core) = w.controller().CoreWebView2().ok().and_then(|c| c.cast::<ICoreWebView2_27>().ok()) else {
            eprintln!("[screen] this WebView2 can't turn down its own screen picker");
            return;
        };
        let mut token = Default::default();
        let _ = core.add_ScreenCaptureStarting(
            &ScreenCaptureStartingEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    eprintln!("[screen] the page asked for WebView2's screen picker; turned down");
                    args.SetCancel(true)?;
                }
                Ok(())
            })),
            &mut token,
        );
    });
}

#[cfg(not(windows))]
pub fn allow_own_media() {}

/// The launcher's own page: the app's address (and the dev server's in a test build).
#[cfg_attr(not(windows), allow(dead_code))]
fn is_own_page(uri: &str) -> bool {
    let Ok(u) = tauri::Url::parse(uri) else { return false };
    match u.host_str() {
        Some("tauri.localhost") => matches!(u.scheme(), "http" | "https"),
        Some("localhost") | Some("127.0.0.1") => cfg!(debug_assertions) && u.scheme() == "http",
        _ => false,
    }
}

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;

use tauri::{AppHandle, Manager};

/// The page also runs at WebView2's low memory level while it's being used, from a moment after the start (the
/// first page loads at the normal level). Measured on the UI rework with 9 instances, every page opened twice: the
/// whole launcher (Task Manager) peaked at 175-193 MB at the normal level and stayed at 147-158 MB, against a 137 MB
/// peak and 110-128 MB at the low level; pages opened as fast (4-47 ms), scrolling had no slow frames either way,
/// and timers ran on time. Part of Settings → Appearance → Free memory while hidden.
static LEAN_FROM_NOW: AtomicBool = AtomicBool::new(false);
const LEAN_AFTER_START: std::time::Duration = std::time::Duration::from_secs(3);
/// After the low level, the first page has settled by then: its memory goes back to Windows (`rest`). A launcher with
/// many instances, a signed-in account and pictures keeps loading for a while after, so it's done once more later.
const REST_AFTER_START: std::time::Duration = std::time::Duration::from_secs(3);
const REST_AGAIN_AFTER: std::time::Duration = std::time::Duration::from_secs(6);

fn lean_in_use() -> bool {
    LEAN_FROM_NOW.load(Ordering::SeqCst) && crate::core::settings::free_memory_hidden()
}

/// The launcher has started: after `LEAN_AFTER_START` its page goes to the level for using it, and the memory
/// budget starts watching.
pub fn started() {
    tauri::async_runtime::spawn(async {
        tokio::time::sleep(LEAN_AFTER_START).await;
        LEAN_FROM_NOW.store(true, Ordering::SeqCst);
        if crate::game::running_ids().is_empty() {
            set_low_memory(false);
        }
        tauri::async_runtime::spawn(async {
            // Not while the player is already clicking around: what's given back would have to come back at once.
            tokio::time::sleep(REST_AFTER_START).await;
            if quiet_for() >= QUIET_BEFORE_TRIM {
                rest().await;
            }
            tokio::time::sleep(REST_AGAIN_AFTER).await;
            if quiet_for() >= QUIET_BEFORE_TRIM {
                rest().await;
            }
        });
        watch_budget().await;
    });
}

/// The most the whole launcher (Task Manager's memory for it and its WebView2 processes, the RAM card's number)
/// should use while it's open, with room to spare under the 120 MB it's held to: over it, the page gives memory back.
const BUDGET: u64 = 110 * 1024 * 1024;
const CHECK_EVERY: std::time::Duration = std::time::Duration::from_millis(500);
/// After giving memory back, WebView2 takes a moment to do it: not asked again before then.
const SETTLE_AFTER_TRIM: std::time::Duration = std::time::Duration::from_millis(1500);
/// Where the PC can't say when it was last used: memory is given back at most this often.
#[cfg_attr(windows, allow(dead_code))]
const MOST_SETTLE: std::time::Duration = std::time::Duration::from_secs(30);
/// Memory is only given back after this long without a key, click, scroll or mouse move. Given back while the player
/// scrolled or clicked, it had to come back at once: WebView2 drew the page's tiles and decoded its pictures again,
/// collected its garbage, and paged its processes back in, which showed as the launcher lagging for a moment, again
/// and again on a page that needs more than the budget (a big modpack's mods, Discover, a long chat).
const QUIET_BEFORE_TRIM: std::time::Duration = std::time::Duration::from_secs(4);

/// When the PC was last used (keyboard, mouse, pen, touch), as Windows counts it, and when this process noticed.
static INPUT: Mutex<Option<(u32, std::time::Instant)>> = Mutex::new(None);

/// How long nobody has used the PC, to about `CHECK_EVERY` (read whenever asked; the budget asks twice a second).
/// Where Windows can't say: as if it had been a long time.
fn quiet_for() -> std::time::Duration {
    let Some(tick) = last_input_tick() else { return std::time::Duration::MAX };
    let mut seen = INPUT.lock().unwrap();
    match *seen {
        Some((t, at)) if t == tick => at.elapsed(),
        _ => {
            // Seen for the first time (or new input since): counted from now.
            *seen = Some((tick, std::time::Instant::now()));
            std::time::Duration::ZERO
        }
    }
}

#[cfg(windows)]
fn last_input_tick() -> Option<u32> {
    use windows62::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    let mut info = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    // Safety: a plain Win32 call filling a struct it was given the size of.
    unsafe { GetLastInputInfo(&mut info) }.as_bool().then_some(info.dwTime)
}

#[cfg(not(windows))]
fn last_input_tick() -> Option<u32> {
    None
}
/// While it's used, over this the pages WebView2 holds but isn't using go back to Windows, at most every
/// `RELEASE_GAP`. Measured on the UI rework (each page 10 s in use, twice each, Task Manager's memory for the whole
/// launcher): Home 65-70 → 53-56 MB, Library 63-69 → 49-50, an instance with 224 mods 80-81 → 49-70, big screen
/// 85-92 → 54-55, Home after the other pages 83-102 → 54-70; over a tour of every page 79 → 66 MB on average and over
/// 120 MB 1.3 → 0.2 % of the time. No more slow frames than without it, and pages opened as fast.
const SOFT_BUDGET: u64 = 80 * 1024 * 1024;
const RELEASE_GAP: std::time::Duration = std::time::Duration::from_secs(10);

/// Keeps the launcher under `BUDGET` while it's used (part of Settings → Appearance → Free memory while hidden).
/// The low memory level alone keeps it at about 110-140 MB while pages are opened; over the budget, the level is
/// set again (WebView2 then drops the page's cached tiles and decoded images and collects its garbage, and they're
/// made again for what's on screen) and the page empties its own caches (`memoryTrim`).
///
/// Measured on the UI rework with 9 instances (one with 224 mods, one with 18 screenshots), every page opened twice
/// a few seconds apart, the whole launcher read 4 times a second: without the budget it averaged 109 MB and was
/// over 120 MB 60 % of the time (up to 172 MB); with it, 87 MB on average and over 120 MB 1.2 % of the time, for
/// about a second while a heavy page opened (up to 127 MB). Pages opened as fast, pictures of the window taken every
/// 150 ms didn't change when memory was given back, and no frame was slower than without it.
///
/// Only once the player has stopped for `QUIET_BEFORE_TRIM`, and once per such pause: a page that still needs more
/// than the budget after giving memory back isn't asked again until it has been used again (it used to be asked over
/// and over, every 1.5 s doubling up to 30 s, each time drawing and decoding again what was on screen).
async fn watch_budget() {
    let mut released = std::time::Instant::now();
    // Memory was given back (`trimmed`) or WebView2's pages released (`emptied`) since the PC was last used.
    let (mut trimmed, mut emptied) = (false, false);
    let mut trimmed_at = std::time::Instant::now();
    loop {
        tokio::time::sleep(CHECK_EVERY).await;
        let quiet = quiet_for();
        if quiet < QUIET_BEFORE_TRIM {
            // In use: nothing is given back now, and the next pause may give back again.
            trimmed = false;
            emptied = false;
            continue;
        }
        if last_input_tick().is_none() && trimmed_at.elapsed() >= MOST_SETTLE {
            trimmed = false;
        }
        if !lean_in_use() || unloaded() || !crate::game::running_ids().is_empty() {
            continue;
        }
        let bytes = crate::core::memory::launcher_bytes().await;
        if bytes <= BUDGET {
            // Under the budget but over the soft one: WebView2's unused pages go back to Windows (as at rest), which
            // redraws nothing; what's in use comes back as it's touched.
            if bytes > SOFT_BUDGET && !emptied && released.elapsed() >= RELEASE_GAP {
                crate::core::memory::release_webview_pages().await;
                released = std::time::Instant::now();
                emptied = true;
            }
            continue;
        }
        if trimmed {
            continue;
        }
        give_back_memory();
        crate::core::events::emit("memoryTrim", ());
        trimmed = true;
        trimmed_at = std::time::Instant::now();
        tokio::time::sleep(SETTLE_AFTER_TRIM).await;
    }
}

/// Under this, a launcher left alone isn't asked to give memory back: there's little left to give.
const REST_FLOOR: u64 = 60 * 1024 * 1024;

/// Nobody has used the window for a while (the page says so, memory.ts), or the first page has just loaded: WebView2's
/// processes hand the memory they hold but aren't using back to Windows (their working sets are emptied), for other
/// programs to use; what's needed again comes back as it's used. WebView2 does the same on its own about 30 s after
/// the start; this does it then, and again whenever the launcher is left alone. What's on screen stays as it is.
///
/// Measured on the UI rework (Task Manager's memory for the whole launcher, twice each): left alone after it opens,
/// 89-99 MB until WebView2's own drop at about 30 s, against 43-58 MB from about 5 s on; 41-44 MB after that either
/// way. After going through every page, 55 MB resting against 59. Pages opened again after resting as fast (11-44
/// ms), and pictures of the window don't change.
pub async fn rest() {
    if quiet_for() < QUIET_BEFORE_TRIM || !lean_in_use() || unloaded() || !crate::game::running_ids().is_empty() {
        return;
    }
    if crate::core::memory::launcher_bytes().await > REST_FLOOR {
        crate::core::memory::release_webview_pages().await;
    }
}

/// Goes to the normal memory level and straight back to the low one: setting the low level is what makes WebView2
/// give memory back.
#[cfg(windows)]
fn give_back_memory() {
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL};
    use windows_core::Interface;

    let Some(window) = crate::core::ctx::app().and_then(|a| a.get_webview_window("main")) else { return };
    let _ = window.with_webview(move |w| unsafe {
        if let Some(core) = w.controller().CoreWebView2().ok().and_then(|c| c.cast::<ICoreWebView2_19>().ok()) {
            let _ = core.SetMemoryUsageTargetLevel(COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL);
            let _ = core.SetMemoryUsageTargetLevel(COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW);
        }
    });
}

#[cfg(not(windows))]
fn give_back_memory() {}

/// How long the window stays out of sight before it closes: long enough that a quick look at the tray or a game
/// that crashes at start doesn't pay for a reload.
const UNLOAD_AFTER: std::time::Duration = std::time::Duration::from_secs(30);

/// How long the launcher may be out of focus (the player is in another program) before its page is asked to use
/// little memory.
const TRIM_AFTER_BLUR: std::time::Duration = std::time::Duration::from_secs(5);
/// Bumped whenever the main window gains or loses focus, so a trim planned before that is called off.
static FOCUS: AtomicU64 = AtomicU64::new(0);

/// The main window gained or lost focus. Focused: the level for using it at once. Unfocused for `TRIM_AFTER_BLUR`
/// (another program in front, the launcher still open behind it): WebView2's low memory level, which gives back most
/// of the page's memory (Task Manager went from about 105 MB to 13-32 MB for the whole launcher). Part of Settings →
/// Appearance → Free memory while hidden.
pub fn focus_changed(focused: bool) {
    let generation = FOCUS.fetch_add(1, Ordering::SeqCst) + 1;
    if focused {
        set_low_memory(false);
        return;
    }
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(TRIM_AFTER_BLUR).await;
        if FOCUS.load(Ordering::SeqCst) == generation && crate::core::settings::free_memory_hidden() {
            set_low_memory(true);
        }
    });
}

/// The main window is closed to save memory (not quit): the app keeps running and `show` opens it again.
static UNLOADED: AtomicBool = AtomicBool::new(false);
/// Bumped whenever the window is shown, so an unload planned before that is called off.
static GENERATION: AtomicU64 = AtomicU64::new(0);
/// Where the window was when it closed, so it comes back the same way.
static PLACE: Mutex<Option<Place>> = Mutex::new(None);

#[derive(Clone, Copy)]
struct Place {
    maximized: bool,
    size: tauri::PhysicalSize<u32>,
    position: tauri::PhysicalPosition<i32>,
}

/// The main window is closed to save memory; while it is, the app mustn't quit when its last window goes.
pub fn unloaded() -> bool {
    UNLOADED.load(Ordering::SeqCst)
}

/// The window just went out of sight: trim its memory now, and close it entirely if it stays hidden
/// (Settings → Appearance → Free memory while hidden).
pub fn hidden() {
    set_low_memory(true);
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(UNLOAD_AFTER).await;
        if GENERATION.load(Ordering::SeqCst) != generation || !crate::core::settings::free_memory_hidden() {
            return;
        }
        let Some(window) = crate::core::ctx::app().and_then(|a| a.get_webview_window("main")) else { return };
        // Shown again, or only minimised (a closed window would lose its taskbar button): leave it.
        if window.is_visible().unwrap_or(true) || window.is_minimized().unwrap_or(false) {
            return;
        }
        // A position far off screen is Windows' parking spot for minimised windows, not a place to come back to.
        if let (Ok(size), Ok(position)) = (window.outer_size(), window.outer_position()) {
            if position.x > -10000 && position.y > -10000 {
                *PLACE.lock().unwrap() = Some(Place { maximized: window.is_maximized().unwrap_or(true), size, position });
            }
        }
        UNLOADED.store(true, Ordering::SeqCst);
        if window.destroy().is_err() {
            UNLOADED.store(false, Ordering::SeqCst);
        }
    });
}

/// Brings the main window back: from the tray, minimised, behind other windows, or closed to save memory (then
/// it's made again, which takes about a second). True when it was made again, so the page hasn't loaded yet.
pub fn show(app: &AppHandle) -> bool {
    GENERATION.fetch_add(1, Ordering::SeqCst);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        set_low_memory(false);
        return false;
    }
    if !UNLOADED.load(Ordering::SeqCst) {
        return false;
    }
    // Made off the event loop's thread: building a webview on it from its own event handler can deadlock.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let Some(config) = app.config().app.windows.iter().find(|w| w.label == "main").cloned() else { return };
        let place = *PLACE.lock().unwrap();
        let mut config = config;
        if let Some(p) = place {
            config.maximized = p.maximized;
            config.center = false;
        }
        match tauri::WebviewWindowBuilder::from_config(&app, &config).and_then(|b| b.build()) {
            Ok(w) => {
                // A window made from the background can open minimised (Windows' focus rules): put it back in front,
                // maximised or where it was.
                let _ = w.unminimize();
                match place {
                    Some(p) if !p.maximized => {
                        let _ = w.set_size(p.size);
                        let _ = w.set_position(p.position);
                    }
                    _ if config.maximized => {
                        let _ = w.maximize();
                    }
                    _ => {}
                }
                let _ = w.show();
                let _ = w.set_focus();
                UNLOADED.store(false, Ordering::SeqCst);
            }
            Err(e) => eprintln!("[window] couldn't open the launcher again: {e}"),
        }
    });
    true
}

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn config_starts_webview2_with_the_same_arguments() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(conf["app"]["windows"][0]["additionalBrowserArgs"], super::BROWSER_ARGS);
    }
}
