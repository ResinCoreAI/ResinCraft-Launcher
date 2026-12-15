//! Moving to another PC: everything the player made, in one backup file, and back. The file is PRAR (PuirkleRAR's
//! archive, `.prar`, see `backup_prar.rs`: mods and libraries that instances share are stored once) or a zip
//! (`.resincraft`, which anything can open). Both hold the same names.
//!
//! In the file: `resincraft-backup.json` (what's inside), `games/instances/<id>/…` and `games/servers/<id>/…`,
//! optionally the shared game files (`games/libraries|assets|versions|java/…`, which can also re-download), and
//! `launcher/settings.json`, `launcher/quickjoin.json` and `launcher/skins/…`. Never in it: signed-in accounts
//! (Windows encrypts them for this PC only), relay sessions, the playit.gg agent secret, DNS tokens, update state,
//! the chosen storage folder, per-launch natives, and the WebView's own caches.
//!
//! Importing adds to what's there: an instance or server whose id already exists comes in under a new id, the
//! Quick join list and skin library are merged, and the backup's settings are used only when asked (keeping this
//! PC's Java path and watch folders). A failed or cancelled import removes what it added.
//!
//! Sending an instance in chat uses the same file with one instance in it, named `<name>.resinpack`
//! (`share_instance`): PRAR where this build has PuirkleRAR, else a zip. Its receiver adds it with `import_share`,
//! which takes only that instance from the file (nothing else in it is placed) and drops what only means something on
//! the sender's PC or could run commands here (Java path and arguments, launch commands, environment, play time).

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use zip::write::SimpleFileOptions;

use super::events::Task;
use super::{backup_prar, paths, settings, shell, storage};
use crate::{bail_tr, err_tr, tr};

pub(super) const MANIFEST: &str = "resincraft-backup.json";
const FORMAT: &str = "resincraft-backup";
const VERSION: u32 = 1;
/// Shared game files that can come along (they also re-download by themselves). Not Java: a backup from someone else
/// could put a program there that every instance would then start as its Java (it downloads again, checked).
const GAME_FILES: &[&str] = &["libraries", "assets", "versions"];
/// Already compressed: stored as they are (much faster, and no bigger).
const STORED: &[&str] = &["jar", "zip", "png", "jpg", "jpeg", "webp", "gif", "mca", "mcr", "ogg", "mp3", "gz", "xz", "7z", "mrpack", "dat", "nbt"];

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: String,
    pub name: String,
}

/// `resincraft-backup.json`.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub format: String,
    pub version: u32,
    pub app_version: String,
    /// When it was made (Unix ms).
    pub created: i64,
    pub instances: Vec<Item>,
    pub servers: Vec<Item>,
    pub game_files: bool,
    /// Uncompressed size of everything in it.
    pub bytes: u64,
    /// A `.resinpack` sent in chat: what's in it, for the receiver to look over before adding it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub send: Option<crate::content::send::SendInfo>,
}

/// The kind of backup file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    /// PuirkleRAR's archive (`.prar`): much smaller, each piece of data stored once.
    Prar,
    /// A zip (`.resincraft`).
    Zip,
}

impl Format {
    fn ext(self) -> &'static str {
        match self {
            Format::Prar => "prar",
            Format::Zip => "resincraft",
        }
    }

    /// From the file's first bytes (so a renamed file still opens).
    fn of(path: &Path) -> Result<Format> {
        let mut head = [0u8; 4];
        std::fs::File::open(path)
            .and_then(|mut f| f.read_exact(&mut head))
            .map_err(|e| err_tr!("backup.unreadable", "Couldn't read {file}: {error}", file = path.display().to_string(), error = e.to_string()))?;
        match &head {
            b"PRAR" if backup_prar::available() => Ok(Format::Prar),
            b"PRAR" => bail_tr!("backup.noPrar", "This build of ResinCraft can't make or open PRAR backups. Use a zip backup instead."),
            b"PK\x03\x04" => Ok(Format::Zip),
            _ => bail_tr!("backup.notBackup", "That isn't a ResinCraft backup."),
        }
    }
}

/// The kinds of backup this build can make, the one to offer first at the front.
pub fn formats() -> Vec<Format> {
    if backup_prar::available() {
        vec![Format::Prar, Format::Zip]
    } else {
        vec![Format::Zip]
    }
}

/// What a backup file holds, for the import dialog.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub path: String,
    /// PRAR or zip. (The manifest's own `format` is its format name.)
    pub kind: Format,
    #[serde(flatten)]
    pub manifest: Manifest,
    /// Instance and server ids that already exist here (they come in as copies).
    pub existing: Vec<String>,
    /// Free space where instances are kept (None: unknown).
    pub free_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub path: String,
    /// Size of the backup file.
    pub bytes: u64,
    pub instances: usize,
    pub servers: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub instances: usize,
    pub servers: usize,
    /// Came in under a new id because the id was taken here.
    pub renamed: usize,
    pub skins: usize,
    pub quick_join: usize,
    pub settings: bool,
}

/// One file to put in the backup: where it is, its name in the backup, its size.
pub(crate) type Entry = (PathBuf, String, u64);

/// The name of an instance or server, from its own meta file.
fn name_of(meta: &Path) -> String {
    std::fs::read(meta)
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|v| v.get("name").and_then(Value::as_str).map(str::to_string))
        .unwrap_or_default()
}

/// Every file under `dir` as zip entries under `prefix`, leaving out top-level names in `skip` (relative to `dir`).
pub(crate) fn walk(dir: &Path, prefix: &str, skip: &[&str], out: &mut Vec<Entry>) {
    fn go(dir: &Path, prefix: &str, skip: &[&str], top: bool, out: &mut Vec<Entry>) {
        let Ok(rd) = std::fs::read_dir(dir) else { return };
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if top && skip.contains(&name.as_str()) {
                continue;
            }
            let zip_name = format!("{prefix}/{name}");
            match e.file_type() {
                Ok(t) if t.is_dir() => go(&e.path(), &zip_name, skip, false, out),
                Ok(t) if t.is_file() => out.push((e.path(), zip_name, e.metadata().map(|m| m.len()).unwrap_or(0))),
                _ => {}
            }
        }
    }
    go(dir, prefix, skip, true, out);
}

/// Everything that goes into a backup, and its manifest.
fn collect(game_files: bool) -> (Vec<Entry>, Manifest) {
    let mut files = Vec::new();
    let mut manifest = Manifest {
        format: FORMAT.into(),
        version: VERSION,
        app_version: env!("CARGO_PKG_VERSION").into(),
        created: super::fsutil::now_ms(),
        game_files,
        ..Manifest::default()
    };
    // Instances from every game library that's connected (core/gamelib.rs); the backup doesn't say which.
    let instance_roots = crate::core::gamelib::instance_roots();
    for (kind, dirs, meta, list) in [
        ("instances", instance_roots, "instance.json", &mut manifest.instances),
        ("servers", vec![paths::servers()], "server.json", &mut manifest.servers),
    ] {
        let mut found: Vec<_> = dirs.iter().filter_map(|d| std::fs::read_dir(d).ok()).flat_map(|rd| rd.flatten()).filter(|e| e.path().join(meta).is_file()).collect();
        found.sort_by_key(|e| e.file_name());
        // An id in two libraries (an old copy left by a move) only once.
        found.dedup_by_key(|e| e.file_name());
        for e in found {
            let id = e.file_name().to_string_lossy().to_string();
            list.push(Item { name: name_of(&e.path().join(meta)), id: id.clone() });
            // Natives are unpacked again on every launch.
            walk(&e.path(), &format!("games/{kind}/{id}"), &["natives"], &mut files);
        }
    }
    if game_files {
        for folder in GAME_FILES {
            walk(&paths::games().join(folder), &format!("games/{folder}"), &[], &mut files);
        }
    }
    let root = paths::root();
    for file in ["settings.json", "quickjoin.json"] {
        let p = root.join(file);
        if let Ok(m) = std::fs::metadata(&p) {
            files.push((p, format!("launcher/{file}"), m.len()));
        }
    }
    walk(&root.join("skins"), "launcher/skins", &[], &mut files);
    manifest.bytes = files.iter().map(|f| f.2).sum();
    (files, manifest)
}

pub(crate) fn options_for(name: &str, size: u64) -> SimpleFileOptions {
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    let opts = if STORED.contains(&ext.as_str()) {
        SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored)
    } else {
        // Fast deflate: configs and logs shrink a lot even at level 1.
        SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated).compression_level(Some(1))
    };
    opts.large_file(size >= u32::MAX as u64 / 2)
}

/// Writes the zip (on a blocking thread). Stops between files when `stop` is set.
fn write_backup(dest: &Path, files: &[Entry], manifest: &Manifest, stop: &AtomicBool, done: &AtomicU64) -> Result<()> {
    let mut zip = zip::ZipWriter::new(std::io::BufWriter::new(std::fs::File::create(dest)?));
    zip.start_file(MANIFEST, SimpleFileOptions::default())?;
    zip.write_all(&serde_json::to_vec_pretty(manifest)?)?;
    let mut buf = vec![0u8; 1 << 20];
    for (path, name, size) in files {
        if stop.load(Ordering::Relaxed) {
            bail!(super::events::cancelled_error());
        }
        // A file that vanished or is locked since listing is left out (a log being written, say).
        let Ok(mut f) = std::fs::File::open(path) else { continue };
        zip.start_file(name.as_str(), options_for(name, *size))?;
        loop {
            let n = f.read(&mut buf)?;
            if n == 0 {
                break;
            }
            zip.write_all(&buf[..n])?;
            done.fetch_add(n as u64, Ordering::Relaxed);
        }
    }
    zip.finish()?.flush()?;
    Ok(())
}

/// Writes the zip to a `.part` file next to `dest` and puts it in place when complete. A failed or cancelled backup
/// leaves nothing behind (this runs to the end on its own thread, even after Cancel drops the task).
fn write_zip(dest: &Path, files: &[Entry], manifest: &Manifest, stop: &AtomicBool, done: &AtomicU64) -> Result<()> {
    let tmp = dest.with_extension("resincraft.part");
    let written = write_backup(&tmp, files, manifest, stop, done).and_then(|_| {
        let _ = std::fs::remove_file(dest);
        Ok(std::fs::rename(&tmp, dest)?)
    });
    if written.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    written
}

/// Sets the flag when the task's work is dropped (Cancel in the task list).
struct StopOnDrop(Arc<AtomicBool>);
impl Drop for StopOnDrop {
    fn drop(&mut self) {
        self.0.store(true, Ordering::SeqCst);
    }
}

/// Runs `work` on a blocking thread, reporting `done` of `total` bytes as `label` until it ends.
pub(crate) async fn run_blocking<T: Send + 'static>(
    task: &Arc<Task>,
    label: impl Fn() -> crate::core::text::Text,
    total: u64,
    work: impl FnOnce(Arc<AtomicBool>, Arc<AtomicU64>) -> Result<T> + Send + 'static,
) -> Result<T> {
    let stop = Arc::new(AtomicBool::new(false));
    let _stop_on_drop = StopOnDrop(stop.clone());
    let done = Arc::new(AtomicU64::new(0));
    let (s, d) = (stop.clone(), done.clone());
    let mut handle = tokio::task::spawn_blocking(move || work(s, d));
    loop {
        tokio::select! {
            r = &mut handle => return r?,
            _ = tokio::time::sleep(Duration::from_millis(200)) => {
                let d = done.load(Ordering::Relaxed);
                task.update(label(), Some(if total == 0 { 0.0 } else { (d as f64 / total as f64).min(1.0) }));
            }
        }
    }
}

/// Makes a backup. `dest` None: asks where (Downloads by default). None back when the player cancelled the dialog.
pub async fn export(dest: Option<String>, game_files: bool, format: Format) -> Result<Option<ExportResult>> {
    if let Some(why) = storage::blocker().await {
        bail!(why);
    }
    if format == Format::Prar && !backup_prar::available() {
        bail_tr!("backup.noPrar", "This build of ResinCraft can't make or open PRAR backups. Use a zip backup instead.");
    }
    let dest = match dest {
        Some(d) => PathBuf::from(d),
        None => {
            let day = chrono_day();
            let default = shell::downloads_dir().join(format!("ResinCraft backup {day}.{}", format.ext()));
            let title = tr!("backup.saveTitle", "Save the backup").to_string();
            let filter: shell::Filter = match format {
                Format::Prar => ("ResinCraft backup (PRAR)", &["prar"]),
                Format::Zip => ("ResinCraft backup", &["resincraft"]),
            };
            match shell::save_file(&title, &default, &[filter]).await? {
                Some(p) => p,
                None => return Ok(None),
            }
        }
    };
    Task::run(tr!("backup.exporting", "Making a backup"), None, move |task| async move {
        let (files, manifest) = tokio::task::spawn_blocking(move || collect(game_files)).await?;
        let (d2, m2) = (dest.clone(), manifest.clone());
        let label = || tr!("backup.exportingDetail", "Making a backup");
        match format {
            Format::Zip => run_blocking(&task, label, manifest.bytes, move |stop, done| write_zip(&d2, &files, &m2, &stop, &done)).await?,
            Format::Prar => run_blocking(&task, label, backup_prar::SCALE, move |stop, done| backup_prar::write(&d2, files, &m2, &stop, &done)).await?,
        }
        let bytes = tokio::fs::metadata(&dest).await.map(|m| m.len()).unwrap_or(manifest.bytes);
        Ok(Some(ExportResult { path: dest.to_string_lossy().to_string(), bytes, instances: manifest.instances.len(), servers: manifest.servers.len() }))
    })
    .await
}

/// "2026-10-21" for file names.
fn chrono_day() -> String {
    let secs = super::fsutil::now_ms() / 1000;
    let z = secs / 86_400 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    format!("{:04}-{m:02}-{d:02}", yoe + era * 400 + i64::from(m <= 2))
}

fn read_manifest(path: &Path) -> Result<Manifest> {
    let text = match Format::of(path)? {
        Format::Zip => {
            let file = std::fs::File::open(path).map_err(|e| err_tr!("backup.unreadable", "Couldn't read {file}: {error}", file = path.display().to_string(), error = e.to_string()))?;
            let mut zip = zip::ZipArchive::new(file).map_err(|_| err_tr!("backup.notBackup", "That isn't a ResinCraft backup."))?;
            let mut text = String::new();
            zip.by_name(MANIFEST).map_err(|_| err_tr!("backup.notBackup", "That isn't a ResinCraft backup."))?.read_to_string(&mut text)?;
            text
        }
        Format::Prar => backup_prar::manifest_text(path).map_err(|_| err_tr!("backup.notBackup", "That isn't a ResinCraft backup."))?,
    };
    let m: Manifest = serde_json::from_str(&text).map_err(|_| err_tr!("backup.notBackup", "That isn't a ResinCraft backup."))?;
    if m.format != FORMAT {
        bail_tr!("backup.notBackup", "That isn't a ResinCraft backup.");
    }
    if m.version > VERSION {
        bail_tr!("backup.tooNew", "This backup was made by a newer ResinCraft ({version}). Update the launcher first.", version = m.app_version.clone());
    }
    Ok(m)
}

/// Asks for a backup file to import. None if cancelled.
pub async fn pick() -> Result<Option<String>> {
    let title = tr!("backup.openTitle", "Choose a ResinCraft backup").to_string();
    let exts: &[&str] = if backup_prar::available() { &["prar", "resincraft", SHARE_EXT] } else { &["resincraft", SHARE_EXT] };
    Ok(shell::pick_file(&title, &[("ResinCraft backup", exts)]).await?.map(|p| p.to_string_lossy().to_string()))
}

/// What's in a backup file, without importing it.
pub async fn inspect(path: &str) -> Result<BackupInfo> {
    let p = PathBuf::from(path);
    let (format, manifest) = tokio::task::spawn_blocking(move || anyhow::Ok((Format::of(&p)?, read_manifest(&p)?))).await??;
    let existing = manifest
        .instances
        .iter()
        .filter(|i| paths::instance_dir(&i.id).exists())
        .chain(manifest.servers.iter().filter(|s| paths::servers().join(&s.id).exists()))
        .map(|i| i.id.clone())
        .collect();
    Ok(BackupInfo { path: path.to_string(), kind: format, manifest, existing, free_bytes: storage::free_bytes(&paths::games()) })
}

/// A free id like `id`, given the ids already taken.
fn fresh_id(id: &str, taken: &dyn Fn(&str) -> bool) -> String {
    (2..).map(|n| format!("{id}-{n}")).find(|c| !taken(c)).unwrap_or_else(|| format!("{id}-copy"))
}

/// Where a zip entry goes, after mapping ids; None for anything this format doesn't put there (or unsafe names).
fn target(name: &str, map: &HashMap<(String, String), String>, games: &Path, staging: &Path) -> Option<PathBuf> {
    let parts: Vec<&str> = name.split('/').collect();
    if parts.iter().any(|p| p.is_empty() || *p == "." || *p == ".." || p.contains(':') || p.contains('\\')) {
        return None;
    }
    let join = |base: PathBuf, rest: &[&str]| rest.iter().fold(base, |b, p| b.join(p));
    match parts.as_slice() {
        ["games", kind @ ("instances" | "servers"), id, rest @ ..] if !rest.is_empty() => {
            let id = map.get(&(kind.to_string(), id.to_string())).cloned().unwrap_or_else(|| id.to_string());
            Some(join(games.join(kind).join(id), rest))
        }
        ["games", folder, rest @ ..] if GAME_FILES.contains(folder) && !rest.is_empty() => Some(join(games.join(folder), rest)),
        // Settings, Quick join and skins are merged after extracting, from a staging folder.
        ["launcher", rest @ ..] if !rest.is_empty() => Some(join(staging.to_path_buf(), rest)),
        _ => None,
    }
}

/// Whether a file going to `dest` is written: game files that exist already are kept. Notes the instance or server
/// folder it goes into, so a failed import can take it away again.
fn should_place(dest: &Path, games: &Path, staging: &Path, made: &std::sync::Mutex<Vec<PathBuf>>) -> bool {
    let is_item = dest.starts_with(games.join("instances")) || dest.starts_with(games.join("servers"));
    if !is_item && dest.exists() && !dest.starts_with(staging) {
        return false;
    }
    if is_item {
        let rel = dest.strip_prefix(games).map(Path::to_path_buf).unwrap_or_default();
        let top: PathBuf = rel.components().take(2).collect();
        let item = games.join(top);
        let mut m = made.lock().unwrap();
        if !m.contains(&item) {
            m.push(item);
        }
    }
    true
}

/// Unpacks a PRAR backup into a work folder next to the instances (same drive), then moves each file to where
/// `target` puts it. The work folder is always removed.
#[allow(clippy::too_many_arguments)]
fn extract_prar(path: &Path, games: &Path, map: &HashMap<(String, String), String>, staging: &Path, only: Option<&str>, stop: &AtomicBool, done: &AtomicU64, made: &std::sync::Mutex<Vec<PathBuf>>) -> Result<()> {
    let work = games.join(format!(".backup-import-{}", super::fsutil::now_ms()));
    let result = (|| {
        backup_prar::unpack(path, &work, stop, done)?;
        for (name, from) in backup_prar::files_in(&work) {
            if stop.load(Ordering::Relaxed) {
                bail!(super::events::cancelled_error());
            }
            if name == MANIFEST || !allowed(&name, only) {
                continue;
            }
            let Some(dest) = target(&name, map, games, staging) else { continue };
            if !should_place(&dest, games, staging, made) {
                continue;
            }
            if let Some(parent) = dest.parent() {
                std::fs::create_dir_all(parent)?;
            }
            move_file(&from, &dest)?;
        }
        done.store(backup_prar::SCALE, Ordering::Relaxed);
        Ok(())
    })();
    let _ = std::fs::remove_dir_all(&work);
    result
}

/// Whether an entry may be placed: everything, or with `only`, just that instance's own files (a shared instance).
fn allowed(name: &str, only: Option<&str>) -> bool {
    only.is_none_or(|id| name.strip_prefix("games/instances/").and_then(|r| r.strip_prefix(id)).is_some_and(|r| r.starts_with('/')))
}

/// A rename, or a copy when `to` is on another drive (the staging folder can be).
fn move_file(from: &Path, to: &Path) -> Result<()> {
    if std::fs::rename(from, to).is_ok() {
        return Ok(());
    }
    std::fs::copy(from, to)?;
    let _ = std::fs::remove_file(from);
    Ok(())
}

/// Extracts the backup (on a blocking thread). Game files that exist already are kept. Returns the instance and
/// server folders it made, so a failure can remove them.
fn extract(path: &Path, map: &HashMap<(String, String), String>, staging: &Path, only: Option<&str>, stop: &AtomicBool, done: &AtomicU64, made: &std::sync::Mutex<Vec<PathBuf>>) -> Result<()> {
    let games = paths::games();
    let mut zip = zip::ZipArchive::new(std::fs::File::open(path)?)?;
    let mut buf = vec![0u8; 1 << 20];
    for i in 0..zip.len() {
        if stop.load(Ordering::Relaxed) {
            bail!(super::events::cancelled_error());
        }
        let mut entry = zip.by_index(i)?;
        if entry.is_dir() || entry.name() == MANIFEST || !allowed(entry.name(), only) {
            continue;
        }
        let Some(dest) = target(entry.name(), map, &games, staging) else { continue };
        if !should_place(&dest, &games, staging, made) {
            done.fetch_add(entry.size(), Ordering::Relaxed);
            continue;
        }
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut out = std::io::BufWriter::new(std::fs::File::create(&dest)?);
        loop {
            let n = entry.read(&mut buf)?;
            if n == 0 {
                break;
            }
            out.write_all(&buf[..n])?;
            done.fetch_add(n as u64, Ordering::Relaxed);
        }
        out.flush()?;
    }
    Ok(())
}

/// Replaces quoted old ids with new ones in a small JSON file (an item's own meta, a server's link to its instance).
fn remap_ids_in(file: &Path, ids: &[(String, String)]) {
    let Ok(mut text) = std::fs::read_to_string(file) else { return };
    let before = text.clone();
    for (old, new) in ids {
        text = text.replace(&format!("\"{old}\""), &format!("\"{new}\""));
    }
    if text != before {
        let _ = std::fs::write(file, text);
    }
}

/// Imports a backup. `use_settings`: take the backup's settings (keeping this PC's Java path and watch folders).
pub async fn import(path: String, use_settings: bool) -> Result<ImportResult> {
    Ok(import_with(path, use_settings, false).await?.0)
}

/// Imports a backup, or with `share` a `.resinpack` (its one instance only). Also gives the ids things came in under.
async fn import_with(path: String, use_settings: bool, share: bool) -> Result<(ImportResult, HashMap<(String, String), String>, Manifest)> {
    if let Some(why) = storage::blocker().await {
        bail!(why);
    }
    let info = inspect(&path).await?;
    if share && (info.manifest.instances.len() != 1 || !info.manifest.servers.is_empty() || info.manifest.game_files) {
        bail_tr!("backup.notShare", "That isn't a ResinCraft instance file.");
    }
    let only = share.then(|| info.manifest.instances[0].id.clone());
    let format = info.kind;
    if let Some(free) = info.free_bytes {
        if free < info.manifest.bytes + 200 * 1024 * 1024 {
            bail_tr!(
                "backup.noSpace",
                "Not enough free space: the backup needs {need} and the drive has {free}. Choose another place for your instances in Settings → Storage, or free some space.",
                need = gb(info.manifest.bytes),
                free = gb(free)
            );
        }
    }
    let m = info.manifest;
    // Ids taken here come in under new ones.
    let mut map: HashMap<(String, String), String> = HashMap::new();
    for (kind, list) in [("instances", &m.instances), ("servers", &m.servers)] {
        let base = paths::games().join(kind);
        let mut planned: HashSet<String> = HashSet::new();
        // An instance id used in any game library counts as taken (core/gamelib.rs).
        let used = |c: &str| base.join(c).exists() || kind == "instances" && crate::core::gamelib::id_taken(c);
        for item in list.iter() {
            if used(&item.id) {
                let taken = |c: &str| used(c) || planned.contains(c);
                let new = fresh_id(&item.id, &taken);
                planned.insert(new.clone());
                map.insert((kind.to_string(), item.id.clone()), new);
            }
        }
    }
    let staging = paths::cache().join(format!("backup-import-{}", super::fsutil::now_ms()));
    let total = m.bytes;
    let title = if share { tr!("backup.addingShare", "Adding {name}", name = m.instances[0].name.clone()) } else { tr!("backup.importing", "Importing a backup") };
    Task::run(title, None, move |task| async move {
        let (p, map2, st) = (PathBuf::from(&path), map.clone(), staging.clone());
        // On its own thread, which runs to the end even after Cancel drops this task: so it cleans up there too.
        let work = move |stop: Arc<AtomicBool>, done: Arc<AtomicU64>| {
            let made = std::sync::Mutex::new(Vec::<PathBuf>::new());
            let r = match format {
                Format::Zip => extract(&p, &map2, &st, only.as_deref(), &stop, &done, &made),
                Format::Prar => extract_prar(&p, &paths::games(), &map2, &st, only.as_deref(), &stop, &done, &made),
            };
            if r.is_err() {
                // Take back what this import added (game files that came in are only caches).
                for dir in made.lock().unwrap().iter() {
                    let _ = std::fs::remove_dir_all(dir);
                }
                let _ = std::fs::remove_dir_all(&st);
            }
            r
        };
        let total = if format == Format::Prar { backup_prar::SCALE } else { total };
        run_blocking(&task, || tr!("backup.importingDetail", "Importing a backup"), total, work).await?;
        // New ids: fix each moved item's own meta, and links to renamed instances (a server's sync source).
        let instance_ids: Vec<(String, String)> = map.iter().filter(|((k, _), _)| k == "instances").map(|((_, old), new)| (old.clone(), new.clone())).collect();
        for ((kind, old), new) in &map {
            let dir = paths::games().join(kind).join(new);
            let meta = dir.join(if kind == "instances" { "instance.json" } else { "server.json" });
            remap_ids_in(&meta, &[(old.clone(), new.clone())]);
        }
        for s in &m.servers {
            let id = map.get(&("servers".to_string(), s.id.clone())).cloned().unwrap_or_else(|| s.id.clone());
            let dir = paths::servers().join(id);
            for f in ["server.json", "instance-sync.json"] {
                remap_ids_in(&dir.join(f), &instance_ids);
            }
        }
        if share {
            let _ = tokio::fs::remove_dir_all(&staging).await;
            let id = map.get(&("instances".to_string(), m.instances[0].id.clone())).cloned().unwrap_or_else(|| m.instances[0].id.clone());
            let meta = paths::instance_dir(&id).join("instance.json");
            if !meta.is_file() {
                let _ = tokio::fs::remove_dir_all(paths::instance_dir(&id)).await;
                bail_tr!("backup.notShare", "That isn't a ResinCraft instance file.");
            }
            clean_shared_meta(&meta, true);
            let result = ImportResult { instances: 1, servers: 0, renamed: map.len(), skins: 0, quick_join: 0, settings: false };
            return Ok((result, map, m));
        }
        let skins = merge_skins(&staging.join("skins")).await;
        let quick_join = merge_quick_join(&staging.join("quickjoin.json"), &instance_ids).await;
        let settings_used = use_settings && apply_settings(&staging.join("settings.json")).await;
        let _ = tokio::fs::remove_dir_all(&staging).await;
        Ok((ImportResult { instances: m.instances.len(), servers: m.servers.len(), renamed: map.len(), skins, quick_join, settings: settings_used }, map, m))
    })
    .await
}

// ----- Sharing an instance in chat: `.resinpack` -----

pub const SHARE_EXT: &str = "resinpack";
/// Fields of instance.json that only mean something on the sender's PC, or could run commands on the receiver's.
const SHARE_DROPPED: &[&str] = &["javaPath", "jvmArgs", "env", "commands", "playtime", "playtimeBy", "lastPlayed", "group", "syncSettings", "syncGroup", "pendingDownloads", "liveMods", "liveMixins"];
/// Share files older than this are leftovers (a send that never finished): removed when the next one is made.
const SHARE_KEEP_SECS: u64 = 6 * 3600;

/// Where share files are made (the launcher's cache).
pub fn share_dir() -> PathBuf {
    paths::cache().join("chat-send")
}

/// Drops `SHARE_DROPPED` from an instance's meta (and with `fresh`, makes it new: created now, never played).
fn clean_shared_meta(meta: &Path, fresh: bool) {
    let Some(mut v) = std::fs::read(meta).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { return };
    let Some(o) = v.as_object_mut() else { return };
    for k in SHARE_DROPPED {
        o.remove(*k);
    }
    o.insert("playtime".into(), Value::from(0));
    if fresh {
        o.insert("createdAt".into(), Value::from(super::fsutil::now_ms()));
    }
    if let Ok(b) = serde_json::to_vec_pretty(&v) {
        let _ = std::fs::write(meta, b);
    }
}

/// A file name from an instance's name: its own letters, minus what Windows doesn't allow.
fn share_file_name(name: &str, id: &str) -> String {
    let clean: String = name.chars().map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { '_' } else { c }).take(80).collect();
    let clean = clean.trim().trim_end_matches('.').trim().to_string();
    format!("{}.{SHARE_EXT}", if clean.is_empty() { id } else { &clean })
}

/// Removes share files left from sends that never finished.
pub(crate) fn clear_old_shares(dir: &Path) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let old = e.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.elapsed().ok()).is_some_and(|age| age.as_secs() > SHARE_KEEP_SECS);
        if old && e.file_type().is_ok_and(|t| t.is_file()) {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

/// The share file, and its size.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShareFile {
    pub path: String,
    pub bytes: u64,
}

/// Packs instance `id` into `<name>.resinpack` in `share_dir()`, for sending in chat. Remove it with `drop_share`
/// once it's sent. What of its game folder goes is `selection` (content/send.rs: mods, resource packs, shaders,
/// worlds and configs, item by item); None is the default, everything but worlds. Screenshots and logs never go.
pub async fn share_instance(id: String, selection: Option<crate::content::send::Selection>) -> Result<ShareFile> {
    if let Some(why) = storage::blocker().await {
        bail!(why);
    }
    let dir = paths::instance_dir(&id);
    let meta = dir.join("instance.json");
    if id.is_empty() || id.contains(['/', '\\']) || id.contains("..") || !meta.is_file() {
        bail!("There's no instance {id}.");
    }
    let name = name_of(&meta);
    let contents = crate::content::send::instance_contents(&id).await?;
    let selection = selection.unwrap_or_else(|| contents.defaults.clone());
    let folder = share_dir();
    tokio::fs::create_dir_all(&folder).await?;
    let format = formats()[0];
    Task::run(tr!("backup.sharing", "Packing {name}", name = name.clone()), Some(id.clone()), move |task| async move {
        let (folder2, id2, name2) = (folder.clone(), id.clone(), name.clone());
        // The meta goes as a cleaned copy (no Java path, launch commands, play time…).
        let (files, manifest, dest, meta_copy) = tokio::task::spawn_blocking(move || -> Result<_> {
            clear_old_shares(&folder2);
            let dest = crate::content::export::free_path(&folder2, &share_file_name(&name2, &id2));
            let meta_copy = folder2.join(format!(".{}-instance.json", super::fsutil::now_ms()));
            std::fs::copy(dir.join("instance.json"), &meta_copy)?;
            clean_shared_meta(&meta_copy, false);
            let prefix = format!("games/instances/{id2}");
            let mut files: Vec<Entry> = vec![(meta_copy.clone(), format!("{prefix}/instance.json"), std::fs::metadata(&meta_copy)?.len())];
            // The instance's own top-level files (its picture…), not its game folder, natives or meta.
            for e in std::fs::read_dir(&dir)?.flatten() {
                let n = e.file_name().to_string_lossy().to_string();
                if e.file_type().is_ok_and(|t| t.is_file()) && n != "instance.json" {
                    files.push((e.path(), format!("{prefix}/{n}"), e.metadata().map(|m| m.len()).unwrap_or(0)));
                }
            }
            let picked = crate::content::send::picked(&contents.items, &selection);
            let game = paths::game_dir(&id2);
            for item in &picked {
                crate::content::send::item_entries(&game, &contents, item, &format!("{prefix}/minecraft"), &mut files);
            }
            let send = crate::content::send::SendInfo { mc: contents.mc.clone(), loader: contents.loader.clone(), items: picked.into_iter().cloned().collect() };
            let manifest = Manifest {
                format: FORMAT.into(),
                version: VERSION,
                app_version: env!("CARGO_PKG_VERSION").into(),
                created: super::fsutil::now_ms(),
                instances: vec![Item { id: id2, name: name2 }],
                servers: vec![],
                game_files: false,
                bytes: files.iter().map(|f| f.2).sum(),
                send: Some(send),
            };
            Ok((files, manifest, dest, meta_copy))
        })
        .await??;
        let (d2, m2) = (dest.clone(), manifest.clone());
        let label = move || tr!("backup.sharing", "Packing {name}", name = name.clone());
        let written = match format {
            Format::Zip => run_blocking(&task, label, manifest.bytes, move |stop, done| write_zip(&d2, &files, &m2, &stop, &done)).await,
            Format::Prar => run_blocking(&task, label, backup_prar::SCALE, move |stop, done| backup_prar::write(&d2, files, &m2, &stop, &done)).await,
        };
        let _ = tokio::fs::remove_file(&meta_copy).await;
        written?;
        let bytes = tokio::fs::metadata(&dest).await?.len();
        Ok(ShareFile { path: dest.to_string_lossy().to_string(), bytes })
    })
    .await
}

/// Removes a share file once it's sent (only files in `share_dir()`).
pub async fn drop_share(path: &str) -> Result<()> {
    let p = PathBuf::from(path);
    let inside = match (p.parent().map(std::fs::canonicalize), std::fs::canonicalize(share_dir())) {
        (Some(Ok(parent)), Ok(dir)) => parent == dir,
        _ => false,
    };
    if inside && p.is_file() {
        tokio::fs::remove_file(&p).await?;
    }
    Ok(())
}

/// What `import_share` added.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedInstance {
    pub id: String,
    pub name: String,
}

/// Adds the instance in a `.resinpack` (sent in chat) to this launcher, under a new id when its own is taken.
pub async fn import_share(path: String) -> Result<SharedInstance> {
    let (_, map, m) = import_with(path, false, true).await?;
    let item = &m.instances[0];
    let id = map.get(&("instances".to_string(), item.id.clone())).cloned().unwrap_or_else(|| item.id.clone());
    Ok(SharedInstance { id, name: item.name.clone() })
}

fn gb(bytes: u64) -> String {
    format!("{:.1} GB", bytes as f64 / 1e9)
}

/// Adds the backup's skins this library doesn't have yet (same id or same image). Returns how many.
async fn merge_skins(from: &Path) -> usize {
    let dir = paths::root().join("skins");
    let read = |p: PathBuf| async move { super::fsutil::read_json::<Vec<Value>>(&p).await.unwrap_or_default() };
    let theirs = read(from.join("library.json")).await;
    if theirs.is_empty() {
        return 0;
    }
    let mut ours = read(dir.join("library.json")).await;
    let key = |v: &Value, k: &str| v.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
    let have: HashSet<String> = ours.iter().flat_map(|v| [key(v, "id"), key(v, "hash")]).filter(|s| !s.is_empty()).collect();
    let mut added = 0;
    let _ = tokio::fs::create_dir_all(&dir).await;
    for v in theirs {
        let id = key(&v, "id");
        if id.is_empty() || have.contains(&id) || have.contains(&key(&v, "hash")) {
            continue;
        }
        if tokio::fs::copy(from.join(format!("{id}.png")), dir.join(format!("{id}.png"))).await.is_ok() {
            ours.push(v);
            added += 1;
        }
    }
    if added > 0 {
        let _ = super::fsutil::write_json(&dir.join("library.json"), &ours).await;
    }
    added
}

/// Adds the backup's Quick join groups and entries this list doesn't have yet. Returns how many entries.
async fn merge_quick_join(from: &Path, instance_ids: &[(String, String)]) -> usize {
    use crate::player::quickjoin::{self, QuickJoin};
    let Some(mut theirs) = super::fsutil::read_json::<QuickJoin>(from).await else { return 0 };
    let renamed: BTreeMap<&str, &str> = instance_ids.iter().map(|(o, n)| (o.as_str(), n.as_str())).collect();
    for e in &mut theirs.entries {
        if let Some(new) = e.instance_id.as_deref().and_then(|i| renamed.get(i)) {
            e.instance_id = Some(new.to_string());
        }
    }
    let mut ours = quickjoin::get().await;
    let groups: HashSet<String> = ours.groups.iter().map(|g| g.id.clone()).collect();
    ours.groups.extend(theirs.groups.into_iter().filter(|g| !groups.contains(&g.id)));
    let have: HashSet<String> = ours.entries.iter().map(|e| quickjoin::address_key(&e.address)).collect();
    let new: Vec<_> = theirs.entries.into_iter().filter(|e| !have.contains(&quickjoin::address_key(&e.address))).collect();
    let added = new.len();
    ours.entries.extend(new);
    if added > 0 {
        let _ = quickjoin::save(ours).await;
    }
    added
}

/// Settings a backup never brings: this PC's own (Java, watch folders), and what would run programs for every
/// instance or open this PC to others (launch commands, environment, remote control, the assistants' server). A
/// backup can come from someone else; these stay as they are here.
const SETTINGS_KEPT: &[&str] = &["javaPath", "watchFolders", "commands", "env", "remoteControl", "remoteFullControl", "mcp", "mcpPort"];

/// Uses the backup's settings, keeping what belongs to this PC. False when there were none.
async fn apply_settings(from: &Path) -> bool {
    let Some(Value::Object(mut theirs)) = super::fsutil::read_json::<Value>(from).await else { return false };
    for key in SETTINGS_KEPT {
        theirs.remove(*key);
    }
    if let Some(Value::String(args)) = theirs.get_mut("jvmArgs") {
        *args = safe_jvm_args(args);
    }
    settings::set(Value::Object(theirs)).await.is_ok()
}

/// Java flags without the ones that start other programs or load code from outside the game: `-XX:OnError=`,
/// `-XX:OnOutOfMemoryError=`, agents, the boot class path, and `@file` (more flags read from a file).
pub(crate) fn safe_jvm_args(args: &str) -> String {
    const RISKY: &[&str] = &["-xx:onerror", "-xx:onoutofmemoryerror", "-javaagent", "-agentlib", "-agentpath", "-xbootclasspath", "-djava.system.class.loader"];
    // Split on spaces outside quotes, so "-XX:OnError=cmd /c x" goes as one flag.
    let (mut flags, mut cur, mut quote) = (Vec::<String>::new(), String::new(), None::<char>);
    for c in args.chars() {
        match (c, quote) {
            ('"' | '\'', None) => {
                quote = Some(c);
                cur.push(c);
            }
            (c, Some(q)) if c == q => {
                quote = None;
                cur.push(c);
            }
            (c, None) if c.is_whitespace() => {
                if !cur.is_empty() {
                    flags.push(std::mem::take(&mut cur));
                }
            }
            (c, _) => cur.push(c),
        }
    }
    if !cur.is_empty() {
        flags.push(cur);
    }
    flags
        .into_iter()
        .filter(|a| {
            let l = a.trim_matches(['"', '\'']).to_ascii_lowercase();
            !l.starts_with('@') && !RISKY.iter().any(|r| l.starts_with(r))
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// `backup:*` requests.
pub async fn handle(channel: &str, args: super::Args) -> Result<Value> {
    use super::router::json;
    match channel {
        "backup:export" => {
            let format = args.get::<Option<Format>>(2)?.unwrap_or(formats()[0]);
            json(export(args.get::<Option<String>>(0)?, args.get::<Option<bool>>(1)?.unwrap_or(false), format).await?)
        }
        "backup:formats" => json(formats()),
        "backup:pick" => json(pick().await?),
        "backup:inspect" => json(inspect(&args.get::<String>(0)?).await?),
        "backup:import" => json(import(args.get::<String>(0)?, args.get::<Option<bool>>(1)?.unwrap_or(true)).await?),
        "backup:shareInstance" => json(share_instance(args.get::<String>(0)?, args.get(1)?).await?),
        "backup:dropShare" => json(drop_share(&args.get::<String>(0)?).await?),
        "backup:importShare" => json(import_share(args.get::<String>(0)?).await?),
        _ => bail!("Unknown request: {channel}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imported_java_flags_lose_the_ones_that_run_programs() {
        let theirs = "-Xmx4G -XX:+UseG1GC -XX:OnOutOfMemoryError=calc.exe -javaagent:evil.jar \"-XX:OnError=cmd /c x\" @flags.txt -Dfoo=bar -agentpath:x.dll";
        assert_eq!(safe_jvm_args(theirs), "-Xmx4G -XX:+UseG1GC -Dfoo=bar");
        assert_eq!(safe_jvm_args("\"-Dname=a b\" -Xmx1G"), "\"-Dname=a b\" -Xmx1G");
        assert_eq!(safe_jvm_args("-Xms1G  -Xmx2G"), "-Xms1G -Xmx2G");
    }

    #[test]
    fn a_backup_places_no_java() {
        let (games, staging) = (Path::new("/g"), Path::new("/s"));
        assert_eq!(target("games/java/evil/bin/javaw.exe", &HashMap::new(), games, staging), None);
        assert!(target("games/libraries/a/b.jar", &HashMap::new(), games, staging).is_some());
    }

    #[test]
    fn maps_entries_safely() {
        let games = Path::new("G");
        let staging = Path::new("S");
        let mut map = HashMap::new();
        map.insert(("instances".to_string(), "cozy".to_string()), "cozy-2".to_string());
        let t = |n: &str| target(n, &map, games, staging);
        assert_eq!(t("games/instances/cozy/minecraft/options.txt"), Some(games.join("instances").join("cozy-2").join("minecraft").join("options.txt")));
        assert_eq!(t("games/servers/smp/world/level.dat"), Some(games.join("servers").join("smp").join("world").join("level.dat")));
        assert_eq!(t("games/libraries/a/b.jar"), Some(games.join("libraries").join("a").join("b.jar")));
        assert_eq!(t("launcher/skins/x.png"), Some(staging.join("skins").join("x.png")));
        for bad in ["games/instances/../../evil", "games/instances/cozy", "games/cache/x", "launcher/../x", "other/x", "games/instances/a/C:/x", "games/instances//x", "games/instances/a\\..\\x"] {
            assert_eq!(t(bad), None, "{bad}");
        }
    }

    #[test]
    fn fresh_ids_skip_taken_ones() {
        let taken: HashSet<&str> = ["cozy-2", "cozy-3"].into_iter().collect();
        assert_eq!(fresh_id("cozy", &|c| taken.contains(c)), "cozy-4");
        assert_eq!(fresh_id("smp", &|_| false), "smp-2");
    }

    #[test]
    fn stores_compressed_files_as_they_are() {
        let stored = |n: &str| options_for(n, 10);
        // Can't read options back, so compare with what a stored entry is built from.
        assert_eq!(format!("{:?}", stored("mods/a.jar")), format!("{:?}", SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored).large_file(false)));
        assert_ne!(format!("{:?}", stored("config/a.toml")), format!("{:?}", stored("mods/a.jar")));
    }

    #[test]
    fn remaps_quoted_ids_only() {
        let dir = std::env::temp_dir().join(format!("resin-backup-remap-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("server.json");
        std::fs::write(&f, r#"{"id":"cozy","name":"cozy server","from":"cozy"}"#).unwrap();
        remap_ids_in(&f, &[("cozy".into(), "cozy-2".into())]);
        assert_eq!(std::fs::read_to_string(&f).unwrap(), r#"{"id":"cozy-2","name":"cozy server","from":"cozy-2"}"#);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn round_trip_through_a_zip() {
        // write_backup + extract against fixture folders (not the real data folder).
        let dir = std::env::temp_dir().join(format!("resin-backup-rt-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let src = dir.join("src");
        std::fs::create_dir_all(src.join("minecraft/saves/W")).unwrap();
        std::fs::write(src.join("instance.json"), r#"{"id":"cozy","name":"Cozy"}"#).unwrap();
        std::fs::write(src.join("minecraft/saves/W/level.dat"), [1u8, 2, 3]).unwrap();
        std::fs::write(src.join("minecraft/options.txt"), "fov:90").unwrap();
        let mut files = Vec::new();
        walk(&src, "games/instances/cozy", &["natives"], &mut files);
        assert_eq!(files.len(), 3);
        let manifest = Manifest { format: FORMAT.into(), version: VERSION, instances: vec![Item { id: "cozy".into(), name: "Cozy".into() }], ..Default::default() };
        let zip_path = dir.join("b.resincraft");
        write_backup(&zip_path, &files, &manifest, &AtomicBool::new(false), &AtomicU64::new(0)).unwrap();
        assert_eq!(read_manifest(&zip_path).unwrap().instances[0].name, "Cozy");
        // Extract with a remap, into a fake games folder through `target`.
        let games = dir.join("games");
        let mut map = HashMap::new();
        map.insert(("instances".to_string(), "cozy".to_string()), "cozy-2".to_string());
        let mut zip = zip::ZipArchive::new(std::fs::File::open(&zip_path).unwrap()).unwrap();
        for i in 0..zip.len() {
            let mut e = zip.by_index(i).unwrap();
            let Some(dest) = target(e.name(), &map, &games, &dir.join("staging")) else { continue };
            std::fs::create_dir_all(dest.parent().unwrap()).unwrap();
            std::io::copy(&mut e, &mut std::fs::File::create(&dest).unwrap()).unwrap();
        }
        let inst = games.join("instances").join("cozy-2");
        assert_eq!(std::fs::read(inst.join("minecraft/saves/W/level.dat")).unwrap(), vec![1, 2, 3]);
        assert_eq!(std::fs::read_to_string(inst.join("minecraft/options.txt")).unwrap(), "fov:90");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn round_trip_through_prar() {
        if !backup_prar::available() {
            return;
        }
        // backup_prar::write + extract_prar against fixture folders; two instances share a mod.
        let dir = std::env::temp_dir().join(format!("resin-backup-prar-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let mod_jar: Vec<u8> = (0..200_000u32).map(|i| (i.wrapping_mul(2_654_435_761) >> 13) as u8).collect();
        let mut files = Vec::new();
        for id in ["cozy", "smp"] {
            let src = dir.join("src").join(id);
            std::fs::create_dir_all(src.join("minecraft/mods")).unwrap();
            std::fs::write(src.join("instance.json"), format!(r#"{{"id":"{id}","name":"{id}"}}"#)).unwrap();
            std::fs::write(src.join("minecraft/mods/shared.jar"), &mod_jar).unwrap();
            walk(&src, &format!("games/instances/{id}"), &["natives"], &mut files);
        }
        let lib = dir.join("src/libraries/a.jar");
        std::fs::create_dir_all(lib.parent().unwrap()).unwrap();
        std::fs::write(&lib, b"lib").unwrap();
        files.push((lib, "games/libraries/a.jar".into(), 3));
        let manifest = Manifest {
            format: FORMAT.into(),
            version: VERSION,
            instances: vec![Item { id: "cozy".into(), name: "cozy".into() }, Item { id: "smp".into(), name: "smp".into() }],
            ..Default::default()
        };
        let arc = dir.join("b.prar");
        backup_prar::write(&arc, files, &manifest, &AtomicBool::new(false), &AtomicU64::new(0)).unwrap();
        assert_eq!(Format::of(&arc).unwrap(), Format::Prar);
        assert_eq!(read_manifest(&arc).unwrap().instances.len(), 2);
        // The shared mod is stored once.
        let size = std::fs::metadata(&arc).unwrap().len();
        assert!(size < mod_jar.len() as u64 * 3 / 2, "{size}");
        // Import with cozy taken: it comes in as cozy-2; a library that's already there is kept.
        let games = dir.join("games");
        std::fs::create_dir_all(games.join("libraries")).unwrap();
        std::fs::write(games.join("libraries/a.jar"), b"mine").unwrap();
        let mut map = HashMap::new();
        map.insert(("instances".to_string(), "cozy".to_string()), "cozy-2".to_string());
        let made = std::sync::Mutex::new(Vec::new());
        let done = AtomicU64::new(0);
        extract_prar(&arc, &games, &map, &dir.join("staging"), None, &AtomicBool::new(false), &done, &made).unwrap();
        assert_eq!(std::fs::read(games.join("instances/cozy-2/minecraft/mods/shared.jar")).unwrap(), mod_jar);
        assert_eq!(std::fs::read(games.join("instances/smp/minecraft/mods/shared.jar")).unwrap(), mod_jar);
        assert_eq!(std::fs::read(games.join("libraries/a.jar")).unwrap(), b"mine");
        assert_eq!(made.lock().unwrap().len(), 2);
        assert_eq!(done.load(Ordering::Relaxed), backup_prar::SCALE);
        // No work folder left next to the instances.
        assert!(std::fs::read_dir(&games).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().starts_with(".backup-import")));
        // Cancelled: stops before anything is placed, and leaves no work folder.
        let games2 = dir.join("games2");
        let cancelled = extract_prar(&arc, &games2, &HashMap::new(), &dir.join("staging2"), None, &AtomicBool::new(true), &AtomicU64::new(0), &std::sync::Mutex::new(Vec::new()));
        assert!(cancelled.is_err_and(|e| super::super::events::is_cancelled(&e)));
        assert!(!games2.join("instances").exists());
        assert!(std::fs::read_dir(&games2).map(|rd| rd.count() == 0).unwrap_or(true));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_shared_instance_places_only_its_own_files() {
        assert!(allowed("games/instances/cozy/minecraft/mods/a.jar", None));
        assert!(allowed("games/libraries/a.jar", None));
        let only = Some("cozy");
        assert!(allowed("games/instances/cozy/instance.json", only));
        assert!(allowed("games/instances/cozy/minecraft/mods/a.jar", only));
        for bad in ["games/instances/cozy2/instance.json", "games/instances/other/x", "games/libraries/a.jar", "launcher/settings.json", "games/servers/cozy/x", "games/instances/cozy"] {
            assert!(!allowed(bad, only), "{bad}");
        }
    }

    #[test]
    fn shared_meta_drops_what_belongs_to_the_sender() {
        let dir = std::env::temp_dir().join(format!("resin-share-meta-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("instance.json");
        std::fs::write(&f, r#"{"id":"cozy","name":"Cozy","javaPath":"C:/jdk/java.exe","jvmArgs":"-XX:OnOutOfMemoryError=calc","commands":{"preLaunch":"calc"},"env":[{"name":"A","value":"b"}],"playtime":99,"lastPlayed":5,"memoryMb":4096}"#).unwrap();
        clean_shared_meta(&f, true);
        let v: Value = serde_json::from_slice(&std::fs::read(&f).unwrap()).unwrap();
        for k in ["javaPath", "jvmArgs", "commands", "env", "lastPlayed"] {
            assert!(v.get(k).is_none(), "{k}");
        }
        assert_eq!(v["playtime"], 0);
        assert_eq!(v["memoryMb"], 4096);
        assert_eq!(v["name"], "Cozy");
        assert!(v["createdAt"].as_i64().unwrap() > 0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn share_file_names_are_safe() {
        assert_eq!(share_file_name("RTX Remix", "rtx"), "RTX Remix.resinpack");
        assert_eq!(share_file_name("a/b:c?", "x"), "a_b_c_.resinpack");
        assert_eq!(share_file_name("  ...  ", "fallback"), "fallback.resinpack");
    }

    #[test]
    fn day_is_a_date() {
        let d = chrono_day();
        assert_eq!(d.len(), 10);
        assert!(d.starts_with("20") && d.as_bytes()[4] == b'-' && d.as_bytes()[7] == b'-', "{d}");
    }
}
