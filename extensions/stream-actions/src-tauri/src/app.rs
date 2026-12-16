//! The app: its settings, the connection to ResinCraft's event feed, and the queue that sends commands.
//!
//! ResinCraft (Settings → Streaming → Extensions) serves `ws://127.0.0.1:47621/events?key=…`. Events come in; matching
//! rules (rules.rs) put their commands in the queue; the queue sends them back over the same connection as
//! `{type: "command", id, command, target, player}`, at most `per_minute` a minute, and logs ResinCraft's `result`.

use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use futures::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::{mpsc, oneshot, Notify};
use tokio_tungstenite::tungstenite::Message;

use crate::rules::{self, Event, Rule};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// The address copied from ResinCraft, key included.
    pub address: String,
    /// "game" | "server:<id>"
    pub target: String,
    /// The Minecraft name commands run as (@s, ~). Empty: the player of the game ResinCraft runs.
    pub player: String,
    pub paused: bool,
    pub per_minute: u32,
    pub queue: usize,
    pub allow: Vec<String>,
    pub rules: Vec<Rule>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            address: String::new(),
            target: "game".into(),
            player: String::new(),
            paused: false,
            per_minute: 30,
            queue: 50,
            allow: rules::DEFAULT_ALLOW.iter().map(|s| s.to_string()).collect(),
            rules: Vec::new(),
        }
    }
}

impl Settings {
    fn normalized(mut self) -> Self {
        self.per_minute = self.per_minute.clamp(1, 120);
        self.queue = self.queue.clamp(1, 500);
        self.address = self.address.trim().to_string();
        self.player = self.player.trim().chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_').take(16).collect();
        for r in &mut self.rules {
            if r.id.is_empty() {
                r.id = new_id();
            }
            r.commands = r.commands.iter().map(|c| c.trim().to_string()).filter(|c| !c.is_empty()).take(rules::MAX_COMMANDS).collect();
            r.min = if r.min.is_finite() { r.min.max(0.0) } else { 0.0 };
        }
        self
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogLine {
    pub at: u64,
    /// "ran" | "failed" | "blocked" | "dropped" | "event" | "info"
    pub kind: String,
    pub rule: String,
    pub detail: String,
}

/// Everything the window shows.
#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub settings: Settings,
    pub connected: bool,
    /// Why it isn't connected: "no-address" | "refused" | "wrong-key" | the error.
    pub error: Option<String>,
    pub launcher: Option<String>,
    /// ResinCraft lets extensions send commands (its "Let extensions run commands" switch).
    pub commands: bool,
    pub platforms: Value,
    pub targets: Value,
    pub queued: usize,
    pub log: VecDeque<LogLine>,
}

struct Job {
    rule: String,
    command: String,
}

static VIEW: OnceLock<Mutex<View>> = OnceLock::new();
static APP: OnceLock<AppHandle> = OnceLock::new();
static QUEUE: Mutex<VecDeque<Job>> = Mutex::new(VecDeque::new());
static QUEUED: Notify = Notify::const_new();
static RECONNECT: Notify = Notify::const_new();
/// The open connection's sender, while there is one.
static SEND: Mutex<Option<mpsc::UnboundedSender<String>>> = Mutex::new(None);
static PENDING: OnceLock<Mutex<HashMap<String, oneshot::Sender<Result<(), String>>>>> = OnceLock::new();
static LAST_RUN: OnceLock<Mutex<HashMap<String, Instant>>> = OnceLock::new();
static NEXT_ID: AtomicU64 = AtomicU64::new(1);

fn view() -> &'static Mutex<View> {
    VIEW.get_or_init(|| Mutex::new(View::default()))
}

fn pending() -> &'static Mutex<HashMap<String, oneshot::Sender<Result<(), String>>>> {
    PENDING.get_or_init(|| Mutex::new(HashMap::new()))
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

pub fn new_id() -> String {
    format!("{:x}{:x}", now_ms(), NEXT_ID.fetch_add(1, Ordering::Relaxed))
}

pub fn settings() -> Settings {
    view().lock().unwrap().settings.clone()
}

/// Changes what the window shows, and tells it.
fn update(f: impl FnOnce(&mut View)) {
    let snapshot = {
        let mut v = view().lock().unwrap();
        f(&mut v);
        v.queued = QUEUE.lock().unwrap().len();
        v.clone()
    };
    if let Some(app) = APP.get() {
        let _ = app.emit("state", snapshot);
    }
}

pub fn snapshot() -> View {
    let mut v = view().lock().unwrap().clone();
    v.queued = QUEUE.lock().unwrap().len();
    v
}

fn log(kind: &str, rule: &str, detail: impl Into<String>) {
    let line = LogLine { at: now_ms(), kind: kind.into(), rule: rule.into(), detail: detail.into() };
    update(|v| {
        v.log.push_front(line);
        v.log.truncate(200);
    });
}

// ---------- Settings on disk ----------

fn settings_path() -> Option<PathBuf> {
    APP.get()?.path().app_config_dir().ok().map(|d| d.join("settings.json"))
}

fn load() -> Settings {
    settings_path()
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|b| serde_json::from_slice::<Settings>(&b).ok())
        .unwrap_or_default()
        .normalized()
}

/// Saves new settings; reconnects when the address changed.
pub fn save(s: Settings) -> Result<View, String> {
    let s = s.normalized();
    if let Some(p) = settings_path() {
        if let Some(dir) = p.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let tmp = p.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_vec_pretty(&s).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &p).map_err(|e| e.to_string())?;
    }
    let old = settings();
    if s.paused && !old.paused {
        QUEUE.lock().unwrap().clear();
    }
    let reconnect = old.address != s.address;
    update(|v| v.settings = s);
    if reconnect {
        RECONNECT.notify_one();
    }
    Ok(snapshot())
}

// ---------- Rules to commands ----------

/// An event from the feed (or a Try): each matching rule's commands go in the queue.
pub fn on_event(e: &Event, only: Option<&str>) {
    let s = settings();
    if s.paused {
        return;
    }
    for r in s.rules.iter().filter(|r| only.is_none_or(|id| r.id == id)) {
        let tried = only.is_some();
        if !(rules::matches(r, e) || (tried && rules::matches(&Rule { on: true, ..r.clone() }, e))) {
            continue;
        }
        if !tried && r.cooldown > 0 {
            let mut last = LAST_RUN.get_or_init(|| Mutex::new(HashMap::new())).lock().unwrap();
            if last.get(&r.id).is_some_and(|t| t.elapsed() < Duration::from_secs(r.cooldown)) {
                continue;
            }
            last.insert(r.id.clone(), Instant::now());
        }
        let by = if e.user.is_empty() { "?".to_string() } else { e.user.clone() };
        log("event", &r.name, format!("{} {} by {by}{}", e.platform, e.kind, if e.test { " (test)" } else { "" }));
        for _ in 0..rules::times(r, e) {
            for c in &r.commands {
                let filled = rules::fill(c, e);
                match rules::check(&filled, &s.allow) {
                    Ok(command) => {
                        let mut q = QUEUE.lock().unwrap();
                        if q.len() >= s.queue {
                            drop(q);
                            log("dropped", &r.name, "The queue is full");
                            break;
                        }
                        q.push_back(Job { rule: r.name.clone(), command });
                    }
                    Err(why) => log("blocked", &r.name, format!("{why:?}: {filled}")),
                }
            }
        }
    }
    update(|_| {});
    QUEUED.notify_one();
}

/// Sends queued commands, `per_minute` at most.
async fn worker() {
    let mut sent: VecDeque<Instant> = VecDeque::new();
    loop {
        let job = QUEUE.lock().unwrap().pop_front();
        let Some(job) = job else {
            QUEUED.notified().await;
            continue;
        };
        update(|_| {});
        let s = settings();
        if s.paused {
            continue;
        }
        while sent.front().is_some_and(|t| t.elapsed() >= Duration::from_secs(60)) {
            sent.pop_front();
        }
        if sent.len() >= s.per_minute as usize {
            let wait = Duration::from_secs(60).saturating_sub(sent.front().map(|t| t.elapsed()).unwrap_or_default());
            tokio::time::sleep(wait).await;
            sent.pop_front();
            if settings().paused {
                continue;
            }
        }
        sent.push_back(Instant::now());
        match send_command(&job.command, &s).await {
            Ok(()) => log("ran", &job.rule, job.command),
            Err(why) => log("failed", &job.rule, format!("{}: {}", explain(&why), job.command)),
        }
    }
}

fn explain(why: &str) -> &str {
    match why {
        "commands-off" => "ResinCraft has \"Let extensions run commands\" off",
        "no-game" => "No game is running from ResinCraft",
        "no-world" => "The game isn't in a world of its own (singleplayer or opened to LAN)",
        "server-off" => "That server isn't running",
        "no-target" => "Choose where commands go",
        "never-allowed" => "ResinCraft never runs that command",
        "rate-limit" => "ResinCraft's limit of 120 a minute",
        "not-connected" => "Not connected to ResinCraft",
        "timeout" => "ResinCraft didn't answer",
        other => other,
    }
}

async fn send_command(command: &str, s: &Settings) -> Result<(), String> {
    let player = if !s.player.is_empty() {
        s.player.clone()
    } else if s.target == "game" {
        let v = view().lock().unwrap();
        v.targets.as_array().and_then(|t| t.iter().find(|t| t["id"] == "game")).and_then(|t| t["player"].as_str()).unwrap_or_default().to_string()
    } else {
        String::new()
    };
    let id = new_id();
    let (tx, rx) = oneshot::channel();
    pending().lock().unwrap().insert(id.clone(), tx);
    let msg = json!({ "type": "command", "id": id, "command": command, "target": s.target, "player": player }).to_string();
    let sent = SEND.lock().unwrap().as_ref().map(|t| t.send(msg).is_ok()).unwrap_or(false);
    if !sent {
        pending().lock().unwrap().remove(&id);
        return Err("not-connected".into());
    }
    match tokio::time::timeout(Duration::from_secs(15), rx).await {
        Ok(Ok(r)) => r,
        _ => {
            pending().lock().unwrap().remove(&id);
            Err("timeout".into())
        }
    }
}

// ---------- The connection ----------

/// One message from ResinCraft.
fn incoming(text: &str) {
    let Ok(msg) = serde_json::from_str::<Value>(text) else { return };
    match msg["type"].as_str() {
        Some("hello") => update(|v| v.launcher = msg["version"].as_str().map(str::to_string)),
        Some("status") => update(|v| {
            v.commands = msg["commands"].as_bool().unwrap_or(false);
            v.platforms = json!({ "twitch": msg["twitch"], "youtube": msg["youtube"], "tiktok": msg["tiktok"] });
        }),
        Some("targets") => update(|v| {
            v.commands = msg["commands"].as_bool().unwrap_or(false);
            v.targets = msg["targets"].clone();
        }),
        Some("result") => {
            let id = msg["id"].as_str().unwrap_or_default();
            if let Some(tx) = pending().lock().unwrap().remove(id) {
                let r = if msg["ok"].as_bool() == Some(true) { Ok(()) } else { Err(msg["error"].as_str().unwrap_or("failed").to_string()) };
                let _ = tx.send(r);
            }
        }
        Some("event") => {
            // Chat from before connecting isn't acted on.
            if msg["backlog"].as_bool() != Some(true) {
                on_event(&Event::from_feed(&msg), None);
            }
        }
        _ => {}
    }
}

/// Why connecting failed, for the window.
fn connect_error(e: &tokio_tungstenite::tungstenite::Error) -> String {
    use tokio_tungstenite::tungstenite::Error;
    match e {
        Error::Http(r) if r.status().as_u16() == 401 => "wrong-key".into(),
        Error::Io(_) => "refused".into(),
        other => other.to_string(),
    }
}

/// Stays connected to the address in the settings.
async fn connection() {
    loop {
        let address = settings().address;
        if address.is_empty() {
            update(|v| {
                v.connected = false;
                v.error = Some("no-address".into());
            });
            RECONNECT.notified().await;
            continue;
        }
        let ws = match tokio_tungstenite::connect_async(address.as_str()).await {
            Ok((ws, _)) => ws,
            Err(e) => {
                update(|v| {
                    v.connected = false;
                    v.error = Some(connect_error(&e));
                });
                tokio::select! {
                    _ = tokio::time::sleep(Duration::from_secs(3)) => {}
                    _ = RECONNECT.notified() => {}
                }
                continue;
            }
        };
        let (mut tx, mut rx) = ws.split();
        let (out, mut outgoing) = mpsc::unbounded_channel::<String>();
        *SEND.lock().unwrap() = Some(out);
        update(|v| {
            v.connected = true;
            v.error = None;
        });
        log("info", "", "Connected to ResinCraft");
        let mut refresh = tokio::time::interval(Duration::from_secs(10));
        loop {
            tokio::select! {
                m = rx.next() => match m {
                    Some(Ok(Message::Text(t))) => incoming(&t),
                    Some(Ok(Message::Ping(p))) => { let _ = tx.send(Message::Pong(p)).await; }
                    Some(Ok(_)) => {}
                    _ => break,
                },
                Some(m) = outgoing.recv() => {
                    if tx.send(Message::Text(m.into())).await.is_err() {
                        break;
                    }
                }
                // A game or server may have started: ask where commands can go.
                _ = refresh.tick() => {
                    if tx.send(Message::Text(json!({ "type": "targets" }).to_string().into())).await.is_err() {
                        break;
                    }
                }
                _ = RECONNECT.notified() => break,
            }
        }
        *SEND.lock().unwrap() = None;
        for (_, tx) in pending().lock().unwrap().drain() {
            let _ = tx.send(Err("not-connected".into()));
        }
        update(|v| {
            v.connected = false;
            v.error = Some("refused".into());
            v.platforms = Value::Null;
        });
        log("info", "", "Disconnected from ResinCraft");
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

pub fn start(app: AppHandle) {
    let _ = APP.set(app);
    let s = load();
    update(|v| v.settings = s);
    tauri::async_runtime::spawn(connection());
    tauri::async_runtime::spawn(worker());
}

// ---------- Window commands ----------

#[tauri::command]
pub fn state() -> View {
    snapshot()
}

#[tauri::command]
pub fn save_settings(settings: Settings) -> Result<View, String> {
    save(settings)
}

#[tauri::command]
pub fn presets() -> Vec<Rule> {
    rules::presets()
}

/// Runs one rule now with a pretend event (even if it's off).
#[tauri::command]
pub fn try_rule(id: String) -> Result<(), String> {
    let s = settings();
    let r = s.rules.iter().find(|r| r.id == id).ok_or("No such rule")?;
    if s.paused {
        return Err("Actions are paused".into());
    }
    on_event(&rules::sample(r), Some(&id));
    Ok(())
}

#[tauri::command]
pub fn clear_queue() -> View {
    QUEUE.lock().unwrap().clear();
    update(|_| {});
    snapshot()
}

#[tauri::command]
pub fn clear_log() -> View {
    update(|v| v.log.clear());
    snapshot()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The whole path against a stand-in for ResinCraft: connect, hear the targets, get a TikTok gift of 3 roses,
    /// send 3 commands as the game's player, log what ResinCraft answered.
    #[tokio::test]
    async fn a_gift_runs_its_rule_through_the_feed() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let feed = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let ws = tokio_tungstenite::accept_async(stream).await.unwrap();
            let (mut tx, mut rx) = ws.split();
            for m in [
                json!({ "type": "hello", "app": "ResinCraft", "version": "test", "feed": 1 }),
                json!({ "type": "status", "commands": true, "twitch": { "connected": false }, "youtube": { "connected": false }, "tiktok": { "connected": true, "state": "live" } }),
                json!({ "type": "targets", "commands": true, "targets": [{ "id": "game", "name": "", "running": true, "player": "Steve" }] }),
            ] {
                tx.send(Message::Text(m.to_string().into())).await.unwrap();
            }
            tokio::time::sleep(Duration::from_millis(300)).await;
            let gift = json!({ "type": "event", "id": "g1", "platform": "tiktok", "kind": "gift", "user": "Alex", "amount": "Rose", "count": 3, "coins": 1, "at": 1 });
            tx.send(Message::Text(gift.to_string().into())).await.unwrap();
            // Chat from before connecting is not acted on.
            let old = json!({ "type": "event", "id": "c0", "platform": "twitch", "kind": "chat", "user": "Bob", "text": "!day", "backlog": true, "at": 0 });
            tx.send(Message::Text(old.to_string().into())).await.unwrap();
            let mut commands = Vec::new();
            while commands.len() < 3 {
                let Some(Ok(Message::Text(t))) = rx.next().await else { panic!("the app closed") };
                let m: Value = serde_json::from_str(&t).unwrap();
                if m["type"] == "command" {
                    commands.push(m.clone());
                    let answer = json!({ "type": "result", "id": m["id"], "ok": commands.len() != 3, "error": "no-world" });
                    tx.send(Message::Text(answer.to_string().into())).await.unwrap();
                }
            }
            commands
        });

        let rules = vec![
            Rule { id: "r1".into(), name: "Roses".into(), platform: "tiktok".into(), kind: "gift".into(), repeat: true, commands: vec!["summon zombie ~ ~1 ~".into()], ..Rule::default() },
            Rule { id: "r2".into(), name: "Day".into(), kind: "chat".into(), word: "!day".into(), commands: vec!["time set day".into()], ..Rule::default() },
        ];
        update(|v| v.settings = Settings { address: format!("ws://127.0.0.1:{port}/events?key=k"), rules, ..Settings::default() });
        tokio::spawn(connection());
        tokio::spawn(worker());

        let commands = tokio::time::timeout(Duration::from_secs(10), feed).await.expect("3 commands in time").unwrap();
        for c in &commands {
            assert_eq!((c["command"].as_str(), c["target"].as_str(), c["player"].as_str()), (Some("summon zombie ~ ~1 ~"), Some("game"), Some("Steve")));
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
        let v = snapshot();
        assert!(v.commands && v.launcher.as_deref() == Some("test"));
        let count = |k: &str| v.log.iter().filter(|l| l.kind == k).count();
        assert_eq!((count("ran"), count("failed")), (2, 1), "{:?}", v.log);
        assert!(v.log.iter().any(|l| l.kind == "failed" && l.detail.contains("world of its own")), "ResinCraft's reason, in words");
        assert!(!v.log.iter().any(|l| l.rule == "Day"), "backlog chat runs nothing");
    }
}
