//! The event feed for extensions: programs the streamer runs themself (their own .exe, a script) that do things when
//! something happens on their stream. ResinCraft only shows chat (mod.rs CHAT_ONLY); everything else (follows, subs,
//! gifts and bits, Super Chats, raids, TikTok likes and viewer joins) is theirs to act on, and so is chat.
//!
//! `ws://127.0.0.1:<port>/events` (port 47621 unless set), a WebSocket on this PC only, behind a random key: given as
//! `?key=<key>` or an `Authorization: Bearer <key>` header. A connection from a web page (it has an Origin) is turned
//! down, so a site can't listen in even on this PC. Off by default (Settings → Streaming → Extensions), and only while
//! Stream chat is on. The guide for extension makers: docs/stream-extensions.md.
//!
//! Messages (JSON text frames), all with `type`:
//! - `hello`: `{type, app, version, feed}` once, on connecting.
//! - `event`: one event, the shape of mod.rs StreamEvent (`platform`, `kind`, `user`, `text`, `amount`, `count`, …) plus
//!   `handle` (TikTok's @name) and `coins` (one TikTok gift's value) when known.
//! - `status`: `{type, twitch, youtube, tiktok}`, each `{connected, user, state}`, on connecting and when it changes.
//!
//! What the extension sends is read and ignored (it may send pings); the feed only talks.

use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use futures::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::broadcast;
use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tokio_tungstenite::tungstenite::{http, Message};

use super::{StreamEvent, StreamSettings};

pub const DEFAULT_PORT: u16 = 47621;
/// Bumped when a message changes in a way an extension would notice.
pub const FEED_VERSION: u32 = 1;

/// The running server: its task, port and key.
static RUNNING: Mutex<Option<(tauri::async_runtime::JoinHandle<()>, u16, String)>> = Mutex::new(None);
/// The feed's address while it's served, or why it isn't.
static STATE: Mutex<(Option<String>, Option<String>)> = Mutex::new((None, None));
static BUS: OnceLock<broadcast::Sender<Value>> = OnceLock::new();

fn bus() -> &'static broadcast::Sender<Value> {
    BUS.get_or_init(|| broadcast::channel(512).0)
}

/// (the feed's address, the server's error)
pub fn state() -> (Option<String>, Option<String>) {
    STATE.lock().unwrap().clone()
}

/// The message an event becomes: the event, `type: "event"`, and `extra`'s fields (TikTok's handle and coins).
pub fn message(e: &StreamEvent, extra: &Value) -> Value {
    let mut v = serde_json::to_value(e).unwrap_or_else(|_| json!({}));
    if let (Some(o), Some(x)) = (v.as_object_mut(), extra.as_object()) {
        for (k, val) in x {
            if !val.is_null() {
                o.insert(k.clone(), val.clone());
            }
        }
    }
    if let Some(o) = v.as_object_mut() {
        o.insert("type".into(), "event".into());
    }
    v
}

/// Recent (platform, id)s: a platform that sends an event twice (YouTube's pages overlap) reaches extensions once.
static SEEN: Mutex<std::collections::VecDeque<(String, String)>> = Mutex::new(std::collections::VecDeque::new());

/// An event for the extensions listening (nobody listening: nothing happens).
pub fn send(e: &StreamEvent, extra: &Value) {
    if bus().receiver_count() == 0 {
        return;
    }
    {
        let mut seen = SEEN.lock().unwrap();
        if seen.iter().any(|(p, id)| *p == e.platform && *id == e.id) {
            return;
        }
        seen.push_back((e.platform.clone(), e.id.clone()));
        while seen.len() > 512 {
            seen.pop_front();
        }
    }
    let _ = bus().send(message(e, extra));
}

/// One of each kind on each platform, marked `"test": true`, so an extension can be tried without going live.
pub fn send_tests() {
    let at = crate::core::fsutil::now_ms();
    let ev = |platform: &str, kind: &str| StreamEvent {
        id: format!("test-{at}-{platform}-{kind}"),
        platform: platform.into(),
        kind: kind.into(),
        user: "ResinCraft".into(),
        at,
        ..Default::default()
    };
    let test = json!({ "test": true });
    let tiktok = json!({ "test": true, "handle": "resincraft" });
    let all = [
        (StreamEvent { text: Some("Hello from ResinCraft!".into()), ..ev("twitch", "chat") }, &test),
        (ev("twitch", "follow"), &test),
        (StreamEvent { tier: Some("1".into()), ..ev("twitch", "sub") }, &test),
        (StreamEvent { tier: Some("1".into()), months: Some(6), text: Some("Six months!".into()), ..ev("twitch", "resub") }, &test),
        (StreamEvent { tier: Some("1".into()), count: Some(5), ..ev("twitch", "giftsub") }, &test),
        (StreamEvent { count: Some(100), amount: Some("100".into()), text: Some("Cheer100 nice".into()), ..ev("twitch", "bits") }, &test),
        (StreamEvent { count: Some(42), ..ev("twitch", "raid") }, &test),
        (StreamEvent { text: Some("Hi from YouTube".into()), ..ev("youtube", "chat") }, &test),
        (StreamEvent { tier: Some("Member".into()), ..ev("youtube", "member") }, &test),
        (StreamEvent { months: Some(3), ..ev("youtube", "milestone") }, &test),
        (StreamEvent { amount: Some("$5.00".into()), text: Some("Great build!".into()), ..ev("youtube", "superchat") }, &test),
        (StreamEvent { amount: Some("$2.00".into()), ..ev("youtube", "supersticker") }, &test),
        (StreamEvent { count: Some(3), ..ev("youtube", "giftsub") }, &test),
        (StreamEvent { text: Some("tnt please".into()), ..ev("tiktok", "chat") }, &tiktok),
        (StreamEvent { amount: Some("Rose".into()), count: Some(5), ..ev("tiktok", "gift") }, &json!({ "test": true, "handle": "resincraft", "coins": 1 })),
        (StreamEvent { count: Some(15), ..ev("tiktok", "like") }, &tiktok),
        (ev("tiktok", "follow"), &tiktok),
        (ev("tiktok", "share"), &tiktok),
        (ev("tiktok", "sub"), &tiktok),
        (ev("tiktok", "join"), &tiktok),
    ];
    for (e, extra) in all {
        send(&e, extra);
    }
}

/// The platforms' connections changed.
pub fn status_changed() {
    if bus().receiver_count() > 0 {
        let _ = bus().send(status_message());
    }
}

fn status_message() -> Value {
    let s = super::status();
    let one = |p: &super::PlatformStatus| json!({ "connected": p.connected, "user": p.user, "state": p.state });
    json!({ "type": "status", "twitch": one(&s.twitch), "youtube": one(&s.youtube), "tiktok": one(&s.tiktok) })
}

/// Starts, stops or restarts the server to match the settings.
pub fn sync(s: &StreamSettings) {
    let want = s.enabled && s.extensions.enabled && !s.extensions.key.is_empty();
    let port = if s.extensions.port == 0 { DEFAULT_PORT } else { s.extensions.port };
    let mut running = RUNNING.lock().unwrap();
    if want && running.as_ref().is_some_and(|(_, p, k)| *p == port && *k == s.extensions.key) {
        return;
    }
    if let Some((h, _, _)) = running.take() {
        h.abort();
    }
    *STATE.lock().unwrap() = (None, None);
    if want {
        let key = s.extensions.key.clone();
        *running = Some((tauri::async_runtime::spawn(serve(port, key.clone())), port, key));
    }
}

async fn serve(port: u16, key: String) {
    let listener = match TcpListener::bind(("127.0.0.1", port)).await {
        Ok(l) => l,
        Err(e) => {
            *STATE.lock().unwrap() = (None, Some(e.to_string()));
            crate::core::events::emit("streamStatus", super::status());
            return;
        }
    };
    *STATE.lock().unwrap() = (Some(format!("ws://127.0.0.1:{port}/events")), None);
    crate::core::events::emit("streamStatus", super::status());
    loop {
        let Ok((stream, peer)) = listener.accept().await else { continue };
        if !peer.ip().is_loopback() {
            continue;
        }
        let key = key.clone();
        tokio::spawn(async move {
            let _ = connection(stream, &key).await;
        });
    }
}

/// Constant-time, so the key can't be guessed a character at a time.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Whether a handshake may open the feed: the path, the key (query or Bearer header), and no web page's Origin.
/// Err: the HTTP status to answer.
pub fn allowed(path_and_query: &str, authorization: Option<&str>, origin: Option<&str>, key: &str) -> Result<(), u16> {
    let (path, query) = path_and_query.split_once('?').unwrap_or((path_and_query, ""));
    if path.trim_end_matches('/') != "/events" {
        return Err(404);
    }
    if origin.is_some_and(|o| !o.is_empty() && o != "null") {
        return Err(403);
    }
    let from_query = query.split('&').find_map(|kv| kv.strip_prefix("key="));
    let from_header = authorization.and_then(|a| a.strip_prefix("Bearer ")).map(str::trim);
    let given = from_query.or(from_header).unwrap_or_default();
    if key.is_empty() || !same(given, key) {
        return Err(401);
    }
    Ok(())
}

async fn connection(stream: TcpStream, key: &str) -> anyhow::Result<()> {
    let check = |req: &Request, resp: Response| -> Result<Response, ErrorResponse> {
        let header = |name: &str| req.headers().get(name).and_then(|v| v.to_str().ok());
        let path = req.uri().path_and_query().map(|p| p.as_str()).unwrap_or("/");
        match allowed(path, header("authorization"), header("origin"), key) {
            Ok(()) => Ok(resp),
            Err(code) => {
                let mut r = ErrorResponse::new(Some(match code {
                    401 => "Wrong or missing key".to_string(),
                    403 => "Not from a web page".to_string(),
                    _ => "Not found".to_string(),
                }));
                *r.status_mut() = http::StatusCode::from_u16(code).unwrap_or(http::StatusCode::NOT_FOUND);
                Err(r)
            }
        }
    };
    let ws = tokio::time::timeout(Duration::from_secs(10), tokio_tungstenite::accept_hdr_async(stream, check)).await??;
    let (mut tx, mut rx) = ws.split();
    let mut live = bus().subscribe();
    let hello = json!({ "type": "hello", "app": "ResinCraft", "version": env!("CARGO_PKG_VERSION"), "feed": FEED_VERSION });
    tx.send(Message::Text(hello.to_string().into())).await?;
    tx.send(Message::Text(status_message().to_string().into())).await?;
    let mut ping = tokio::time::interval(Duration::from_secs(20));
    ping.tick().await;
    loop {
        tokio::select! {
            got = live.recv() => match got {
                Ok(v) => tx.send(Message::Text(v.to_string().into())).await?,
                // Too slow to keep up: it misses some, and carries on.
                Err(broadcast::error::RecvError::Lagged(_)) => {}
                Err(_) => return Ok(()),
            },
            msg = rx.next() => match msg {
                None | Some(Err(_)) | Some(Ok(Message::Close(_))) => return Ok(()),
                Some(Ok(Message::Ping(p))) => tx.send(Message::Pong(p)).await?,
                Some(Ok(_)) => {}
            },
            _ = ping.tick() => tx.send(Message::Ping(Vec::new().into())).await?,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_key_opens_the_feed() {
        let key = "k".repeat(64);
        assert_eq!(allowed(&format!("/events?key={key}"), None, None, &key), Ok(()));
        assert_eq!(allowed("/events", Some(&format!("Bearer {key}")), None, &key), Ok(()));
        assert_eq!(allowed("/events/", Some(&format!("Bearer {key}")), Some("null"), &key), Ok(()), "a file:// page or a program saying null");
        assert_eq!(allowed("/events?key=nope", None, None, &key), Err(401));
        assert_eq!(allowed("/events", None, None, &key), Err(401));
        assert_eq!(allowed(&format!("/events?key={key}"), None, Some("https://evil.example"), &key), Err(403), "a web page");
        assert_eq!(allowed(&format!("/other?key={key}"), None, None, &key), Err(404));
        assert_eq!(allowed("/events?key=", None, None, ""), Err(401), "no key set: nothing opens");
    }

    async fn next<S: futures::Stream<Item = Result<Message, tokio_tungstenite::tungstenite::Error>> + Unpin>(ws: &mut S) -> Value {
        loop {
            if let Message::Text(t) = tokio::time::timeout(Duration::from_secs(5), ws.next()).await.unwrap().unwrap().unwrap() {
                return serde_json::from_str(&t).unwrap();
            }
        }
    }

    /// The feed for real: an extension connects with the key, hears hello, status and an event; the wrong key and a
    /// web page are turned away.
    #[tokio::test]
    async fn an_extension_connects_and_hears_events() {
        let port = 47_690;
        let key = "k".repeat(64);
        let server = tokio::spawn(serve(port, key.clone()));
        tokio::time::sleep(Duration::from_millis(200)).await;
        let url = format!("ws://127.0.0.1:{port}/events");

        let (mut ws, _) = tokio_tungstenite::connect_async(format!("{url}?key={key}")).await.expect("connects with the key");
        assert_eq!(next(&mut ws).await["type"], "hello");
        assert_eq!(next(&mut ws).await["type"], "status");
        let e = StreamEvent { id: "e2e".into(), platform: "twitch".into(), kind: "bits".into(), user: "Alex".into(), count: Some(100), at: 1, ..Default::default() };
        send(&e, &Value::Null);
        send(&e, &Value::Null);
        let got = next(&mut ws).await;
        assert_eq!((got["type"].as_str(), got["kind"].as_str(), got["count"].as_u64()), (Some("event"), Some("bits"), Some(100)));
        let raid = StreamEvent { id: "e2e-2".into(), platform: "twitch".into(), kind: "raid".into(), at: 2, ..Default::default() };
        send(&raid, &Value::Null);
        assert_eq!(next(&mut ws).await["kind"], "raid", "the repeat of e2e was dropped");

        use tokio_tungstenite::tungstenite::client::IntoClientRequest;
        assert!(tokio_tungstenite::connect_async(format!("{url}?key=wrong")).await.is_err(), "wrong key");
        let mut req = format!("{url}?key={key}").into_client_request().unwrap();
        req.headers_mut().insert("Origin", "https://evil.example".parse().unwrap());
        assert!(tokio_tungstenite::connect_async(req).await.is_err(), "a web page");
        let mut req = url.clone().into_client_request().unwrap();
        req.headers_mut().insert("Authorization", format!("Bearer {key}").parse().unwrap());
        assert!(tokio_tungstenite::connect_async(req).await.is_ok(), "the key as a Bearer header");
        server.abort();
    }

    #[test]
    fn an_event_message_carries_the_extra_fields() {
        let e = StreamEvent { id: "g1".into(), platform: "tiktok".into(), kind: "gift".into(), user: "Alex".into(), amount: Some("Rose".into()), count: Some(5), at: 7, ..Default::default() };
        let v = message(&e, &json!({ "handle": "alex", "coins": 1, "nothing": null }));
        assert_eq!(v, json!({ "type": "event", "id": "g1", "platform": "tiktok", "kind": "gift", "user": "Alex", "amount": "Rose", "count": 5, "at": 7, "handle": "alex", "coins": 1 }));
    }
}
