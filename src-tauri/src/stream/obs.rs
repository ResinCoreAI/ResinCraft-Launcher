//! The OBS browser source: `http://127.0.0.1:<port>/stream/<token>`, a page with a transparent background that shows
//! the same chat and alerts as the panel over the game. Off by default (Settings → Streaming → OBS browser source).
//!
//! A small server of its own on 127.0.0.1 only (the MCP server, mcp.rs, is the launcher's other local HTTP server, but
//! it is off unless AI assistants are, and answers POSTs with a bearer token only). Two routes, both GET, both behind the
//! random token: the page itself (HTML, CSS and JS in this file, nothing else to load) and its live feed as
//! Server-Sent Events (`…/events`): the panel's settings, the alert strings in the launcher's language (the main window
//! sends them, `stream:setStrings`), TikTok actions' goals, the recent events, then each new one.

use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::watch;

use super::StreamSettings;
use crate::core::fsutil::{read_json, write_json};
use crate::core::paths;

pub const DEFAULT_PORT: u16 = 47620;
const STRINGS_FILE: &str = "stream-strings.json";

/// The running server: its task, port and token.
static RUNNING: Mutex<Option<(tauri::async_runtime::JoinHandle<()>, u16, String)>> = Mutex::new(None);
/// The page's address while it's served, or why it isn't.
static STATE: Mutex<(Option<String>, Option<String>)> = Mutex::new((None, None));
/// What open pages need besides events: the panel's look and the strings.
static FEED: OnceLock<watch::Sender<Value>> = OnceLock::new();

fn feed() -> &'static watch::Sender<Value> {
    FEED.get_or_init(|| watch::channel(json!({ "panel": Value::Null, "strings": Value::Null, "goals": [] })).0)
}

pub fn new_token() -> String {
    format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())
}

/// (the page's address, the server's error)
pub fn state() -> (Option<String>, Option<String>) {
    STATE.lock().unwrap().clone()
}

/// The panel's settings changed: open pages follow.
pub fn settings_changed(s: &StreamSettings) {
    feed().send_modify(|v| v["panel"] = serde_json::to_value(&s.panel).unwrap_or(Value::Null));
}

/// TikTok actions' goals changed: open pages draw the ones that show.
pub fn goals_changed(goals: &[super::tiktok::GoalView]) {
    let v = serde_json::to_value(goals.iter().filter(|g| g.show).collect::<Vec<_>>()).unwrap_or(Value::Null);
    feed().send_if_modified(|f| {
        if f["goals"] == v {
            return false;
        }
        f["goals"] = v;
        true
    });
}

/// The alert strings in the launcher's language: `{lang, messages: {key: string | {one, other…}}}`.
pub async fn set_strings(strings: Value) {
    if feed().borrow()["strings"] == strings {
        return;
    }
    let _ = write_json(&paths::root().join(STRINGS_FILE), &strings).await;
    feed().send_modify(|v| v["strings"] = strings);
}

/// Starts, stops or restarts the server to match the settings.
pub fn sync(s: &StreamSettings) {
    settings_changed(s);
    let want = s.enabled && s.obs.enabled && !s.obs.token.is_empty();
    let port = if s.obs.port == 0 { DEFAULT_PORT } else { s.obs.port };
    let mut running = RUNNING.lock().unwrap();
    if want && running.as_ref().is_some_and(|(_, p, t)| *p == port && *t == s.obs.token) {
        return;
    }
    if let Some((h, _, _)) = running.take() {
        h.abort();
    }
    *STATE.lock().unwrap() = (None, None);
    if want {
        let token = s.obs.token.clone();
        *running = Some((tauri::async_runtime::spawn(serve(port, token.clone())), port, token));
    }
}

async fn serve(port: u16, token: String) {
    if feed().borrow()["strings"].is_null() {
        if let Some(saved) = read_json::<Value>(&paths::root().join(STRINGS_FILE)).await {
            feed().send_modify(|v| v["strings"] = saved);
        }
    }
    let listener = match TcpListener::bind(("127.0.0.1", port)).await {
        Ok(l) => l,
        Err(e) => {
            *STATE.lock().unwrap() = (None, Some(e.to_string()));
            crate::core::events::emit("streamStatus", super::status());
            return;
        }
    };
    *STATE.lock().unwrap() = (Some(format!("http://127.0.0.1:{port}/stream/{token}")), None);
    crate::core::events::emit("streamStatus", super::status());
    loop {
        let Ok((stream, peer)) = listener.accept().await else { continue };
        if !peer.ip().is_loopback() {
            continue;
        }
        let token = token.clone();
        tokio::spawn(async move {
            let _ = connection(stream, &token).await;
        });
    }
}

/// What a request path asks for.
#[derive(Debug, PartialEq)]
pub enum Route {
    Page,
    Events,
    NotFound,
}

/// Constant-time, so the token can't be guessed a character at a time.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

pub fn route(path: &str, token: &str) -> Route {
    let path = path.split('?').next().unwrap_or_default();
    let Some(rest) = path.strip_prefix("/stream/") else { return Route::NotFound };
    let (given, tail) = rest.split_once('/').unwrap_or((rest, ""));
    if token.is_empty() || !same(given, token) {
        return Route::NotFound;
    }
    match tail {
        "" => Route::Page,
        "events" => Route::Events,
        _ => Route::NotFound,
    }
}

async fn connection(stream: TcpStream, token: &str) -> anyhow::Result<()> {
    let (read, mut write) = stream.into_split();
    let mut reader = BufReader::new(read);
    let mut line = String::new();
    tokio::time::timeout(Duration::from_secs(10), reader.read_line(&mut line)).await??;
    let mut parts = line.split_whitespace();
    let (method, path) = (parts.next().unwrap_or_default().to_string(), parts.next().unwrap_or_default().to_string());
    // The headers (nothing in them matters here).
    loop {
        let mut h = String::new();
        if tokio::time::timeout(Duration::from_secs(10), reader.read_line(&mut h)).await?? == 0 || h.trim_end().is_empty() {
            break;
        }
    }
    let route = if method == "GET" { route(&path, token) } else { Route::NotFound };
    match route {
        Route::Page => {
            let head = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'\r\nConnection: close\r\n\r\n",
                PAGE.len()
            );
            write.write_all(head.as_bytes()).await?;
            write.write_all(PAGE.as_bytes()).await?;
        }
        Route::Events => events(&mut write).await?,
        Route::NotFound => {
            write.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\nContent-Length: 9\r\nConnection: close\r\n\r\nNot found").await?;
        }
    }
    Ok(())
}

fn sse(name: &str, data: &Value) -> String {
    format!("event: {name}\ndata: {data}\n\n")
}

/// The page's live feed, until OBS closes it.
async fn events(w: &mut tokio::net::tcp::OwnedWriteHalf) -> anyhow::Result<()> {
    w.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream; charset=utf-8\r\nCache-Control: no-store\r\nConnection: keep-alive\r\n\r\n").await?;
    let mut setup = feed().subscribe();
    let mut live = super::subscribe();
    let first = setup.borrow_and_update().clone();
    w.write_all(sse("setup", &first).as_bytes()).await?;
    // What was said before the page opened: no pop-ups for it.
    for mut e in super::recent() {
        e.backlog = true;
        w.write_all(sse("event", &serde_json::to_value(&e)?).as_bytes()).await?;
    }
    let mut ping = tokio::time::interval(Duration::from_secs(15));
    loop {
        tokio::select! {
            changed = setup.changed() => {
                if changed.is_err() {
                    return Ok(());
                }
                let v = setup.borrow_and_update().clone();
                w.write_all(sse("setup", &v).as_bytes()).await?;
            }
            got = live.recv() => match got {
                Ok(e) => w.write_all(sse("event", &serde_json::to_value(&e)?).as_bytes()).await?,
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {}
                Err(_) => return Ok(()),
            },
            _ = ping.tick() => w.write_all(b": ping\n\n").await?,
        }
    }
}

/// The page OBS shows. Everything from the platforms is put in with textContent, never as HTML.
const PAGE: &str = r##"<!doctype html>
<html><head><meta charset="utf-8"><title>ResinCraft stream</title><meta name="viewport" content="width=device-width">
<style>
:root{--bg:rgba(24,24,27,var(--o,.85));--line:rgba(255,255,255,.08);--text:#ececee;--muted:#a1a1aa;--accent:#8b8bf5;--fs:14px}
html,body{margin:0;background:transparent;color:var(--text);font:var(--fs)/1.4 "Segoe UI",system-ui,-apple-system,"Noto Sans",sans-serif;overflow:hidden;height:100%}
#wrap{position:fixed;inset:8px;display:flex;flex-direction:column;gap:8px}
#alerts{display:flex;flex-direction:column;gap:6px}
#chat{flex:1;display:flex;flex-direction:column;justify-content:flex-end;overflow:hidden;gap:2px}
.line{background:var(--bg);border-radius:6px;padding:4px 8px;word-wrap:break-word;animation:in .2s ease-out}
.who{font-weight:600;margin-right:6px}
.mark{display:inline-block;width:.55em;height:.55em;border-radius:2px;margin-right:6px;vertical-align:middle}
.twitch .mark{background:#a970ff}.youtube .mark{background:#ff4e45}.tiktok .mark{background:#25f4ee}
.badge{font-size:.75em;color:var(--muted);border:1px solid var(--line);border-radius:4px;padding:0 4px;margin-right:6px}
.alert{background:var(--bg);border:1px solid var(--line);border-left:3px solid var(--accent);border-radius:8px;padding:8px 12px;animation:in .25s ease-out}
.alert b{display:block}.alert .detail{color:var(--muted)}.alert .chip{float:right;color:var(--text);font-weight:600;margin-left:8px}
.twitch.alert{border-left-color:#a970ff}.youtube.alert{border-left-color:#ff4e45}.tiktok.alert{border-left-color:#25f4ee}
#goals{display:flex;flex-direction:column;gap:6px}
.goal{background:var(--bg);border-radius:8px;padding:6px 10px}.goal .top{display:flex;justify-content:space-between;gap:8px;font-weight:600}
.goal .bar{height:6px;border-radius:3px;background:rgba(255,255,255,.12);margin-top:4px;overflow:hidden}.goal .fill{height:100%;background:#25f4ee;transition:width .4s}
.gone{opacity:0;transition:opacity .4s}
@keyframes in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
</style></head>
<body><div id="wrap"><div id="goals"></div><div id="alerts"></div><div id="chat"></div></div>
<script>
'use strict'
let panel = { chat: true, alerts: true, fontSize: 14, opacity: 0.85 }
let strings = { lang: 'en', messages: {} }
let plural = new Intl.PluralRules('en'), num = new Intl.NumberFormat('en')
const chat = document.getElementById('chat'), alerts = document.getElementById('alerts'), goals = document.getElementById('goals')
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e }
const fallback = { 'stream.anonymous': 'Anonymous', 'stream.tier': 'Tier {tier}' }
function fmt(key, p) {
  let m = strings.messages[key] ?? fallback[key]
  if (m == null) return ''
  if (typeof m === 'object') { const c = p.count; m = (c === 0 && m.zero) || (c != null && m[plural.select(c)]) || m.other }
  return m.replace(/\{(\w+)\}/g, (x, n) => p[n] == null ? x : typeof p[n] === 'number' ? num.format(p[n]) : p[n])
}
function apply() {
  const r = document.documentElement.style
  r.setProperty('--fs', (panel.fontSize || 14) + 'px')
  r.setProperty('--o', String(panel.opacity ?? 0.85))
  chat.style.display = panel.chat === false ? 'none' : ''
  alerts.style.display = panel.alerts === false ? 'none' : ''
}
function line(e) {
  const d = el('div', 'line ' + e.platform)
  d.append(el('span', 'mark'))
  for (const b of e.badges || []) if (b === 'broadcaster' || b === 'moderator') d.append(el('span', 'badge', b === 'moderator' ? 'MOD' : '★'))
  const who = el('span', 'who', e.user)
  if (e.color && /^#[0-9a-fA-F]{6}$/.test(e.color)) who.style.color = e.color
  d.append(who, document.createTextNode(e.text || ''))
  chat.append(d)
  while (chat.children.length > 60) chat.firstChild.remove()
}
function drawGoals(list) {
  goals.replaceChildren(...(list || []).map((g) => {
    const d = el('div', 'goal'), top = el('div', 'top'), bar = el('div', 'bar'), fill = el('div', 'fill')
    top.append(el('span', null, g.name), el('span', null, num.format(g.value) + ' / ' + num.format(g.target)))
    fill.style.width = Math.min(100, (g.value / Math.max(1, g.target)) * 100) + '%'
    bar.append(fill)
    d.append(top, bar)
    return d
  }))
}
function alertOf(e) {
  const key = 'stream.alert.' + (e.kind === 'giftsub' && e.platform === 'youtube' ? 'giftmember' : e.kind === 'gift' && e.platform === 'tiktok' ? 'giftTiktok' : e.kind)
  const user = e.user || fmt('stream.anonymous', {})
  const count = e.count ?? e.months
  const a = el('div', 'alert ' + e.platform)
  const chip = e.amount && (e.kind === 'superchat' || e.kind === 'supersticker') ? e.amount : e.tier ? (/^[123]$/.test(e.tier) ? fmt('stream.tier', { tier: e.tier }) : e.tier === 'prime' ? 'Prime' : e.tier) : null
  if (chip) a.append(el('span', 'chip', chip))
  // A TikTok action's own alert says its words; a goal says its name.
  const title = e.kind === 'custom' ? e.text : fmt(key, { user, count, amount: e.amount, gift: e.amount, name: e.text })
  a.append(el('b', null, title || ''))
  if (e.text && e.kind !== 'custom' && e.kind !== 'goal') a.append(el('div', 'detail', e.text))
  alerts.append(a)
  while (alerts.children.length > 3) alerts.firstChild.remove()
  setTimeout(() => { a.classList.add('gone'); setTimeout(() => a.remove(), 450) }, 8000)
}
function event(e) {
  if (e.kind === 'chat') line(e)
  else if (!e.backlog) alertOf(e)
}
function connect() {
  const src = new EventSource(location.pathname.replace(/\/$/, '') + '/events')
  src.addEventListener('setup', (m) => {
    const v = JSON.parse(m.data)
    if (v.panel) panel = v.panel
    if (v.strings && v.strings.messages) { strings = v.strings; try { plural = new Intl.PluralRules(strings.lang); num = new Intl.NumberFormat(strings.lang) } catch {} }
    drawGoals(v.goals)
    apply()
  })
  src.addEventListener('event', (m) => event(JSON.parse(m.data)))
}
apply()
connect()
</script></body></html>"##;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_token_opens_the_page() {
        let t = "abc123";
        assert_eq!(route("/stream/abc123", t), Route::Page);
        assert_eq!(route("/stream/abc123/", t), Route::Page);
        assert_eq!(route("/stream/abc123?x=1", t), Route::Page);
        assert_eq!(route("/stream/abc123/events", t), Route::Events);
        assert_eq!(route("/stream/abc124", t), Route::NotFound);
        assert_eq!(route("/stream/abc12", t), Route::NotFound);
        assert_eq!(route("/stream/", t), Route::NotFound);
        assert_eq!(route("/stream/abc123/other", t), Route::NotFound);
        assert_eq!(route("/mcp", t), Route::NotFound);
        assert_eq!(route("/stream/", ""), Route::NotFound, "no token, no page");
    }

    #[test]
    fn tokens_are_long_and_new_each_time() {
        let (a, b) = (new_token(), new_token());
        assert_eq!(a.len(), 64);
        assert_ne!(a, b);
    }

    #[test]
    fn events_are_server_sent_events() {
        assert_eq!(sse("event", &json!({ "a": 1 })), "event: event\ndata: {\"a\":1}\n\n");
    }
}
