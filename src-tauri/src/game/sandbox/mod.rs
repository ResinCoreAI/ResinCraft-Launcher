//! Safety Mode's sandbox: a game whose instance has it on (Settings → Safety Mode, or Instance → Settings) starts with
//! limited access to the PC. It can use its instance folder, the game's own files (libraries, assets, versions, Java),
//! folders the player allowed, and the network; not browser data, other launchers' sign-ins, Documents, SSH keys,
//! wallets, other instances or the launcher's own data. Programs it starts stay inside the sandbox and are closed
//! with the game.
//!
//! Windows (windows.rs): an AppContainer per instance (a pool of `SLOTS` names, so one admin prompt covers the
//! localhost exemption for all of them), folder grants by ACL, and a job object. Elsewhere it isn't built yet: the
//! game starts as before and the log says so.
//!
//! The game sees its own home: `user.home`, `%APPDATA%`, `%LOCALAPPDATA%` and `%TEMP%` point into
//! `<game>/.sandbox`, so mods that save "in the home folder" still work. `RESINCRAFT_SANDBOX=1` tells mods they are
//! sandboxed.
//!
//! When a mod fails because of it, the game's log says so (`Watcher`): the launcher names the folder and the mod in
//! the log and in a `sandboxBlocked` event (the renderer's banner offers "Allow this folder" and "Turn off for this
//! instance").

use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::core::paths;
use crate::core::settings::Settings;
use crate::core::types::{Instance, LoaderType};

#[cfg(windows)]
pub mod windows;

pub mod token;

/// Container names in the pool. Instances get one each while there are enough; past that they share.
pub const SLOTS: u32 = 24;

/// Whether this instance's next game starts sandboxed (before VR is decided).
pub fn wanted(inst: &Instance, settings: &Settings) -> bool {
    inst.sandbox.unwrap_or(settings.safety_sandbox) && inst.loader != LoaderType::Horizon
}

/// Whether this system can sandbox games yet.
pub fn supported() -> bool {
    cfg!(windows)
}

/// What a sandboxed game may use.
#[derive(Debug, Clone, PartialEq)]
pub struct Plan {
    /// The container's name ("ResinCraft.Game.03").
    pub container: String,
    /// Read, write and delete (with everything inside).
    pub read_write: Vec<PathBuf>,
    /// Read and run (with everything inside, for folders).
    pub read_only: Vec<PathBuf>,
    /// The game's own home: `<game>/.sandbox`.
    pub home: PathBuf,
}

impl Plan {
    /// Every folder or file the game may use.
    pub fn allows(&self, path: &Path) -> bool {
        let p = norm(path);
        self.read_write.iter().chain(&self.read_only).any(|a| {
            let a = norm(a);
            p == a || p.starts_with(&format!("{a}\\"))
        })
    }
}

/// A path for comparing: lower case, backslashes, no trailing slash, no `\\?\`.
fn norm(p: &Path) -> String {
    let s = p.to_string_lossy().replace('/', "\\");
    let s = s.strip_prefix("\\\\?\\").unwrap_or(&s).trim_end_matches('\\').to_lowercase();
    s
}

/// Folders a player can't allow: a drive, their profile itself, Windows, or anything holding the launcher's own data
/// (accounts, tokens).
pub fn refused(path: &Path) -> bool {
    let p = norm(path);
    if p.len() <= 3 || !path.is_absolute() {
        return true;
    }
    // Without a data folder (unit tests) there's no launcher data to keep out.
    let root = if crate::core::ctx::is_ready() { norm(&paths::root()) } else { String::from("\0") };
    if root.starts_with(&format!("{p}\\")) || root == p || p.starts_with(&format!("{root}\\")) && !under_games(&p) {
        return true;
    }
    for var in ["USERPROFILE", "HOME", "SystemRoot", "ProgramData"] {
        if let Some(v) = std::env::var_os(var) {
            if norm(Path::new(&v)) == p {
                return true;
            }
        }
    }
    false
}

/// Inside the games folder (instances, libraries …), which may itself sit inside the launcher's data folder.
fn under_games(p: &str) -> bool {
    if !crate::core::ctx::is_ready() {
        return false;
    }
    let games = norm(&paths::games());
    p.starts_with(&format!("{games}\\"))
}

/// The container an instance uses: its own slot, kept in `sandbox-slots.json`, the lowest free one; past `SLOTS`
/// instances share by a hash of the id.
pub fn container_for(instance_id: &str) -> String {
    use std::collections::BTreeMap;
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _g = LOCK.lock().unwrap();
    let file = paths::root().join("sandbox-slots.json");
    let mut slots: BTreeMap<String, u32> = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let slot = match slots.get(instance_id) {
        Some(s) => *s,
        None => {
            // Slots of instances that are gone come free again.
            let alive = |id: &String| paths::instance_dir(id).is_dir();
            slots.retain(|id, _| alive(id));
            let used: std::collections::BTreeSet<u32> = slots.values().copied().collect();
            let s = (1..=SLOTS).find(|s| !used.contains(s)).unwrap_or_else(|| hash_slot(instance_id));
            slots.insert(instance_id.to_string(), s);
            if let Ok(json) = serde_json::to_vec_pretty(&slots) {
                let _ = std::fs::write(&file, json);
            }
            s
        }
    };
    slot_name(slot)
}

pub fn slot_name(slot: u32) -> String {
    format!("ResinCraft.Game.{slot:02}")
}

fn hash_slot(id: &str) -> u32 {
    let h = id.bytes().fold(2166136261u32, |h, b| (h ^ b as u32).wrapping_mul(16777619));
    h % SLOTS + 1
}

/// What the game needs: its instance (and natives) to write, the shared game files and every file its command line
/// names to read, plus the folders the player allowed and the targets of links in the game folder.
pub fn plan(inst: &Instance, settings: &Settings, game_dir: &Path, natives: &Path, program: &str, args: &[String]) -> Plan {
    let home = game_dir.join(".sandbox");
    let mut read_write = vec![game_dir.to_path_buf(), natives.to_path_buf()];
    for f in settings.safety_folders.iter().chain(&inst.sandbox_folders) {
        let p = PathBuf::from(f);
        if !refused(&p) {
            read_write.push(p);
        }
    }
    read_write.extend(linked_targets(game_dir));
    let mut read_only = vec![paths::libraries(), paths::assets(), paths::versions(), paths::java()];
    // Java itself, when it isn't one of the launcher's (bin\javaw.exe → its home).
    let java = Path::new(program);
    if let Some(home) = java.parent().and_then(|bin| bin.parent()) {
        read_only.push(home.to_path_buf());
    }
    for p in named_paths(args) {
        read_only.push(p);
    }
    let mut out = Plan { container: container_for(&inst.id), read_write: Vec::new(), read_only: Vec::new(), home };
    for p in read_write {
        if !out.read_write.iter().any(|q| norm(q) == norm(&p)) && !refused_grant(&p) {
            out.read_write.push(p);
        }
    }
    for p in read_only {
        // Covered already, or something Windows lets every sandbox read anyway.
        if out.allows(&p) || system_readable(&p) || refused_grant(&p) {
            continue;
        }
        if !out.read_only.iter().any(|q| norm(q) == norm(&p)) {
            out.read_only.push(p);
        }
    }
    out
}

/// Grants never given whatever the command line says: the launcher's data folder (outside the games folder), drives,
/// the profile folder.
fn refused_grant(p: &Path) -> bool {
    let n = norm(p);
    n.len() <= 3 || refused(p) && !under_games(&n)
}

/// Windows and Program Files: every AppContainer may read them already.
pub(crate) fn system_readable(p: &Path) -> bool {
    let n = norm(p);
    ["SystemRoot", "ProgramFiles", "ProgramFiles(x86)"]
        .iter()
        .filter_map(|v| std::env::var_os(v))
        .any(|v| {
            let r = norm(Path::new(&v));
            n == r || n.starts_with(&format!("{r}\\"))
        })
}

/// Files and folders the game's command line names: the class path, agents, library paths and log config.
pub fn named_paths(args: &[String]) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut take = |s: &str| {
        let p = PathBuf::from(s.trim_matches('"'));
        if p.is_absolute() && p.exists() {
            out.push(p);
        }
    };
    let mut iter = args.iter().peekable();
    while let Some(a) = iter.next() {
        if a == "-cp" || a == "-classpath" || a == "--class-path" || a == "-p" || a == "--module-path" {
            if let Some(cp) = iter.next() {
                cp.split(';').for_each(&mut take);
            }
        } else if let Some(rest) = a.strip_prefix("-javaagent:") {
            take(rest.split('=').next().unwrap_or(rest));
        } else if let Some((key, value)) = a.strip_prefix("-D").and_then(|kv| kv.split_once('=')) {
            if key.ends_with("library.path") || key.ends_with("librarypath") || key == "log4j.configurationFile" || key.ends_with(".path") && !key.contains("user") {
                value.split(';').for_each(&mut take);
            }
        } else if a.starts_with("-") {
            continue;
        } else if Path::new(a).is_absolute() && Path::new(a).exists() && (a.ends_with(".jar") || a.ends_with(".zip")) {
            take(a);
        }
    }
    out
}

/// Where links in the game folder (and its subfolders, one level down) point: shared folders the launcher made.
fn linked_targets(game_dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut look = |dir: &Path| {
        let Ok(rd) = std::fs::read_dir(dir) else { return Vec::new() };
        let mut subdirs = Vec::new();
        for e in rd.flatten() {
            let p = e.path();
            let Ok(meta) = std::fs::symlink_metadata(&p) else { continue };
            if meta.file_type().is_symlink() || is_junction(&p, &meta) {
                if let Ok(t) = std::fs::read_link(&p) {
                    let t = if t.is_absolute() { t } else { p.parent().unwrap_or(dir).join(t) };
                    out.push(t);
                }
            } else if meta.is_dir() {
                subdirs.push(p);
            }
        }
        subdirs
    };
    for sub in look(game_dir) {
        look(&sub);
    }
    out
}

#[cfg(windows)]
fn is_junction(_p: &Path, meta: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    // FILE_ATTRIBUTE_REPARSE_POINT on a folder: a junction (symlinks were caught before).
    meta.file_attributes() & 0x400 != 0 && meta.is_dir()
}
#[cfg(not(windows))]
fn is_junction(_p: &Path, _meta: &std::fs::Metadata) -> bool {
    false
}

/// JVM options for the game's own home (before the main class).
pub fn jvm_args(plan: &Plan) -> Vec<String> {
    vec![format!("-Duser.home={}", plan.home.join("home").display()), format!("-Djava.io.tmpdir={}", plan.home.join("Temp").display())]
}

/// The environment the game gets on top of the launcher's.
pub fn env(plan: &Plan) -> Vec<(String, String)> {
    let h = &plan.home;
    let s = |p: PathBuf| p.to_string_lossy().into_owned();
    vec![
        ("RESINCRAFT_SANDBOX".into(), "1".into()),
        ("USERPROFILE".into(), s(h.join("home"))),
        ("HOME".into(), s(h.join("home"))),
        ("APPDATA".into(), s(h.join("AppData").join("Roaming"))),
        ("LOCALAPPDATA".into(), s(h.join("AppData").join("Local"))),
        ("TEMP".into(), s(h.join("Temp"))),
        ("TMP".into(), s(h.join("Temp"))),
    ]
}

/// The game's home folders, made before it starts.
pub fn make_home(plan: &Plan) -> std::io::Result<()> {
    for sub in ["home", "AppData/Roaming", "AppData/Local", "Temp"] {
        std::fs::create_dir_all(plan.home.join(sub))?;
    }
    Ok(())
}

// ---------- Mods that failed because of the sandbox ----------

/// What the sandbox stopped, for the log, the banner and the crash fixer.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Blocked {
    pub instance_id: String,
    pub run_id: String,
    /// "file" (a folder outside the allowed ones), "program" (starting a program), "localhost" (this PC's address
    /// without the exemption), "discord" (Discord's status from a mod), "native" (a library that couldn't load).
    pub kind: &'static str,
    /// The file or folder, for "file".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// The folder "Allow this folder" would add.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    /// The mod whose code it was, when the stack trace says.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mod_name: Option<String>,
}

/// What a log line says the sandbox stopped (kind, path).
pub fn classify(line: &str) -> Option<(&'static str, Option<String>)> {
    let l = line.trim();
    if let Some(rest) = after(l, "java.nio.file.AccessDeniedException: ") {
        return Some(("file", Some(first_path(rest))));
    }
    if l.contains("(Access is denied)") {
        // java.io.FileNotFoundException: C:\…\x.json (Access is denied)
        if let Some(rest) = after(l, "FileNotFoundException: ") {
            return Some(("file", Some(rest.trim_end_matches("(Access is denied)").trim().to_string())));
        }
    }
    if l.contains("CreateProcess error=5") || l.contains("CreateProcess error=1260") {
        return Some(("program", None));
    }
    if l.contains("Connection refused") && (l.contains("127.0.0.1") || l.contains("localhost") || l.contains("[::1]")) {
        return Some(("localhost", None));
    }
    if l.contains("discord-ipc") && (l.contains("denied") || l.contains("Access") || l.contains("Failed")) {
        return Some(("discord", None));
    }
    if l.contains("UnsatisfiedLinkError") && l.contains("Access is denied") {
        return Some(("native", None));
    }
    None
}

fn after<'a>(l: &'a str, marker: &str) -> Option<&'a str> {
    l.find(marker).map(|i| &l[i + marker.len()..])
}

/// A path at the start of `s`: up to " -> " or the end (Java writes "a -> b" for moves).
fn first_path(s: &str) -> String {
    s.split(" -> ").next().unwrap_or(s).trim().to_string()
}

/// The folder to allow for a blocked path: the folder itself, or a file's folder.
pub fn folder_of(path: &str) -> Option<String> {
    let p = Path::new(path);
    if !p.is_absolute() {
        return None;
    }
    let folder = if p.is_dir() { p.to_path_buf() } else { p.parent()?.to_path_buf() };
    (!refused(&folder)).then(|| folder.to_string_lossy().into_owned())
}

/// The first stack frame that isn't Java's, Minecraft's or a loader's: whose code it was.
pub fn mod_package(frame: &str) -> Option<String> {
    let f = frame.trim().strip_prefix("at ")?;
    // "TRANSFORMER/mymod@1.0/dev.x.Thing.run(…)" and "java.base/java.nio…": the class is after the last '/'.
    let f = f.split('(').next().unwrap_or(f);
    let f = f.rsplit('/').next().unwrap_or(f);
    let class = f.split('(').next()?;
    const PLATFORM: &[&str] = &[
        "java.", "javax.", "jdk.", "sun.", "com.sun.", "net.minecraft.", "com.mojang.", "net.fabricmc.", "net.minecraftforge.", "net.neoforged.", "cpw.mods.",
        "org.spongepowered.", "org.apache.", "com.google.", "io.netty.", "org.lwjgl.", "org.quiltmc.", "it.unimi.",
    ];
    if PLATFORM.iter().any(|p| class.starts_with(p)) {
        return None;
    }
    let parts: Vec<&str> = class.split('.').collect();
    // The package (without the class), at most three parts: "com.example.mymod".
    (parts.len() >= 3).then(|| parts[..parts.len() - 1].iter().take(3).copied().collect::<Vec<_>>().join("."))
}

/// Follows a sandboxed game's log: a denial, then its stack trace's first mod frame.
pub struct Watcher {
    plan: Plan,
    pending: Option<Blocked>,
    frames: u32,
    /// Denials already told (the same folder isn't told twice per run).
    told: std::collections::HashSet<String>,
    instance_id: String,
    run_id: String,
    loopback: bool,
}

impl Watcher {
    pub fn new(plan: Plan, instance_id: &str, run_id: &str, loopback: bool) -> Watcher {
        Watcher { plan, pending: None, frames: 0, told: Default::default(), instance_id: instance_id.into(), run_id: run_id.into(), loopback }
    }

    /// One log line; what to tell, once its stack trace was read (or the next denial began).
    pub fn line(&mut self, text: &str) -> Option<Blocked> {
        if let Some((kind, path)) = classify(text) {
            // Inside the allowed folders it's an ordinary error (a file another program holds), not the sandbox.
            if kind == "file" && path.as_deref().is_some_and(|p| self.plan.allows(Path::new(p)) || !Path::new(p).is_absolute()) {
                return self.flush();
            }
            if kind == "localhost" && self.loopback {
                return self.flush();
            }
            let done = self.flush();
            let folder = path.as_deref().and_then(folder_of);
            self.pending = Some(Blocked { instance_id: self.instance_id.clone(), run_id: self.run_id.clone(), kind, path, folder, mod_name: None });
            self.frames = 0;
            return done;
        }
        if let Some(b) = self.pending.as_mut() {
            if text.trim_start().starts_with("at ") {
                self.frames += 1;
                if b.mod_name.is_none() {
                    b.mod_name = mod_package(text);
                }
                if b.mod_name.is_some() || self.frames > 40 {
                    return self.flush();
                }
                return None;
            }
            if text.trim_start().starts_with("...") || text.trim_start().starts_with("Caused by") {
                return None;
            }
            return self.flush();
        }
        None
    }

    /// The denial being read, if it wasn't told before.
    pub fn flush(&mut self) -> Option<Blocked> {
        let b = self.pending.take()?;
        let key = format!("{}|{}", b.kind, b.folder.clone().or(b.path.clone()).unwrap_or_default());
        self.told.insert(key).then_some(b)
    }
}

/// Tells the renderer (the instance's banner): the mod's name first, from the jar that holds the stack trace's
/// package.
pub fn tell(mut b: Blocked) {
    tauri::async_runtime::spawn(async move {
        if let Some(pkg) = b.mod_name.clone() {
            let mods = paths::game_dir(&b.instance_id).join("mods");
            if let Ok(Some(name)) = tokio::task::spawn_blocking(move || mod_for_package(&mods, &pkg)).await {
                b.mod_name = Some(name);
            }
        }
        crate::core::events::emit("sandboxBlocked", &b);
    });
}

/// The mod in `mods` whose jar has classes in `package` ("com.example.mymod"); its name as players know it.
pub fn mod_for_package(mods: &Path, package: &str) -> Option<String> {
    let prefix = format!("{}/", package.replace('.', "/"));
    let rd = std::fs::read_dir(mods).ok()?;
    for e in rd.flatten() {
        let p = e.path();
        if !p.extension().is_some_and(|x| x.eq_ignore_ascii_case("jar")) {
            continue;
        }
        let Ok(f) = std::fs::File::open(&p) else { continue };
        let Ok(zip) = zip::ZipArchive::new(std::io::BufReader::new(f)) else { continue };
        if zip.file_names().any(|n| n.starts_with(&prefix)) {
            return Some(crate::game::crashfix::scan::read_jar(&p).shown());
        }
    }
    None
}

/// The log line for a denial.
pub fn log_text(b: &Blocked) -> String {
    let who = b.mod_name.as_deref().map(|m| format!(" ({m})")).unwrap_or_default();
    match b.kind {
        "file" => format!("Safety Mode blocked a mod{who} from using {}", b.path.as_deref().unwrap_or("a file outside the instance")),
        "program" => format!("Safety Mode blocked a mod{who} from starting a program"),
        "localhost" => format!("Safety Mode blocked a connection to this PC{who}: Windows wasn't allowed to let sandboxed games reach it"),
        "discord" => format!("Safety Mode: a mod{who} can't show a Discord status from the sandbox (the launcher's own status still works)"),
        _ => format!("Safety Mode blocked a mod{who} from loading a native library"),
    }
}

/// For Settings → Safety Mode: whether sandboxing works here, and whether sandboxed games can reach this PC.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub supported: bool,
    /// The one-time admin step is done: every container may reach localhost and list the profiles folder.
    pub loopback: bool,
    /// Windows was asked and the player said no (not asked again).
    pub loopback_declined: bool,
}

pub fn status(settings: &Settings) -> Status {
    #[cfg(windows)]
    let loopback = windows::setup_done(&windows::games_needs());
    #[cfg(not(windows))]
    let loopback = false;
    Status { supported: supported(), loopback, loopback_declined: settings.safety_loopback_asked && !loopback }
}

/// `safety:*`: Settings → Safety Mode and the instance banner.
pub async fn handle(channel: &str, args: crate::core::Args) -> anyhow::Result<serde_json::Value> {
    use crate::core::router::json;
    use crate::core::{instances, settings};
    match channel {
        "safety:status" => json(status(&settings::get().await)),
        // One admin prompt (UAC), asked once: sandboxed games may reach this PC (localhost).
        "safety:allowLoopback" => {
            #[cfg(windows)]
            {
                let asked = tokio::task::spawn_blocking(|| windows::setup(true, &windows::games_needs())).await?;
                settings::set(serde_json::json!({ "safetyLoopbackAsked": true })).await?;
                if let Err(e) = asked {
                    crate::bail_tr!("safety.loopbackFailed", "Windows didn't let sandboxed games reach this PC: {error}", error = e.to_string());
                }
            }
            json(status(&settings::get().await))
        }
        // "Allow this folder" on the banner: [instanceId, folder].
        "safety:allowFolder" => {
            let id: String = args.get(0)?;
            let folder: String = args.get(1)?;
            if refused(Path::new(&folder)) {
                crate::bail_tr!("safety.folderRefused", "Safety Mode can't let games use {folder}: it holds your whole profile, a drive or the launcher's own data", folder = folder);
            }
            let inst = instances::get(&id).await?;
            let mut list = inst.sandbox_folders.clone();
            if !list.iter().any(|f| f.eq_ignore_ascii_case(&folder)) {
                list.push(folder);
            }
            json(instances::update(&id, serde_json::json!({ "sandboxFolders": list })).await?)
        }
        // Settings → Safety Mode → Folders games can use → Add folder: a folder picker; the new list (null: cancelled).
        "safety:addFolder" => {
            let title = crate::tr!("safety.pickFolder", "Choose a folder sandboxed games may use").to_string();
            let Some(dir) = crate::core::shell::pick_folder(&title).await? else { return json(Option::<Vec<String>>::None) };
            if refused(&dir) {
                crate::bail_tr!("safety.folderRefused", "Safety Mode can't let games use {folder}: it holds your whole profile, a drive or the launcher's own data", folder = dir.display().to_string());
            }
            let dir = dir.to_string_lossy().to_string();
            let mut list = settings::get().await.safety_folders;
            if !list.iter().any(|d| d.eq_ignore_ascii_case(&dir)) {
                list.push(dir);
            }
            settings::set(serde_json::json!({ "safetyFolders": list.clone() })).await?;
            json(Some(list))
        }
        _ => anyhow::bail!("Unknown request: {channel}"),
    }
}

#[cfg(test)]
mod tests;
