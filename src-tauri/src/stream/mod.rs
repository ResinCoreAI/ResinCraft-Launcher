//! Streamer chat and alerts (Settings → Streaming): the streamer connects Twitch and YouTube, and their stream's chat
//! and alerts (follows, subs and members, gifts, bits and Super Chats, raids) show on top of the game in a click-through
//! window (window.rs), and optionally in OBS as a browser source served on 127.0.0.1 (obs.rs).
//!
//! - Twitch (twitch.rs): OAuth Device Code flow with the public client id the app is built with
//!   (`RESINCRAFT_TWITCH_CLIENT_ID`, no client secret), then EventSub over WebSocket.
//! - YouTube (youtube.rs): Google OAuth through ResinCraft Relay, which holds the Google client secret
//!   (`/api/stream/youtube/*`); the launcher reads live chat with the YouTube Live Chat API itself. Every streamer
//!   shares one API quota, so the relay hands out polls (a budget per account a day).
//! - TikTok (tiktok/, beta): TikTok has no public API for LIVE, and its web events need request signatures that only
//!   TikTok's own page (or a third-party signing service, which ResinCraft doesn't use) makes. So the launcher opens
//!   TikTok's own LIVE page for the streamer's @username off-screen and reads what it shows (tiktok/page.rs). TikTok's
//!   events also set off the streamer's TikTok actions (tiktok/rules.rs): commands in their game or hosted server,
//!   alerts, goals.
//!
//! Chat and alerts show in the launcher; actions don't (NO_ACTIONS). Every event, chat and alerts, also goes to the streamer's own
//! extensions over a local feed (extensions.rs) when they turn it on.
//!
//! Settings live in `stream.json`; the platforms' tokens in `stream-accounts.json`, sealed like the launcher's own
//! sign-ins (`accounts::seal`: Windows encrypts them for this user). Errors are `stream.err.<code>` keys the UI shows
//! in the player's language.

pub mod extensions;
pub mod obs;
pub mod tiktok;
pub mod twitch;
pub mod window;
pub mod youtube;

use std::collections::VecDeque;
use std::sync::{Mutex, OnceLock};

use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::broadcast;

use crate::core::events::emit;
use crate::core::fsutil::{now_ms, read_json, write_json};
use crate::core::paths;
use crate::core::router::{done, json, Args};
use crate::player::accounts;

const SETTINGS_FILE: &str = "stream.json";
const ACCOUNTS_FILE: &str = "stream-accounts.json";
/// Events kept for a panel or OBS page that opens later.
const RECENT: usize = 60;
/// The panel's hotkey a new install starts with (Minecraft leaves Ctrl+Shift+L alone, like the store's Ctrl+Shift+M).
pub const DEFAULT_KEY: &str = "Ctrl+Shift+L";

// ---------- Settings ----------

/// Which of a platform's events show.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Shows {
    pub chat: bool,
    /// Follows, subs, resubs, YouTube members and milestones.
    pub follows: bool,
    /// Gifted subs and memberships, bits, Super Chats and Super Stickers, TikTok gifts.
    pub gifts: bool,
    pub raids: bool,
}

impl Default for Shows {
    fn default() -> Self {
        Shows { chat: true, follows: true, gifts: true, raids: true }
    }
}

/// The panel over the game.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Panel {
    pub enabled: bool,
    /// "top-left" | "top-right" | "bottom-left" | "bottom-right"
    pub corner: String,
    /// In CSS pixels (scaled with the game's monitor).
    pub width: u32,
    pub height: u32,
    /// 0.2 to 1: the panel's background (text stays readable).
    pub opacity: f64,
    pub font_size: u32,
    pub chat: bool,
    pub alerts: bool,
    /// Shows or hides the panel while the game is in front; "" for no hotkey.
    pub key: String,
    /// OBS (and every other capture) sees the panel. Off: Windows and macOS keep it out of captures.
    pub show_on_stream: bool,
}

impl Default for Panel {
    fn default() -> Self {
        Panel {
            enabled: true,
            corner: "top-right".into(),
            width: 340,
            height: 420,
            opacity: 0.85,
            font_size: 14,
            chat: true,
            alerts: true,
            key: DEFAULT_KEY.into(),
            show_on_stream: false,
        }
    }
}

/// The OBS browser source.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Obs {
    pub enabled: bool,
    /// On 127.0.0.1; 0: obs::DEFAULT_PORT.
    pub port: u16,
    /// The page's secret part of the address, made when it's first turned on.
    pub token: String,
}

/// The event feed for the streamer's own extension programs (extensions.rs).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Extensions {
    pub enabled: bool,
    /// On 127.0.0.1; 0: extensions::DEFAULT_PORT.
    pub port: u16,
    /// What an extension connects with, made when the feed is first turned on.
    pub key: String,
    /// Extensions may send Minecraft commands to the running game or a hosted server (checked: extensions.rs).
    pub commands: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct StreamSettings {
    /// The whole feature: off, nothing connects and nothing shows.
    pub enabled: bool,
    pub twitch: Shows,
    pub youtube: Shows,
    pub tiktok: Shows,
    pub panel: Panel,
    pub obs: Obs,
    pub extensions: Extensions,
}

impl Default for StreamSettings {
    fn default() -> Self {
        StreamSettings {
            enabled: false,
            twitch: Shows::default(),
            // YouTube has no raids in its API.
            youtube: Shows { raids: false, ..Shows::default() },
            tiktok: Shows { raids: false, ..Shows::default() },
            panel: Panel::default(),
            obs: Obs::default(),
            extensions: Extensions::default(),
        }
    }
}

const CORNERS: [&str; 4] = ["top-left", "top-right", "bottom-left", "bottom-right"];

impl StreamSettings {
    /// Keeps every value in its range (the file can be edited by hand).
    pub fn normalized(mut self) -> Self {
        let p = &mut self.panel;
        if !CORNERS.contains(&p.corner.as_str()) {
            p.corner = "top-right".into();
        }
        p.width = p.width.clamp(200, 900);
        p.height = p.height.clamp(120, 1200);
        p.opacity = if p.opacity.is_finite() { p.opacity.clamp(0.2, 1.0) } else { 0.85 };
        p.font_size = p.font_size.clamp(10, 32);
        p.key = p.key.trim().to_string();
        self.youtube.raids = false;
        self.tiktok.raids = false;
        self
    }

    fn shows(&self, platform: &str) -> &Shows {
        match platform {
            "youtube" => &self.youtube,
            "tiktok" => &self.tiktok,
            _ => &self.twitch,
        }
    }

    /// Whether an event shows: chat always (Settings has no chat switch, so an old "chat off" mustn't hide it);
    /// alerts by their platform's switches.
    pub fn wants(&self, e: &StreamEvent) -> bool {
        group(&e.kind) == "chat" || self.switch_on(e)
    }

    /// The streamer's switch for the event's kind on its platform.
    fn switch_on(&self, e: &StreamEvent) -> bool {
        let s = self.shows(&e.platform);
        match group(&e.kind) {
            "chat" => s.chat,
            "follows" => s.follows,
            "gifts" => s.gifts,
            _ => s.raids,
        }
    }
}

/// Chat and alerts (follows, subs, gifts, bits, raids) show; TikTok actions and goals stay out of the launcher (the
/// streamer adds actions with extensions). Their code stays, for those extensions.
pub const NO_ACTIONS: bool = true;

static SETTINGS: Mutex<Option<StreamSettings>> = Mutex::new(None);

fn settings_path() -> std::path::PathBuf {
    paths::root().join(SETTINGS_FILE)
}

/// The settings as last read or saved (defaults before `init` read them).
pub fn settings_now() -> StreamSettings {
    SETTINGS.lock().unwrap().clone().unwrap_or_default()
}

pub async fn settings() -> StreamSettings {
    if let Some(s) = SETTINGS.lock().unwrap().clone() {
        return s;
    }
    let s = read_json::<StreamSettings>(&settings_path()).await.unwrap_or_default().normalized();
    *SETTINGS.lock().unwrap() = Some(s.clone());
    s
}

async fn save_settings(s: &StreamSettings) -> Result<()> {
    write_json(&settings_path(), s).await?;
    *SETTINGS.lock().unwrap() = Some(s.clone());
    Ok(())
}

/// Merges `patch` (any part of the settings, as the UI sends it) into `base`, object by object.
pub fn merge(base: &mut Value, patch: &Value) {
    match (base, patch) {
        (Value::Object(b), Value::Object(p)) => {
            for (k, v) in p {
                merge(b.entry(k.clone()).or_insert(Value::Null), v);
            }
        }
        (b, p) => *b = p.clone(),
    }
}

async fn set_settings(patch: Value) -> Result<StreamSettings> {
    let old = settings().await;
    let mut v = serde_json::to_value(&old)?;
    merge(&mut v, &patch);
    let mut s: StreamSettings = serde_json::from_value(v)?;
    s = s.normalized();
    // The page's address isn't the UI's to choose.
    s.obs.token = old.obs.token.clone();
    if s.obs.enabled && s.obs.token.is_empty() {
        s.obs.token = obs::new_token();
    }
    s.extensions.key = old.extensions.key.clone();
    if s.extensions.enabled && s.extensions.key.is_empty() {
        s.extensions.key = obs::new_token();
    }
    save_settings(&s).await?;
    applied(&s).await;
    Ok(s)
}

/// Everything that follows the settings: the panel, the OBS page, the connections.
async fn applied(s: &StreamSettings) {
    emit("streamSettings", s.clone());
    obs::sync(s);
    extensions::sync(s);
    extensions::status_changed();
    window::changed();
    sync().await;
}

// ---------- Events ----------

/// One chat line or alert, the same shape for every platform.
#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct StreamEvent {
    pub id: String,
    /// "twitch" | "youtube" | "tiktok"
    pub platform: String,
    /// "chat" | "follow" | "sub" | "resub" | "giftsub" | "member" | "milestone" | "bits" | "superchat" | "supersticker"
    /// | "gift" | "raid" | "share" (TikTok); "custom" (a TikTok action's alert, its words in `text`) | "goal" (a goal
    /// reached, its name in `text`)
    pub kind: String,
    /// Who; "" for an anonymous gift or cheer.
    pub user: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// The chat message, or the message that came with an alert.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// As the platform shows it: "$5.00", "500".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub amount: Option<String>,
    /// Gifted subs or memberships, bits, raiders.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub count: Option<u64>,
    /// A resub's or milestone's months.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub months: Option<u64>,
    /// Twitch's sub tier ("1", "2", "3", "prime") or YouTube's membership level name.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tier: Option<String>,
    /// "broadcaster" | "moderator" | "vip" | "subscriber" | "member"
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub badges: Vec<String>,
    /// Unix milliseconds.
    pub at: i64,
    /// From before the connection (YouTube's first page): chat only, no alert pop-up.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub backlog: bool,
}

/// The settings switch an event kind belongs to: "chat" | "follows" | "gifts" | "raids".
pub fn group(kind: &str) -> &'static str {
    match kind {
        "chat" => "chat",
        "follow" | "sub" | "resub" | "member" | "milestone" | "share" => "follows",
        // Things happening on the channel: raids, shoutouts, hype trains, polls and predictions.
        "raid" | "shoutout" | "hypetrain" | "hypetrainend" | "poll" | "prediction" => "raids",
        // Bits, gifts, gifted subs, Super Chats, channel point rewards and charity.
        _ => "gifts",
    }
}

static RECENT_EVENTS: Mutex<VecDeque<StreamEvent>> = Mutex::new(VecDeque::new());
static BUS: OnceLock<broadcast::Sender<StreamEvent>> = OnceLock::new();

fn bus() -> &'static broadcast::Sender<StreamEvent> {
    BUS.get_or_init(|| broadcast::channel(256).0)
}

/// Every event from now on (the OBS page's live stream).
pub fn subscribe() -> broadcast::Receiver<StreamEvent> {
    bus().subscribe()
}

pub fn recent() -> Vec<StreamEvent> {
    RECENT_EVENTS.lock().unwrap().iter().cloned().collect()
}

/// An event from a platform: to the extensions, and shown if it's chat or its switch is on.
pub fn publish(e: StreamEvent) {
    publish_with(e, &Value::Null);
}

/// The same, with fields only the extensions get (TikTok's @handle and a gift's coins).
pub fn publish_with(e: StreamEvent, extra: &Value) {
    extensions::send(&e, extra);
    if !settings_now().wants(&e) {
        return;
    }
    send(e);
}

/// An event shown whatever the switches say (tests, and TikTok actions' own alerts).
pub(crate) fn send(e: StreamEvent) {
    {
        let mut r = RECENT_EVENTS.lock().unwrap();
        if r.iter().any(|x| x.id == e.id && x.platform == e.platform) {
            return;
        }
        r.push_back(e.clone());
        while r.len() > RECENT {
            r.pop_front();
        }
    }
    let _ = bus().send(e.clone());
    emit("stream", e);
}

/// Settings' "Test": a chat line and alerts, so the streamer sees where the panel sits.
fn test() {
    let at = now_ms();
    let id = |n: &str| format!("test-{at}-{n}");
    send(StreamEvent {
        id: id("chat"),
        platform: "twitch".into(),
        kind: "chat".into(),
        user: "ResinCraft".into(),
        color: Some("#9ec5ff".into()),
        text: Some("Hello from ResinCraft! 👋".into()),
        badges: vec!["moderator".into()],
        at,
        ..Default::default()
    });
    send(StreamEvent { id: id("raid"), platform: "twitch".into(), kind: "raid".into(), user: "ResinCraft".into(), count: Some(42), at, ..Default::default() });
    send(StreamEvent { id: id("follow"), platform: "twitch".into(), kind: "follow".into(), user: "ResinCraft".into(), at, ..Default::default() });
    send(StreamEvent {
        id: id("superchat"),
        platform: "youtube".into(),
        kind: "superchat".into(),
        user: "ResinCraft".into(),
        amount: Some("$5.00".into()),
        text: Some("Great build!".into()),
        at,
        ..Default::default()
    });
}

// ---------- Accounts ----------

/// A connected platform account. In the file, the tokens are sealed.
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Account {
    pub access: String,
    pub refresh: String,
    /// Unix milliseconds the access token runs out.
    pub expires_at: i64,
    pub user_id: String,
    /// The channel's name as shown.
    pub name: String,
    /// Twitch: chat read by channel name, with no sign-in (no tokens).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub anonymous: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
struct Accounts {
    #[serde(skip_serializing_if = "Option::is_none")]
    twitch: Option<Account>,
    #[serde(skip_serializing_if = "Option::is_none")]
    youtube: Option<Account>,
}

/// One writer at a time: a token refresh and a disconnect mustn't undo each other.
static ACCOUNTS_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn accounts_path() -> std::path::PathBuf {
    paths::root().join(ACCOUNTS_FILE)
}

/// The platform's account with its tokens opened; None when it isn't connected (or the file can't be read here).
pub async fn account(platform: &str) -> Option<Account> {
    let all: Accounts = read_json(&accounts_path()).await.unwrap_or_default();
    let a = if platform == "youtube" { all.youtube } else { all.twitch }?;
    if a.anonymous {
        return (!a.name.is_empty()).then_some(a);
    }
    let access = accounts::unseal(Some(&a.access)).ok()?;
    let refresh = accounts::unseal(Some(&a.refresh)).ok()?;
    (!refresh.is_empty() || !access.is_empty()).then_some(Account { access, refresh, ..a })
}

/// Saves (Some) or forgets (None) the platform's account.
pub async fn save_account(platform: &str, account: Option<&Account>) -> Result<()> {
    let _guard = ACCOUNTS_LOCK.lock().await;
    let mut all: Accounts = read_json(&accounts_path()).await.unwrap_or_default();
    let sealed = account.map(|a| if a.anonymous { a.clone() } else { Account { access: accounts::seal(&a.access), refresh: accounts::seal(&a.refresh), ..a.clone() } });
    if platform == "youtube" {
        all.youtube = sealed;
    } else {
        all.twitch = sealed;
    }
    write_json(&accounts_path(), &all).await?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = tokio::fs::set_permissions(accounts_path(), std::fs::Permissions::from_mode(0o600)).await;
    }
    Ok(())
}

// ---------- Status ----------

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Quota {
    /// Polls this account used today, and how many it may.
    pub used: u64,
    pub budget: u64,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlatformStatus {
    /// This build can connect it (Twitch: a client id; YouTube: a relay; TikTok: never yet).
    pub available: bool,
    pub connected: bool,
    pub user: Option<String>,
    /// "off" | "connecting" | "live" | "waiting" (YouTube: no live stream right now) | "quota" | "error"
    pub state: String,
    /// A `stream.err.<code>` key, or the platform's own words.
    pub error: Option<String>,
    pub quota: Option<Quota>,
    /// Signed in with the platform's own sign-in (Twitch: not just a channel name read anonymously).
    pub signed_in: bool,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StreamStatus {
    pub twitch: PlatformStatus,
    pub youtube: PlatformStatus,
    pub tiktok: PlatformStatus,
    /// The OBS page's address while it's served.
    pub obs_url: Option<String>,
    pub obs_error: Option<String>,
    /// The extensions' feed address while it's served (the key isn't in it).
    pub extensions_url: Option<String>,
    pub extensions_error: Option<String>,
    /// The panel can follow the game's window here (Windows); elsewhere it sits on the main monitor.
    pub follows_game: bool,
    /// How "Show on stream" off hides the panel: "windows" | "macos" | "none" (Linux: it can't).
    pub capture: String,
    /// This build has a Twitch app id, so the streamer can sign in for follows, channel points and the rest.
    pub twitch_sign_in: bool,
}

static STATUS: Mutex<Option<StreamStatus>> = Mutex::new(None);

pub fn status() -> StreamStatus {
    let mut s = STATUS.lock().unwrap().clone().unwrap_or_default();
    // Chat by channel name needs no app id; signing in (for alerts) does.
    s.twitch.available = true;
    s.youtube.available = crate::server::relay::settings().is_some();
    s.tiktok.available = cfg!(desktop);
    let (url, error) = obs::state();
    s.obs_url = url;
    s.obs_error = error;
    (s.extensions_url, s.extensions_error) = extensions::state();
    s.follows_game = cfg!(windows);
    s.twitch_sign_in = twitch::client_id().is_some();
    s.capture = if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "macos" } else { "none" }.into();
    for p in [&mut s.twitch, &mut s.youtube, &mut s.tiktok] {
        if p.state.is_empty() {
            p.state = "off".into();
        }
    }
    s
}

/// Changes one platform's status and tells the UI.
pub fn set_status(platform: &str, f: impl FnOnce(&mut PlatformStatus)) {
    {
        let mut guard = STATUS.lock().unwrap();
        let s = guard.get_or_insert_with(StreamStatus::default);
        f(match platform {
            "youtube" => &mut s.youtube,
            "tiktok" => &mut s.tiktok,
            _ => &mut s.twitch,
        });
    }
    emit("streamStatus", status());
    extensions::status_changed();
}

/// A platform's connection state, keeping who is connected.
pub fn set_state(platform: &str, state: &str, error: Option<String>) {
    set_status(platform, |p| {
        p.state = state.into();
        p.error = error;
    });
}

// ---------- Connections ----------

static TWITCH: Mutex<Option<tokio::task::JoinHandle<()>>> = Mutex::new(None);
static YOUTUBE: Mutex<Option<tokio::task::JoinHandle<()>>> = Mutex::new(None);
/// A sign-in waiting for the streamer (Twitch's device code, YouTube's browser page).
static LOGIN: Mutex<Option<tokio::task::JoinHandle<()>>> = Mutex::new(None);

pub(crate) fn start_login(task: tokio::task::JoinHandle<()>) {
    if let Some(old) = LOGIN.lock().unwrap().replace(task) {
        old.abort();
    }
}

fn cancel_login() {
    if let Some(old) = LOGIN.lock().unwrap().take() {
        old.abort();
    }
}

/// Starts the connections that should run (streaming on, account connected) and stops the others.
pub async fn sync() {
    let on = settings().await.enabled;
    for platform in ["twitch", "youtube"] {
        let acc = account(platform).await;
        set_status(platform, |p| {
            p.connected = acc.is_some();
            p.user = acc.as_ref().map(|a| a.name.clone());
            p.signed_in = acc.as_ref().is_some_and(|a| !a.anonymous);
            if acc.is_none() {
                p.quota = None;
            }
        });
        let slot = if platform == "youtube" { &YOUTUBE } else { &TWITCH };
        let mut running = slot.lock().unwrap();
        let alive = running.as_ref().is_some_and(|h| !h.is_finished());
        if on && acc.is_some() {
            if !alive {
                *running = Some(if platform == "youtube" { tokio::spawn(youtube::run()) } else { tokio::spawn(twitch::run()) });
            }
        } else {
            if let Some(h) = running.take() {
                h.abort();
            }
            drop(running);
            let keep_error = acc.is_none() && status_of(platform).state == "error";
            if !keep_error {
                set_state(platform, "off", None);
            }
        }
    }
    tiktok::sync(on).await;
}

fn status_of(platform: &str) -> PlatformStatus {
    let s = status();
    if platform == "youtube" {
        s.youtube
    } else {
        s.twitch
    }
}

/// Starts a platform's connection again (a new sign-in).
pub(crate) async fn restart(platform: &str) {
    let slot = if platform == "youtube" { &YOUTUBE } else { &TWITCH };
    if let Some(h) = slot.lock().unwrap().take() {
        h.abort();
    }
    sync().await;
}

async fn disconnect(platform: &str) -> Result<()> {
    let acc = account(platform).await;
    match platform {
        "twitch" => {
            if let Some(a) = acc.as_ref().filter(|a| !a.anonymous) {
                twitch::revoke(a).await;
            }
        }
        "youtube" => {
            if let Some(a) = &acc {
                youtube::revoke(a).await;
            }
        }
        "tiktok" => {
            tiktok::disconnect().await?;
            set_status("tiktok", |p| p.error = None);
            return Ok(());
        }
        _ => bail!("stream.err.unknownPlatform"),
    }
    save_account(platform, None).await?;
    set_status(platform, |p| {
        p.error = None;
        p.quota = None;
    });
    restart(platform).await;
    Ok(())
}

/// At start: the settings, the OBS page and the connections.
pub fn init() {
    tauri::async_runtime::spawn(async {
        let mut s = settings().await;
        let mut changed = false;
        if s.obs.enabled && s.obs.token.is_empty() {
            s.obs.token = obs::new_token();
            changed = true;
        }
        if s.extensions.enabled && s.extensions.key.is_empty() {
            s.extensions.key = obs::new_token();
            changed = true;
        }
        if changed {
            let _ = save_settings(&s).await;
        }
        obs::sync(&s);
        extensions::sync(&s);
        sync().await;
    });
    tiktok::init();
    window::init();
}

pub async fn handle(channel: &str, args: Args) -> Result<Value> {
    match channel {
        "stream:settings" => json(settings().await),
        "stream:setSettings" => json(set_settings(args.raw(0)).await?),
        "stream:status" => json(status()),
        "stream:recent" => json(recent()),
        "stream:connectTwitch" => json(twitch::begin_login().await?),
        "stream:connectTwitchChannel" => {
            let name = twitch::channel_name(&args.get::<String>(0)?).ok_or_else(|| anyhow::anyhow!("stream.err.twitchChannel"))?;
            cancel_login();
            save_account("twitch", Some(&Account { name, anonymous: true, ..Default::default() })).await?;
            set_status("twitch", |p| p.error = None);
            restart("twitch").await;
            json(status())
        }
        "stream:connectYoutube" => json(youtube::begin_login().await?),
        "stream:cancelConnect" => {
            cancel_login();
            done()
        }
        "stream:disconnect" => {
            disconnect(&args.get::<String>(0)?).await?;
            json(status())
        }
        // The main window's language: the OBS page's alert strings.
        "stream:setStrings" => {
            obs::set_strings(args.raw(0)).await;
            done()
        }
        "stream:test" => {
            test();
            done()
        }
        "stream:obsReset" => {
            let mut s = settings().await;
            s.obs.token = obs::new_token();
            save_settings(&s).await?;
            obs::sync(&s);
            json(status())
        }
        "stream:extensionsReset" => {
            let mut s = settings().await;
            s.extensions.key = obs::new_token();
            save_settings(&s).await?;
            applied(&s).await;
            json(s)
        }
        // One of each kind, marked test, for whoever is making an extension.
        "stream:extensionsTest" => {
            extensions::send_tests();
            done()
        }
        c if c.starts_with("stream:tiktok") => tiktok::handle(c, args).await,
        _ => bail!("Unknown request: {channel}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn settings_merge_and_stay_in_range() {
        let mut v = serde_json::to_value(StreamSettings::default()).unwrap();
        merge(&mut v, &json!({ "enabled": true, "twitch": { "chat": false }, "panel": { "width": 5000, "opacity": 3, "corner": "middle" } }));
        let s: StreamSettings = serde_json::from_value::<StreamSettings>(v).unwrap().normalized();
        assert!(s.enabled);
        assert!(!s.twitch.chat && s.twitch.follows, "only the switch sent changes");
        assert_eq!(s.panel.width, 900);
        assert_eq!(s.panel.opacity, 1.0);
        assert_eq!(s.panel.corner, "top-right");
        assert!(!s.youtube.raids, "YouTube has no raids");
        // An old or partial file still reads.
        let s: StreamSettings = serde_json::from_value(json!({ "panel": { "fontSize": 18 } })).unwrap();
        assert_eq!(s.panel.font_size, 18);
        assert_eq!(s.panel.key, DEFAULT_KEY);
    }

    #[test]
    fn events_follow_their_switch() {
        let mut s = StreamSettings::default();
        s.twitch.gifts = false;
        let ev = |platform: &str, kind: &str| StreamEvent { platform: platform.into(), kind: kind.into(), ..Default::default() };
        assert!(s.switch_on(&ev("twitch", "chat")));
        assert!(!s.switch_on(&ev("twitch", "bits")));
        assert!(!s.switch_on(&ev("twitch", "giftsub")));
        assert!(s.switch_on(&ev("youtube", "superchat")), "another platform's switch");
        assert!(s.switch_on(&ev("twitch", "resub")));
        assert!(!s.switch_on(&ev("youtube", "raid")));
        // Alerts follow their switches; chat always shows.
        assert!(s.wants(&ev("tiktok", "chat")) && s.wants(&ev("tiktok", "gift")) && s.wants(&ev("twitch", "raid")));
        assert!(!s.wants(&ev("twitch", "bits")) && !s.wants(&ev("youtube", "raid")));
        s.tiktok.follows = false;
        assert!(!s.wants(&ev("tiktok", "share")));
        s.twitch.chat = false;
        assert!(s.wants(&ev("twitch", "chat")), "an old chat switch left off doesn't hide chat");
        assert_eq!(group("milestone"), "follows");
        assert_eq!(group("supersticker"), "gifts");
    }

    #[test]
    fn events_serialise_without_empty_parts() {
        let e = StreamEvent { id: "1".into(), platform: "twitch".into(), kind: "chat".into(), user: "a".into(), text: Some("hi".into()), at: 5, ..Default::default() };
        let v = serde_json::to_value(&e).unwrap();
        assert_eq!(v, json!({ "id": "1", "platform": "twitch", "kind": "chat", "user": "a", "text": "hi", "at": 5 }));
    }
}
