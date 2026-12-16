//! TikTok LIVE (beta) and TikTok actions (Settings → Streaming). The streamer connects their TikTok LIVE by @username
//! (page.rs: TikTok's own page, off-screen). Its chat, gifts, follows and shares show on the panel over the game and
//! the OBS page like Twitch's and YouTube's, and its events set off the streamer's rules (rules.rs): Minecraft commands
//! in their game or their hosted server, alerts on screen, goals.
//!
//! Where the commands go (`target`):
//! - "game": the game this launcher runs, through the live-mods agent's command request (game/livemods.rs). The
//!   agent comes along for this even with live mods off, on the versions it supports (Fabric 1.20+, Forge 1.19+,
//!   NeoForge 1.21+, 26.x); the world must be the game's own (singleplayer or one opened to LAN).
//! - "server:<id>": a server the launcher hosts, on its console.
//!
//! Every command passes the allow-list (rules::check) and runs as the streamer's player (`execute as … at @s run`).
//! Runs queue up: at most `per_minute` start in a minute, the queue holds `queue`, and the rest is dropped and logged.
//! Pause (a switch, and a hotkey while the game is in front) stops everything and empties the queue.
//!
//! Settings live in `stream-tiktok.json`. Goal values and the log last while the launcher runs.

pub mod events;
pub mod page;
pub mod rules;

use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::core::events::emit;
use crate::core::fsutil::{now_ms, read_json, write_json};
use crate::core::paths;
use crate::core::router::{done, json, Args};
use events::TtEvent;
use rules::{as_player, normalize_rule, Engine, Goal, RateWindow, Rule, Run, Skip, Step, DEFAULT_ALLOW, MAX_GOALS, MAX_RULES, NEVER};

const FILE: &str = "stream-tiktok.json";
pub const DEFAULT_PAUSE_KEY: &str = "Ctrl+Shift+K";
const LOG_SIZE: usize = 150;

// ---------- Settings ----------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct TikTokSettings {
    /// The streamer's TikTok @username (lowercase, no @); "" when not connected.
    pub username: String,
    /// TikTok actions on: events set off the rules.
    pub actions: bool,
    /// Nothing runs while paused (the queue empties).
    pub paused: bool,
    /// "off" | "game" | "server:<id>"
    pub target: String,
    /// The Minecraft name commands run as; "" for the account the game was started with.
    pub player: String,
    pub per_minute: u32,
    pub queue: u32,
    /// Commands rules may run (first words); the never list is left out whatever this says.
    pub allow: Vec<String>,
    /// Pauses and resumes the actions while the game is in front; "" for no hotkey.
    pub pause_key: String,
    pub rules: Vec<Rule>,
    pub goals: Vec<Goal>,
}

impl Default for TikTokSettings {
    fn default() -> Self {
        TikTokSettings {
            username: String::new(),
            actions: false,
            paused: false,
            target: "off".into(),
            player: String::new(),
            per_minute: 30,
            queue: 50,
            allow: DEFAULT_ALLOW.iter().map(|s| s.to_string()).collect(),
            pause_key: DEFAULT_PAUSE_KEY.into(),
            rules: Vec::new(),
            goals: Vec::new(),
        }
    }
}

fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()[..12].to_string()
}

impl TikTokSettings {
    /// Keeps every value in range (the file can be edited by hand, and the UI sends whole lists).
    pub fn normalized(mut self) -> Self {
        self.username = page::username(&self.username).unwrap_or_default();
        if !(self.target == "off" || self.target == "game" || self.target.strip_prefix("server:").is_some_and(|id| !id.is_empty())) {
            self.target = "off".into();
        }
        let p = self.player.trim();
        self.player = if p.len() <= 16 && p.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') { p.to_string() } else { String::new() };
        self.per_minute = self.per_minute.clamp(1, 300);
        self.queue = self.queue.clamp(1, 200);
        let mut allow: Vec<String> = Vec::new();
        for a in &self.allow {
            let a = a.trim().trim_start_matches('/').to_ascii_lowercase();
            let a = a.strip_prefix("minecraft:").unwrap_or(&a).to_string();
            let ok = !a.is_empty() && a.len() <= 40 && a.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
            if ok && !NEVER.contains(&a.as_str()) && !allow.contains(&a) && allow.len() < 100 {
                allow.push(a);
            }
        }
        self.allow = allow;
        self.pause_key = self.pause_key.trim().to_string();
        self.rules.truncate(MAX_RULES);
        self.rules = std::mem::take(&mut self.rules)
            .into_iter()
            .map(|mut r| {
                if r.id.is_empty() {
                    r.id = new_id();
                }
                normalize_rule(r)
            })
            .collect();
        self.goals.truncate(MAX_GOALS);
        for g in &mut self.goals {
            if g.id.is_empty() {
                g.id = new_id();
            }
            g.name = g.name.chars().filter(|c| !c.is_control()).take(60).collect();
            g.target = g.target.clamp(1, 1_000_000_000);
        }
        self
    }
}

static SETTINGS: Mutex<Option<TikTokSettings>> = Mutex::new(None);

fn path() -> std::path::PathBuf {
    paths::root().join(FILE)
}

pub fn settings_now() -> TikTokSettings {
    SETTINGS.lock().unwrap().clone().unwrap_or_default()
}

pub async fn settings() -> TikTokSettings {
    if let Some(s) = SETTINGS.lock().unwrap().clone() {
        return s;
    }
    let s = read_json::<TikTokSettings>(&path()).await.unwrap_or_default().normalized();
    *SETTINGS.lock().unwrap() = Some(s.clone());
    s
}

async fn save(s: &TikTokSettings) -> Result<()> {
    write_json(&path(), s).await?;
    *SETTINGS.lock().unwrap() = Some(s.clone());
    emit("tiktokSettings", s.clone());
    Ok(())
}

async fn set_settings(patch: Value) -> Result<TikTokSettings> {
    let old = settings().await;
    let mut v = serde_json::to_value(&old)?;
    super::merge(&mut v, &patch);
    let s: TikTokSettings = serde_json::from_value::<TikTokSettings>(v)?.normalized();
    save(&s).await?;
    if s.paused && !old.paused {
        clear_queue();
    }
    if s.rules != old.rules {
        engine().reset_counters();
    }
    goals_changed();
    if s.username != old.username {
        sync(super::settings().await.enabled).await;
    }
    Ok(s)
}

/// Forgets the username: the page closes.
pub async fn disconnect() -> Result<()> {
    set_settings(serde_json::json!({ "username": "" })).await?;
    Ok(())
}

/// Whether a game started now should get the live-mods agent for TikTok actions (game/livemods.rs).
pub fn wants_game_agent() -> bool {
    let s = settings_now();
    (s.actions && s.target == "game") || super::extensions::commands_on()
}

// ---------- The connection ----------

/// The user the page is open for.
static OPEN_FOR: Mutex<Option<String>> = Mutex::new(None);

/// Opens or closes TikTok's page to match: streaming on and a username set.
pub async fn sync(streaming: bool) {
    let s = settings().await;
    let want = (streaming && !s.username.is_empty()).then(|| s.username.clone());
    let now = OPEN_FOR.lock().unwrap().clone();
    super::set_status("tiktok", |p| {
        p.connected = !s.username.is_empty();
        p.user = (!s.username.is_empty()).then(|| format!("@{}", s.username));
    });
    if want == now {
        return;
    }
    *OPEN_FOR.lock().unwrap() = want.clone();
    match want {
        Some(user) => {
            super::set_state("tiktok", "connecting", None);
            if let Err(e) = page::open(&user, on_page) {
                *OPEN_FOR.lock().unwrap() = None;
                super::set_state("tiktok", "error", Some(e.to_string()));
            }
        }
        None => {
            page::close();
            super::set_state("tiktok", "off", None);
        }
    }
}

/// The page was closed (by the streamer, or with the launcher): the next sync opens it again.
pub fn page_closed() {
    if OPEN_FOR.lock().unwrap().take().is_some() {
        super::set_state("tiktok", "off", Some("stream.err.tiktokClosed".into()));
    }
}

/// A message from the page.
fn on_page(status: Option<String>, events: Vec<TtEvent>) {
    if let Some(st) = status {
        let state = match st.as_str() {
            "live" => "live",
            "check" => "check",
            _ => "waiting",
        };
        super::set_state("tiktok", state, None);
    }
    for e in events {
        incoming(e);
    }
}

// ---------- Events, rules and the queue ----------

static ENGINE: Mutex<Option<Engine>> = Mutex::new(None);

struct EngineGuard(std::sync::MutexGuard<'static, Option<Engine>>);
impl std::ops::Deref for EngineGuard {
    type Target = Engine;
    fn deref(&self) -> &Engine {
        self.0.as_ref().unwrap()
    }
}
impl std::ops::DerefMut for EngineGuard {
    fn deref_mut(&mut self) -> &mut Engine {
        self.0.as_mut().unwrap()
    }
}

fn engine() -> EngineGuard {
    let mut g = ENGINE.lock().unwrap();
    g.get_or_insert_with(Engine::default);
    EngineGuard(g)
}

/// One TikTok event (from the page or a mock): it shows on the panel, counts for goals, and sets off rules.
pub fn incoming(e: TtEvent) {
    let extra = e.extension_extra();
    match e.to_stream() {
        Some(se) => super::publish_with(se, &extra),
        None => {
            if let Some(se) = e.to_extension_only() {
                super::extensions::send(&se, &extra);
            }
        }
    }
    // Chat only: goals and actions are for extensions now.
    if super::CHAT_ONLY {
        return;
    }
    let s = settings_now();
    let out = engine().on_event(&s.rules, &s.goals, &s.allow, &e, now_ms());
    take_outcome(&s, out);
}

fn take_outcome(s: &TikTokSettings, out: rules::Outcome) {
    if out.counted || !out.reached.is_empty() {
        goals_changed();
    }
    for id in &out.reached {
        if let Some(g) = s.goals.iter().find(|g| &g.id == id) {
            alert(&g.name, "goal");
        }
    }
    let name = |id: &str| s.rules.iter().find(|r| r.id == id).map(|r| r.name.clone()).unwrap_or_default();
    for (rule, why) in out.skipped {
        log(Log { kind: if why == Skip::Cooldown { "cooldown" } else { "userCooldown" }, rule: name(&rule), ..Default::default() });
    }
    if !s.actions || out.runs.is_empty() {
        return;
    }
    for run in out.runs {
        enqueue(run);
    }
}

/// Runs waiting their turn.
static QUEUE: Mutex<VecDeque<Run>> = Mutex::new(VecDeque::new());
static WAKE: OnceLock<tokio::sync::Notify> = OnceLock::new();
static RATE: Mutex<Option<RateWindow>> = Mutex::new(None);

fn wake() -> &'static tokio::sync::Notify {
    WAKE.get_or_init(tokio::sync::Notify::new)
}

fn enqueue(run: Run) {
    let s = settings_now();
    if s.paused {
        log(Log { kind: "paused", rule: run.name, by: run.by, ..Default::default() });
        return;
    }
    for (cmd, why) in &run.blocked {
        log(Log { kind: "blocked", rule: run.name.clone(), by: run.by.clone(), detail: format!("{why:?}: {cmd}"), ..Default::default() });
    }
    {
        let mut q = QUEUE.lock().unwrap();
        if q.len() >= s.queue as usize {
            drop(q);
            log(Log { kind: "dropped", rule: run.name, by: run.by, ..Default::default() });
            return;
        }
        q.push_back(run);
    }
    emit_queue();
    wake().notify_one();
}

fn clear_queue() {
    let n = {
        let mut q = QUEUE.lock().unwrap();
        let n = q.len();
        q.clear();
        n
    };
    if n > 0 {
        log(Log { kind: "cleared", detail: n.to_string(), ..Default::default() });
    }
    emit_queue();
}

fn emit_queue() {
    emit("tiktokQueue", QUEUE.lock().unwrap().len());
}

/// The queue's worker: one run at a time, `per_minute` at most.
async fn worker() {
    loop {
        let next = QUEUE.lock().unwrap().front().is_some();
        if !next {
            wake().notified().await;
            continue;
        }
        let s = settings_now();
        let wait = RATE.lock().unwrap().get_or_insert_with(RateWindow::default).wait(now_ms(), s.per_minute);
        if wait > 0 {
            tokio::time::sleep(Duration::from_millis(wait.min(60_000))).await;
            continue;
        }
        let Some(run) = QUEUE.lock().unwrap().pop_front() else { continue };
        emit_queue();
        if settings_now().paused {
            continue;
        }
        RATE.lock().unwrap().get_or_insert_with(RateWindow::default).take(now_ms(), s.per_minute);
        perform(run).await;
    }
}

/// The Minecraft name commands run as: the setting, else the account the running game was started with.
fn player(s: &TikTokSettings) -> String {
    if !s.player.is_empty() {
        return s.player.clone();
    }
    crate::game::launch::runs().into_iter().find(|r| r.state == "running").map(|r| r.username).unwrap_or_default()
}

async fn send_command(s: &TikTokSettings, cmd: &str) -> Result<(), String> {
    let cmd = as_player(cmd, &player(s));
    if s.target == "game" {
        return crate::game::livemods::stream_command(&cmd).await;
    }
    if let Some(id) = s.target.strip_prefix("server:") {
        if !crate::server::runtime::is_running(id) {
            return Err("server-off".into());
        }
        return crate::server::runtime::command(id, &cmd).map_err(|e| e.to_string());
    }
    Err("no-target".into())
}

async fn perform(run: Run) {
    let mut sent: Vec<String> = Vec::new();
    let mut failed: Option<String> = None;
    for step in &run.steps {
        if settings_now().paused {
            log(Log { kind: "paused", rule: run.name.clone(), by: run.by.clone(), ..Default::default() });
            return;
        }
        // The allow-list and the target as they are now (the streamer may have changed them while it waited).
        let s = settings_now();
        match step {
            Step::Command { command } => {
                if failed.is_some() {
                    continue;
                }
                let checked = match rules::check(command, &s.allow) {
                    Ok(c) => c,
                    Err(why) => {
                        log(Log { kind: "blocked", rule: run.name.clone(), by: run.by.clone(), detail: format!("{why:?}: {command}"), ..Default::default() });
                        continue;
                    }
                };
                match send_command(&s, &checked).await {
                    Ok(()) => sent.push(checked),
                    Err(why) => failed = Some(why),
                }
            }
            Step::Alert { text } => alert(text, "custom"),
            Step::Goal { goal, add } => {
                let out = engine().add_goal(&s.rules, &s.goals, &s.allow, goal, *add, &run.ctx, &run.by, now_ms());
                take_outcome(&s, out);
            }
            Step::Wait { ms } => tokio::time::sleep(Duration::from_millis((*ms).min(60_000))).await,
        }
    }
    let count = sent.len();
    match failed {
        Some(why) => log(Log { kind: "failed", rule: run.name, by: run.by, detail: why, count, ..Default::default() }),
        None => {
            // The first few commands, for the log.
            let mut detail = sent.iter().take(3).cloned().collect::<Vec<_>>().join(" · ");
            if count > 3 {
                detail.push_str(&format!(" · +{}", count - 3));
            }
            log(Log { kind: "ran", rule: run.name, by: run.by, detail: detail.chars().take(400).collect(), count, ..Default::default() })
        }
    }
}

static ALERTS: AtomicU64 = AtomicU64::new(0);

/// An alert of a rule (`custom`) or a goal reached (`goal`): on the panel and the OBS page.
fn alert(text: &str, kind: &str) {
    let at = now_ms();
    let n = ALERTS.fetch_add(1, Ordering::SeqCst);
    super::send(super::StreamEvent {
        id: format!("tt-alert-{at}-{n}"),
        platform: "tiktok".into(),
        kind: kind.into(),
        text: Some(text.chars().filter(|c| !c.is_control()).take(200).collect()),
        at,
        ..Default::default()
    });
}

// ---------- Goals ----------

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GoalView {
    pub id: String,
    pub name: String,
    pub value: u64,
    pub target: u64,
    pub show: bool,
}

pub fn goals_view() -> Vec<GoalView> {
    let s = settings_now();
    let e = engine();
    s.goals
        .iter()
        .map(|g| GoalView { id: g.id.clone(), name: g.name.clone(), value: e.goals.get(&g.id).copied().unwrap_or(0), target: g.target, show: g.show })
        .collect()
}

fn goals_changed() {
    let v = goals_view();
    super::obs::goals_changed(&v);
    emit("tiktokGoals", v);
}

// ---------- The log ----------

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Log {
    pub at: i64,
    /// "ran" | "failed" | "blocked" | "cooldown" | "userCooldown" | "dropped" | "paused" | "resumed" | "cleared"
    pub kind: &'static str,
    pub rule: String,
    pub by: String,
    /// The first commands sent ("ran"), a failure's reason ("no-world", "no-game", "server-off", "no-target"), a blocked
    /// command ("NotAllowed: kill @e"), a count cleared.
    pub detail: String,
    /// Commands sent.
    pub count: usize,
}

static LOG: Mutex<VecDeque<Log>> = Mutex::new(VecDeque::new());

fn log(mut l: Log) {
    l.at = now_ms();
    {
        let mut g = LOG.lock().unwrap();
        g.push_back(l.clone());
        while g.len() > LOG_SIZE {
            g.pop_front();
        }
    }
    emit("tiktokLog", l);
}

// ---------- Pause ----------

pub async fn set_paused(on: bool) -> Result<TikTokSettings> {
    let mut s = settings().await;
    if s.paused == on {
        return Ok(s);
    }
    s.paused = on;
    save(&s).await?;
    if on {
        clear_queue();
    }
    log(Log { kind: if on { "paused" } else { "resumed" }, ..Default::default() });
    Ok(s)
}

/// The pause hotkey (stream/window.rs).
pub fn toggle_pause() {
    tauri::async_runtime::spawn(async {
        let on = !settings().await.paused;
        let _ = set_paused(on).await;
    });
}

// ---------- Targets ----------

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TargetView {
    /// "game" | "server:<id>"
    pub id: String,
    pub name: String,
    pub running: bool,
}

pub async fn targets() -> Vec<TargetView> {
    let mut out = vec![TargetView { id: "game".into(), name: String::new(), running: crate::game::launch::runs().iter().any(|r| r.state == "running") }];
    // Hosted servers live in the data folder (unit tests have none).
    if !crate::core::ctx::is_ready() {
        return out;
    }
    for m in crate::server::store::list().await.unwrap_or_default() {
        out.push(TargetView { running: crate::server::runtime::is_running(&m.id), id: format!("server:{}", m.id), name: m.name });
    }
    out
}

// ---------- Start and requests ----------

pub fn init() {
    tauri::async_runtime::spawn(async {
        let _ = settings().await;
        worker().await;
    });
}

pub async fn handle(channel: &str, args: Args) -> Result<Value> {
    match channel {
        "stream:tiktokSettings" => json(settings().await),
        "stream:tiktokSetSettings" => json(set_settings(args.raw(0)).await?),
        "stream:tiktokConnect" => {
            let Some(user) = page::username(&args.get::<String>(0)?) else { bail!("stream.err.tiktokName") };
            set_settings(serde_json::json!({ "username": user })).await?;
            sync(super::settings().await.enabled).await;
            json(super::status())
        }
        "stream:tiktokShowPage" => {
            page::show(args.get::<bool>(0)?);
            json(page::is_shown())
        }
        "stream:tiktokMock" => {
            let Some(e) = events::parse(&args.raw(0), now_ms()) else { bail!("stream.err.tiktokEvent") };
            incoming(e);
            done()
        }
        "stream:tiktokTestRule" => {
            let r: Rule = serde_json::from_value(args.raw(0))?;
            let r = normalize_rule(r);
            let s = settings().await;
            let run = Engine::test_run(&r, &s.allow, now_ms());
            enqueue(Run { name: if run.name.is_empty() { "Test".into() } else { run.name.clone() }, ..run });
            done()
        }
        "stream:tiktokLog" => json(LOG.lock().unwrap().iter().cloned().collect::<Vec<_>>()),
        "stream:tiktokGoals" => json(goals_view()),
        "stream:tiktokResetGoal" => {
            engine().reset_goal(&args.get::<String>(0)?);
            goals_changed();
            json(goals_view())
        }
        "stream:tiktokClearQueue" => {
            clear_queue();
            done()
        }
        "stream:tiktokPause" => json(set_paused(args.get::<bool>(0)?).await?),
        "stream:tiktokTargets" => json(targets().await),
        "stream:tiktokQueue" => json(QUEUE.lock().unwrap().len()),
        _ => bail!("Unknown request: {channel}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn settings_stay_in_range() {
        let s: TikTokSettings = serde_json::from_value(json!({
            "username": "@Some.One",
            "target": "server:",
            "player": "Bad Name!",
            "perMinute": 0,
            "queue": 9999,
            "allow": ["/Summon", "minecraft:give", "op", "stop", "give", "rm -rf", ""],
            "rules": [{ "trigger": { "type": "likes", "every": 0 }, "maxRepeats": 999, "actions": [{ "type": "summon", "mob": "zombie", "count": 500 }] }],
            "goals": [{ "name": "Likes", "target": 0 }]
        }))
        .unwrap();
        let s = s.normalized();
        assert_eq!(s.username, "some.one");
        assert_eq!(s.target, "off", "a server target needs a server");
        assert_eq!(s.player, "");
        assert_eq!((s.per_minute, s.queue), (1, 200));
        assert_eq!(s.allow, ["summon", "give"], "the never list and junk go, names are tidied, no doubles");
        let r = &s.rules[0];
        assert!(!r.id.is_empty() && r.enabled);
        assert_eq!(r.max_repeats, rules::MAX_REPEATS);
        assert_eq!(r.trigger, rules::Trigger::Likes { every: 1 });
        assert_eq!(r.actions[0], rules::Action::Summon { mob: "zombie".into(), count: rules::MAX_AMOUNT });
        assert!(!s.goals[0].id.is_empty());
        assert_eq!(s.goals[0].target, 1);
        // A new file starts safe: no target, actions off, the default allow-list.
        let d = TikTokSettings::default();
        assert!(!d.actions && d.target == "off" && d.allow.contains(&"summon".to_string()) && !d.allow.iter().any(|a| NEVER.contains(&a.as_str())));
        let ok: TikTokSettings = serde_json::from_value::<TikTokSettings>(json!({ "target": "server:abc", "player": "Puirkle_1" })).unwrap().normalized();
        assert_eq!((ok.target.as_str(), ok.player.as_str()), ("server:abc", "Puirkle_1"));
    }
}
