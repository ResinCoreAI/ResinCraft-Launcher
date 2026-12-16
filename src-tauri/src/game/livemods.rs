//! Live mods (beta): changing a running game's mods without a restart, for the mods that allow it. With
//! Settings `live_mods`, Fabric, Forge and NeoForge games (`supported` versions) start with ResinCraft's own Java agent
//! (java/live-mods; nothing goes in the mods folder). It prints the port it listens on (127.0.0.1); when the mods
//! folder changes while the game runs (rejoin.rs notices), each change is tried live:
//!
//! - a new jar is added: its classes join the game and its main and client entrypoints run;
//! - a jar turned off (renamed to .disabled) or removed: its listeners come out of Fabric API's events;
//! - turned on again: they go back (or, if it was off when the game started, it's added);
//! - updated (a new version under the same name, or the old jar gone and a jar with the same mod id added): the
//!   loaded classes get the new version's code in place, as long as only method bodies changed.
//!
//! Only mods that leave Minecraft's own code alone can change live: no mixins, no access widener, no bundled jars,
//! plain entrypoints. A mod another loaded mod needs stays on. Whenever one change can't happen live, the restart card
//! (rejoin.rs) shows as before.
//!
//! Live mixin mods (beta, Settings `live_mixins`): the game runs on a JetBrains Runtime (java.rs), whose enhanced class
//! redefinition lets a class the game already loaded gain methods and fields. Then a mod with mixins can be added live
//! too: the agent registers its mixin configs and applies them to the loaded classes they target. Its bundled jars
//! must already be in the game. Turning such a mod off or updating it still needs the restart.

use std::collections::{HashMap, HashSet};
use std::io::{Read, Seek};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use anyhow::Result;
use serde::Serialize;
use serde_json::Value;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use crate::core::events::emit;
use crate::core::paths;
use crate::core::settings::Settings;
use crate::core::types::{Instance, LoaderType};

const AGENT: &[u8] = include_bytes!("../../java/live-mods/live-mods.jar");
/// What the agent prints once it listens (java/live-mods Agent.READY_LINE), then the port.
const READY_LINE: &str = "[ResinCraft] live mods on port ";
/// What it prints when a mod added live failed in the game and was taken out (Agent.GUARD_LINE), then the mod's path
/// and the error, tab-separated.
const GUARD_LINE: &str = "[ResinCraft] live mods turned off\t";

/// Every game started by this launcher gets the same token; only it can talk to the agent.
fn token() -> &'static str {
    static TOKEN: OnceLock<String> = OnceLock::new();
    TOKEN.get_or_init(|| uuid::Uuid::new_v4().simple().to_string())
}

/// Run id → the agent's port.
static PORTS: Mutex<Option<HashMap<String, u16>>> = Mutex::new(None);
/// Run id → what each jar in its mods folder says (file name → metadata): an update's old jar may be gone by the time
/// the new one is seen, and its mod id is what pairs the two.
static METAS: Mutex<Option<HashMap<String, HashMap<String, ModMeta>>>> = Mutex::new(None);

fn metas<R>(f: impl FnOnce(&mut HashMap<String, HashMap<String, ModMeta>>) -> R) -> R {
    f(METAS.lock().unwrap().get_or_insert_with(HashMap::new))
}

/// Runs started with live mixin mods (beta).
static MIXIN_RUNS: Mutex<Option<HashSet<String>>> = Mutex::new(None);

fn mixin_run(run_id: &str) -> bool {
    MIXIN_RUNS.lock().unwrap().as_ref().is_some_and(|s| s.contains(run_id))
}

/// A game with the agent started: notes what its mods are (in the background), and whether mods with mixins may be
/// added live (`mixins`: live mixin mods were on).
pub fn started(run_id: &str, instance_id: &str, mixins: bool) {
    {
        let mut runs = MIXIN_RUNS.lock().unwrap();
        let runs = runs.get_or_insert_with(HashSet::new);
        if mixins {
            runs.insert(run_id.to_string());
        } else {
            runs.remove(run_id);
        }
    }
    let (run_id, dir) = (run_id.to_string(), paths::game_dir(instance_id).join("mods"));
    tokio::task::spawn_blocking(move || {
        let found: HashMap<String, ModMeta> = std::fs::read_dir(&dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let name = e.file_name().to_string_lossy().into_owned();
                name.to_ascii_lowercase().ends_with(".jar").then(|| meta_of(&e.path()).map(|m| (name, m))).flatten()
            })
            .collect();
        metas(|m| m.entry(run_id).or_default().extend(found));
    });
}

fn ports<R>(f: impl FnOnce(&mut HashMap<String, u16>) -> R) -> R {
    f(PORTS.lock().unwrap().get_or_insert_with(HashMap::new))
}

/// Whether this launch gets the agent: live mods are on (the instance's own choice, else Settings), and it's Fabric
/// on Minecraft 1.21 or newer.
pub fn wanted(inst: &Instance, settings: &Settings) -> bool {
    inst.live_mods.unwrap_or(settings.live_mods) && supported(inst.loader, &inst.mc_version)
}

/// Whether this launch gets the agent only for a streamer's TikTok actions (Settings → Streaming → TikTok actions,
/// target "this game"): live mods are off, but the agent's command request is how an action reaches the open world.
/// Such a run's port stays out of every live-mods path (`port`), so its mods never change live.
pub fn stream_wanted(inst: &Instance, settings: &Settings) -> bool {
    !wanted(inst, settings) && supported(inst.loader, &inst.mc_version) && crate::stream::tiktok::wants_game_agent()
}

/// Runs whose agent is only there for TikTok actions (`stream_wanted`).
static STREAM_ONLY: Mutex<Option<HashSet<String>>> = Mutex::new(None);

/// A game started with the agent for TikTok actions only.
pub fn started_for_stream(run_id: &str) {
    STREAM_ONLY.lock().unwrap().get_or_insert_with(HashSet::new).insert(run_id.to_string());
}

fn stream_only(run_id: &str) -> bool {
    STREAM_ONLY.lock().unwrap().as_ref().is_some_and(|s| s.contains(run_id))
}

/// Runs one TikTok action's command in the open world of a running game with the agent, as the world's console does.
/// The caller (stream/tiktok) has checked it against the streamer's allow-list. Ok when a game took it; Err with
/// "no-game" (no game with the agent runs) or "no-world" (none has a world of its own open: the title screen, or
/// someone else's server).
pub async fn stream_command(text: &str) -> Result<(), String> {
    if text.is_empty() || text.contains(['\n', '\r', '\t']) {
        return Err("bad-request".into());
    }
    let all: Vec<u16> = ports(|m| m.values().copied().collect());
    if all.is_empty() {
        return Err("no-game".into());
    }
    let mut why = String::from("no-world");
    for p in all {
        match ask(p, &["stream", text]).await {
            Ok(a) if a == "ok" => return Ok(()),
            Ok(a) => why = a.trim_start_matches("fail\t").to_string(),
            Err(e) => why = e.to_string(),
        }
    }
    Err(why)
}

/// Whether this launch also gets live mixin mods (beta; the instance's own choice, else Settings): it runs on a
/// JetBrains Runtime.
pub fn mixins_wanted(inst: &Instance, settings: &Settings) -> bool {
    inst.live_mixins.unwrap_or(settings.live_mixins) && wanted(inst, settings)
}

/// Whether the game folder's mods include Fabric API (turned on).
pub fn has_fabric_api(game: &Path) -> bool {
    std::fs::read_dir(game.join("mods")).into_iter().flatten().flatten().any(|e| {
        let n = e.file_name().to_string_lossy().to_lowercase();
        n.starts_with("fabric-api") && n.ends_with(".jar")
    })
}

/// Fabric from Minecraft 1.20, Forge from 1.19, NeoForge from 1.21: the versions the agent was tried on.
fn supported(loader: LoaderType, mc: &str) -> bool {
    let from = match loader {
        LoaderType::Fabric => 20,
        LoaderType::Forge => 19,
        LoaderType::Neoforge => 21,
        _ => return false,
    };
    let mut parts = mc.split(['.', '-', ' ']).map(|p| p.parse::<u32>().ok());
    match (parts.next().flatten(), parts.next().flatten()) {
        (Some(1), Some(minor)) => minor >= from,
        (Some(major), _) => major >= 26,
        _ => false,
    }
}

/// JetBrains Runtime's enhanced class redefinition: with it, a live update may also add or remove methods and fields
/// (the plain JVM only swaps method bodies, and such an update waits for a restart).
const ENHANCED: &str = "-XX:+AllowEnhancedClassRedefinition";

/// Java homes checked for ENHANCED (the java binary → whether it took the flag).
static ENHANCED_OK: Mutex<Option<HashMap<PathBuf, bool>>> = Mutex::new(None);

/// ENHANCED when the game's Java is a JetBrains Runtime that has it. Only a JetBrains build is tried (its `release`
/// file says so), once per Java: an unknown -XX flag would stop the game from starting.
pub fn enhanced_argument(java: &Path) -> Option<String> {
    let home = java.parent()?.parent()?;
    let release = std::fs::read_to_string(home.join("release")).ok()?;
    if !jetbrains(&release) {
        return None;
    }
    let known = ENHANCED_OK.lock().unwrap().as_ref().and_then(|m| m.get(java).copied());
    let ok = known.unwrap_or_else(|| {
        let mut cmd = std::process::Command::new(java);
        cmd.args([ENHANCED, "-version"]).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(super::java::CREATE_NO_WINDOW);
        }
        let ok = cmd.status().is_ok_and(|s| s.success());
        ENHANCED_OK.lock().unwrap().get_or_insert_with(HashMap::new).insert(java.to_path_buf(), ok);
        ok
    });
    ok.then(|| ENHANCED.to_string())
}

fn jetbrains(release: &str) -> bool {
    release.lines().any(|l| l.starts_with("IMPLEMENTOR=") && l.contains("JetBrains"))
}

/// The JVM argument that loads the agent (written to the cache when missing or changed).
pub fn agent_argument() -> Result<String> {
    let path = paths::cache().join("live-mods.jar");
    if std::fs::read(&path).ok().as_deref() != Some(AGENT) {
        std::fs::create_dir_all(paths::cache())?;
        std::fs::write(&path, AGENT)?;
    }
    Ok(format!("-javaagent:{}={}", super::mojang::plain(&path), token()))
}

/// Every line of a game's log: the agent's port, once, and mods it took out after they failed.
pub fn line(run_id: &str, text: &str) {
    if let Some(port) = port_in(text) {
        ports(|m| m.insert(run_id.to_string(), port));
    }
    if let Some((path, why)) = guard_in(text) {
        failed(run_id, path, why);
    }
}

fn guard_in(text: &str) -> Option<(String, String)> {
    if text.contains("[CHAT]") {
        return None;
    }
    let (_, rest) = text.split_once(GUARD_LINE)?;
    let (path, why) = rest.split_once('\t')?;
    Some((path.to_string(), why.trim().to_string()))
}

/// What the UI is told when a mod added live failed in the game: it was taken out, and its file turned off.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FailedEvent {
    pub instance_id: String,
    pub run_id: String,
    pub file: String,
    pub reason: String,
}

/// A mod added live failed in the game (the agent took its listeners out): its file is turned off, so the next start
/// doesn't load it, and the UI says why.
fn failed(run_id: &str, path: String, reason: String) {
    let Some(run) = super::launch::runs().into_iter().find(|r| r.run_id == run_id) else { return };
    // Only a mod in this instance's mods folder (the agent's paths are lowercase on Windows).
    let dir = paths::game_dir(&run.instance_id).join("mods");
    let wanted = Path::new(&path).file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    if !wanted.ends_with(".jar") {
        return;
    }
    let file = std::fs::read_dir(&dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .find(|n| n.to_lowercase() == wanted);
    let Some(file) = file else { return };
    let (instance_id, run_id) = (run.instance_id.clone(), run_id.to_string());
    tokio::spawn(async move {
        if let Err(e) = crate::content::modrinth::toggle_content(&instance_id, crate::core::types::ContentKind::Mod, &file).await {
            eprintln!("[live mods] couldn't turn off {file}: {e:#}");
        }
        emit("liveModFailed", FailedEvent { instance_id, run_id, file, reason });
    });
}

fn port_in(text: &str) -> Option<u16> {
    if text.contains("[CHAT]") {
        return None;
    }
    let (_, rest) = text.split_once(READY_LINE)?;
    rest.trim().parse().ok()
}

pub fn exited(run_id: &str) {
    ports(|m| m.remove(run_id));
    if let Some(runs) = STREAM_ONLY.lock().unwrap().as_mut() {
        runs.remove(run_id);
    }
    if let Some(runs) = MIXIN_RUNS.lock().unwrap().as_mut() {
        runs.remove(run_id);
    }
    metas(|m| m.remove(run_id));
}

/// The agent's port for live mods: none for a run that only has it for TikTok actions.
fn port(run_id: &str) -> Option<u16> {
    if stream_only(run_id) {
        return None;
    }
    ports(|m| m.get(run_id).copied())
}

/// For the launcher's own checks (examples/check_liveassets.rs): runs a command in the open world of every game with
/// the agent, as its server's console does. The agent only takes it while RESIN_LIVEMODS_TEST is set for the game.
pub async fn test_command(text: &str) -> Vec<String> {
    let all: Vec<u16> = ports(|m| m.values().copied().collect());
    let mut out = Vec::new();
    for p in all {
        out.push(ask(p, &["command", text]).await.unwrap_or_else(|e| format!("fail\t{e}")));
    }
    out
}

/// What the UI is told when mods changed live.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LiveEvent {
    pub instance_id: String,
    pub run_id: String,
    /// The files that changed (as they're named now).
    pub files: Vec<String>,
}

/// What a mod's fabric.mod.json says, as far as live changes go.
#[derive(Debug, Clone, Default, PartialEq)]
struct ModMeta {
    id: String,
    depends: Vec<String>,
    main: Vec<String>,
    client: Vec<String>,
    /// Leaves Minecraft's code alone, so it can be added or turned off live.
    live: bool,
    /// Its client mixin configs (fabric.mod.json `mixins`, server-only ones left out).
    mixins: Vec<String>,
    /// The mod ids of the jars bundled in it (`jars`).
    nested: Vec<String>,
    /// Can be added live when live mixin mods are on: like `live`, but mixins, bundled jars, an access widener and
    /// preLaunch entrypoints are allowed.
    mixin_live: bool,
    /// Its access widener (or class tweaker) file in the jar.
    widener: Option<String>,
    /// Its preLaunch entrypoints, run first when it's added live with mixins.
    pre_launch: Vec<String>,
}

fn meta_of_json(text: &str) -> Option<ModMeta> {
    let v: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    let id = v.get("id")?.as_str()?.to_string();
    let depends = v.get("depends").and_then(Value::as_object).map(|o| o.keys().cloned().collect()).unwrap_or_default();
    let not_empty = |key: &str| v.get(key).is_some_and(|x| !(x.is_null() || x.as_array().is_some_and(Vec::is_empty)));
    // Entries are a config's name, or {"config": name, "environment": "client" | "server" | "*"}.
    let mixins: Vec<String> = v
        .get("mixins")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|m| match m {
            Value::String(c) => Some(c.clone()),
            Value::Object(o) if o.get("environment").and_then(Value::as_str) != Some("server") => o.get("config").and_then(Value::as_str).map(str::to_string),
            _ => None,
        })
        .collect();
    let widener = ["accessWidener", "classTweaker"].iter().find_map(|k| v.get(*k).and_then(Value::as_str)).map(str::to_string);
    let mut live = v.get("environment").and_then(Value::as_str) != Some("server");
    // Entrypoints with the default adapter: a class name, or "Class::member" (a method or a static field), which the agent
    // runs as Fabric does. Another adapter's (Kotlin's) can't be run here.
    let mut entry = |key: &str| -> Vec<String> {
        let mut out = Vec::new();
        for e in v.pointer(&format!("/entrypoints/{key}")).and_then(Value::as_array).into_iter().flatten() {
            let value = match e {
                Value::String(s) => Some(s.as_str()),
                Value::Object(o) if o.get("adapter").and_then(Value::as_str).is_none_or(|a| a == "default") => o.get("value").and_then(Value::as_str),
                _ => None,
            };
            match value {
                Some(s) => out.push(s.to_string()),
                _ => live = false,
            }
        }
        out
    };
    let (main, client, pre_launch) = (entry("main"), entry("client"), entry("preLaunch"));
    let mixin_live = live;
    let live = live && widener.is_none() && !not_empty("mixins") && !not_empty("jars");
    Some(ModMeta { id, depends, main, client, live, mixins, nested: Vec::new(), mixin_live, widener, pre_launch })
}

fn meta_in<R: Read + Seek>(zip: &mut zip::ZipArchive<R>) -> Option<ModMeta> {
    let mut text = String::new();
    zip.by_name("fabric.mod.json").ok()?.read_to_string(&mut text).ok()?;
    let mut meta = meta_of_json(&text)?;
    // The mods bundled in it: what it brings has to be in the game already for it to be added live.
    let files: Vec<String> = serde_json::from_str::<Value>(text.trim_start_matches('\u{feff}'))
        .ok()
        .and_then(|v| v.get("jars").and_then(Value::as_array).cloned())
        .into_iter()
        .flatten()
        .filter_map(|j| j.get("file").and_then(Value::as_str).map(str::to_string))
        .collect();
    for f in files {
        let mut bytes = Vec::new();
        let read = zip.by_name(&f).ok().and_then(|mut e| e.read_to_end(&mut bytes).ok());
        let inner = read.and_then(|_| zip::ZipArchive::new(std::io::Cursor::new(bytes)).ok());
        match inner.and_then(|mut z| meta_in(&mut z)) {
            Some(m) => meta.nested.push(m.id),
            // A bundled jar that isn't a mod we can read: it can't be checked, so not live.
            None => meta.mixin_live = false,
        }
    }
    Some(meta)
}

fn meta_of(path: &Path) -> Option<ModMeta> {
    let file = std::fs::File::open(path).ok()?;
    meta_in(&mut zip::ZipArchive::new(file).ok()?)
}

/// One change to the mods folder.
#[derive(Debug, PartialEq)]
enum Change {
    /// A jar that wasn't there (or was off when the game started).
    Add(String),
    /// A jar turned off (now `name.disabled`) or removed.
    Off { jar: String, now: Option<String> },
    /// A jar turned back on from `name.disabled`.
    On(String),
    /// A jar whose contents changed: an update.
    Updated(String),
}

/// What is asked of the game: the folder's changes, with an old jar removed and a new one with the same mod id added
/// made into one update.
#[derive(Debug, PartialEq)]
enum Step {
    Change(Change),
    Update { old: String, new: String },
}

/// Pairs removed jars with added ones of the same mod id (`id_of` reads it; None: unknown) into updates.
fn steps(list: Vec<Change>, id_of: impl Fn(&str) -> Option<String>) -> Vec<Step> {
    let mut added: Vec<(String, Option<String>)> =
        list.iter().filter_map(|c| if let Change::Add(n) = c { Some((n.clone(), id_of(n))) } else { None }).collect();
    let mut out = Vec::new();
    for c in list {
        match c {
            Change::Off { jar, now: None } => {
                let id = id_of(&jar);
                match added.iter().position(|(_, a)| a.is_some() && *a == id) {
                    Some(i) => {
                        let (new, _) = added.remove(i);
                        out.push(Step::Update { old: jar, new });
                    }
                    None => out.push(Step::Change(Change::Off { jar, now: None })),
                }
            }
            Change::Updated(n) => out.push(Step::Update { old: n.clone(), new: n }),
            Change::Add(n) if !added.iter().any(|(a, _)| *a == n) => {}
            other => out.push(Step::Change(other)),
        }
    }
    out
}

/// Puts the added jars in the order they need each other: a mod the store adds together with what it needs (Mod Menu
/// and Text Placeholder API) is asked for after those, whatever the files are called. The other steps stay first.
fn in_need_order(list: Vec<Step>, meta: impl Fn(&str) -> Option<ModMeta>) -> Vec<Step> {
    let (mut adds, mut out): (Vec<Step>, Vec<Step>) = (Vec::new(), Vec::new());
    for s in list {
        match s {
            Step::Change(Change::Add(_)) => adds.push(s),
            other => out.push(other),
        }
    }
    let name = |s: &Step| if let Step::Change(Change::Add(n)) = s { n.clone() } else { String::new() };
    let metas: HashMap<String, ModMeta> = adds.iter().filter_map(|s| meta(&name(s)).map(|m| (name(s), m))).collect();
    while !adds.is_empty() {
        let waiting: HashSet<&str> = adds.iter().filter_map(|s| metas.get(&name(s)).map(|m| m.id.as_str())).collect();
        // The first one that needs none of the others still waiting (the first of all when they need each other in a ring).
        let next = adds
            .iter()
            .position(|s| {
                metas.get(&name(s)).is_none_or(|m| !m.depends.iter().chain(m.nested.iter()).any(|d| *d != m.id && waiting.contains(d.as_str())))
            })
            .unwrap_or(0);
        out.push(adds.remove(next));
    }
    out
}

/// What changed between two looks at the mods folder (name and size of each file); files that aren't mods are left out.
fn changes(before: &[(String, u64)], after: &[(String, u64)]) -> Vec<Change> {
    let b: HashMap<&str, u64> = before.iter().map(|(n, s)| (n.as_str(), *s)).collect();
    let a: HashMap<&str, u64> = after.iter().map(|(n, s)| (n.as_str(), *s)).collect();
    let jar = |n: &str| n.to_ascii_lowercase().ends_with(".jar");
    let mut out = Vec::new();
    for (n, s) in &a {
        match b.get(n) {
            Some(old) if old != s && jar(n) => out.push(Change::Updated(n.to_string())),
            Some(_) => {}
            None if jar(n) => {
                let was_off = format!("{n}.disabled");
                out.push(if b.contains_key(was_off.as_str()) { Change::On(n.to_string()) } else { Change::Add(n.to_string()) });
            }
            None => {}
        }
    }
    for n in b.keys().filter(|n| jar(n) && !a.contains_key(*n)) {
        let now = format!("{n}.disabled");
        out.push(Change::Off { jar: n.to_string(), now: a.contains_key(now.as_str()).then_some(now) });
    }
    // A .disabled file appearing or going on its own is a mod that isn't loaded: nothing to do.
    out.sort_by_key(|c| match c {
        Change::Off { .. } => 0,
        Change::On(_) => 1,
        Change::Add(_) => 2,
        Change::Updated(_) => 3,
    });
    out
}

/// Asks the agent one thing; `Ok(answer)` is what it said ("ok" or "fail\t…").
async fn ask(port: u16, fields: &[&str]) -> Result<String> {
    let mut s = tokio::time::timeout(Duration::from_secs(3), tokio::net::TcpStream::connect(("127.0.0.1", port))).await??;
    let line = format!("{}\t{}\n", token(), fields.join("\t"));
    s.write_all(line.as_bytes()).await?;
    let mut answer = String::new();
    tokio::time::timeout(Duration::from_secs(30), BufReader::new(s).read_line(&mut answer)).await??;
    Ok(answer.trim_end().to_string())
}

/// Tries to apply what changed in the mods folder to the running game. Ok with the files changed live, or Err with
/// why the restart is needed (some changes may have happened by then; the restart sorts that out).
pub async fn apply(instance_id: &str, run_id: &str, before: &[(String, u64)], after: &[(String, u64)]) -> Result<Vec<String>, String> {
    let port = port(run_id).ok_or("no agent")?;
    let mixins = mixin_run(run_id);
    let dir = paths::game_dir(instance_id).join("mods");
    // A name the watcher sees may be a held change's (content/held.rs): the file is still under its old name.
    let file = |name: &str| dir.join(crate::content::held::on_disk(instance_id, "mods", name));
    // What each jar is: as noted when the game started, else read now.
    let known: HashMap<String, ModMeta> = metas(|m| m.get(run_id).cloned().unwrap_or_default());
    let mut fresh: HashMap<String, ModMeta> = HashMap::new();
    for (n, _) in after.iter().chain(before.iter()) {
        if n.to_ascii_lowercase().ends_with(".jar") && !fresh.contains_key(n) {
            if let Some(m) = read(&file(n)).await {
                fresh.insert(n.clone(), m);
            }
        }
    }
    let meta = |n: &str| fresh.get(n).or_else(|| known.get(n)).cloned();
    let list = in_need_order(steps(changes(before, after), |n| meta(n).map(|m| m.id)), |n| meta(n));
    // Mods the game has on: whatever another one needs can't go off.
    let needed: HashSet<String> = {
        let files: Vec<PathBuf> = after.iter().filter(|(n, _)| n.to_ascii_lowercase().ends_with(".jar")).map(|(n, _)| file(n)).collect();
        tokio::task::spawn_blocking(move || {
            files
                .iter()
                .filter_map(|f| meta_of(f))
                .flat_map(|m| m.depends)
                .collect()
        })
        .await
        .unwrap_or_default()
    };
    let mut done = Vec::new();
    // An added mod that needs one still waiting in the list (the agent answers "needs": a NeoForge mod's needs are
    // read by the game) goes to the end; `waited` counts those in a row, so a mod that needs one that isn't coming ends.
    let mut list: std::collections::VecDeque<Step> = list.into();
    let mut waited = 0;
    while let Some(step) = list.pop_front() {
        let change = match step {
            Step::Change(c) => c,
            Step::Update { old, new } => {
                // The old version as the game loaded it: noted at start (the same name now holds the new one).
                let was = known.get(&old).cloned().or_else(|| (old != new).then(|| meta(&old)).flatten());
                let now = meta(&new);
                let (Some(was), Some(now)) = (was, now) else { return Err(format!("updated {new}")) };
                if !was.live || !now.live || was.id != now.id {
                    return Err(format!("updated {new}"));
                }
                let reply = ask(port, &["update", &path_of(&dir.join(&old)), &path_of(&file(&new)), &now.id]).await;
                match reply {
                    Ok(a) if a == "ok" => {
                        metas(|m| {
                            let run = m.entry(run_id.to_string()).or_default();
                            run.remove(&old);
                            run.insert(new.clone(), now);
                        });
                        done.push(new);
                        continue;
                    }
                    Ok(a) => return Err(format!("{new}: {}", a.trim_start_matches("fail\t"))),
                    Err(e) => return Err(format!("{new}: {e}")),
                }
            }
        };
        let (file, reply) = match change {
            Change::Updated(n) => return Err(format!("updated {n}")),
            Change::Off { jar, now } => {
                let Some(now) = now else { return Err(format!("removed {jar}")) };
                let meta = read(&file(&now)).await.ok_or_else(|| format!("unreadable {now}"))?;
                if !meta.live || needed.contains(&meta.id) {
                    return Err(format!("can't turn off {jar}"));
                }
                (now, ask(port, &["disable", &path_of(&dir.join(&jar))]).await)
            }
            Change::On(n) => {
                let path = path_of(&dir.join(&n));
                match ask(port, &["enable", &path]).await {
                    // Off since the game started: it was never loaded, so it's added now.
                    Ok(a) if a == "fail\tunknown" => {
                        let r = add(port, &file(&n), mixins).await;
                        (n, r)
                    }
                    other => (n, other),
                }
            }
            Change::Add(n) => {
                let r = add(port, &file(&n), mixins).await;
                if r.as_ref().is_ok_and(|a| a.starts_with("fail\tneeds\t")) && waited < list.len() {
                    waited += 1;
                    list.push_back(Step::Change(Change::Add(n)));
                    continue;
                }
                waited = 0;
                if let (Ok(a), Some(m)) = (&r, meta(&n)) {
                    if a == "ok" {
                        metas(|all| all.entry(run_id.to_string()).or_default().insert(n.clone(), m));
                    }
                }
                (n, r)
            }
        };
        match reply {
            Ok(a) if a == "ok" => done.push(file),
            Ok(a) => return Err(format!("{file}: {}", a.trim_start_matches("fail\t"))),
            Err(e) => return Err(format!("{file}: {e}")),
        }
    }
    Ok(done)
}

/// Several changes at once (mods and resource packs): the agent holds back the game's reloads until `flush`, which does
/// each once for all of them. False when there's no agent to ask.
pub async fn hold(run_id: &str) -> bool {
    let Some(port) = port(run_id) else { return false };
    ask(port, &["hold", "-"]).await.is_ok_and(|a| a == "ok")
}

/// The reloads held back since `hold`, once each.
pub async fn flush(run_id: &str) {
    if let Some(port) = port(run_id) {
        if let Err(e) = ask(port, &["flush", "-"]).await {
            eprintln!("[live mods] {run_id}: flush: {e}");
        }
    }
}

/// Switches on resource packs just put in the game's resourcepacks folder (file or folder names), on top of the
/// others. Ok with the ones that are on now, or Err when the game couldn't be asked.
pub async fn packs(run_id: &str, names: &[String]) -> Result<Vec<String>, String> {
    let port = port(run_id).ok_or("no agent")?;
    let answer = ask(port, &["packs", &names.join(",")]).await.map_err(|e| e.to_string())?;
    let rest = answer.strip_prefix("ok").ok_or_else(|| answer.trim_start_matches("fail\t").to_string())?;
    let missing: Vec<&str> = rest.strip_prefix("\tmissing\t").map(|m| m.split(',').collect()).unwrap_or_default();
    Ok(names.iter().filter(|n| !missing.contains(&n.as_str())).cloned().collect())
}

async fn read(path: &Path) -> Option<ModMeta> {
    let path = path.to_path_buf();
    tokio::task::spawn_blocking(move || meta_of(&path)).await.ok().flatten()
}

/// Asks the agent to add the mod at `path`; with `mixins` (live mixin mods are on for this run), a mod with mixins too,
/// as long as the mods bundled in it are in the game already (they're sent as dependencies, which the agent checks).
///
/// A mod bundled in it that the game doesn't have yet (the agent answers "needs" with its id) is taken out of the jar
/// and added first, as Fabric Loader does at a start; then the mod is asked for again.
async fn add(port: u16, path: &Path, mixins: bool) -> Result<String> {
    let Some(meta) = read(path).await else {
        // A NeoForge or Forge mod: the agent reads the jar with the loader's own reader and answers what it needs.
        let jar = path.to_path_buf();
        if tokio::task::spawn_blocking(move || is_neoforge_mod(&jar)).await.unwrap_or(false) {
            return ask(port, &["add", &path_of(path)]).await;
        }
        return Ok("fail\tnot-live".into());
    };
    if add_configs(&meta, mixins).is_none() {
        return Ok("fail\tnot-live".into());
    }
    let fields = add_request(&path_of(path), &meta);
    // Each round adds one bundled mod, so it ends.
    for _ in 0..=meta.nested.len() {
        let reply = ask(port, &fields.iter().map(String::as_str).collect::<Vec<_>>()).await?;
        let Some(id) = reply.strip_prefix("fail\tneeds\t").filter(|id| meta.nested.iter().any(|n| n == id)) else {
            return Ok(reply);
        };
        let (jar, wanted, dir) = (path.to_path_buf(), id.to_string(), nested_dir(port));
        let Some(inner) = tokio::task::spawn_blocking(move || take_nested(&jar, &wanted, &dir)).await.ok().flatten() else {
            return Ok(reply);
        };
        match Box::pin(add(port, &inner, mixins)).await? {
            a if a == "ok" || a == "fail\tloaded" => {}
            a => return Ok(a),
        }
    }
    Ok("fail\tnot-live".into())
}

/// Whether the jar is a mod for NeoForge or Forge (it has a neoforge.mods.toml or a mods.toml).
fn is_neoforge_mod(path: &Path) -> bool {
    std::fs::File::open(path)
        .ok()
        .and_then(|f| zip::ZipArchive::new(f).ok())
        .is_some_and(|mut z| z.by_name("META-INF/neoforge.mods.toml").is_ok() || z.by_name("META-INF/mods.toml").is_ok())
}

/// Where bundled mods taken out of their jars wait for a running game (the agent makes its own copy; a start loads
/// them from the jar itself).
fn nested_dir(port: u16) -> PathBuf {
    std::env::temp_dir().join("resincraft-live-nested").join(port.to_string())
}

/// Writes the mod with `id` bundled in the jar at `path` (fabric.mod.json `jars`) into `dir`; None when there is none.
fn take_nested(path: &Path, id: &str, dir: &Path) -> Option<PathBuf> {
    let mut zip = zip::ZipArchive::new(std::fs::File::open(path).ok()?).ok()?;
    let mut text = String::new();
    zip.by_name("fabric.mod.json").ok()?.read_to_string(&mut text).ok()?;
    let v: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    for f in v.get("jars")?.as_array()?.iter().filter_map(|j| j.get("file").and_then(Value::as_str)) {
        let mut bytes = Vec::new();
        if zip.by_name(f).ok().and_then(|mut e| e.read_to_end(&mut bytes).ok()).is_none() {
            continue;
        }
        let inner = zip::ZipArchive::new(std::io::Cursor::new(&bytes)).ok().and_then(|mut z| meta_in(&mut z));
        if inner.is_some_and(|m| m.id == id) {
            std::fs::create_dir_all(dir).ok()?;
            let out = dir.join(Path::new(f).file_name()?);
            std::fs::write(&out, &bytes).ok()?;
            return Some(out);
        }
    }
    None
}

/// The agent's add request: a plain mod's six fields, and for one that changes Minecraft's code (live mixin mods)
/// also its mixin configs, its access widener file and its preLaunch entrypoints.
fn add_request(path: &str, meta: &ModMeta) -> Vec<String> {
    let depends: Vec<&str> = meta.depends.iter().chain(meta.nested.iter()).map(String::as_str).collect();
    let mut f = vec!["add".to_string(), path.to_string(), meta.id.clone(), depends.join(","), meta.main.join(","), meta.client.join(",")];
    if !meta.live {
        f.extend([meta.mixins.join(","), meta.widener.clone().unwrap_or_default(), meta.pre_launch.join(",")]);
    }
    f
}

/// The mixin configs to send with an add: none for a plain mod, its configs for a mod that changes Minecraft's code
/// (mixins, an access widener) when that's allowed; None when the mod can't be added live.
fn add_configs(meta: &ModMeta, mixins: bool) -> Option<Vec<String>> {
    if meta.live {
        Some(Vec::new())
    } else if mixins && meta.mixin_live {
        Some(meta.mixins.clone())
    } else {
        None
    }
}

fn path_of(p: &Path) -> String {
    super::mojang::plain(&PathBuf::from(p))
}

/// Tells the UI what changed live.
pub fn announce(instance_id: &str, run_id: &str, files: Vec<String>) {
    emit("liveMods", LiveEvent { instance_id: instance_id.to_string(), run_id: run_id.to_string(), files });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn files(list: &[(&str, u64)]) -> Vec<(String, u64)> {
        list.iter().map(|(n, s)| (n.to_string(), *s)).collect()
    }

    #[test]
    fn an_instance_can_choose_its_own_live_mods() {
        let inst = |extra: serde_json::Value| -> Instance {
            let mut v = serde_json::json!({ "id": "i", "name": "i", "mcVersion": "1.21.1", "loader": "fabric", "color": "#000000", "createdAt": 0 });
            v.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            serde_json::from_value(v).unwrap()
        };
        let mut on = Settings::default();
        on.live_mods = true;
        on.live_mixins = true;
        let off = Settings::default();
        // Unset follows Settings.
        assert!(wanted(&inst(serde_json::json!({})), &on) && mixins_wanted(&inst(serde_json::json!({})), &on));
        assert!(!wanted(&inst(serde_json::json!({})), &off));
        // Its own choice wins either way.
        assert!(!wanted(&inst(serde_json::json!({ "liveMods": false })), &on));
        assert!(wanted(&inst(serde_json::json!({ "liveMods": true })), &off));
        assert!(!mixins_wanted(&inst(serde_json::json!({ "liveMods": true })), &off));
        assert!(mixins_wanted(&inst(serde_json::json!({ "liveMods": true, "liveMixins": true })), &off));
        assert!(!mixins_wanted(&inst(serde_json::json!({ "liveMixins": false })), &on));
        // Live mixin mods without live mods: neither.
        assert!(!mixins_wanted(&inst(serde_json::json!({ "liveMods": false, "liveMixins": true })), &on));
    }

    #[test]
    fn mixin_mods_are_live_only_with_the_beta() {
        let m = meta_of_json(
            r#"{"id":"x","mixins":["x.mixins.json",{"config":"x.client.json","environment":"client"},{"config":"x.server.json","environment":"server"}]}"#,
        )
        .unwrap();
        assert!(!m.live && m.mixin_live);
        assert_eq!(m.mixins, ["x.mixins.json", "x.client.json"]);
        assert_eq!(add_configs(&m, false), None);
        assert_eq!(add_configs(&m, true), Some(vec!["x.mixins.json".to_string(), "x.client.json".to_string()]));
        // A plain mod goes as before, beta or not.
        let plain = meta_of_json(r#"{"id":"p"}"#).unwrap();
        assert_eq!(add_configs(&plain, false), Some(vec![]));
        // An access widener and a preLaunch step: only with the beta, and sent along.
        let wide = meta_of_json(r#"{"id":"w","mixins":["w.json"],"accessWidener":"w.accesswidener","entrypoints":{"preLaunch":["w.Pre"]}}"#).unwrap();
        assert!(!wide.live && wide.mixin_live);
        assert_eq!(add_configs(&wide, false), None);
        assert_eq!(add_request("/m.jar", &wide)[6..], ["w.json", "w.accesswidener", "w.Pre"]);
        assert_eq!(add_request("/p.jar", &plain).len(), 6);
    }

    #[test]
    fn only_a_jetbrains_runtime_is_tried() {
        assert!(jetbrains("JAVA_VERSION=\"21.0.5\"\nIMPLEMENTOR=\"JetBrains s.r.o.\"\n"));
        assert!(!jetbrains("IMPLEMENTOR=\"Eclipse Adoptium\"\nJAVA_VERSION=\"21\"\n"));
        // An Adoptium Java can't take the flag, and a missing release file is no JetBrains build.
        assert_eq!(enhanced_argument(Path::new("C:/nowhere/bin/java.exe")), None);
    }

    #[test]
    fn failed_mods_are_read_from_the_guard_line() {
        let line = "[12:00:00] [Render thread/INFO]: [STDOUT]: [ResinCraft] live mods turned off\tc:\\mc\\mods\\x.jar\tNullPointerException: boom";
        assert_eq!(guard_in(line), Some((r"c:\mc\mods\x.jar".to_string(), "NullPointerException: boom".to_string())));
        assert_eq!(guard_in("[CHAT] <Bob> [ResinCraft] live mods turned off\tx.jar\tno"), None);
        assert_eq!(guard_in("[ResinCraft] live mods on port 5"), None);
    }

    #[test]
    fn added_mods_are_asked_for_after_what_they_need() {
        let meta = |n: &str| -> Option<ModMeta> {
            let (id, depends, nested): (&str, &[&str], &[&str]) = match n {
                "modmenu.jar" => ("modmenu", &["fabric-api"], &["placeholder-api"]),
                "placeholder-api.jar" => ("placeholder-api", &[], &[]),
                "addon.jar" => ("addon", &["modmenu"], &[]),
                _ => return None,
            };
            Some(ModMeta {
                id: id.into(),
                depends: depends.iter().map(|d| d.to_string()).collect(),
                nested: nested.iter().map(|d| d.to_string()).collect(),
                ..Default::default()
            })
        };
        let add = |n: &str| Step::Change(Change::Add(n.into()));
        let off = Step::Change(Change::Off { jar: "old.jar".into(), now: None });
        let got = in_need_order(vec![off, add("addon.jar"), add("modmenu.jar"), add("unknown.jar"), add("placeholder-api.jar")], meta);
        let names: Vec<String> = got
            .iter()
            .map(|s| match s {
                Step::Change(Change::Add(n)) => n.clone(),
                _ => "-".into(),
            })
            .collect();
        assert_eq!(names, ["-", "unknown.jar", "placeholder-api.jar", "modmenu.jar", "addon.jar"]);
    }

    #[test]
    fn a_bundled_mod_is_taken_out_of_its_jar() {
        use std::io::Write;
        let zipped = |files: &[(&str, &[u8])]| -> Vec<u8> {
            let mut w = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
            for (name, bytes) in files {
                w.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
                w.write_all(bytes).unwrap();
            }
            w.finish().unwrap().into_inner()
        };
        let inner = zipped(&[("fabric.mod.json", br#"{"id":"placeholder-api"}"#)]);
        let outer = zipped(&[
            ("fabric.mod.json", br#"{"id":"modmenu","jars":[{"file":"META-INF/jars/placeholder-api-3.jar"}]}"#),
            ("META-INF/jars/placeholder-api-3.jar", &inner),
        ]);
        let dir = std::env::temp_dir().join(format!("rc-nested-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let jar = dir.join("modmenu.jar");
        std::fs::write(&jar, outer).unwrap();
        assert_eq!(meta_of(&jar).unwrap().nested, ["placeholder-api"]);
        let out = take_nested(&jar, "placeholder-api", &dir.join("out")).unwrap();
        assert_eq!(std::fs::read(&out).unwrap(), inner);
        assert_eq!(out.file_name().unwrap(), "placeholder-api-3.jar");
        assert!(take_nested(&jar, "other", &dir.join("out")).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_new_version_of_a_mod_is_one_update() {
        let before = files(&[("sodium-1.jar", 1), ("lib.jar", 2), ("old.jar", 3)]);
        let after = files(&[("sodium-2.jar", 4), ("lib.jar", 5), ("new.jar", 6)]);
        let id = |n: &str| Some(if n.starts_with("sodium") { "sodium" } else { n.trim_end_matches(".jar") }.to_string());
        let steps = steps(changes(&before, &after), id);
        assert!(steps.contains(&Step::Update { old: "sodium-1.jar".into(), new: "sodium-2.jar".into() }));
        assert!(steps.contains(&Step::Update { old: "lib.jar".into(), new: "lib.jar".into() }));
        // Different mods stay a removal and an add.
        assert!(steps.contains(&Step::Change(Change::Off { jar: "old.jar".into(), now: None })));
        assert!(steps.contains(&Step::Change(Change::Add("new.jar".into()))));
        assert_eq!(steps.len(), 4);
    }

    #[test]
    fn changes_pair_turning_off_and_on() {
        let before = files(&[("a.jar", 1), ("b.jar", 2), ("c.jar.disabled", 3), ("notes.txt", 4)]);
        let after = files(&[("a.jar.disabled", 1), ("b.jar", 5), ("c.jar", 3), ("d.jar", 6), ("notes.txt", 9)]);
        assert_eq!(
            changes(&before, &after),
            vec![
                Change::Off { jar: "a.jar".into(), now: Some("a.jar.disabled".into()) },
                Change::On("c.jar".into()),
                Change::Add("d.jar".into()),
                Change::Updated("b.jar".into()),
            ]
        );
        assert_eq!(changes(&files(&[("a.jar", 1)]), &files(&[])), vec![Change::Off { jar: "a.jar".into(), now: None }]);
        assert!(changes(&files(&[("x.jar.disabled", 1)]), &files(&[])).is_empty());
    }

    #[test]
    fn only_mods_that_leave_minecraft_alone_are_live() {
        let simple = meta_of_json(r#"{"id":"hud","depends":{"fabric-api":"*","minecraft":"~1.21"},"entrypoints":{"main":["a.Main"],"client":[{"adapter":"default","value":"a.Client"}],"modmenu":["a.Menu"]}}"#).unwrap();
        assert_eq!(simple.id, "hud");
        assert!(simple.live);
        assert_eq!(simple.main, vec!["a.Main"]);
        assert_eq!(simple.client, vec!["a.Client"]);
        assert!(simple.depends.contains(&"fabric-api".to_string()));
        assert!(meta_of_json(r#"{"id":"x","mixins":[],"jars":[]}"#).unwrap().live);
        assert!(!meta_of_json(r#"{"id":"x","mixins":["x.mixins.json"]}"#).unwrap().live);
        assert!(!meta_of_json(r#"{"id":"x","accessWidener":"x.accesswidener"}"#).unwrap().live);
        assert!(!meta_of_json(r#"{"id":"x","jars":[{"file":"META-INF/jars/lib.jar"}]}"#).unwrap().live);
        assert!(!meta_of_json(r#"{"id":"x","entrypoints":{"client":[{"adapter":"kotlin","value":"x.Client"}]}}"#).unwrap().live);
        let member = meta_of_json(r#"{"id":"x","entrypoints":{"main":["x.Main::init"]}}"#).unwrap();
        assert!(member.live);
        assert_eq!(member.main, vec!["x.Main::init"]);
        assert!(meta_of_json("not json").is_none());
    }

    #[test]
    fn the_agent_port_is_read_from_its_line() {
        assert_eq!(port_in("[ResinCraft] live mods on port 51234"), Some(51234));
        assert_eq!(port_in("[12:00:00] [main/INFO] [STDOUT]: [ResinCraft] live mods on port 7"), Some(7));
        assert_eq!(port_in("[12:00:00] [Render thread/INFO]: [CHAT] <Bob> [ResinCraft] live mods on port 9"), None);
        let fabric = |v| supported(LoaderType::Fabric, v);
        assert!(fabric("1.21.1") && fabric("26.3") && fabric("1.20.1") && !fabric("1.19.4") && !fabric("24w14a"));
        // Forge from 1.19, NeoForge from 1.21; nothing else.
        assert!(supported(LoaderType::Forge, "1.19.2") && supported(LoaderType::Forge, "1.20.1") && !supported(LoaderType::Forge, "1.16.5"));
        assert!(!supported(LoaderType::Neoforge, "1.20.4"));
        assert!(supported(LoaderType::Neoforge, "1.21.1") && !supported(LoaderType::Quilt, "1.21.1") && !supported(LoaderType::Vanilla, "26.3"));
    }
}
