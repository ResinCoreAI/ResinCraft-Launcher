//! TikTok LIVE (beta): the connection. TikTok has no public API for LIVE events, and its web events need request
//! signatures that only TikTok's own page (or a third-party signing service, which ResinCraft doesn't use) makes. So the
//! launcher opens TikTok's own LIVE page for the streamer's @username in a window of its own, off-screen and muted,
//! with its own browser profile (`tiktok-browser`). The page signs its own requests as in any browser; page.js reads
//! what it shows (chat, gifts, joins, follows, shares, the like counter) and hands it over as a navigation to
//! `resincraft.invalid`, which `on_navigation` stops and reads here. When TikTok wants a check or a sign-in, the
//! streamer brings the window on screen (Settings) and deals with it there.
//!
//! It can stop working whenever TikTok changes its page: Settings labels it "Beta: may stop working".

use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::Value;

use super::events::{parse_batch, TtEvent};

pub const WINDOW: &str = "tiktok-live";
const SCRIPT: &str = include_str!("page.js");
/// Where page.js sends its messages (a name that never resolves; the navigation is stopped before it goes anywhere).
const OUT: &str = "https://resincraft.invalid/tiktok#";
/// The window's place while nobody needs to see it: off every screen, but not hidden, so the page keeps drawing its
/// chat (a hidden page stops running its animation frames).
const AWAY: (f64, f64) = (-32000.0, -32000.0);

/// The window is on screen (the streamer asked to see it).
static SHOWN: AtomicBool = AtomicBool::new(false);

/// A TikTok @username as TikTok allows it: letters, digits, `_` and `.`, 2 to 24 long. The @ is optional, and a
/// pasted profile or LIVE link works too.
pub fn username(input: &str) -> Option<String> {
    let s = input.trim();
    // A link to a profile or a LIVE ends at its next part; a bare name must be the whole input.
    let s = match s.find("tiktok.com/@") {
        Some(i) => s[i + "tiktok.com/@".len()..].split(['/', '?', '#']).next().unwrap_or(""),
        None => s.strip_prefix('@').unwrap_or(s),
    };
    let ok = (2..=24).contains(&s.len()) && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.');
    ok.then(|| s.to_ascii_lowercase())
}

/// The LIVE page, in English: page.js reads the page's English words ("sent", "joined").
pub fn page_url(user: &str) -> String {
    format!("https://www.tiktok.com/@{user}/live?lang=en")
}

/// What one message from page.js says: the page's state ("live" | "waiting" | "check"), if it said one, and its events.
pub fn read_message(url: &str, now: i64) -> Option<(Option<String>, Vec<TtEvent>)> {
    let raw = url.strip_prefix(OUT)?;
    let text = urlencoding::decode(raw).ok()?;
    if text.len() > 512 * 1024 {
        return None;
    }
    let v: Value = serde_json::from_str(&text).ok()?;
    let status = v.get("status").and_then(Value::as_str).filter(|s| matches!(*s, "live" | "waiting" | "check")).map(str::to_string);
    Some((status, v.get("events").map(|e| parse_batch(e, now)).unwrap_or_default()))
}

/// Opens (or opens again) TikTok's LIVE page for `user`. Messages go to `on_message`.
#[cfg(desktop)]
pub fn open(user: &str, on_message: impl Fn(Option<String>, Vec<TtEvent>) + Send + 'static) -> anyhow::Result<()> {
    use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
    close();
    let app = crate::core::ctx::app().ok_or_else(|| anyhow::anyhow!("Not available without the app window"))?;
    let url: tauri::Url = page_url(user).parse()?;
    let builder = WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::External(url));
    #[cfg(windows)]
    let builder = builder.additional_browser_args(crate::webview::BROWSER_ARGS);
    let shown = SHOWN.load(Ordering::SeqCst);
    let (x, y) = if shown { (120.0, 120.0) } else { AWAY };
    let window = builder
        .title(format!("TikTok LIVE: @{user} (ResinCraft)"))
        .inner_size(900.0, 700.0)
        .position(x, y)
        .skip_taskbar(!shown)
        .focused(false)
        .data_directory(crate::core::paths::root().join("tiktok-browser"))
        .initialization_script(SCRIPT)
        .on_navigation(move |u| {
            if u.host_str() != Some("resincraft.invalid") {
                // Only TikTok's own pages open here (its sign-in and checks included); anything else stays out.
                let host = u.host_str().unwrap_or("");
                return u.scheme() == "https" && (host == "tiktok.com" || host.ends_with(".tiktok.com") || host.ends_with(".tiktokv.com"));
            }
            if let Some((status, events)) = read_message(u.as_str(), crate::core::fsutil::now_ms()) {
                on_message(status, events);
            }
            false
        })
        .build()?;
    // Closed by the streamer: the connection says so.
    window.on_window_event(|e| {
        if matches!(e, tauri::WindowEvent::Destroyed) {
            super::page_closed();
        }
    });
    let _ = app.get_webview_window(WINDOW);
    Ok(())
}

#[cfg(not(desktop))]
pub fn open(_user: &str, _on_message: impl Fn(Option<String>, Vec<TtEvent>) + Send + 'static) -> anyhow::Result<()> {
    anyhow::bail!("stream.err.tiktokDesktop")
}

/// Closes the page (the connection stops).
pub fn close() {
    #[cfg(desktop)]
    {
        use tauri::Manager;
        if let Some(w) = crate::core::ctx::app().and_then(|a| a.get_webview_window(WINDOW)) {
            let _ = w.destroy();
        }
    }
}

/// Brings the page on screen (a check, a sign-in) or puts it back off-screen.
pub fn show(on: bool) {
    SHOWN.store(on, Ordering::SeqCst);
    #[cfg(desktop)]
    {
        use tauri::Manager;
        let Some(w) = crate::core::ctx::app().and_then(|a| a.get_webview_window(WINDOW)) else { return };
        if on {
            let _ = w.set_skip_taskbar(false);
            let _ = w.center();
            let _ = w.set_focus();
        } else {
            let _ = w.set_skip_taskbar(true);
            let _ = w.set_position(tauri::LogicalPosition::new(AWAY.0, AWAY.1));
        }
    }
}

pub fn is_shown() -> bool {
    SHOWN.load(Ordering::SeqCst)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stream::tiktok::events::Kind;

    #[test]
    fn usernames_and_links() {
        assert_eq!(username("@Puirkle.Plays").as_deref(), Some("puirkle.plays"));
        assert_eq!(username("puirkle_01").as_deref(), Some("puirkle_01"));
        assert_eq!(username("https://www.tiktok.com/@someone/live?lang=th").as_deref(), Some("someone"));
        assert_eq!(username("https://tiktok.com/@abc").as_deref(), Some("abc"));
        for bad in ["", "@", "a", "bad name", "x".repeat(25).as_str(), "evil/../path", "<script>"] {
            assert_eq!(username(bad), None, "{bad}");
        }
        assert_eq!(page_url("abc"), "https://www.tiktok.com/@abc/live?lang=en");
    }

    #[test]
    fn reads_the_pages_messages() {
        let msg = r#"{"seq":3,"status":"live","events":[{"type":"chat","user":"Ann","text":"hi & bye"},{"type":"gift","user":"Bo","gift":"Rose","count":5},{"type":"bogus"}]}"#;
        let url = format!("{OUT}{}", urlencoding::encode(msg));
        let (status, events) = read_message(&url, 5).unwrap();
        assert_eq!(status.as_deref(), Some("live"));
        assert_eq!(events.iter().map(|e| e.kind).collect::<Vec<_>>(), [Kind::Chat, Kind::Gift]);
        assert_eq!(events[0].text, "hi & bye");
        assert_eq!(events[1].count, 5);
        // Another address, a broken message, or a state it doesn't know.
        assert!(read_message("https://www.tiktok.com/@a/live", 1).is_none());
        assert!(read_message(&format!("{OUT}not%20json"), 1).is_none());
        let (status, events) = read_message(&format!("{OUT}{}", urlencoding::encode(r#"{"status":"pwned"}"#)), 1).unwrap();
        assert!(status.is_none() && events.is_empty());
    }
}
