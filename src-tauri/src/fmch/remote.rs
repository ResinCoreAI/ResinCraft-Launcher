//! Mods and plugins on a real FMCH server. FMCH doesn't say what a server runs, so that's read from the server's own
//! files (its log, else its jar and folder names). The launcher picks versions on Modrinth that fit (with the mods they
//! need, without client-only ones), downloads each file, uploads it into the server's `mods/` or `plugins/` folder
//! through ResinCraft Relay (which streams it on and keeps no copy) and deletes its own copy. What ResinCraft
//! installed is remembered per server so it can be listed and taken out again; files the player added are never
//! touched.
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};

use super::addons::{Addon, AddonHit, Job, JobStage, Plan, PlanFile, Skipped};
use super::client::{FileEntry, FmchClient, FmchError, FmchServer, PowerAction, ServerStatus, UPLOAD_MAX};
use crate::core::fsutil::{now_ms, read_json, write_json};
use crate::core::net::{download_file, fetch_json, DownloadItem, Hash};
use crate::core::paths;

const API: &str = "https://api.modrinth.com/v2";
const INSTALLED_FILE: &str = "fmch-addons.json";
const SOFTWARE_FILE: &str = "fmch-software.json";
/// A server whose software couldn't be read is asked again after this long, or as soon as its status changes (it has
/// just started and written its log).
const RETRY_UNKNOWN: Duration = Duration::from_secs(2 * 60);
/// What was read is read again after this long (the player may change it on FMCH's site).
const REFRESH_KNOWN_MS: i64 = 60 * 60 * 1000;

fn enc(s: &str) -> String {
    urlencoding::encode(s).into_owned()
}

// ---------- What the server runs ----------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Software {
    /// "paper", "purpur", "fabric", "neoforge", … or "vanilla"; empty when unknown.
    pub software: String,
    pub version: String,
    /// Unix ms when read.
    pub at: i64,
    /// The player picked it (FMCH said nothing and the files didn't tell): kept until they pick again.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub picked: bool,
}

/// Plugin servers (`plugins/`); every other known software but vanilla takes mods (`mods/`).
pub fn takes_plugins(software: &str) -> bool {
    matches!(software, "paper" | "purpur" | "folia" | "spigot" | "bukkit" | "pufferfish" | "leaf" | "canvas" | "divinemc" | "leaves" | "aspaper" | "pluto")
}

/// Modrinth's loader names for a server's software.
fn loaders(software: &str) -> &'static [&'static str] {
    match software {
        "fabric" => &["fabric"],
        "quilt" => &["quilt", "fabric"],
        "forge" => &["forge"],
        "neoforge" => &["neoforge"],
        "folia" => &["folia"],
        "purpur" => &["purpur", "paper", "spigot", "bukkit"],
        "paper" | "pufferfish" | "leaf" | "canvas" | "divinemc" | "leaves" | "aspaper" | "pluto" => &["paper", "spigot", "bukkit"],
        "youer" => &["neoforge"],
        "legacyfabric" => &["legacy-fabric"],
        "spigot" => &["spigot", "bukkit"],
        "bukkit" => &["bukkit"],
        _ => &[],
    }
}

/// A Minecraft version at the start of `rest` ("1.21.4 with …" → "1.21.4").
fn version_at(rest: &str) -> Option<String> {
    let v: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_')).collect();
    // A build number after a dash isn't part of it ("1.21.4-123"); a pre-release or release candidate is ("1.21-pre1").
    let v = match v.split_once('-') {
        Some((head, tail)) if !(tail.starts_with("pre") || tail.starts_with("rc")) => head.to_string(),
        _ => v,
    };
    let v = v.trim_end_matches(['.', '-', '_']).to_string();
    (v.starts_with("1.") || v.chars().next().is_some_and(|c| c.is_ascii_digit()) && v.contains('.')).then_some(v)
}

fn after(line: &str, key: &str) -> Option<String> {
    line.find(key).and_then(|i| version_at(&line[i + key.len()..]))
}

/// What a server log (`logs/latest.log`) says the server runs.
pub fn from_log(log: &str) -> Software {
    let mut s = Software::default();
    for line in log.lines().take(600) {
        let l = line.to_ascii_lowercase();
        if s.version.is_empty() {
            if let Some(v) = after(&l, "starting minecraft server version ").or_else(|| after(&l, "loading minecraft ")) {
                s.version = v;
            }
        }
        if s.software.is_empty() {
            let found = if l.contains("with fabric loader") {
                "fabric"
            } else if l.contains("quilt loader") {
                "quilt"
            } else if l.contains("neoforge") {
                "neoforge"
            } else if l.contains("minecraftforge") || l.contains("forgeversion") || l.contains("forge mod loader") {
                "forge"
            } else if l.contains("running purpur version") {
                "purpur"
            } else if l.contains("running folia version") {
                "folia"
            } else if l.contains("running pufferfish version") {
                "pufferfish"
            } else if l.contains("running paper version") || l.contains("this server is running paper") {
                "paper"
            } else if l.contains("this server is running craftbukkit") || l.contains("running spigot version") {
                "spigot"
            } else {
                ""
            };
            s.software = found.to_string();
        }
        if !s.software.is_empty() && !s.version.is_empty() {
            break;
        }
    }
    if s.software.is_empty() && !s.version.is_empty() {
        s.software = "vanilla".into();
    }
    s
}

/// NeoForge numbers its builds after Minecraft's (21.1.77 → 1.21.1, 21.0.10 → 1.21).
fn neoforge_mc(build: &str) -> Option<String> {
    let mut parts = build.split('.');
    let (major, minor) = (parts.next()?.parse::<u32>().ok()?, parts.next()?.parse::<u32>().ok()?);
    (major >= 20).then(|| if minor == 0 { format!("1.{major}") } else { format!("1.{major}.{minor}") })
}

/// What a server's top folder says it runs: its jar's name, else telling folders and files.
pub fn from_files(entries: &[FileEntry]) -> Software {
    let mut s = Software::default();
    let names: Vec<String> = entries.iter().map(|e| e.name.to_ascii_lowercase()).collect();
    for n in names.iter().filter(|n| n.ends_with(".jar")) {
        let stem = n.trim_end_matches(".jar");
        let (sw, v) = if let Some(r) = stem.strip_prefix("fabric-server-mc.") {
            ("fabric", version_at(r.split("-loader").next().unwrap_or("")))
        } else if stem == "fabric-server-launch" {
            ("fabric", None)
        } else if stem == "quilt-server-launch" {
            ("quilt", None)
        } else if let Some(r) = stem.strip_prefix("neoforge-") {
            ("neoforge", neoforge_mc(r))
        } else if let Some(r) = stem.strip_prefix("forge-") {
            ("forge", version_at(r))
        } else if let Some(r) = stem.strip_prefix("minecraft_server.") {
            ("vanilla", version_at(r))
        } else if let Some((sw, r)) = ["purpur", "folia", "pufferfish", "leaf", "paper", "spigot", "craftbukkit"].iter().find_map(|p| stem.strip_prefix(&format!("{p}-")).map(|r| (*p, r))) {
            (if sw == "craftbukkit" { "bukkit" } else { sw }, version_at(r))
        } else {
            continue;
        };
        s.software = sw.to_string();
        s.version = v.unwrap_or_default();
        break;
    }
    if s.software.is_empty() {
        let has = |x: &str| names.iter().any(|n| n == x);
        if has(".fabric") {
            s.software = "fabric".into();
        } else if has("plugins") || has("bukkit.yml") || has("spigot.yml") || has("paper.yml") {
            s.software = "paper".into();
        }
    }
    s
}

/// Paper's `version_history.json`: `"currentVersion": "git-Paper-123 (MC: 1.21.4)"`.
fn paper_history_version(text: &str) -> Option<String> {
    text.rfind("(MC: ").and_then(|i| version_at(&text[i + 5..]))
}

/// Reads what a server runs from its files: empty fields where they don't say.
pub async fn detect<C: FmchClient>(c: &C, tok: &str, id: &str) -> Software {
    let mut s = match c.read_file(tok, id, "/logs/latest.log").await {
        Ok(t) => from_log(&t.content),
        Err(_) => Software::default(),
    };
    if s.software.is_empty() || s.software == "vanilla" || s.version.is_empty() {
        if let Ok(list) = c.files(tok, id, "/", 1, 100).await {
            let f = from_files(&list.entries);
            if s.software.is_empty() || (s.software == "vanilla" && !f.software.is_empty()) {
                s.software = f.software;
            }
            if s.version.is_empty() {
                s.version = f.version;
            }
            if s.version.is_empty() && list.entries.iter().any(|e| e.name == "version_history.json") {
                if let Ok(t) = c.read_file(tok, id, "/version_history.json").await {
                    s.version = paper_history_version(&t.content).unwrap_or_default();
                }
            }
        }
    }
    s.at = now_ms();
    s
}

fn tried() -> &'static Mutex<HashMap<String, (Instant, ServerStatus)>> {
    static T: OnceLock<Mutex<HashMap<String, (Instant, ServerStatus)>>> = OnceLock::new();
    T.get_or_init(Default::default)
}

async fn known() -> BTreeMap<String, Software> {
    read_json(&paths::root().join(SOFTWARE_FILE)).await.unwrap_or_default()
}

/// Fills in the software and version of servers FMCH says nothing about (or gives the software but not the version:
/// "paper"), from what was read before or by reading the server's files (at most every few minutes per server).
/// FMCH's own words win; only what it leaves empty is filled.
pub async fn fill<C: FmchClient>(c: &C, tok: &str, servers: &mut [FmchServer]) {
    let mut map = known().await;
    let mut changed = false;
    let now = now_ms();
    for s in servers.iter_mut().filter(|s| (s.software.is_empty() || s.minecraft_version.is_empty()) && s.status != ServerStatus::Creating) {
        let due = tried().lock().unwrap().get(&s.id).is_none_or(|(t, st)| *st != s.status || t.elapsed() > RETRY_UNKNOWN);
        if due && needs_reading(map.get(&s.id), s.minecraft_version.is_empty(), now) {
            tried().lock().unwrap().insert(s.id.clone(), (Instant::now(), s.status));
            let found = detect(c, tok, &s.id).await;
            if let Some(k) = merged(map.get(&s.id), found, &s.software) {
                map.insert(s.id.clone(), k);
                changed = true;
            }
        }
        if let Some(k) = map.get(&s.id) {
            if s.software.is_empty() {
                s.software = k.software.clone();
            }
            if s.minecraft_version.is_empty() {
                s.minecraft_version = k.version.clone();
            }
        }
    }
    if changed {
        let _ = write_json(&paths::root().join(SOFTWARE_FILE), &map).await;
    }
}

/// Whether a server's files are read again: never read, read long ago (unless the player picked it), or the version
/// is still missing (even after a pick that left it empty).
fn needs_reading(known: Option<&Software>, version_missing: bool, now: i64) -> bool {
    known.is_none_or(|k| (k.version.is_empty() && version_missing) || (!k.picked && now - k.at > REFRESH_KNOWN_MS))
}

/// What's kept after reading the files: a player's pick keeps its software (and its version, if it had one) and only
/// takes the version read; otherwise what was read, with FMCH's software where the files didn't say. None: nothing new.
fn merged(old: Option<&Software>, found: Software, fmch_software: &str) -> Option<Software> {
    if let Some(k) = old.filter(|k| k.picked) {
        if !k.version.is_empty() || found.version.is_empty() {
            return None;
        }
        return Some(Software { version: found.version, at: found.at, ..k.clone() });
    }
    let mut found = found;
    if found.software.is_empty() {
        found.software = fmch_software.to_ascii_lowercase();
    }
    (!found.software.is_empty() || !found.version.is_empty()).then_some(found)
}

/// What was remembered for a server (read or picked), to put back with [`restore`].
pub async fn remembered(id: &str) -> Option<Software> {
    known().await.remove(id)
}

/// Puts back what [`remembered`] gave (None: forgets the server, so its files are read again).
pub async fn restore(id: &str, old: Option<Software>) -> Result<()> {
    let mut map = known().await;
    match old {
        Some(k) => map.insert(id.to_string(), k),
        None => map.remove(id),
    };
    tried().lock().unwrap().remove(id);
    write_json(&paths::root().join(SOFTWARE_FILE), &map).await
}

/// The player says what the server runs (FMCH didn't, and its files didn't tell); empty `software`: forget it.
pub async fn pick(id: &str, software: &str, version: &str) -> Result<()> {
    let mut map = known().await;
    let software = software.trim().to_ascii_lowercase();
    if software.is_empty() {
        map.remove(id);
    } else {
        map.insert(id.to_string(), Software { software, version: version.trim().to_string(), at: now_ms(), picked: true });
    }
    tried().lock().unwrap().remove(id);
    write_json(&paths::root().join(SOFTWARE_FILE), &map).await
}

// ---------- Modrinth ----------

#[derive(Deserialize)]
struct MrHit {
    project_id: String,
    slug: String,
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    author: String,
    #[serde(default)]
    downloads: u64,
    #[serde(default)]
    icon_url: Option<String>,
    #[serde(default)]
    project_type: String,
}

#[derive(Deserialize)]
struct MrProject {
    id: String,
    title: String,
    #[serde(default)]
    icon_url: Option<String>,
    #[serde(default)]
    server_side: String,
}

#[derive(Deserialize, Clone)]
struct MrFile {
    url: String,
    filename: String,
    size: u64,
    #[serde(default)]
    primary: bool,
    hashes: MrHashes,
}

#[derive(Deserialize, Clone)]
struct MrHashes {
    sha1: String,
}

#[derive(Deserialize, Clone)]
struct MrDep {
    #[serde(default)]
    project_id: Option<String>,
    dependency_type: String,
}

#[derive(Deserialize, Clone)]
struct MrVersion {
    version_number: String,
    #[serde(default)]
    version_type: String,
    files: Vec<MrFile>,
    #[serde(default)]
    dependencies: Vec<MrDep>,
}

/// Where a server's mods or plugins go.
fn folder(software: &str) -> &'static str {
    if takes_plugins(software) {
        "/plugins"
    } else {
        "/mods"
    }
}

fn fits(server: &FmchServer) -> FmchResultAny<()> {
    if loaders(&server.software).is_empty() || server.minecraft_version.is_empty() {
        return Err(FmchError::NotAvailableYet("addons".into()));
    }
    Ok(())
}

type FmchResultAny<T> = std::result::Result<T, FmchError>;

pub async fn search(server: &FmchServer, query: &str) -> Result<Vec<AddonHit>> {
    fits(server)?;
    let plugins = takes_plugins(&server.software);
    let mut facets: Vec<Vec<String>> = vec![
        vec![format!("project_type:{}", if plugins { "plugin" } else { "mod" })],
        loaders(&server.software).iter().map(|l| format!("categories:{l}")).collect(),
        vec![format!("versions:{}", server.minecraft_version)],
    ];
    if !plugins {
        facets.push(vec!["server_side:required".into(), "server_side:optional".into()]);
    }
    let index = if query.trim().is_empty() { "downloads" } else { "relevance" };
    let url = format!("{API}/search?query={}&limit=30&index={index}&facets={}", enc(query.trim()), enc(&serde_json::to_string(&facets)?));
    #[derive(Deserialize)]
    struct Res {
        hits: Vec<MrHit>,
    }
    let r: Res = fetch_json(&url).await?;
    Ok(r.hits
        .into_iter()
        .map(|h| AddonHit {
            url: format!("https://modrinth.com/{}/{}", if plugins { "plugin" } else { h.project_type.as_str() }, h.slug),
            project_id: h.project_id,
            title: h.title,
            description: h.description,
            author: h.author,
            downloads: h.downloads,
            source: "modrinth".into(),
            icon_url: h.icon_url.filter(|u| !u.is_empty()),
        })
        .collect())
}

/// The newest release (else the newest of any kind) of a list Modrinth gives newest first.
fn newest(versions: Vec<MrVersion>) -> Option<MrVersion> {
    versions.iter().find(|v| v.version_type == "release").cloned().or_else(|| versions.into_iter().next())
}

async fn versions(server: &FmchServer, project: &str) -> Result<Vec<MrVersion>> {
    let url = format!(
        "{API}/project/{}/version?loaders={}&game_versions={}",
        enc(project),
        enc(&serde_json::to_string(loaders(&server.software))?),
        enc(&serde_json::to_string(&[&server.minecraft_version])?)
    );
    fetch_json(&url).await
}

/// A file to send, with what's recorded once it's on the server.
#[derive(Clone)]
struct Pick {
    url: String,
    sha1: String,
    addon: Addon,
    size: u64,
}

async fn resolve(server: &FmchServer, installed: &[Addon], add: &[String]) -> Result<(Vec<Pick>, Vec<Skipped>)> {
    fits(server)?;
    let plugins = takes_plugins(&server.software);
    let have: HashSet<&str> = installed.iter().map(|a| a.project_id.as_str()).collect();
    let mut seen: HashSet<String> = HashSet::new();
    let (mut picks, mut skipped) = (Vec::new(), Vec::new());
    let mut stack: Vec<(String, Option<String>)> = add.iter().rev().map(|p| (p.clone(), None)).collect();
    while let Some((pid, needed_by)) = stack.pop() {
        if !seen.insert(pid.clone()) || (needed_by.is_some() && have.contains(pid.as_str())) {
            continue;
        }
        // One project Modrinth can't answer for is skipped; the others still go.
        let p: MrProject = match fetch_json(&format!("{API}/project/{}", enc(&pid))).await {
            Ok(p) => p,
            Err(_) => {
                skipped.push(Skipped { title: pid.clone(), reason: "noVersion".into() });
                continue;
            }
        };
        if !plugins && p.server_side == "unsupported" {
            skipped.push(Skipped { title: p.title, reason: "clientOnly".into() });
            continue;
        }
        let Some(v) = newest(versions(server, &p.id).await.unwrap_or_default()) else {
            skipped.push(Skipped { title: p.title, reason: "noVersion".into() });
            continue;
        };
        let Some(f) = v.files.iter().find(|f| f.primary).or(v.files.first()).cloned() else {
            skipped.push(Skipped { title: p.title, reason: "noVersion".into() });
            continue;
        };
        if f.size > UPLOAD_MAX || super::client::file_name(&f.filename).is_err() {
            skipped.push(Skipped { title: p.title, reason: "noVersion".into() });
            continue;
        }
        for d in v.dependencies.iter().filter(|d| d.dependency_type == "required") {
            if let Some(dep) = &d.project_id {
                stack.push((dep.clone(), Some(p.title.clone())));
            }
        }
        picks.push(Pick {
            url: f.url,
            sha1: f.hashes.sha1,
            size: f.size,
            addon: Addon {
                project_id: p.id,
                title: p.title,
                version: v.version_number,
                source: "modrinth".into(),
                file: f.filename,
                icon_url: p.icon_url.filter(|u| !u.is_empty()),
                required_by: needed_by.into_iter().collect(),
            },
        });
    }
    Ok((picks, skipped))
}

fn plan_file(a: &Addon, size: u64) -> PlanFile {
    PlanFile { project_id: a.project_id.clone(), title: a.title.clone(), version: a.version.clone(), file: a.file.clone(), size, source: a.source.clone(), required_by: a.required_by.clone() }
}

fn restarts(server: &FmchServer) -> bool {
    matches!(server.status, ServerStatus::Online | ServerStatus::Starting)
}

pub async fn plan(server: &FmchServer, add: &[String], remove: &[String]) -> Result<Plan> {
    let installed = installed_of(&server.id).await;
    let (picks, skipped) = resolve(server, &installed, add).await?;
    let gone: Vec<PlanFile> = installed.iter().filter(|a| remove.contains(&a.project_id)).map(|a| plan_file(a, 0)).collect();
    Ok(Plan {
        bytes: picks.iter().map(|p| p.size).sum(),
        restart: restarts(server) && (!picks.is_empty() || !gone.is_empty()),
        add: picks.iter().map(|p| plan_file(&p.addon, p.size)).collect(),
        remove: gone,
        skipped,
    })
}

// ---------- What ResinCraft installed ----------

async fn all_installed() -> BTreeMap<String, Vec<Addon>> {
    read_json(&paths::root().join(INSTALLED_FILE)).await.unwrap_or_default()
}

pub(crate) async fn installed_of(server_id: &str) -> Vec<Addon> {
    all_installed().await.remove(server_id).unwrap_or_default()
}

fn install_lock() -> &'static tokio::sync::Mutex<()> {
    static L: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();
    L.get_or_init(|| tokio::sync::Mutex::new(()))
}

async fn update_installed(server_id: &str, f: impl FnOnce(&mut Vec<Addon>)) -> Result<()> {
    let _g = install_lock().lock().await;
    let mut all = all_installed().await;
    let list = all.entry(server_id.to_string()).or_default();
    f(list);
    if list.is_empty() {
        all.remove(server_id);
    }
    write_json(&paths::root().join(INSTALLED_FILE), &all).await
}

/// What ResinCraft installed on this server, leaving out files that aren't in its folder any more.
pub async fn addons<C: FmchClient>(c: &C, tok: &str, server: &FmchServer) -> Result<Vec<Addon>> {
    let list = installed_of(&server.id).await;
    if list.is_empty() {
        return Ok(list);
    }
    let Ok(files) = c.files(tok, &server.id, folder(&server.software), 1, 100).await else {
        return Ok(list);
    };
    if files.has_more {
        return Ok(list);
    }
    let names: HashSet<&str> = files.entries.iter().map(|e| e.name.as_str()).collect();
    let (kept, gone): (Vec<Addon>, Vec<Addon>) = list.into_iter().partition(|a| names.contains(a.file.as_str()));
    if !gone.is_empty() {
        let keep: HashSet<String> = kept.iter().map(|a| a.file.clone()).collect();
        update_installed(&server.id, |l| l.retain(|a| keep.contains(&a.file))).await?;
    }
    Ok(kept)
}

// ---------- Installing ----------

fn jobs() -> &'static Mutex<HashMap<String, Job>> {
    static J: OnceLock<Mutex<HashMap<String, Job>>> = OnceLock::new();
    J.get_or_init(Default::default)
}

fn set(job: &Job) {
    jobs().lock().unwrap().insert(job.id.clone(), job.clone());
}

pub fn job(id: &str) -> FmchResultAny<Job> {
    jobs().lock().unwrap().get(id).cloned().ok_or(FmchError::NotFound)
}

/// The code the UI translates (`servers.fmch.error.<code>`) for a failure.
fn code_of(e: &anyhow::Error) -> String {
    match e.downcast_ref::<FmchError>() {
        Some(f) => f.to_string().trim_start_matches("fmch:").split(':').next().unwrap_or("api").to_string(),
        None => "unreachable".into(),
    }
}

/// Takes a file out of the server's folder: deleted where FMCH offers that, else renamed to `.disabled` (servers load
/// only `.jar` files, so it's no longer loaded).
async fn take_out<C: FmchClient>(c: &C, tok: &str, id: &str, dir: &str, file: &str) -> FmchResultAny<()> {
    match c.delete_files(tok, id, dir, &[file.to_string()]).await {
        Err(FmchError::NotAvailableYet(_)) => c.rename(tok, id, dir, file, &format!("{file}.disabled")).await,
        Err(FmchError::NotFound) => Ok(()),
        r => r,
    }
}

/// Uploads one file, trying again (up to 4 times) when FMCH says too many requests at once, when the relay had to
/// sign in to FMCH again, or when FMCH couldn't be reached: several files go up back to back.
async fn upload_retrying<C: FmchClient>(c: &C, tok: &str, id: &str, dir: &str, file: &str, local: &std::path::Path) -> FmchResultAny<()> {
    let mut tries = 0;
    loop {
        tries += 1;
        let wait = match c.upload(tok, id, dir, file, local).await {
            Ok(_) => return Ok(()),
            Err(e) if tries >= 4 => return Err(e),
            Err(FmchError::RateLimited(s)) => s.clamp(2, 60),
            Err(FmchError::Api { code, .. }) if code == "tryAgain" => 1,
            Err(FmchError::Unreachable) => 3 * tries,
            Err(e) => return Err(e),
        };
        tokio::time::sleep(std::time::Duration::from_secs(wait)).await;
    }
}

/// Starts sending the files: the job is followed with [`job`].
pub async fn install<C: FmchClient + Clone + Send + Sync + 'static>(c: C, tok: String, server: FmchServer, add: Vec<String>, remove: Vec<String>) -> Result<Job> {
    if jobs().lock().unwrap().values().any(|j| j.server_id == server.id && !j.stage.finished()) {
        return Err(FmchError::Api { code: "busy".into(), message: "Mods are already being sent to this server.".into() }.into());
    }
    let installed = installed_of(&server.id).await;
    let (picks, _) = resolve(&server, &installed, &add).await?;
    let gone: Vec<Addon> = installed.iter().filter(|a| remove.contains(&a.project_id)).cloned().collect();
    let restart = restarts(&server) && (!picks.is_empty() || !gone.is_empty());
    let mut job = Job {
        id: format!("rj-{}-{}", server.id, now_ms()),
        server_id: server.id.clone(),
        stage: JobStage::Queued,
        done: 0,
        total: picks.len() as u32,
        removing: gone.len() as u32,
        restart,
        bytes: 0,
        total_bytes: picks.iter().map(|p| p.size).sum(),
        current: None,
        error: None,
    };
    set(&job);
    let first = job.clone();
    tokio::spawn(async move {
        if let Err(e) = send(&c, &tok, &server, picks, gone, &installed, &mut job).await {
            job.stage = JobStage::Failed;
            job.current = None;
            job.error = Some(code_of(&e));
            set(&job);
        }
    });
    Ok(first)
}

async fn send<C: FmchClient>(c: &C, tok: &str, server: &FmchServer, picks: Vec<Pick>, gone: Vec<Addon>, installed: &[Addon], job: &mut Job) -> Result<()> {
    let id = &server.id;
    let dir = folder(&server.software);
    let name = dir.trim_start_matches('/');
    let work: PathBuf = paths::cache().join("fmch-send").join(&job.id);
    if !picks.is_empty() {
        job.stage = JobStage::Sending;
        set(job);
        // The folder may not be there yet (FMCH answers an error when it is: that's fine).
        let _ = c.mkdir(tok, id, "/", name).await;
        tokio::fs::create_dir_all(&work).await?;
    }
    let result = async {
        for p in &picks {
            job.current = Some(p.addon.file.clone());
            set(job);
            let local = work.join(&p.addon.file);
            download_file(&DownloadItem::new(&p.url, &local).hash(Some(Hash::sha1(&p.sha1))).size(Some(p.size))).await?;
            let sent = upload_retrying(c, tok, id, dir, &p.addon.file, &local).await;
            let _ = tokio::fs::remove_file(&local).await;
            sent?;
            // An older version ResinCraft installed is taken out once the new one is there.
            if let Some(old) = installed.iter().find(|a| a.project_id == p.addon.project_id && a.file != p.addon.file) {
                let _ = take_out(c, tok, id, dir, &old.file).await;
            }
            let a = p.addon.clone();
            update_installed(id, move |l| {
                l.retain(|x| x.project_id != a.project_id);
                l.push(a);
            })
            .await?;
            job.done += 1;
            job.bytes += p.size;
            set(job);
        }
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let _ = tokio::fs::remove_dir_all(&work).await;
    result?;
    if !gone.is_empty() {
        job.stage = JobStage::Removing;
        job.current = None;
        set(job);
        for a in &gone {
            take_out(c, tok, id, dir, &a.file).await.map_err(|e| anyhow!(e))?;
            let pid = a.project_id.clone();
            update_installed(id, move |l| l.retain(|x| x.project_id != pid)).await?;
        }
    }
    if job.restart {
        job.stage = JobStage::Starting;
        job.current = None;
        set(job);
        c.power(tok, id, PowerAction::Restart).await.map_err(|e| anyhow!(e))?;
    }
    job.stage = JobStage::Done;
    job.current = None;
    set(job);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(name: &str, dir: bool) -> FileEntry {
        FileEntry { name: name.into(), path: format!("/{name}"), dir, size: None, modified: None, mime: None }
    }

    #[test]
    fn logs_say_what_a_server_runs() {
        let fabric = "[12:00:01] [main/INFO]: Loading Minecraft 1.21.4 with Fabric Loader 0.16.9\n[12:00:05] [Server thread/INFO]: Starting minecraft server version 1.21.4";
        assert_eq!((from_log(fabric).software.as_str(), from_log(fabric).version.as_str()), ("fabric", "1.21.4"));
        let paper = "[12:00:00 INFO]: Starting minecraft server version 1.21.1\n[12:00:01 INFO]: This server is running Paper version 1.21.1-119-master@a1b2c3d (2024-10-01) (Implementing API version 1.21.1-R0.1-SNAPSHOT)";
        assert_eq!((from_log(paper).software.as_str(), from_log(paper).version.as_str()), ("paper", "1.21.1"));
        let neo = "[main/INFO]: ModLauncher running: args [--launchTarget, forgeserver, --fml.neoForgeVersion, 21.1.77]\n[Server thread/INFO]: Starting minecraft server version 1.21.1";
        assert_eq!(from_log(neo).software, "neoforge");
        let forge = "[main/INFO]: ModLauncher running: args [--launchTarget, forgeserver, --fml.forgeVersion, 47.2.0]\nStarting minecraft server version 1.20.1";
        assert_eq!((from_log(forge).software.as_str(), from_log(forge).version.as_str()), ("forge", "1.20.1"));
        assert_eq!(from_log("[Server thread/INFO]: Starting minecraft server version 1.21.4\nDone (3.1s)!").software, "vanilla");
        assert_eq!(from_log("nothing useful"), Software::default());
    }

    #[test]
    fn jar_and_folder_names_say_it_when_there_is_no_log() {
        let s = from_files(&[entry("plugins", true), entry("paper-1.21.4-123.jar", false)]);
        assert_eq!((s.software.as_str(), s.version.as_str()), ("paper", "1.21.4"));
        let s = from_files(&[entry("fabric-server-mc.1.21.1-loader.0.16.9-launcher.1.0.1.jar", false)]);
        assert_eq!((s.software.as_str(), s.version.as_str()), ("fabric", "1.21.1"));
        let s = from_files(&[entry("neoforge-21.1.77-installer.jar", false)]);
        assert_eq!((s.software.as_str(), s.version.as_str()), ("neoforge", "1.21.1"));
        assert_eq!(neoforge_mc("21.0.10").as_deref(), Some("1.21"));
        let s = from_files(&[entry("server.jar", false), entry("plugins", true)]);
        assert_eq!((s.software.as_str(), s.version.as_str()), ("paper", ""));
        assert_eq!(from_files(&[entry("server.jar", false), entry(".fabric", true)]).software, "fabric");
        assert_eq!(from_files(&[entry("server.jar", false)]), Software::default());
        assert_eq!(version_at("1.21-pre1 x").as_deref(), Some("1.21-pre1"));
        assert_eq!(paper_history_version(r#"{"currentVersion":"git-Paper-123 (MC: 1.21.4)"}"#).as_deref(), Some("1.21.4"));
    }

    #[test]
    fn plugin_servers_use_plugins_and_others_mods() {
        assert!(takes_plugins("purpur") && takes_plugins("paper") && !takes_plugins("fabric"));
        assert_eq!((folder("paper"), folder("neoforge")), ("/plugins", "/mods"));
        assert!(loaders("vanilla").is_empty() && loaders("").is_empty());
        assert_eq!(loaders("quilt"), &["quilt", "fabric"]);
    }

    #[test]
    fn the_newest_release_wins() {
        let v = |n: &str, t: &str| MrVersion { version_number: n.into(), version_type: t.into(), files: vec![], dependencies: vec![] };
        assert_eq!(newest(vec![v("2.0-beta", "beta"), v("1.9", "release")]).unwrap().version_number, "1.9");
        assert_eq!(newest(vec![v("2.0-beta", "beta")]).unwrap().version_number, "2.0-beta");
        assert!(newest(vec![]).is_none());
    }

    #[test]
    fn failures_carry_the_uis_codes() {
        assert_eq!(code_of(&anyhow!(FmchError::NotAvailableYet("files".into()))), "notAvailableYet");
        assert_eq!(code_of(&anyhow!(FmchError::TooLarge)), "tooLarge");
        assert_eq!(code_of(&anyhow!("network down")), "unreachable");
    }

    fn sw(software: &str, version: &str, picked: bool) -> Software {
        Software { software: software.into(), version: version.into(), at: 1, picked }
    }

    #[test]
    fn a_pick_without_a_version_still_gets_the_version_read() {
        let now = 2;
        let picked = sw("paper", "", true);
        assert!(needs_reading(Some(&picked), true, now), "picked paper, no version: read the files");
        assert!(!needs_reading(Some(&sw("paper", "1.21.4", true)), true, now), "a full pick is kept");
        assert!(!needs_reading(Some(&picked), false, now), "FMCH gives the version");
        let kept = merged(Some(&picked), sw("purpur", "1.21.4", false), "").unwrap();
        assert_eq!((kept.software.as_str(), kept.version.as_str(), kept.picked), ("paper", "1.21.4", true));
        assert!(merged(Some(&picked), sw("", "", false), "").is_none(), "nothing read: nothing new");
    }

    #[test]
    fn fmch_software_fills_in_when_the_files_only_tell_the_version() {
        let k = merged(None, sw("", "1.21.4", false), "Paper").unwrap();
        assert_eq!((k.software.as_str(), k.version.as_str(), k.picked), ("paper", "1.21.4", false));
        assert!(needs_reading(None, true, 0));
        assert!(needs_reading(Some(&sw("paper", "", false)), true, 0), "read before, version still missing");
        assert!(!needs_reading(Some(&sw("paper", "1.21.4", false)), true, 0), "known and fresh");
    }
}
