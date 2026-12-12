//! The per-instance content index (`<instance>/content-index.json`) plus helpers shared by every
//! content source: modpack override extraction, zip reading, md5 checks and small format helpers.

use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};

use anyhow::{anyhow, Result};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

use crate::core::fsutil::{read_json, safe_join, write_json};
use crate::core::paths;
use crate::core::types::{ContentKind, Instance, LoaderType};

// ---------- Per-instance content index ----------

/// Where one installed file came from. Shared by every content source.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct IndexEntry {
    /// Bare id for Modrinth, "cf:<id>" for CurseForge.
    pub project_id: String,
    pub version_id: String,
    pub version_number: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon_url: Option<String>,
    pub sha1: String,
}

/// Maps "kind/filename" (without `.disabled`) to where the file came from.
pub type ContentIndex = BTreeMap<String, IndexEntry>;

fn index_file(id: &str) -> PathBuf {
    paths::instance_dir(id).join("content-index.json")
}

pub async fn load_index(id: &str) -> ContentIndex {
    read_json(&index_file(id)).await.unwrap_or_default()
}

pub async fn save_index(id: &str, idx: &ContentIndex) -> Result<()> {
    write_json(&index_file(id), idx).await
}

pub fn index_key(kind: ContentKind, filename: &str) -> String {
    format!("{}/{}", kind.as_str(), filename.strip_suffix(".disabled").unwrap_or(filename))
}

/// The folder inside the instance's game directory that holds `kind`.
pub fn folder_of(inst: &Instance, kind: ContentKind) -> PathBuf {
    // Horizon's content mods have their own folder.
    if inst.loader == LoaderType::Horizon && kind == ContentKind::Mod {
        return paths::game_dir(&inst.id).join(super::horizon::MODS_DIR);
    }
    paths::game_dir(&inst.id).join(kind.folder())
}

/// Loaders whose mods an instance can run (Quilt runs Fabric mods; NeoForge 1.20.1 still runs Forge mods;
/// Forge with LiteLoader runs both).
pub fn loaders_for(inst: &Instance) -> Vec<String> {
    match inst.loader {
        LoaderType::Forge if inst.liteloader.as_deref().is_some_and(|v| !v.is_empty()) => vec!["forge".into(), "liteloader".into()],
        LoaderType::Quilt => vec!["quilt".into(), "fabric".into()],
        // Modrinth's tag is "legacy-fabric"; many 1.8.9 mods are only tagged "fabric" (the game version keeps those
        // to old versions, and old Fabric mods are made for Legacy Fabric's mappings).
        LoaderType::Legacyfabric => vec!["legacy-fabric".into(), "fabric".into()],
        LoaderType::Neoforge if inst.mc_version == "1.20.1" => vec!["neoforge".into(), "forge".into()],
        l => vec![l.as_str().into()],
    }
}

/// Deletes any installed copy of `project_id` so a new version can take its place.
pub async fn remove_project_files(inst: &Instance, kind: ContentKind, project_id: &str, idx: &mut ContentIndex) -> Result<()> {
    let folder = folder_of(inst, kind);
    let prefix = format!("{}/", kind.as_str());
    let keys: Vec<String> = idx.iter().filter(|(k, e)| e.project_id == project_id && k.starts_with(&prefix)).map(|(k, _)| k.clone()).collect();
    for key in keys {
        let old = &key[prefix.len()..];
        if let Ok(p) = safe_join(&folder, old) {
            remove_if_exists(&p).await?;
            remove_if_exists(&PathBuf::from(format!("{}.disabled", p.display()))).await?;
        }
        idx.remove(&key);
    }
    Ok(())
}

async fn remove_if_exists(p: &Path) -> Result<()> {
    match tokio::fs::remove_file(p).await {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

/// Parses a loader name ("fabric", "NeoForge"…) into a LoaderType.
pub fn parse_loader(name: &str) -> Option<LoaderType> {
    let lower = name.to_lowercase();
    if matches!(lower.as_str(), "legacy-fabric" | "legacy_fabric" | "legacy fabric") {
        return Some(LoaderType::Legacyfabric);
    }
    serde_json::from_value(Value::String(lower)).ok()
}

// ---------- Zips (blocking: call from spawn_blocking) ----------

pub type Zip = zip::ZipArchive<std::fs::File>;

pub fn open_zip(path: &Path) -> Result<Zip> {
    let f = std::fs::File::open(path)?;
    Ok(zip::ZipArchive::new(f)?)
}

/// Reads one entry as text; None if missing.
pub fn read_zip_text<R: std::io::Read + std::io::Seek>(zip: &mut zip::ZipArchive<R>, name: &str) -> Result<Option<String>> {
    let mut entry = match zip.by_name(name) {
        Ok(e) => e,
        Err(zip::result::ZipError::FileNotFound) => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    let mut s = String::new();
    entry.read_to_string(&mut s)?;
    Ok(Some(s))
}

pub fn has_entry<R: std::io::Read + std::io::Seek>(zip: &zip::ZipArchive<R>, name: &str) -> bool {
    zip.index_for_name(name).is_some()
}

/// Unpacks every file whose name passes `map` (which returns the destination path relative to `dir`).
/// Every destination goes through `safe_join` (zip-slip guard).
pub fn extract_where<R: std::io::Read + std::io::Seek>(zip: &mut zip::ZipArchive<R>, dir: &Path, map: impl Fn(&str) -> Option<String>) -> Result<()> {
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i)?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().to_string();
        let Some(rel) = map(&name) else { continue };
        let dest = safe_join(dir, &rel)?;
        if dest == dir {
            continue;
        }
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut out = std::fs::File::create(&dest)?;
        std::io::copy(&mut entry, &mut out)?;
    }
    Ok(())
}

/// The files a modpack archive's override folders hold: (entry number, path in the game directory). Where two
/// folders hold the same path (overrides/ and client-overrides/), the later entry wins, as when unpacked in order.
pub fn override_entries(zip_path: &Path, prefixes: &[String]) -> Result<Vec<(usize, String)>> {
    let zip = open_zip(zip_path)?;
    let mut by_path: BTreeMap<String, usize> = BTreeMap::new();
    for i in 0..zip.len() {
        let Some(name) = zip.name_for_index(i) else { continue };
        if name.ends_with('/') {
            continue;
        }
        let Some(rel) = prefixes.iter().find(|p| name.starts_with(p.as_str())).map(|p| &name[p.len()..]) else { continue };
        if !rel.is_empty() {
            by_path.insert(rel.to_string(), i);
        }
    }
    Ok(by_path.into_iter().map(|(rel, i)| (i, rel)).collect())
}

/// A path as the game directory tells paths apart: Windows ignores case and takes both slashes.
pub fn path_key(rel: &str) -> String {
    let rel = rel.replace('\\', "/");
    if cfg!(windows) {
        rel.to_lowercase()
    } else {
        rel
    }
}

/// Unpacks the given entries (entry number, path relative to `dir`) on a few threads, each with its own handle on
/// the archive (blocking). A modpack's overrides are mostly thousands of small config files: created one after
/// another, the disk and the virus scanner wait on each in turn. Every destination goes through `safe_join`.
pub fn extract_entries(zip_path: &Path, dir: &Path, entries: &[(usize, String)]) -> Result<()> {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Mutex;
    if entries.is_empty() {
        return Ok(());
    }
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).clamp(1, 8).min(entries.len().div_ceil(16));
    let next = AtomicUsize::new(0);
    let failed: Mutex<Option<anyhow::Error>> = Mutex::new(None);
    std::thread::scope(|s| {
        for _ in 0..threads.max(1) {
            s.spawn(|| {
                let run = || -> Result<()> {
                    let mut zip = open_zip(zip_path)?;
                    loop {
                        if failed.lock().unwrap().is_some() {
                            return Ok(());
                        }
                        let i = next.fetch_add(1, Ordering::Relaxed);
                        let Some((index, rel)) = entries.get(i) else { return Ok(()) };
                        let dest = safe_join(dir, rel)?;
                        if dest == dir {
                            continue;
                        }
                        if let Some(parent) = dest.parent() {
                            std::fs::create_dir_all(parent)?;
                        }
                        let mut entry = zip.by_index(*index)?;
                        let mut out = std::fs::File::create(&dest)?;
                        std::io::copy(&mut entry, &mut out)?;
                    }
                };
                if let Err(e) = run() {
                    failed.lock().unwrap().get_or_insert(e);
                }
            });
        }
    });
    match failed.into_inner().unwrap() {
        Some(e) => Err(e),
        None => Ok(()),
    }
}


// ---------- Small format helpers ----------

/// Unix seconds to the same ISO string JavaScript's `toISOString()` produces.
pub fn iso_from_secs(secs: i64) -> String {
    chrono::DateTime::from_timestamp(secs, 0).map(|d| d.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)).unwrap_or_default()
}

/// Milliseconds since the epoch of an ISO date (like `Date.parse`); 0 if unparseable.
pub fn parse_date_ms(s: &str) -> i64 {
    chrono::DateTime::parse_from_rfc3339(s).map(|d| d.timestamp_millis()).unwrap_or(0)
}

/// JavaScript's `encodeURI`: escapes everything except URL syntax characters.
pub fn encode_uri(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b";,/?:@&=+$-_.!~*'()#".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// `a.localeCompare(b, undefined, { numeric: true })`, roughly: digit runs compare as numbers.
pub fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    fn chunks(s: &str) -> Vec<(bool, String)> {
        let mut out: Vec<(bool, String)> = Vec::new();
        for c in s.chars() {
            let d = c.is_ascii_digit();
            match out.last_mut() {
                Some((ld, cur)) if *ld == d => cur.push(c),
                _ => out.push((d, c.to_string())),
            }
        }
        out
    }
    let (ca, cb) = (chunks(a), chunks(b));
    for (x, y) in ca.iter().zip(cb.iter()) {
        let ord = if x.0 && y.0 {
            let (xt, yt) = (x.1.trim_start_matches('0'), y.1.trim_start_matches('0'));
            xt.len().cmp(&yt.len()).then_with(|| xt.cmp(yt))
        } else {
            x.1.to_lowercase().cmp(&y.1.to_lowercase())
        };
        if ord != std::cmp::Ordering::Equal {
            return ord;
        }
    }
    ca.len().cmp(&cb.len())
}

/// Case-insensitive ordering for display lists (close to `localeCompare`).
/// Sorts names the way people read them (like JS `localeCompare`): spaces and punctuation are ignored, letters
/// compare case-insensitively, and digit runs compare as numbers. "[EMF] Entity…" sorts under E.
pub fn display_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let key = |s: &str| s.chars().filter(|c| c.is_alphanumeric()).collect::<String>();
    natural_cmp(&key(a), &key(b)).then_with(|| a.to_lowercase().cmp(&b.to_lowercase())).then_with(|| a.cmp(b))
}

/// Accepts a number, a numeric string, or null (APIs that send `"123"` or `123` interchangeably).
pub fn lenient_u64<'de, D: Deserializer<'de>>(d: D) -> std::result::Result<Option<u64>, D::Error> {
    Ok(match Value::deserialize(d)? {
        Value::Number(n) => n.as_u64().or_else(|| n.as_f64().map(|f| f.max(0.0) as u64)),
        Value::String(s) => s.trim().parse::<f64>().ok().map(|f| f.max(0.0) as u64),
        _ => None,
    })
}

/// Like `lenient_u64` but defaulting to 0.
pub fn lenient_u64_zero<'de, D: Deserializer<'de>>(d: D) -> std::result::Result<u64, D::Error> {
    lenient_u64(d).map(|v| v.unwrap_or(0))
}

/// Removes a half-installed instance after a failed modpack install.
pub async fn discard_instance(id: &str) {
    // Its game files may be on their way already (`get_ready_early`); nothing more goes into the folder.
    crate::game::launch::stop_getting_ready(id);
    let _ = tokio::fs::remove_dir_all(paths::instance_dir(id)).await;
    // Its card went up when the install began.
    crate::core::events::list_changed("instances");
}

/// Removes a half-installed modpack instance when its install is cancelled (the work is dropped, so the install's
/// own error handling never runs). `keep` once the instance is complete.
pub struct InstanceGuard(Option<String>);

impl InstanceGuard {
    pub fn new(id: &str) -> InstanceGuard {
        InstanceGuard(Some(id.to_string()))
    }
    pub fn keep(mut self) {
        self.0 = None;
    }
}

impl Drop for InstanceGuard {
    fn drop(&mut self) {
        if let Some(id) = self.0.take() {
            tokio::spawn(async move { discard_instance(&id).await });
        }
    }
}

/// A file name from remote data, refused if it would escape its folder.
pub fn safe_name<'a>(name: &'a str) -> Result<&'a str> {
    if name.is_empty() || name.contains(['/', '\\']) || name == "." || name == ".." {
        return Err(anyhow!("Unsafe path: {name}"));
    }
    Ok(name)
}
