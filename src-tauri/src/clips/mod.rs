//! Clips (beta, Settings → Clips, off by default): a replay buffer for games started from the launcher, like Medal's
//! or ShadowPlay's. While a game runs, the launcher records its window and its own sound into a short rolling buffer
//! (recorder.rs, Windows only); the hotkey (F8 at first) saves the last 30 seconds (or the chosen length) as an MP4 in
//! the clips folder (`Videos\ResinCraft Clips` at first). Clips can also save themselves when the player gets a kill,
//! dies or makes an advancement (read from the game's log, `detect`), which Medal can't do for Minecraft.
//!
//! The Clips page lists them with their thumbnails, plays them (served to the page by the `clip` URI scheme, `serve`,
//! with byte ranges so the player can seek), renames, trims (edit.rs) and deletes them (to the Recycle Bin).
//!
//! A clip is three files with the same name: `<name>.mp4`, its `<name>.jpg` thumbnail and `<name>.json` (what was
//! played, where, when, and the title the player gave it). Clips copied in from elsewhere show too, without the JSON.
//!
//! Nothing is recorded unless Clips is on, nothing leaves the PC, and only the game's own window and sound are
//! captured (never the screen, other programs or a call's voices). The buffer lives in the temp folder and is thrown
//! away when the game ends.

#[cfg(windows)]
mod edit;
#[cfg(windows)]
mod encoder;
#[cfg(windows)]
mod keys;
#[cfg(windows)]
mod recorder;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;

use anyhow::Result;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::core::events::emit;
use crate::core::fsutil::{now_ms, read_json, write_json};
use crate::core::paths;
use crate::core::router::{done, json, Args};

const SETTINGS_FILE: &str = "clips.json";
pub const DEFAULT_KEY: &str = "F8";
/// Lengths the UI offers, in seconds.
pub const LENGTHS: [u32; 5] = [15, 30, 60, 90, 120];
const QUALITIES: [&str; 4] = ["720p", "1080p", "1440p", "source"];
/// After an automatic clip, others wait this long (a fight's kills make one clip, not five).
const AUTO_COOLDOWN_MS: i64 = 8_000;
/// An automatic clip keeps this much of what came after the moment.
const AUTO_AFTER_MS: u64 = 3_000;

// ---------- Settings ----------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Auto {
    pub kills: bool,
    pub deaths: bool,
    pub advancements: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct ClipSettings {
    /// The whole feature (beta): off, nothing is recorded.
    pub enabled: bool,
    /// Saves a clip while a game is in front; "" for no hotkey (the Clips page's button still saves).
    pub key: String,
    /// How long a clip is, in seconds (`LENGTHS`).
    pub seconds: u32,
    /// "720p" | "1080p" | "1440p" | "source": the clip's height (never bigger than the game's window).
    pub quality: String,
    /// 30 or 60.
    pub fps: u32,
    /// The game's own sound in clips.
    pub audio: bool,
    pub auto: Auto,
    /// Where clips go; "" for `Videos\ResinCraft Clips`.
    pub folder: String,
}

impl Default for ClipSettings {
    fn default() -> Self {
        ClipSettings { enabled: false, key: DEFAULT_KEY.into(), seconds: 30, quality: "1080p".into(), fps: 60, audio: true, auto: Auto::default(), folder: String::new() }
    }
}

impl ClipSettings {
    fn normalized(mut self) -> Self {
        if !LENGTHS.contains(&self.seconds) {
            self.seconds = *LENGTHS.iter().min_by_key(|l| l.abs_diff(self.seconds)).unwrap_or(&30);
        }
        if !QUALITIES.contains(&self.quality.as_str()) {
            self.quality = "1080p".into();
        }
        self.fps = if self.fps <= 30 { 30 } else { 60 };
        if !self.key.trim().is_empty() && crate::overlay::parse(&self.key).is_none() {
            self.key = DEFAULT_KEY.into();
        }
        self
    }

    fn height(&self) -> u32 {
        match self.quality.as_str() {
            "720p" => 720,
            "1440p" => 1440,
            "source" => 0,
            _ => 1080,
        }
    }

    #[cfg(windows)]
    fn options(&self) -> recorder::Options {
        recorder::Options { fps: self.fps, height: self.height(), audio: self.audio, keep_ms: self.seconds as u64 * 1000 }
    }
}

/// Bits per second for a clip's picture: enough that a busy game (water, particles) stays sharp.
pub fn bitrate(height: u32, fps: u32) -> u32 {
    let at60 = match height {
        0..=720 => 9_000_000,
        721..=1080 => 15_000_000,
        1081..=1440 => 24_000_000,
        _ => 36_000_000,
    };
    if fps <= 30 {
        at60 * 2 / 3
    } else {
        at60
    }
}

static SETTINGS: Mutex<Option<ClipSettings>> = Mutex::new(None);

fn settings_path() -> PathBuf {
    paths::root().join(SETTINGS_FILE)
}

pub fn settings_now() -> ClipSettings {
    SETTINGS.lock().unwrap().clone().unwrap_or_default()
}

pub async fn settings() -> ClipSettings {
    if let Some(s) = SETTINGS.lock().unwrap().clone() {
        return s;
    }
    let s = read_json::<ClipSettings>(&settings_path()).await.unwrap_or_default().normalized();
    *SETTINGS.lock().unwrap() = Some(s.clone());
    s
}

async fn set_settings(patch: Value) -> Result<ClipSettings> {
    let mut v = serde_json::to_value(settings().await)?;
    crate::stream::merge(&mut v, &patch);
    let s: ClipSettings = serde_json::from_value::<ClipSettings>(v)?.normalized();
    write_json(&settings_path(), &s).await?;
    *SETTINGS.lock().unwrap() = Some(s.clone());
    emit("clipsSettings", s.clone());
    Ok(s)
}

/// The clips folder (made when it's first needed).
pub fn folder() -> PathBuf {
    let s = settings_now();
    if !s.folder.trim().is_empty() {
        return PathBuf::from(s.folder.trim());
    }
    use tauri::Manager;
    crate::core::ctx::app()
        .and_then(|a| a.path().video_dir().ok())
        .map(|v| v.join("ResinCraft Clips"))
        .unwrap_or_else(|| paths::root().join("clips"))
}

// ---------- The library ----------

/// What the JSON beside a clip says.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ClipMeta {
    pub title: String,
    pub instance_id: String,
    pub instance_name: String,
    pub mc_version: String,
    pub loader: String,
    /// The server's address, when the clip was made on one.
    pub server: String,
    pub username: String,
    pub created: i64,
    pub duration_ms: u64,
    pub width: u32,
    pub height: u32,
    /// "hotkey" | "button" | "kill" | "death" | "advancement" | "trim" | "" (a clip from elsewhere).
    pub trigger: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Clip {
    /// The file name without `.mp4`.
    pub id: String,
    pub file: String,
    /// Where the page plays it from, and its thumbnail (the `clip` URI scheme).
    pub video: String,
    pub thumb: Option<String>,
    pub size: u64,
    #[serde(flatten)]
    pub meta: ClipMeta,
}

/// The `clip` scheme's address for a file in the clips folder (WebView2 serves custom schemes on http://<scheme>.localhost).
fn url(name: &str) -> String {
    let n = urlencoding::encode(name);
    if cfg!(windows) {
        format!("http://clip.localhost/{n}")
    } else {
        format!("clip://localhost/{n}")
    }
}

fn clip_at(dir: &Path, id: &str, meta: Option<ClipMeta>) -> Option<Clip> {
    let file = dir.join(format!("{id}.mp4"));
    let info = std::fs::metadata(&file).ok()?;
    let mut meta = meta.unwrap_or_default();
    if meta.title.trim().is_empty() {
        meta.title = id.to_string();
    }
    if meta.created == 0 {
        meta.created = info.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as i64);
    }
    let thumb = dir.join(format!("{id}.jpg")).is_file().then(|| url(&format!("{id}.jpg")));
    Some(Clip { id: id.to_string(), file: file.to_string_lossy().into_owned(), video: url(&format!("{id}.mp4")), thumb, size: info.len(), meta })
}

pub async fn list() -> Result<Vec<Clip>> {
    let dir = folder();
    let Ok(mut rd) = tokio::fs::read_dir(&dir).await else { return Ok(Vec::new()) };
    let mut out = Vec::new();
    while let Ok(Some(e)) = rd.next_entry().await {
        let name = e.file_name().to_string_lossy().into_owned();
        let Some(id) = name.strip_suffix(".mp4").or_else(|| name.strip_suffix(".MP4")) else { continue };
        let meta = read_json::<ClipMeta>(&dir.join(format!("{id}.json"))).await;
        if let Some(c) = clip_at(&dir, id, meta) {
            out.push(c);
        }
    }
    out.sort_by(|a, b| b.meta.created.cmp(&a.meta.created));
    Ok(out)
}

/// A clip's id from the page: a plain file name in the clips folder, nothing else.
fn checked(id: &str) -> Result<String> {
    if id.is_empty() || id.contains(['/', '\\', ':']) || id.starts_with('.') || id.contains("..") {
        crate::bail_tr!("clips.notFound", "That clip isn't in the clips folder");
    }
    if !folder().join(format!("{id}.mp4")).is_file() {
        crate::bail_tr!("clips.notFound", "That clip isn't in the clips folder");
    }
    Ok(id.to_string())
}

async fn meta_of(id: &str) -> ClipMeta {
    read_json::<ClipMeta>(&folder().join(format!("{id}.json"))).await.unwrap_or_default()
}

async fn rename(id: &str, title: &str) -> Result<Clip> {
    let id = checked(id)?;
    let mut meta = meta_of(&id).await;
    meta.title = title.trim().chars().take(120).collect();
    if meta.title.is_empty() {
        meta.title = id.clone();
    }
    let dir = folder();
    write_json(&dir.join(format!("{id}.json")), &meta).await?;
    clip_at(&dir, &id, Some(meta)).ok_or_else(|| crate::err_tr!("clips.notFound", "That clip isn't in the clips folder"))
}

async fn remove(id: &str) -> Result<()> {
    let id = checked(id)?;
    let dir = folder();
    crate::core::shell::trash(&dir.join(format!("{id}.mp4"))).await?;
    for ext in ["jpg", "json"] {
        let _ = tokio::fs::remove_file(dir.join(format!("{id}.{ext}"))).await;
    }
    emit("clips", serde_json::json!({ "state": "removed", "id": id }));
    Ok(())
}

/// A file name for a new clip: its time and what was played ("2026-12-16 21-04-33 Survival"), never one in use.
fn new_name(dir: &Path, what: &str) -> String {
    let stamp = chrono::Local::now().format("%Y-%m-%d %H-%M-%S").to_string();
    let clean: String = what.chars().map(|c| if c.is_alphanumeric() || " -_.()".contains(c) { c } else { '_' }).collect::<String>().trim().trim_matches('.').chars().take(40).collect();
    let base = if clean.is_empty() { stamp } else { format!("{stamp} {clean}") };
    let mut name = base.clone();
    let mut n = 2;
    while dir.join(format!("{name}.mp4")).exists() {
        name = format!("{base} ({n})");
        n += 1;
    }
    name
}

// ---------- Saving ----------

/// Saves being made now (the page shows them).
static SAVING: AtomicU32 = AtomicU32::new(0);
/// The last automatic clip's time.
static LAST_AUTO: Mutex<i64> = Mutex::new(0);
static AUTO_PENDING: AtomicBool = AtomicBool::new(false);

/// What's known about each run being played: where the player is (for a clip's server).
static SERVERS: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

/// Texts for the Windows notification after a save, in the player's language (the page sends them).
#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Strings {
    saved: String,
    saved_body: String,
    failed: String,
}
static STRINGS: Mutex<Option<Strings>> = Mutex::new(None);

fn notify(title: &str, body: &str) {
    #[cfg(windows)]
    {
        // Only while the launcher isn't in front (it shows its own message then). Silent: the player is in a game.
        use tauri::Manager;
        let Some(app) = crate::core::ctx::app() else { return };
        if app.webview_windows().values().any(|w| w.is_focused().unwrap_or(false)) {
            return;
        }
        use tauri_winrt_notification::{Duration, Toast};
        let _ = Toast::new(crate::APP_ID).title(title).text1(body).sound(None).duration(Duration::Short).show();
    }
    #[cfg(not(windows))]
    let _ = (title, body);
}

/// Saves a clip of the game being recorded: the last `seconds` (the setting's), or up to `AUTO_AFTER_MS` later for an
/// automatic one.
pub async fn save(trigger: &str) -> Result<Clip> {
    #[cfg(windows)]
    {
        let s = settings().await;
        let Some((target, _, _)) = recorder::current() else {
            crate::bail_tr!("clips.notRecording", "No game is being recorded. Start a game with Clips on first.");
        };
        SAVING.fetch_add(1, Ordering::SeqCst);
        emit("clips", serde_json::json!({ "state": "saving", "trigger": trigger }));
        let made = make(&s, &target, trigger).await;
        SAVING.fetch_sub(1, Ordering::SeqCst);
        let strings = STRINGS.lock().unwrap().clone().unwrap_or_default();
        match &made {
            Ok(c) => {
                emit("clips", serde_json::json!({ "state": "saved", "clip": c }));
                let title = if strings.saved.is_empty() { "Clip saved".to_string() } else { strings.saved.clone() };
                let body = if strings.saved_body.is_empty() { c.meta.title.clone() } else { strings.saved_body.replace("{name}", &c.meta.title).replace("{seconds}", &(c.meta.duration_ms / 1000).to_string()) };
                notify(&title, &body);
            }
            Err(e) => {
                eprintln!("[clips] save failed: {e:#}");
                emit("clips", serde_json::json!({ "state": "failed", "error": crate::core::text::error_payload(e) }));
                notify(if strings.failed.is_empty() { "The clip couldn't be saved" } else { &strings.failed }, &e.to_string());
            }
        }
        made
    }
    #[cfg(not(windows))]
    {
        let _ = trigger;
        crate::bail_tr!("clips.unsupported", "Clips work on Windows 10 (2004) and newer for now")
    }
}

#[cfg(windows)]
async fn make(s: &ClipSettings, target: &recorder::Target, trigger: &str) -> Result<Clip> {
    let pieces = tokio::task::spawn_blocking(recorder::take_pieces).await??;
    let inst = crate::core::instances::get(&target.instance_id).await.ok();
    let dir = folder();
    tokio::fs::create_dir_all(&dir).await?;
    let what = inst.as_ref().map(|i| i.name.clone()).unwrap_or_default();
    let id = new_name(&dir, &what);
    let out = dir.join(format!("{id}.mp4"));
    let keep_ms = s.seconds as u64 * 1000;
    // The pieces' picture size (the last one's) is the clip's.
    let opts = s.options();
    let (w, h) = pieces.last().map(|p| (p.w, p.h)).unwrap_or((1280, 720));
    let (ow, oh) = encoder::out_size(w, h, opts.height);
    let cut = edit::Cut {
        pieces: pieces.iter().map(|p| p.path.clone()).collect(),
        keep: edit::Keep::Last(keep_ms),
        out_w: ow,
        out_h: oh,
        fps: opts.fps,
        bitrate: bitrate(oh, opts.fps),
        audio: opts.audio,
    };
    let out2 = out.clone();
    let made = tokio::task::spawn_blocking(move || {
        let r = edit::render(&cut, &out2);
        drop(pieces);
        r
    })
    .await?
    .map_err(|e| crate::err_tr!("clips.saveFailed", "Couldn't save the clip: {error}", error = e.to_string()))?;
    let server = SERVERS.lock().unwrap().as_ref().and_then(|m| m.get(&target.run_id).cloned()).unwrap_or_default();
    let meta = ClipMeta {
        title: what.clone(),
        instance_id: target.instance_id.clone(),
        instance_name: what,
        mc_version: inst.as_ref().map(|i| i.mc_version.clone()).unwrap_or_default(),
        loader: inst.as_ref().map(|i| loader_name(&serde_json::to_value(&i.loader).unwrap_or_default())).unwrap_or_default(),
        server,
        username: target.username.clone(),
        created: now_ms(),
        duration_ms: made.duration_ms,
        width: ow,
        height: oh,
        trigger: trigger.to_string(),
    };
    finish_files(&dir, &id, &meta).await;
    clip_at(&dir, &id, Some(meta)).ok_or_else(|| crate::err_tr!("clips.saveFailed", "Couldn't save the clip: {error}", error = "missing file".to_string()))
}

/// The JSON and the thumbnail (from the middle of the clip).
#[cfg(windows)]
async fn finish_files(dir: &Path, id: &str, meta: &ClipMeta) {
    let _ = write_json(&dir.join(format!("{id}.json")), meta).await;
    let video = dir.join(format!("{id}.mp4"));
    let at = meta.duration_ms / 2;
    let (tw, th) = thumb_size(meta.width, meta.height);
    if let Ok(Ok(jpg)) = tokio::task::spawn_blocking(move || edit::thumbnail(&video, at, tw, th)).await {
        let _ = tokio::fs::write(dir.join(format!("{id}.jpg")), jpg).await;
    }
}

fn thumb_size(w: u32, h: u32) -> (u32, u32) {
    if w == 0 || h == 0 {
        return (480, 270);
    }
    (480, (480 * h / w.max(1)).max(2))
}

fn loader_name(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Object(o) => o.get("type").or_else(|| o.get("kind")).and_then(Value::as_str).unwrap_or_default().to_string(),
        _ => String::new(),
    }
}

/// The hotkey was pressed with the recorded game in front (keys.rs).
#[cfg(windows)]
fn save_from_hotkey() {
    tauri::async_runtime::spawn(async {
        let _ = save("hotkey").await;
    });
}

/// Cuts a clip down to `from_ms`..`to_ms`, as a new clip, or in place of it.
async fn trim(id: &str, from_ms: u64, to_ms: u64, replace: bool) -> Result<Clip> {
    let id = checked(id)?;
    #[cfg(windows)]
    {
        let dir = folder();
        let meta = meta_of(&id).await;
        let src = dir.join(format!("{id}.mp4"));
        let new_id = new_name(&dir, &if meta.instance_name.is_empty() { id.clone() } else { meta.instance_name.clone() });
        let out = dir.join(format!("{new_id}.mp4"));
        let s = settings().await;
        let (w, h) = if meta.width > 0 { (meta.width, meta.height) } else { (1920, 1080) };
        let fps = s.fps;
        let cut = edit::Cut { pieces: vec![src], keep: edit::Keep::Between(from_ms, to_ms), out_w: w & !1, out_h: h & !1, fps, bitrate: bitrate(h, fps), audio: true };
        let out2 = out.clone();
        let made = tokio::task::spawn_blocking(move || edit::render(&cut, &out2))
            .await?
            .map_err(|e| crate::err_tr!("clips.trimFailed", "Couldn't trim the clip: {error}", error = e.to_string()))?;
        let mut next = ClipMeta { duration_ms: made.duration_ms, width: w & !1, height: h & !1, created: now_ms(), ..meta.clone() };
        if next.trigger.is_empty() {
            next.trigger = "trim".into();
        }
        if next.title.trim().is_empty() {
            next.title = id.clone();
        }
        finish_files(&dir, &new_id, &next).await;
        if replace {
            remove(&id).await?;
        }
        let clip = clip_at(&dir, &new_id, Some(next)).ok_or_else(|| crate::err_tr!("clips.notFound", "That clip isn't in the clips folder"))?;
        emit("clips", serde_json::json!({ "state": "saved", "clip": clip }));
        Ok(clip)
    }
    #[cfg(not(windows))]
    {
        let _ = (from_ms, to_ms, replace);
        crate::bail_tr!("clips.unsupported", "Clips work on Windows 10 (2004) and newer for now")
    }
}

// ---------- Automatic clips ----------

/// What a chat line in the game's log says about the player `me`: "kill", "death" or "advancement". Vanilla's messages
/// are in the game's language; these are the English ones, and servers' own kill messages that say "by <name>".
pub fn detect(msg: &str, me: &str) -> Option<&'static str> {
    let msg = strip_colors(msg);
    let msg = msg.trim();
    if me.is_empty() || msg.starts_with('<') || msg.starts_with('[') && !msg.starts_with("[System]") {
        return None;
    }
    let msg = msg.strip_prefix("[System]").map(str::trim).unwrap_or(msg);
    let mine = msg.strip_prefix(me).filter(|rest| rest.starts_with(' ')).map(str::trim_start);
    if let Some(rest) = mine {
        if ["has made the advancement [", "has completed the challenge [", "has reached the goal ["].iter().any(|a| rest.starts_with(a)) {
            return Some("advancement");
        }
        const DEATHS: [&str; 24] = [
            "was ", "died", "drowned", "fell ", "burned", "blew up", "hit the ground", "starved", "suffocated", "tried to swim in lava", "went up in flames",
            "went off with a bang", "walked into", "experienced kinetic energy", "withered away", "froze to death", "discovered the floor was lava",
            "left the confines", "didn't want to live", "walked off", "has been killed", "has died", "got finished off", "was killed",
        ];
        // "Steve was promoted" isn't a death: only "was" with what kills.
        const KILLED: [&str; 22] = [
            "slain", "shot", "killed", "blown up", "fireballed", "pummeled", "impaled", "squashed", "squished", "pricked", "stung", "struck", "obliterated",
            "skewered", "poked", "frozen", "doomed", "roasted", "knocked", "burnt", "spitballed", "sniped",
        ];
        if let Some(after) = rest.strip_prefix("was ") {
            return KILLED.iter().any(|k| after.starts_with(k) || after.starts_with(&format!("{k} "))).then_some("death");
        }
        return DEATHS.iter().any(|d| rest.starts_with(d)).then_some("death");
    }
    // Someone else's death "... by Steve", "... by Steve using [Sword]", "... whilst fighting Steve" (an assist
    // counts too: it's still the player's fight).
    let by = [format!(" by {me}"), format!(" fighting {me}"), format!(" escape {me}"), format!(" killed {me}")];
    for b in &by {
        if let Some(i) = msg.find(b.as_str()) {
            let after = &msg[i + b.len()..];
            if after.is_empty() || after.starts_with(' ') || after.starts_with('!') || after.starts_with('.') || after.starts_with('\'') {
                return (b.starts_with(" by") || b.starts_with(" fighting") || b.starts_with(" escape")).then_some("kill");
            }
        }
    }
    None
}

fn strip_colors(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut skip = false;
    for c in s.chars() {
        if skip {
            skip = false;
        } else if c == '§' {
            skip = true;
        } else {
            out.push(c);
        }
    }
    out
}

/// A line of a game's log (game/launch.rs): where the player is, and automatic clips.
pub fn game_line(run_id: &str, text: &str) {
    if let Some(seen) = crate::game::rejoin::place_in(text) {
        let mut m = SERVERS.lock().unwrap();
        let m = m.get_or_insert_with(HashMap::new);
        match seen {
            crate::game::rejoin::Seen::Server(addr) => {
                m.insert(run_id.to_string(), addr);
            }
            _ => {
                m.remove(run_id);
            }
        }
    }
    #[cfg(windows)]
    {
        let Some(i) = text.find("[CHAT] ") else { return };
        let s = settings_now();
        if !s.enabled || !(s.auto.kills || s.auto.deaths || s.auto.advancements) {
            return;
        }
        let Some((target, _, _)) = recorder::current() else { return };
        if target.run_id != run_id {
            return;
        }
        let Some(what) = detect(&text[i + 7..], &target.username) else { return };
        let wanted = match what {
            "kill" => s.auto.kills,
            "death" => s.auto.deaths,
            _ => s.auto.advancements,
        };
        let now = now_ms();
        if !wanted || now - *LAST_AUTO.lock().unwrap() < AUTO_COOLDOWN_MS || AUTO_PENDING.swap(true, Ordering::SeqCst) {
            return;
        }
        *LAST_AUTO.lock().unwrap() = now;
        tauri::async_runtime::spawn(async move {
            // A moment of what came after, then the clip.
            tokio::time::sleep(std::time::Duration::from_millis(AUTO_AFTER_MS)).await;
            AUTO_PENDING.store(false, Ordering::SeqCst);
            let _ = save(what).await;
        });
    }
}

// ---------- The recorder's watch ----------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recording {
    pub instance_id: String,
    pub run_id: String,
    pub since: i64,
    pub buffered_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// This PC can record (Windows 10 2004 and newer).
    pub supported: bool,
    pub recording: Option<Recording>,
    pub saving: u32,
    pub folder: String,
}

static SUPPORTED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();

fn supported() -> bool {
    #[cfg(windows)]
    {
        *SUPPORTED.get_or_init(recorder::supported)
    }
    #[cfg(not(windows))]
    {
        false
    }
}

pub fn status() -> Status {
    #[cfg(windows)]
    let recording = recorder::current().map(|(t, since, buffered_ms)| Recording { instance_id: t.instance_id, run_id: t.run_id, since, buffered_ms });
    #[cfg(not(windows))]
    let recording = None;
    Status { supported: supported(), recording, saving: SAVING.load(Ordering::SeqCst), folder: folder().to_string_lossy().into_owned() }
}

/// Starts the recorder's watch: records the game in front (or the only one) while Clips is on.
pub fn init() {
    #[cfg(windows)]
    {
        let _ = std::thread::Builder::new().name("clip-keys".into()).spawn(keys::run);
        let _ = std::thread::Builder::new().name("clip-watch".into()).spawn(watch);
    }
}

#[cfg(windows)]
fn watch() {
    // Settings first (the page may not have asked for them yet).
    tauri::async_runtime::block_on(settings());
    let _ = std::fs::remove_dir_all(recorder::buffer_dir());
    let mut last: Option<Recording> = None;
    let mut failed_for: Option<(String, i64)> = None;
    loop {
        std::thread::sleep(std::time::Duration::from_secs(2));
        let s = settings_now();
        let games = crate::game::launch::game_processes();
        let current = recorder::current();
        if !s.enabled || games.is_empty() || !supported() {
            if current.is_some() {
                recorder::stop();
            }
            keys::set(Vec::new(), "");
            changed(&mut last);
            continue;
        }
        // The game being recorded: still running, its window still open, the same settings.
        if let Some((t, _, _)) = &current {
            let alive = games.iter().any(|g| g.run_id == t.run_id) && !recorder::ended();
            let same = recorder::options() == Some(s.options());
            let front = front_game(&games);
            let switch = front.as_ref().is_some_and(|(g, _)| g.run_id != t.run_id);
            if alive && same && !switch {
                keys::set(crate::game::window::tree(t.pid), &s.key);
                changed(&mut last);
                continue;
            }
            recorder::stop();
        }
        // Another game, or the first: the one in front, else the newest with a window.
        let pick = front_game(&games).or_else(|| {
            games.iter().rev().find_map(|g| {
                let pids = crate::game::window::tree(g.pid);
                recorder::find_window(&pids).map(|w| (g.clone(), w))
            })
        });
        let Some((g, hwnd)) = pick else {
            keys::set(Vec::new(), "");
            changed(&mut last);
            continue;
        };
        // A game that couldn't be recorded is tried again after a while, not every two seconds.
        if failed_for.as_ref().is_some_and(|(run, at)| *run == g.run_id && now_ms() - at < 60_000) {
            continue;
        }
        let target = recorder::Target { hwnd, pid: g.pid, instance_id: g.instance_id.clone(), run_id: g.run_id.clone(), username: g.username.clone() };
        match recorder::start(target, s.options()) {
            Ok(()) => {
                failed_for = None;
                keys::set(crate::game::window::tree(g.pid), &s.key);
            }
            Err(e) => {
                eprintln!("[clips] couldn't record {}: {e:#}", g.instance_id);
                failed_for = Some((g.run_id.clone(), now_ms()));
                let err = crate::err_tr!("clips.recordFailed", "Couldn't record the game: {error}", error = e.to_string());
                emit("clips", serde_json::json!({ "state": "failed", "error": crate::core::text::error_payload(&err) }));
            }
        }
        changed(&mut last);
    }
}

/// The game in front, when it's one of the running games, with its window.
#[cfg(windows)]
fn front_game(games: &[crate::game::launch::GameProcess]) -> Option<(crate::game::launch::GameProcess, isize)> {
    use windows62::Win32::UI::WindowsAndMessaging::{GetAncestor, GetForegroundWindow, GetWindowThreadProcessId, GA_ROOT};
    // Safety: plain Win32 queries about the foreground window.
    let (root, pid) = unsafe {
        let fg = GetForegroundWindow();
        if fg.0.is_null() {
            return None;
        }
        let root = GetAncestor(fg, GA_ROOT);
        let root = if root.0.is_null() { fg } else { root };
        let mut pid = 0u32;
        GetWindowThreadProcessId(root, Some(&mut pid));
        (root.0 as isize, pid)
    };
    let g = games.iter().find(|g| crate::game::window::tree(g.pid).contains(&pid))?.clone();
    // The front window may be a small one of the game's (a crash dialog): the game's own window is recorded.
    let pids = crate::game::window::tree(g.pid);
    let w = recorder::find_window(&pids).unwrap_or(root);
    Some((g, w))
}

/// Tells the page when what's recorded changed (started, stopped, another game).
#[cfg_attr(not(windows), allow(dead_code))]
fn changed(last: &mut Option<Recording>) {
    let now = status().recording;
    let key = |r: &Option<Recording>| r.as_ref().map(|r| (r.run_id.clone(), r.since));
    if key(&now) != key(last) {
        emit("clipsStatus", status());
        *last = now;
    }
}

// ---------- Serving clips to the page ----------

/// The `clip` URI scheme: files of the clips folder (by name only), with byte ranges so the video player can seek.
pub fn serve(req: &tauri::http::Request<Vec<u8>>) -> tauri::http::Response<Vec<u8>> {
    use tauri::http::{header, Response, StatusCode};
    let bad = |code: StatusCode| Response::builder().status(code).body(Vec::new()).unwrap();
    let raw = req.uri().path().trim_start_matches('/');
    let Ok(name) = urlencoding::decode(raw) else { return bad(StatusCode::BAD_REQUEST) };
    let name = name.into_owned();
    let ok_name = !name.is_empty() && !name.contains(['/', '\\', ':']) && !name.starts_with('.') && !name.contains("..");
    let mime = if name.ends_with(".mp4") || name.ends_with(".MP4") {
        "video/mp4"
    } else if name.ends_with(".jpg") {
        "image/jpeg"
    } else {
        return bad(StatusCode::NOT_FOUND);
    };
    if !ok_name {
        return bad(StatusCode::NOT_FOUND);
    }
    let path = folder().join(&name);
    let Ok(mut f) = std::fs::File::open(&path) else { return bad(StatusCode::NOT_FOUND) };
    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    let range = req.headers().get(header::RANGE).and_then(|v| v.to_str().ok()).and_then(|v| parse_range(v, len));
    use std::io::{Read, Seek, SeekFrom};
    // At most 4 MB a request: the player asks for the rest as it needs it.
    const MAX: u64 = 4 * 1024 * 1024;
    let (start, end, partial) = match range {
        Some((a, b)) => (a, b.min(a + MAX - 1), true),
        None if mime == "video/mp4" && len > MAX => (0, MAX - 1, true),
        None => (0, len.saturating_sub(1), false),
    };
    let mut body = vec![0u8; if len == 0 { 0 } else { (end - start + 1) as usize }];
    if f.seek(SeekFrom::Start(start)).is_err() || f.read_exact(&mut body).is_err() {
        return bad(StatusCode::RANGE_NOT_SATISFIABLE);
    }
    let mut res = Response::builder()
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, body.len().to_string())
        .header(header::CACHE_CONTROL, "no-cache");
    if partial {
        res = res.status(StatusCode::PARTIAL_CONTENT).header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{len}"));
    }
    res.body(body).unwrap_or_else(|_| bad(StatusCode::INTERNAL_SERVER_ERROR))
}

/// "bytes=a-b", "bytes=a-" or "bytes=-n" for a file of `len` bytes; None when it doesn't fit.
fn parse_range(v: &str, len: u64) -> Option<(u64, u64)> {
    let spec = v.trim().strip_prefix("bytes=")?.split(',').next()?.trim();
    let (a, b) = spec.split_once('-')?;
    if len == 0 {
        return None;
    }
    let (start, end) = if a.is_empty() {
        let n: u64 = b.parse().ok()?;
        (len.saturating_sub(n), len - 1)
    } else {
        let start: u64 = a.parse().ok()?;
        let end = if b.is_empty() { len - 1 } else { b.parse::<u64>().ok()?.min(len - 1) };
        (start, end)
    };
    (start <= end && start < len).then_some((start, end))
}

// ---------- Requests ----------

pub async fn handle(channel: &str, args: Args) -> Result<Value> {
    match channel {
        "clips:settings" => json(settings().await),
        "clips:setSettings" => json(set_settings(args.raw(0)).await?),
        "clips:status" => json(status()),
        "clips:list" => json(list().await?),
        "clips:save" => json(save("button").await?),
        "clips:rename" => json(rename(&args.get::<String>(0)?, &args.get::<String>(1)?).await?),
        "clips:remove" => {
            remove(&args.get::<String>(0)?).await?;
            done()
        }
        "clips:trim" => json(trim(&args.get::<String>(0)?, args.get::<u64>(1)?, args.get::<u64>(2)?, args.get::<bool>(3).unwrap_or(false)).await?),
        "clips:reveal" => {
            let id = checked(&args.get::<String>(0)?)?;
            crate::core::shell::reveal(&folder().join(format!("{id}.mp4")))?;
            done()
        }
        "clips:openFolder" => {
            let dir = folder();
            tokio::fs::create_dir_all(&dir).await?;
            crate::core::shell::open_path(&dir)?;
            done()
        }
        "clips:pickFolder" => match crate::core::shell::pick_folder("Clips folder").await? {
            Some(p) => json(set_settings(serde_json::json!({ "folder": p.to_string_lossy() })).await?),
            None => json(settings().await),
        },
        "clips:setStrings" => {
            *STRINGS.lock().unwrap() = serde_json::from_value(args.raw(0)).ok();
            done()
        }
        _ => anyhow::bail!("Unknown request: {channel}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kills_deaths_and_advancements_are_noticed() {
        assert_eq!(detect("Zombie was slain by Steve", "Steve"), Some("kill"));
        assert_eq!(detect("Alex was shot by Steve using [Bow of Doom]", "Steve"), Some("kill"));
        assert_eq!(detect("§cAlex §7was slain by §aSteve§7!", "Steve"), Some("kill"));
        assert_eq!(detect("Alex drowned whilst trying to escape Steve", "Steve"), Some("kill"));
        assert_eq!(detect("Steve was slain by Zombie", "Steve"), Some("death"));
        assert_eq!(detect("Steve fell from a high place", "Steve"), Some("death"));
        assert_eq!(detect("Steve hit the ground too hard", "Steve"), Some("death"));
        assert_eq!(detect("Steve has made the advancement [Diamonds!]", "Steve"), Some("advancement"));
        assert_eq!(detect("[System] Steve has completed the challenge [How Did We Get Here?]", "Steve"), Some("advancement"));
        // Chat, other players, look-alike names, and "was" that isn't a death.
        assert_eq!(detect("<Steve> I was slain by Alex lol", "Steve"), None);
        assert_eq!(detect("Alex was slain by Zombie", "Steve"), None);
        assert_eq!(detect("Alex was slain by Steve2", "Steve"), None);
        assert_eq!(detect("Steve2 was slain by Zombie", "Steve"), None);
        assert_eq!(detect("Steve was promoted to Moderator", "Steve"), None);
        assert_eq!(detect("Steve joined the game", "Steve"), None);
        assert_eq!(detect("anything", ""), None);
    }

    #[test]
    fn byte_ranges_are_read_like_browsers_send_them() {
        assert_eq!(parse_range("bytes=0-", 1000), Some((0, 999)));
        assert_eq!(parse_range("bytes=100-199", 1000), Some((100, 199)));
        assert_eq!(parse_range("bytes=900-5000", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=-100", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=1000-", 1000), None);
        assert_eq!(parse_range("items=0-1", 1000), None);
        assert_eq!(parse_range("bytes=0-", 0), None);
    }

    #[test]
    fn settings_are_kept_to_what_the_page_offers() {
        let s = ClipSettings { seconds: 47, quality: "8k".into(), fps: 144, key: "Q".into(), ..ClipSettings::default() }.normalized();
        assert_eq!((s.seconds, s.quality.as_str(), s.fps, s.key.as_str()), (60, "1080p", 60, "F8"));
        let off = ClipSettings { key: String::new(), fps: 24, ..ClipSettings::default() }.normalized();
        assert_eq!((off.key.as_str(), off.fps), ("", 30));
        assert_eq!(bitrate(1080, 60), 15_000_000);
        assert_eq!(bitrate(720, 30), 6_000_000);
    }

    #[test]
    fn new_clip_names_are_plain_file_names() {
        let dir = std::env::temp_dir().join(format!("clipnames-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let a = new_name(&dir, "My: World/1.21 <test>");
        assert!(!a.contains([':', '/', '<', '>']), "{a}");
        std::fs::write(dir.join(format!("{a}.mp4")), b"x").unwrap();
        // The same second again: a different name.
        let b = new_name(&dir, "My: World/1.21 <test>");
        assert!(b != a || b.ends_with("(2)"));
        let _ = std::fs::remove_dir_all(&dir);
        assert!(checked("../evil").is_err());
        assert!(checked("a\\b").is_err());
    }
}
