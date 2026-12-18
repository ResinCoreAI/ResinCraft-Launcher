//! "AI playing" over a Horizon game while an assistant plays it (horizon_agent.rs): Horizon draws no sign of its own,
//! so the launcher shows one. A small transparent, click-through, always-on-top window (label "agent", the renderer's
//! pages/AgentBadge.tsx) at the top centre of the main monitor, shown while an assistant acted in the last few seconds.
//! It never takes the focus, so a game in exclusive fullscreen stays put. Java games draw their own badge (Resin Agent).

use std::time::{Duration, Instant};

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

/// The badge window's label (capabilities/default.json).
pub const LABEL: &str = "agent";
/// Its size in CSS pixels, and its distance from the top of the screen.
const WIDTH: f64 = 420.0;
const HEIGHT: f64 = 44.0;
const TOP: f64 = 12.0;
/// With nothing to show for this long, the window goes.
const KEEP: Duration = Duration::from_secs(30);

pub fn init() {
    let _ = std::thread::Builder::new().name("agent-badge".into()).spawn(track);
}

fn build(app: &tauri::AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(w) = app.get_webview_window(LABEL) {
        return Some(w);
    }
    let builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into())).initialization_script("window.__RESIN_AGENT__ = true;");
    #[cfg(windows)]
    let builder = builder.additional_browser_args(crate::webview::BROWSER_ARGS);
    let built = builder
        .use_https_scheme(true)
        .title("ResinCraft: AI playing")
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
            let _ = w.set_ignore_cursor_events(true);
            Some(w)
        }
        Err(e) => {
            eprintln!("[agent] couldn't open the AI playing badge: {e}");
            None
        }
    }
}

/// Where the badge goes on a monitor at `(x, y)` with `width` (physical pixels): (x, y, width, height).
pub fn badge_rect(monitor: (i32, i32, u32), scale: f64) -> (i32, i32, u32, u32) {
    let (mx, my, mw) = monitor;
    let w = ((WIDTH * scale).round() as u32).min(mw.max(1));
    let h = (HEIGHT * scale).round() as u32;
    (mx + (mw as i32 - w as i32) / 2, my + (TOP * scale).round() as i32, w, h)
}

fn track() {
    let mut shown = false;
    let mut idle_since = Instant::now();
    loop {
        std::thread::sleep(Duration::from_millis(400));
        let Some(app) = crate::core::ctx::app() else { continue };
        if !super::horizon_agent::active() {
            if let Some(w) = app.get_webview_window(LABEL) {
                if shown {
                    let _ = w.hide();
                    shown = false;
                    idle_since = Instant::now();
                }
                if idle_since.elapsed() >= KEEP {
                    let _ = w.destroy();
                }
            }
            continue;
        }
        if shown {
            continue;
        }
        let Some(w) = build(app) else { continue };
        if let Ok(Some(m)) = app.primary_monitor() {
            let (x, y, width, height) = badge_rect((m.position().x, m.position().y, m.size().width), m.scale_factor());
            let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
            let _ = w.set_size(tauri::PhysicalSize::new(width, height));
        }
        let _ = w.show();
        let _ = w.set_always_on_top(true);
        shown = true;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_badge_sits_at_the_top_centre() {
        assert_eq!(badge_rect((0, 0, 1920), 1.0), (750, 12, 420, 44));
        assert_eq!(badge_rect((1920, 0, 2560), 2.0), (1920 + 860, 24, 840, 88));
        assert_eq!(badge_rect((0, 0, 300), 1.0).2, 300, "never wider than the screen");
    }
}
