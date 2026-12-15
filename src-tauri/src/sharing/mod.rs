//! Shared instances: an instance several friends keep the same. Its owner turns it into a share on ResinCraft Relay
//! and invites friends with a role (owner, editor, viewer or a custom one, see model.rs); when someone allowed
//! publishes a change, every member's copy updates (at once when their launcher is open: the chat sync carries each
//! share's revision, and `sharedInst:onRelay` pulls a newer one).
//!
//! Each shared copy keeps `shared-instance.json` in its instance folder: which share, the revision it has, and that
//! revision's manifest (the base for telling this copy's own changes from the shared ones). Only the shared folders
//! (model.rs `SHARED_TOP`) and worlds shared on purpose take part; options.txt, screenshots, logs, other saves and the
//! account never leave the PC.
//!
//! Publishing sends the picked local changes as a new manifest; files Modrinth hosts go as their exact address, the
//! rest as blobs to the relay (which keeps them on its Telegram storage). Updating lands the new manifest with a
//! three-way merge: files changed only in the shared copy are taken, files changed only here stay (a viewer's own
//! changes are never sent), and files changed on both sides take the shared one, with this copy's saved under
//! `shared-conflicts/` in the instance folder.

pub mod links;
pub mod locks;
pub mod model;
pub mod ownerreports;
pub mod page;

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::Write;
use std::path::{Path, PathBuf};

use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::content::index::{self, IndexEntry};
use crate::core::events::{self, Task};
use crate::core::fsutil::{read_json, write_json};
use crate::core::net::{self, DownloadItem, Hash, HashAlgo};
use crate::core::router::{done, json};
use crate::core::types::{ContentKind, Instance, LoaderType, NewInstance};
use crate::core::{instances, paths, shell, Args};
use crate::{bail_tr, err_tr, tr};
use model::{FileEntry, Manifest};

const LINK_FILE: &str = "shared-instance.json";
const CONFLICTS: &str = "shared-conflicts";
const TMP: &str = "shared-tmp";

/// One copy's tie to its share.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Link {
    pub share: String,
    pub name: String,
    /// The relay account (plain UUID) that joined or made it.
    pub account: String,
    pub role: String,
    /// What that role may do (from the relay; custom roles have their own), for live sync.
    pub perms: Vec<String>,
    /// The revision this copy has.
    pub rev: i64,
    /// That revision's manifest.
    pub base: Manifest,
    /// Worlds of this copy picked to be shared (published with the next publish).
    pub worlds: Vec<String>,
    /// A newer revision waits until the game closes.
    pub pending: Option<i64>,
    /// This account is no longer in the share (removed, or the share was deleted).
    pub removed: bool,
    /// The files the last update put aside (changed here and in the shared copy).
    pub conflicts: Vec<String>,
    /// The owner's choice for this copy when this account is out of the share: "keep" (an ordinary instance) or
    /// "remove" (deleted from this PC, its own worlds and settings kept aside). From the relay, shown on the Share tab.
    pub on_leave: String,
    /// Out of the share with "remove": the copy is deleted once its game closes (why: left, kicked, deleted).
    pub out: Option<String>,
    /// This copy's own files at paths of locked files it doesn't get (locks.rs): the relay won't take them, so live
    /// sync doesn't send them.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub locked_out: Vec<String>,
}

/// What the library and the instance page show of a shared copy.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkInfo {
    pub instance_id: String,
    pub share: String,
    pub name: String,
    pub role: String,
    pub rev: i64,
    pub pending: bool,
    pub removed: bool,
    pub conflicts: Vec<String>,
    /// Live sync of this copy's own changes (None: not checked yet).
    pub sync: Option<SyncState>,
    /// "keep" or "remove": what happens to this copy when this account is out of the share (the owner picks).
    pub on_leave: String,
    /// Out of the share, and the copy is deleted once the game closes.
    pub removing: bool,
}

fn link_file(id: &str) -> PathBuf {
    paths::instance_dir(id).join(LINK_FILE)
}

pub async fn link_of(id: &str) -> Option<Link> {
    read_json(&link_file(id)).await
}

async fn save_link(id: &str, l: &Link) -> Result<()> {
    write_json(&link_file(id), l).await
}

fn info_of(id: &str, l: &Link) -> LinkInfo {
    LinkInfo {
        instance_id: id.to_string(),
        share: l.share.clone(),
        name: l.name.clone(),
        role: l.role.clone(),
        rev: l.rev,
        pending: l.pending.is_some(),
        removed: l.removed,
        conflicts: l.conflicts.clone(),
        sync: sync_of(id),
        on_leave: on_leave_str(&l.on_leave).to_string(),
        removing: l.out.is_some(),
    }
}

async fn need_link(id: &str) -> Result<Link> {
    link_of(id).await.ok_or_else(|| err_tr!("sharedInst.notShared", "This instance isn't shared."))
}

/// Every shared copy on this PC.
pub async fn links() -> Result<Vec<LinkInfo>> {
    start_live_sync();
    let mut out = Vec::new();
    for inst in instances::list().await? {
        if let Some(l) = link_of(&inst.id).await {
            out.push(info_of(&inst.id, &l));
        }
    }
    Ok(out)
}

/// One at a time: an update and a publish of the same copy must not cross.
static BUSY: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn running(id: &str) -> bool {
    crate::game::running_ids().iter().any(|r| r == id)
}

// ---------- The relay ----------

async fn relay(method: &str, path: &str, body: Option<Value>) -> Result<Value> {
    crate::chat::call(method, path, body).await
}

fn q(s: &str) -> String {
    urlencoding::encode(s).into_owned()
}

/// The shared state at `rev` (0: the newest) and its revision.
async fn remote_manifest(share: &str, rev: i64) -> Result<(i64, Manifest)> {
    remote_manifest_by(share, rev).await.map(|(rev, m, _)| (rev, m))
}

/// [`remote_manifest`] and who made that revision (their name; empty from relays from before).
async fn remote_manifest_by(share: &str, rev: i64) -> Result<(i64, Manifest, String)> {
    let v = relay("GET", &format!("/api/chat/shares/manifest?id={}&rev={rev}", q(share)), None).await?;
    let m: Manifest = serde_json::from_value(v["manifest"].clone()).context("the shared instance's manifest is damaged")?;
    model::check(&m).map_err(|e| anyhow::anyhow!("the shared instance's manifest was refused: {e}"))?;
    Ok((v["rev"].as_i64().unwrap_or(0), m, v["byName"].as_str().unwrap_or("").to_string()))
}

/// Uploads one blob (a file of the game folder, or a zipped world) unless the relay has it.
async fn upload_blob(share: &str, sha1: &str, file: &Path) -> Result<()> {
    let len = tokio::fs::metadata(file).await?.len();
    let (share, sha1, file) = (share.to_string(), sha1.to_string(), file.to_path_buf());
    let res = crate::chat::relay_send(move |http, base| {
        let f = std::fs::File::open(&file).ok();
        let body = match f {
            Some(f) => reqwest::Body::wrap_stream(tokio_util::io::ReaderStream::with_capacity(tokio::fs::File::from_std(f), 256 * 1024)),
            None => reqwest::Body::from(Vec::new()),
        };
        http.post(format!("{base}/api/chat/shares/upload?id={}&sha1={}", q(&share), q(&sha1)))
            .header("Content-Type", "application/octet-stream")
            .header("Content-Length", len)
            .body(body)
            .timeout(std::time::Duration::from_secs(1800 + len / 250_000))
    })
    .await?;
    crate::chat::relay_json(res).await?;
    Ok(())
}

/// Downloads a blob to `dest`, checking its SHA-1.
async fn download_blob(share: &str, sha1: &str, dest: &Path) -> Result<()> {
    use tokio::io::AsyncWriteExt;
    let (s, h) = (share.to_string(), sha1.to_string());
    let mut res = crate::chat::relay_send(move |http, base| http.get(format!("{base}/api/chat/shares/blob?id={}&sha1={}", q(&s), q(&h))).timeout(std::time::Duration::from_secs(4 * 3600))).await?;
    if !res.status().is_success() {
        crate::chat::relay_json(res).await?;
        bail!("couldn't download a shared file");
    }
    let mut out = tokio::fs::File::create(dest).await?;
    while let Some(chunk) = res.chunk().await.context("the download stopped")? {
        out.write_all(&chunk).await?;
    }
    out.flush().await?;
    drop(out);
    verify(dest, sha1).await
}

async fn verify(path: &Path, sha1: &str) -> Result<()> {
    let got = net::file_hash(path, HashAlgo::Sha1).await?;
    if !got.eq_ignore_ascii_case(sha1) {
        let _ = tokio::fs::remove_file(path).await;
        let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        bail_tr!("sharedInst.badFile", "{name} didn't match the shared copy. Try updating again.", name = name);
    }
    Ok(())
}

// ---------- This copy's files ----------

fn loader_name(inst: &Instance) -> String {
    inst.loader.as_str().to_string()
}

fn rel(root: &Path, p: &Path) -> String {
    p.strip_prefix(root).unwrap_or(p).components().map(|c| c.as_os_str().to_string_lossy().to_string()).collect::<Vec<_>>().join("/")
}

fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let Ok(t) = e.file_type() else { continue };
        if t.is_dir() {
            walk(&e.path(), out);
        } else if t.is_file() {
            out.push(e.path());
        }
    }
}

/// A world's content hash: every file in it but `session.lock`, by path and SHA-1.
fn world_hash(dir: &Path) -> Result<(String, u64)> {
    let mut files = Vec::new();
    walk(dir, &mut files);
    let mut lines: Vec<String> = Vec::new();
    let mut size = 0;
    for f in files {
        let r = rel(dir, &f);
        if r == "session.lock" {
            continue;
        }
        size += f.metadata().map(|m| m.len()).unwrap_or(0);
        lines.push(format!("{r}\t{}\n", net::file_hash_now(&f, HashAlgo::Sha1)?));
    }
    lines.sort();
    Ok((net::hash_bytes(lines.concat().as_bytes(), HashAlgo::Sha1), size))
}

/// What this copy has now, as a manifest (blocking: hashes files; known ones come from the hash cache).
fn scan(game: &Path, inst: &Instance, link: &Link, idx: &index::ContentIndex) -> Result<Manifest> {
    let mut m = Manifest { format: 1, mc: inst.mc_version.clone(), loader: loader_name(inst), loader_version: inst.loader_version.clone(), files: BTreeMap::new() };
    for top in model::SHARED_TOP {
        let mut files = Vec::new();
        walk(&game.join(top), &mut files);
        for f in files {
            let path = rel(game, &f);
            if !model::is_shared_path(&path) {
                continue;
            }
            let size = f.metadata().map(|x| x.len()).unwrap_or(0);
            let sha1 = net::file_hash_now(&f, HashAlgo::Sha1)?;
            let mut e = FileEntry { sha1, size, ..Default::default() };
            model::carry_meta(&mut e, link.base.files.get(&path));
            // The Content tab's record of where it came from, when it's the same file.
            let kind = match top {
                "mods" => Some(ContentKind::Mod),
                "resourcepacks" => Some(ContentKind::Resourcepack),
                "shaderpacks" => Some(ContentKind::Shader),
                _ => None,
            };
            if let (Some(kind), Some(name)) = (kind, path.split_once('/').map(|(_, n)| n).filter(|n| !n.contains('/'))) {
                if let Some(ie) = idx.get(&index::index_key(kind, name)).filter(|ie| ie.sha1.eq_ignore_ascii_case(&e.sha1)) {
                    e.project = e.project.take().or_else(|| Some(ie.project_id.clone()).filter(|s| !s.is_empty()));
                    e.version = e.version.take().or_else(|| Some(ie.version_id.clone()).filter(|s| !s.is_empty()));
                    e.version_number = e.version_number.take().or_else(|| Some(ie.version_number.clone()).filter(|s| !s.is_empty()));
                    e.title = e.title.take().or_else(|| Some(ie.title.clone()).filter(|s| !s.is_empty()));
                    e.icon_url = e.icon_url.take().or_else(|| ie.icon_url.clone());
                }
            }
            m.files.insert(path, e);
        }
    }
    let worlds: BTreeSet<String> = link.base.files.iter().filter(|(_, e)| e.world).filter_map(|(p, _)| p.strip_prefix("saves/").map(str::to_string)).chain(link.worlds.iter().cloned()).collect();
    for w in worlds {
        let dir = game.join("saves").join(&w);
        if dir.is_dir() {
            let (sha1, size) = world_hash(&dir)?;
            let path = format!("saves/{w}");
            let mut e = FileEntry { sha1, size, world: true, title: Some(w.clone()), ..Default::default() };
            model::carry_meta(&mut e, link.base.files.get(&path));
            m.files.insert(path, e);
        }
    }
    Ok(m)
}

async fn local_manifest(id: &str, link: &Link) -> Result<Manifest> {
    let inst = instances::get(id).await?;
    let idx = index::load_index(id).await;
    let game = paths::game_dir(id);
    let link = link.clone();
    tokio::task::spawn_blocking(move || scan(&game, &inst, &link, &idx)).await?
}

// ---------- Publish ----------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Published {
    pub rev: i64,
    pub changes: model::Diff,
}

/// A world zipped for upload (`TMP/<sha1>.zip`), without its session.lock.
fn zip_world(dir: &Path, dest: &Path) -> Result<()> {
    let f = std::fs::File::create(dest)?;
    let mut z = zip::ZipWriter::new(f);
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated).large_file(true);
    let mut files = Vec::new();
    walk(dir, &mut files);
    for p in files {
        let r = rel(dir, &p);
        if r == "session.lock" {
            continue;
        }
        z.start_file(r, opts)?;
        std::io::copy(&mut std::fs::File::open(&p)?, &mut z)?;
    }
    z.finish()?.flush()?;
    Ok(())
}

fn unzip_world(zip_path: &Path, dest: &Path) -> Result<()> {
    let mut z = zip::ZipArchive::new(std::fs::File::open(zip_path)?)?;
    for i in 0..z.len() {
        let mut e = z.by_index(i)?;
        let Some(name) = e.enclosed_name() else { continue };
        let out = dest.join(name);
        if e.is_dir() {
            std::fs::create_dir_all(&out)?;
            continue;
        }
        if let Some(p) = out.parent() {
            std::fs::create_dir_all(p)?;
        }
        std::io::copy(&mut e, &mut std::fs::File::create(&out)?)?;
    }
    Ok(())
}

/// Publishes the picked local changes (paths from `info`'s `local`), and the game version when `with_version`.
pub async fn publish(id: &str, picked: Vec<String>, with_version: bool, note: String) -> Result<Published> {
    let _busy = BUSY.lock().await;
    let mut link = need_link(id).await?;
    let inst = instances::get(id).await?;
    let (rev, _) = remote_manifest(&link.share, 0).await?;
    if rev != link.rev {
        bail_tr!("sharedInst.updateFirst", "Someone changed the shared instance since you last updated. Update first, then publish.");
    }
    let local = local_manifest(id, &link).await?;
    let picked: BTreeSet<String> = picked.into_iter().collect();
    let next = model::publish_manifest(&link.base, &local, &picked, with_version);
    let changes = model::diff(&link.base, &next);
    if changes.is_empty() {
        return Ok(Published { rev, changes });
    }
    let title = tr!("sharedInst.publishing", "Publishing {name}", name = inst.name);
    let share = link.share.clone();
    let game = paths::game_dir(id);
    let tmp = paths::instance_dir(id).join(TMP);
    let next = Task::run(title, Some(id.to_string()), |task| async move {
        let mut next = next;
        // Files Modrinth hosts go as their address: everyone downloads that exact file from Modrinth.
        let ask: Vec<String> = next.files.iter().filter(|(p, e)| e.url.is_none() && !e.world && matches!(model::category(p), "mods" | "resourcepacks" | "shaders")).map(|(_, e)| e.sha1.clone()).collect();
        if !ask.is_empty() {
            if let Ok(hits) = crate::content::modrinth::lookup_hashes(&ask).await {
                for e in next.files.values_mut() {
                    if let Some(h) = hits.get(&e.sha1).filter(|h| model::url_ok(&h.url)) {
                        e.url = Some(h.url.clone());
                        e.source = Some("modrinth".into());
                    }
                }
            }
        }
        // The rest that CurseForge has (and lets launchers download): its address, project and file id.
        let ask: Vec<(String, PathBuf)> = next
            .files
            .iter()
            .filter(|(p, e)| e.url.is_none() && !e.world && e.sha1 != model::EMPTY_SHA1 && matches!(model::category(p), "mods" | "resourcepacks" | "shaders"))
            .map(|(p, _)| (p.clone(), game.join(p)))
            .collect();
        if !ask.is_empty() {
            let hits = curseforge_refs(ask.iter().map(|(_, f)| f.clone()).collect()).await;
            for (path, file) in ask {
                let (Some(hit), Some(e)) = (hits.get(&file), next.files.get_mut(&path)) else { continue };
                if hit.sha1.eq_ignore_ascii_case(&e.sha1) {
                    e.url = Some(hit.url.clone());
                    e.source = Some("curseforge".into());
                    e.project = Some(format!("cf:{}", hit.project));
                    e.version = Some(hit.file.to_string());
                }
            }
        }
        let blobs: BTreeMap<String, String> = next.files.iter().filter(|(_, e)| e.url.is_none() && e.sha1 != model::EMPTY_SHA1).map(|(p, e)| (e.sha1.clone(), p.clone())).collect();
        let answer = relay("POST", "/api/chat/shares/need", Some(json!({ "id": share, "sha1s": blobs.keys().collect::<Vec<_>>() }))).await?;
        let missing: Vec<String> = answer["missing"].as_array().map(|a| a.iter().filter_map(Value::as_str).map(str::to_string).collect()).unwrap_or_default();
        tokio::fs::create_dir_all(&tmp).await?;
        let count = task.counter(tr!("sharedInst.uploading", "Uploading files"));
        for (n, sha1) in missing.iter().enumerate() {
            count(n, missing.len());
            let Some(path) = blobs.get(&sha1.to_ascii_lowercase()).or_else(|| blobs.get(sha1)) else { continue };
            let entry = &next.files[path];
            if entry.world {
                let zip = tmp.join(format!("{sha1}.zip"));
                let dir = game.join(path);
                let z = zip.clone();
                tokio::task::spawn_blocking(move || zip_world(&dir, &z)).await??;
                let up = upload_blob(&share, sha1, &zip).await;
                let _ = tokio::fs::remove_file(&zip).await;
                up?;
            } else {
                upload_blob(&share, sha1, &game.join(path)).await?;
            }
        }
        count(missing.len(), missing.len());
        anyhow::Ok(next)
    })
    .await?;
    let answer = relay("POST", "/api/chat/shares/push", Some(json!({ "id": link.share, "base": link.rev, "manifest": next, "note": note.trim() }))).await?;
    let new_rev = answer["rev"].as_i64().unwrap_or(link.rev);
    let mut next = next;
    locks::note_locked_out(&mut link, &answer, &mut next);
    link.rev = new_rev;
    link.base = next;
    link.conflicts.clear();
    // A world picked to share went with this revision: its later changes wait until it's picked again.
    link.worlds.retain(|w| !picked.contains(&format!("saves/{w}")));
    save_link(id, &link).await?;
    events::emit("sharedInst:changed", json!({ "instanceId": id }));
    Ok(Published { rev: new_rev, changes })
}

// ---------- CurseForge ----------

/// A file CurseForge has, and lets launchers download.
#[derive(Debug, Clone)]
struct CfRef {
    project: u64,
    file: u64,
    url: String,
    sha1: String,
}

/// Which of these files CurseForge knows (by its fingerprint), with the address it gives launchers. Files whose
/// author allows downloads only from CurseForge's website have none: those go through the relay like custom files.
/// Anything that fails (no key, CurseForge down) just leaves them to the relay.
async fn curseforge_refs(files: Vec<PathBuf>) -> HashMap<PathBuf, CfRef> {
    let mut out = HashMap::new();
    let prints = tokio::task::spawn_blocking(move || {
        files
            .into_iter()
            .filter_map(|p| {
                let meta = std::fs::metadata(&p).ok()?;
                let print = match net::known_fingerprint(&p, &meta) {
                    Some(k) => k,
                    None => {
                        let f = crate::content::curseforge::fingerprint_file(&p).ok()?;
                        net::learn_fingerprint(&p, &meta, f);
                        f
                    }
                };
                Some((print, p))
            })
            .collect::<HashMap<u32, PathBuf>>()
    })
    .await
    .unwrap_or_default();
    let all: Vec<u32> = prints.keys().copied().collect();
    for chunk in all.chunks(2000) {
        let Ok(v) = crate::content::curseforge::cf::<Value>("/fingerprints/432", Some(json!({ "fingerprints": chunk }))).await else { break };
        for m in v["exactMatches"].as_array().into_iter().flatten() {
            let f = &m["file"];
            let Some(path) = f["fileFingerprint"].as_u64().and_then(|fp| prints.get(&(fp as u32))) else { continue };
            let url = f["downloadUrl"].as_str().unwrap_or("").replace(' ', "%20");
            let sha1 = f["hashes"].as_array().into_iter().flatten().find(|h| h["algo"].as_u64() == Some(1)).and_then(|h| h["value"].as_str()).unwrap_or("");
            if model::url_ok(&url) && sha1.len() == 40 {
                out.insert(path.clone(), CfRef { project: m["id"].as_u64().unwrap_or(0), file: f["id"].as_u64().unwrap_or(0), url, sha1: sha1.to_ascii_lowercase() });
            }
        }
    }
    out
}

// ---------- Live sync ----------

/// Where live sync of a copy's own changes stands, for the Share tab and the library.
#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncState {
    /// "synced", "syncing", "waiting" (the game runs: after it closes), "error" (tried again soon) or "viewer"
    /// (this role changes nothing: its own changes stay on this PC).
    pub state: String,
    /// What is being sent, by kind.
    pub mods: usize,
    pub packs: usize,
    pub other: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    /// Unix seconds of the last change of state.
    pub at: i64,
    /// The last change that came in from someone else (who, which files, when).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last: Option<SyncChange>,
    /// Changes that came in while the game runs and land when it closes (mods, packs, the version).
    #[serde(skip_serializing_if = "is_zero")]
    pub restart: usize,
}

fn is_zero(n: &usize) -> bool {
    *n == 0
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncChange {
    /// Who made it ("" when the relay doesn't say).
    pub by: String,
    /// Up to three of the files, and how many there were.
    pub paths: Vec<String>,
    pub count: usize,
    pub at: i64,
}

static SYNC: std::sync::Mutex<BTreeMap<String, SyncState>> = std::sync::Mutex::new(BTreeMap::new());
/// Copies to look at on the next round whatever their files say (a world picked, Sync now).
static NUDGED: std::sync::Mutex<BTreeSet<String>> = std::sync::Mutex::new(BTreeSet::new());
static LIVE: std::sync::Once = std::sync::Once::new();
/// How often copies are looked at; a change goes once its files stood still for one round (a mod being copied in,
/// several mods added one after another, go as one revision).
const ROUND: std::time::Duration = std::time::Duration::from_secs(4);
/// How often an editor's copy is looked at for its own changes (only its files' names, sizes and times): a change goes
/// once it stood still this long, so a config saved reaches the others in a couple of seconds.
const TICK: std::time::Duration = std::time::Duration::from_secs(1);
const RETRY: std::time::Duration = std::time::Duration::from_secs(30);

fn sync_of(id: &str) -> Option<SyncState> {
    SYNC.lock().unwrap_or_else(|e| e.into_inner()).get(id).cloned()
}

fn set_sync(id: &str, state: &str, counts: (usize, usize, usize), error: Option<String>) {
    let mut all = SYNC.lock().unwrap_or_else(|e| e.into_inner());
    let old = all.get(id);
    if old.is_some_and(|o| o.state == state && (o.mods, o.packs, o.other) == counts && o.error == error) {
        return;
    }
    let (last, restart) = old.map(|o| (o.last.clone(), o.restart)).unwrap_or_default();
    let next = SyncState { state: state.into(), mods: counts.0, packs: counts.1, other: counts.2, error, at: chrono::Utc::now().timestamp(), last, restart };
    all.insert(id.to_string(), next.clone());
    drop(all);
    events::emit("sharedInst:sync", json!({ "instanceId": id, "sync": next }));
}

/// Changes something of a copy's sync state other than the state itself (a viewer's copy has "viewer").
fn edit_sync(id: &str, f: impl FnOnce(&mut SyncState)) {
    let mut all = SYNC.lock().unwrap_or_else(|e| e.into_inner());
    let next = all.entry(id.to_string()).or_insert_with(|| SyncState { state: "synced".into(), at: chrono::Utc::now().timestamp(), ..Default::default() });
    f(next);
    let next = next.clone();
    drop(all);
    events::emit("sharedInst:sync", json!({ "instanceId": id, "sync": next }));
}

/// Wakes live sync now (a launcher action changed a copy; Sync now).
static WAKE: tokio::sync::Notify = tokio::sync::Notify::const_new();

/// A launcher action changed an instance's files (a mod installed, removed, updated or turned off): when it's a shared
/// copy, live sync sends it now, not at its next look.
pub fn touched(id: &str) {
    if paths::instance_dir(id).join(LINK_FILE).is_file() {
        nudge(id);
        WAKE.notify_one();
    }
}

fn nudge(id: &str) {
    NUDGED.lock().unwrap_or_else(|e| e.into_inner()).insert(id.to_string());
}

/// What this copy's role may change.
fn perms_of_link(l: &Link) -> BTreeSet<String> {
    if !l.perms.is_empty() {
        return l.perms.iter().cloned().collect();
    }
    model::perms_of(&l.role, &[]).unwrap_or_default()
}

fn perms_from(v: &Value) -> Vec<String> {
    v["perms"].as_array().map(|a| a.iter().filter_map(Value::as_str).map(str::to_string).collect()).unwrap_or_default()
}

/// The shared folders' files by path, size and time changed: cheap enough to take every round, so only a copy whose
/// files moved is hashed again.
fn quick_print(game: &Path) -> u64 {
    use std::hash::{Hash as _, Hasher};
    // From the folder listings (one call per folder on Windows, not one per file): taken every TICK.
    fn walk_meta(dir: &Path, out: &mut Vec<(PathBuf, u64, u128)>) {
        let Ok(rd) = std::fs::read_dir(dir) else { return };
        for e in rd.flatten() {
            let Ok(m) = e.metadata() else { continue };
            if m.is_dir() {
                walk_meta(&e.path(), out);
            } else {
                out.push((e.path(), m.len(), m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis()).unwrap_or(0)));
            }
        }
    }
    let mut files = Vec::new();
    for top in model::SHARED_TOP {
        walk_meta(&game.join(top), &mut files);
    }
    files.sort();
    let mut h = std::collections::hash_map::DefaultHasher::new();
    files.hash(&mut h);
    h.finish()
}

/// Starts live sync (once): every few seconds each shared copy on this PC is looked at. Its own changes that its role
/// may make go to everyone at once (no Publish button: adding, removing, updating or turning off a mod, a pack, a
/// shader or a config is enough), and an update that waited for the game to close lands once it has. Members who are
/// online get each new revision through the chat sync right away (`on_relay`); those who were offline at their
/// launcher's next start.
pub fn start_live_sync() {
    LIVE.call_once(|| {
        tokio::spawn(async {
            let mut seen: HashMap<String, u64> = HashMap::new();
            let mut synced: HashMap<String, u64> = HashMap::new();
            let mut retry_at: HashMap<String, std::time::Instant> = HashMap::new();
            let mut departures_read = false;
            // Copies whose role sends changes: looked at every TICK (their files' print only), the rest every ROUND.
            let mut editors: Vec<String> = Vec::new();
            let mut last_full: Option<std::time::Instant> = None;
            loop {
                tokio::select! {
                    _ = tokio::time::sleep(TICK) => {}
                    _ = WAKE.notified() => {}
                }
                let nudged: BTreeSet<String> = std::mem::take(&mut *NUDGED.lock().unwrap_or_else(|e| e.into_inner()));
                if last_full.is_none_or(|t| t.elapsed() >= ROUND) || nudged.iter().any(|n| !editors.contains(n)) {
                    last_full = Some(std::time::Instant::now());
                    editors = full_round(&mut departures_read).await;
                }
                for id in &editors {
                    let game_running = running(id);
                    let game = paths::game_dir(id);
                    let print = tokio::task::spawn_blocking(move || quick_print(&game)).await.unwrap_or_default();
                    let before = seen.insert(id.clone(), print);
                    if !nudged.contains(id) {
                        // Unchanged since it was sent, still changing (it goes once it stood still for a TICK), or
                        // waiting to try again.
                        if synced.get(id) == Some(&print) || before != Some(print) || retry_at.get(id).is_some_and(|t| *t > std::time::Instant::now()) {
                            continue;
                        }
                    }
                    if game_running {
                        set_sync(id, "waiting", (0, 0, 0), None);
                        continue;
                    }
                    match sync_once(id).await {
                        Ok(()) => {
                            synced.insert(id.clone(), print);
                            retry_at.remove(id);
                        }
                        Err(e) => {
                            set_sync(id, "error", (0, 0, 0), Some(format!("{e:#}")));
                            retry_at.insert(id.clone(), std::time::Instant::now() + RETRY);
                        }
                    }
                }
            }
        });
    });
}

/// Every copy, every ROUND: removals waiting for the game to close, updates that waited for it, viewers' state. The
/// copies whose role sends changes.
async fn full_round(departures_read: &mut bool) -> Vec<String> {
    let mut editors = Vec::new();
    // Once per start: shares this account left (or lost) while this launcher was closed.
    if !*departures_read && !links().await.unwrap_or_default().is_empty() {
        *departures_read = check_departures().await.is_ok();
    }
    let Ok(list) = instances::list().await else { return editors };
    for inst in list {
        let id = inst.id;
        let Some(link) = link_of(&id).await else { continue };
        if link.removed {
            // Out of the share with "remove": deleted once the game has closed.
            if link.out.is_some() && !running(&id) {
                if let Err(e) = remove_copy(&id).await {
                    eprintln!("shared instance {id} couldn't be removed: {e:#}");
                }
            }
            continue;
        }
        if link.pending.is_some() && !running(&id) {
            if let Err(e) = pull(&id).await {
                set_sync(&id, "error", (0, 0, 0), Some(format!("{e:#}")));
            }
            continue;
        }
        let perms = perms_of_link(&link);
        if !model::EDITOR.iter().any(|p| perms.contains(*p)) {
            set_sync(&id, "viewer", (0, 0, 0), None);
            continue;
        }
        editors.push(id);
    }
    editors
}

/// One round of live sync for a copy: the newest shared state first (so nothing of anyone else's is undone), then
/// this copy's own changes that its role may make.
async fn sync_once(id: &str) -> Result<()> {
    pull(id).await?;
    let link = need_link(id).await?;
    let perms = perms_of_link(&link);
    let local = local_manifest(id, &link).await?;
    let (mut picked, with_version) = model::auto_pick(&link.base, &local, &perms, &link.worlds);
    picked.retain(|p| !link.locked_out.contains(p));
    if picked.is_empty() && !with_version {
        set_sync(id, "synced", (0, 0, 0), None);
        return Ok(());
    }
    let count = |c: &[&str]| picked.iter().filter(|p| c.contains(&model::category(p))).count();
    let counts = (count(&["mods"]), count(&["resourcepacks", "shaders"]), count(&["configs", "worlds"]));
    set_sync(id, "syncing", counts, None);
    publish(id, picked.into_iter().collect(), with_version, String::new()).await?;
    set_sync(id, "synced", (0, 0, 0), None);
    Ok(())
}

// ---------- Update ----------

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Pulled {
    pub rev: i64,
    pub changes: model::Diff,
    /// Files changed here and in the shared copy: the shared one is in place, this copy's is in shared-conflicts.
    pub conflicts: Vec<String>,
    /// This copy's own changes, left as they are.
    pub local_only: Vec<String>,
    /// The game is running: the update waits until it closes.
    pub deferred: bool,
}

fn conflict_dir(id: &str, rev: i64) -> PathBuf {
    let stamp = chrono::Local::now().format("%Y-%m-%d_%H-%M-%S");
    paths::instance_dir(id).join(CONFLICTS).join(format!("{stamp}_rev{rev}"))
}

/// Moves a file or folder of the game folder aside (keeping its path under `to`).
async fn put_aside(game: &Path, path: &str, to: &Path) -> Result<()> {
    let from = game.join(path);
    if !from.exists() {
        return Ok(());
    }
    let dest = to.join(path);
    if let Some(p) = dest.parent() {
        tokio::fs::create_dir_all(p).await?;
    }
    if tokio::fs::rename(&from, &dest).await.is_err() {
        // Another drive: copy, then remove.
        if from.is_dir() {
            let (f, d) = (from.clone(), dest.clone());
            tokio::task::spawn_blocking(move || instances::copy_dir(&f, &d, &[])).await??;
            tokio::fs::remove_dir_all(&from).await?;
        } else {
            tokio::fs::copy(&from, &dest).await?;
            tokio::fs::remove_file(&from).await?;
        }
    }
    Ok(())
}

/// Under `TMP`: the old versions of what an update replaces, until it has all landed.
const OLD: &str = ".old";

/// Moves a file or folder, across disks too (copy, then remove).
fn move_path(from: &Path, to: &Path) -> Result<()> {
    if let Some(p) = to.parent() {
        std::fs::create_dir_all(p)?;
    }
    if std::fs::rename(from, to).is_ok() {
        return Ok(());
    }
    if from.is_dir() {
        instances::copy_dir(from, to, &[])?;
        std::fs::remove_dir_all(from)?;
    } else {
        std::fs::copy(from, to).with_context(|| format!("couldn't move {} to {}", from.display(), to.display()))?;
        std::fs::remove_file(from)?;
    }
    Ok(())
}

fn remove_path(p: &Path) -> std::io::Result<()> {
    match std::fs::symlink_metadata(p) {
        Ok(m) if m.is_dir() => std::fs::remove_dir_all(p),
        Ok(_) => std::fs::remove_file(p),
        Err(_) => Ok(()),
    }
}

enum Undo {
    /// `dest` was written; `old` is what was there (set aside), `fetched` the temp file it came from.
    Replaced { dest: PathBuf, old: Option<PathBuf>, fetched: Option<PathBuf> },
    /// This copy's own version of a conflicting file, moved from `to` to `from`.
    Aside { from: PathBuf, to: PathBuf },
}

/// Puts an update's fetched files in place (`writes`: path, temp file, is a zipped world), deletes `removes` and moves
/// this copy's version of each conflict to `aside`. Several entries may share one temp file (same SHA-1: empty files,
/// identical configs, a jar under two names): it's copied for each and moved only for its last. Everything replaced
/// goes to `old` first, so a failure part-way puts the copy back as it was (and the temp files back for the next try).
fn apply_files(game: &Path, writes: &[(String, PathBuf, bool)], removes: &[String], conflicts: &[String], aside: &Path, old: &Path) -> Result<()> {
    let mut undo: Vec<Undo> = Vec::new();
    let mut uses: HashMap<&Path, usize> = HashMap::new();
    for (_, file, world) in writes {
        if !world {
            *uses.entry(file.as_path()).or_default() += 1;
        }
    }
    let done = (|| -> Result<()> {
        for c in conflicts {
            let (from, to) = (game.join(c), aside.join(c));
            if from.exists() {
                move_path(&from, &to)?;
                undo.push(Undo::Aside { from: to, to: from });
            }
        }
        for (path, file, world) in writes {
            let dest = game.join(path);
            let was = old.join(path);
            let had = std::fs::symlink_metadata(&dest).is_ok();
            if had {
                remove_path(&was)?;
                move_path(&dest, &was)?;
            }
            if *world {
                undo.push(Undo::Replaced { dest: dest.clone(), old: had.then(|| was.clone()), fetched: None });
                let incoming = game.join("saves").join(format!(".{}.incoming", path.trim_start_matches("saves/")));
                remove_path(&incoming)?;
                unzip_world(file, &incoming)?;
                std::fs::rename(&incoming, &dest).with_context(|| format!("couldn't put {path} in place"))?;
                continue;
            }
            if let Some(parent) = dest.parent() {
                std::fs::create_dir_all(parent)?;
            }
            let left = uses.get_mut(file.as_path()).map(|n| {
                *n -= 1;
                *n
            });
            let last = left == Some(0);
            undo.push(Undo::Replaced { dest: dest.clone(), old: had.then(|| was.clone()), fetched: last.then(|| file.clone()) });
            if !(last && std::fs::rename(file, &dest).is_ok()) {
                std::fs::copy(file, &dest).with_context(|| format!("couldn't put {path} in place"))?;
                if last {
                    let _ = std::fs::remove_file(file);
                }
            }
        }
        for path in removes {
            let dest = game.join(path);
            if dest.is_file() {
                let was = old.join(path);
                remove_path(&was)?;
                move_path(&dest, &was)?;
                undo.push(Undo::Replaced { dest, old: Some(was), fetched: None });
            }
        }
        Ok(())
    })();
    if let Err(e) = done {
        for u in undo.into_iter().rev() {
            match u {
                Undo::Replaced { dest, old, fetched } => {
                    // The temp file back for the next try, else gone.
                    match fetched.filter(|f| !f.exists() && dest.is_file()) {
                        Some(f) => {
                            let _ = move_path(&dest, &f);
                        }
                        None => {
                            let _ = remove_path(&dest);
                        }
                    }
                    if let Some(o) = old {
                        let _ = move_path(&o, &dest);
                    }
                }
                Undo::Aside { from, to } => {
                    let _ = move_path(&from, &to);
                }
            }
        }
        return Err(e);
    }
    Ok(())
}

/// Relay files this size or smaller come in bundles (many in one request), bigger ones on their own.
const BUNDLE_FILE_MAX: u64 = 1 << 20;
/// What one bundle asks for at most (the relay may send fewer: the rest is asked again).
const BUNDLE_FILES: usize = 400;
const BUNDLE_BYTES: u64 = 16 << 20;
/// At the same time: bundles, single relay files, and downloads from Modrinth and CurseForge.
const BUNDLES_AT_ONCE: usize = 4;
const BLOBS_AT_ONCE: usize = 6;
const CDN_AT_ONCE: usize = 8;

/// Files on this PC by SHA-1: this copy's own (a file renamed or moved needn't come again), other shared copies' and
/// the mods, packs and shaders other instances have. Each is checked against its SHA-1 when it's copied.
async fn local_sources(id: &str, local: &Manifest) -> HashMap<String, Vec<PathBuf>> {
    let mut out: HashMap<String, Vec<PathBuf>> = HashMap::new();
    let game = paths::game_dir(id);
    for (p, e) in local.files.iter().filter(|(_, e)| !e.world) {
        out.entry(e.sha1.to_ascii_lowercase()).or_default().push(game.join(p));
    }
    for inst in instances::list().await.unwrap_or_default().into_iter().filter(|i| i.id != id) {
        let g = paths::game_dir(&inst.id);
        if let Some(l) = link_of(&inst.id).await {
            for (p, e) in l.base.files.iter().filter(|(_, e)| !e.world) {
                out.entry(e.sha1.to_ascii_lowercase()).or_default().push(g.join(p));
            }
        }
        for (key, e) in index::load_index(&inst.id).await.into_iter().filter(|(_, e)| !e.sha1.is_empty()) {
            let Some((kind, name)) = key.split_once('/') else { continue };
            let Some(kind) = [ContentKind::Mod, ContentKind::Resourcepack, ContentKind::Shader].into_iter().find(|k| k.as_str() == kind) else { continue };
            let dir = index::folder_of(&inst, kind);
            let list = out.entry(e.sha1.to_ascii_lowercase()).or_default();
            list.push(dir.join(name));
            list.push(dir.join(format!("{name}.disabled")));
        }
    }
    out
}

/// "Downloading files (n/total)", the bar by bytes (a few big jars don't sit at 99%).
struct Progress<'a> {
    task: Option<&'a std::sync::Arc<Task>>,
    label: crate::core::text::Text,
    files: std::sync::atomic::AtomicUsize,
    bytes: std::sync::atomic::AtomicU64,
    total_files: usize,
    total_bytes: u64,
}

impl Progress<'_> {
    fn show(&self, done: usize, bytes: u64) {
        let Some(task) = self.task else { return };
        let label = self.label.clone();
        task.update(tr!("task.progress", "{label} ({done}/{total})", label = label, done = done, total = self.total_files), Some((bytes as f64 / self.total_bytes.max(1) as f64).min(1.0)));
    }

    fn tick(&self, size: u64) {
        use std::sync::atomic::Ordering;
        let done = self.files.fetch_add(1, Ordering::Relaxed) + 1;
        let bytes = self.bytes.fetch_add(size, Ordering::Relaxed) + size;
        self.show(done, bytes);
    }
}

/// A relay file on its own, tried three times.
async fn fetch_blob(share: &str, e: &FileEntry, tmp: &Path) -> Result<()> {
    let dest = tmp.join(&e.sha1);
    let mut tries = 0;
    loop {
        match download_blob(share, &e.sha1, &dest).await {
            Ok(()) => return Ok(()),
            Err(err) if tries < 2 => {
                tries += 1;
                eprintln!("shared instances: a download failed, trying again: {err:#}");
                tokio::time::sleep(std::time::Duration::from_millis(500 * tries)).await;
            }
            Err(err) => return Err(err),
        }
    }
}

/// A file already on this PC: left in `tmp` by an update that stopped part-way, an empty one, or a copy elsewhere.
async fn fetch_local(e: &FileEntry, tmp: &Path, have: &HashMap<String, Vec<PathBuf>>) -> bool {
    let dest = tmp.join(&e.sha1);
    if e.sha1 == model::EMPTY_SHA1 {
        return tokio::fs::write(&dest, b"").await.is_ok();
    }
    if dest.exists() && verify(&dest, &e.sha1).await.is_ok() {
        return true;
    }
    for src in have.get(&e.sha1.to_ascii_lowercase()).into_iter().flatten() {
        if tokio::fs::metadata(src).await.is_ok_and(|m| m.is_file() && m.len() == e.size) && tokio::fs::copy(src, &dest).await.is_ok() && verify(&dest, &e.sha1).await.is_ok() {
            return true;
        }
    }
    false
}

/// Fetches every file of `wanted` into `tmp` (as `tmp/<sha1>`, checked), once per SHA-1, and answers where each is:
/// what's there from an update that stopped part-way is kept, files already on this PC are copied, Modrinth's and
/// CurseForge's come from them, the relay's small ones in bundles and its big ones on their own, all at the same time.
async fn fetch_all(share: &str, wanted: &[&FileEntry], tmp: &Path, have: &HashMap<String, Vec<PathBuf>>, task: Option<&std::sync::Arc<Task>>) -> Result<HashMap<String, PathBuf>> {
    use futures::{StreamExt, TryStreamExt};
    let mut one: BTreeMap<String, FileEntry> = BTreeMap::new();
    for e in wanted {
        one.entry(e.sha1.clone()).or_insert_with(|| (*e).clone());
    }
    let out: HashMap<String, PathBuf> = one.keys().map(|s| (s.clone(), tmp.join(s))).collect();
    let progress = Progress {
        task,
        label: tr!("sharedInst.downloading", "Downloading files"),
        files: Default::default(),
        bytes: Default::default(),
        total_files: one.len(),
        total_bytes: one.values().map(|e| e.size).sum(),
    };
    let progress = &progress;
    progress.show(0, 0);
    let found: Vec<(FileEntry, bool)> = futures::stream::iter(one.into_values()).map(|e: FileEntry| async move { let ok = fetch_local(&e, tmp, have).await; (e, ok) }).buffer_unordered(16).collect().await;
    let mut left: Vec<FileEntry> = Vec::new();
    for (e, ok) in found {
        if ok {
            progress.tick(e.size);
        } else {
            left.push(e);
        }
    }
    let (cdn, relay_files): (Vec<FileEntry>, Vec<FileEntry>) = left.into_iter().partition(|e| e.url.as_deref().is_some_and(model::url_ok));
    let (small, big): (Vec<FileEntry>, Vec<FileEntry>) = relay_files.into_iter().partition(|e| !e.world && e.size <= BUNDLE_FILE_MAX);
    let from_cdn = futures::stream::iter(cdn)
        .map(|e: FileEntry| async move {
            let item = DownloadItem::new(e.url.as_deref().unwrap_or(""), tmp.join(&e.sha1)).hash(Some(Hash::sha1(&e.sha1))).size(Some(e.size).filter(|s| *s > 0));
            net::download_file(&item).await?;
            progress.tick(e.size);
            anyhow::Ok(())
        })
        .buffer_unordered(CDN_AT_ONCE)
        .try_collect::<Vec<()>>();
    let blobs = |list: Vec<FileEntry>| {
        futures::stream::iter(list)
            .map(|e: FileEntry| async move {
                fetch_blob(share, &e, tmp).await?;
                progress.tick(e.size);
                anyhow::Ok(())
            })
            .buffer_unordered(BLOBS_AT_ONCE)
            .try_collect::<Vec<()>>()
    };
    let from_relay_big = blobs(big);
    let from_bundles = async {
        // Groups of small files; what a bundle didn't bring (an older relay, a file it couldn't read) comes on its own.
        let mut groups: Vec<Vec<FileEntry>> = Vec::new();
        for e in small {
            match groups.last_mut() {
                Some(g) if g.len() < BUNDLE_FILES && g.iter().map(|x| x.size).sum::<u64>() + e.size <= BUNDLE_BYTES => g.push(e),
                _ => groups.push(vec![e]),
            }
        }
        let missed: Vec<Vec<FileEntry>> = futures::stream::iter(groups)
            .map(|g: Vec<FileEntry>| async move {
                let mut left = g;
                // The relay sends fewer when it caps a bundle: the rest is asked again.
                while !left.is_empty() {
                    let got = fetch_bundle(share, &left, tmp).await.unwrap_or_else(|e| {
                        eprintln!("shared instances: a bundle failed, its files come one by one: {e:#}");
                        Default::default()
                    });
                    if got.is_empty() {
                        break;
                    }
                    let (came, rest): (Vec<FileEntry>, Vec<FileEntry>) = left.into_iter().partition(|e| got.contains(&e.sha1));
                    came.iter().for_each(|e| progress.tick(e.size));
                    left = rest;
                }
                left
            })
            .buffer_unordered(BUNDLES_AT_ONCE)
            .collect()
            .await;
        blobs(missed.into_iter().flatten().collect()).await
    };
    tokio::try_join!(from_cdn, from_relay_big, from_bundles)?;
    Ok(out)
}

/// One bundle of the share's small files from the relay (`POST /bundle`): each line `<sha1> <size>` and its bytes, or
/// `<sha1> -` for one it hasn't got, then `end`. Each lands as `tmp/<sha1>`, checked; the SHA-1s that came.
async fn fetch_bundle(share: &str, files: &[FileEntry], tmp: &Path) -> Result<BTreeSet<String>> {
    let asked: BTreeSet<&str> = files.iter().map(|e| e.sha1.as_str()).collect();
    let body = json!({ "sha1s": files.iter().map(|e| e.sha1.as_str()).collect::<Vec<_>>() });
    let s = share.to_string();
    let mut res = crate::chat::relay_send(move |http, base| http.post(format!("{base}/api/chat/shares/bundle?id={}", q(&s))).json(&body).timeout(std::time::Duration::from_secs(1800))).await?;
    if !res.status().is_success() {
        // A relay from before bundles: every file on its own.
        bail!("the relay answered {} for a bundle", res.status());
    }
    let mut got = BTreeSet::new();
    let mut reader = BundleReader::new(asked);
    loop {
        let chunk = match res.chunk().await {
            Ok(Some(c)) => c,
            // Cut short: what came stays, the rest is asked again.
            Ok(None) | Err(_) => return Ok(got),
        };
        let (files, ended) = reader.feed(&chunk)?;
        for (sha1, data) in files {
            let part = tmp.join(format!("{sha1}.part"));
            tokio::fs::write(&part, &data).await?;
            if verify(&part, &sha1).await.is_ok() {
                tokio::fs::rename(&part, tmp.join(&sha1)).await?;
                got.insert(sha1);
            }
        }
        if ended {
            return Ok(got);
        }
    }
}

/// Reads a bundle's answer as it comes, in pieces of any size: the files whole (sha1, bytes), and whether `end` came.
struct BundleReader {
    asked: BTreeSet<String>,
    pending: Vec<u8>,
    cur: Option<(String, usize, Vec<u8>)>,
    ended: bool,
}

impl BundleReader {
    fn new(asked: BTreeSet<&str>) -> BundleReader {
        BundleReader { asked: asked.into_iter().map(str::to_string).collect(), pending: Vec::new(), cur: None, ended: false }
    }

    fn feed(&mut self, bytes: &[u8]) -> Result<(Vec<(String, Vec<u8>)>, bool)> {
        self.pending.extend_from_slice(bytes);
        let mut out = Vec::new();
        while !self.ended {
            if let Some((_, size, data)) = &mut self.cur {
                let take = (*size - data.len()).min(self.pending.len());
                data.extend(self.pending.drain(..take));
                if data.len() < *size {
                    break;
                }
                let (sha1, _, data) = self.cur.take().unwrap_or_default();
                out.push((sha1, data));
                continue;
            }
            let Some(nl) = self.pending.iter().position(|b| *b == b'\n') else { break };
            let line = String::from_utf8_lossy(&self.pending[..nl]).to_string();
            self.pending.drain(..=nl);
            match line.split_once(' ') {
                _ if line == "end" => self.ended = true,
                None => {}
                Some((_, "-")) => {}
                Some((sha1, size)) => {
                    let size: usize = size.parse().context("a bundle from the relay is damaged")?;
                    if !self.asked.contains(sha1) || size as u64 > BUNDLE_BYTES {
                        bail!("a bundle from the relay is damaged");
                    }
                    self.cur = Some((sha1.to_string(), size, Vec::with_capacity(size)));
                }
            }
        }
        Ok((out, self.ended))
    }
}

/// Brings this copy up to the newest shared state.
pub async fn pull(id: &str) -> Result<Pulled> {
    let _busy = BUSY.lock().await;
    pull_locked(id).await
}

/// An update this small lands without the task dock's "Updating…" (a config, a mod or two): the share's panel and a
/// quiet notice say who changed what.
const QUIET_FILES: usize = 30;
const QUIET_BYTES: u64 = 32 << 20;

async fn pull_locked(id: &str) -> Result<Pulled> {
    let mut link = need_link(id).await?;
    let (rev, remote, by) = remote_manifest_by(&link.share, 0).await?;
    if rev == link.rev && link.pending.is_none() {
        return Ok(Pulled { rev, ..Default::default() });
    }
    let inst = instances::get(id).await?;
    let local = local_manifest(id, &link).await?;
    let plan = model::merge(&link.base, &local, &remote);
    let changes = model::diff(&link.base, &remote);
    let new_version = (remote.mc.as_str(), remote.loader.as_str(), remote.loader_version.as_deref()) != (inst.mc_version.as_str(), inst.loader.as_str(), inst.loader_version.as_deref());
    let game_running = running(id);
    // While the game runs: configs land now (mods read them at their next look, or the next start), and mods added
    // land now when the game has live mods (it takes them in); the rest, and the version, wait until it closes.
    let (now, later) = if game_running {
        let live = crate::game::livemods::wanted(&inst, &crate::core::settings::get().await);
        while_running(&plan.apply, &local, live)
    } else {
        (plan.apply.clone(), BTreeMap::new())
    };
    let waits = game_running && (!later.is_empty() || new_version);
    let restart = later.len() + usize::from(game_running && new_version);
    if game_running && now.is_empty() {
        if link.pending != Some(rev) {
            link.pending = Some(rev);
            save_link(id, &link).await?;
            events::emit("sharedInst:changed", json!({ "instanceId": id }));
        }
        edit_sync(id, |s| s.restart = restart);
        return Ok(Pulled { rev, deferred: true, ..Default::default() });
    }
    let conflicts: Vec<String> = plan.conflicts.iter().filter(|c| now.contains_key(*c)).cloned().collect();
    let fetch_bytes: u64 = now.values().flatten().filter(|e| e.url.is_none()).map(|e| e.size).sum();
    let quiet = game_running || (now.len() <= QUIET_FILES && fetch_bytes <= QUIET_BYTES && !new_version);
    let have = local_sources(id, &local).await;
    let job = Landing { share: link.share.clone(), game: paths::game_dir(id), tmp: paths::instance_dir(id).join(TMP), aside: conflict_dir(id, rev), apply: now.clone(), conflicts: conflicts.clone(), have };
    if quiet {
        job.land(None).await?;
    } else {
        let title = tr!("sharedInst.updating", "Updating {name}", name = inst.name);
        Task::run(title, Some(id.to_string()), |task| job.land(Some(task))).await?;
    }
    // The game version and loader follow the shared copy.
    if new_version && !game_running {
        if let Some(loader) = index::parse_loader(&remote.loader).filter(|l| *l != LoaderType::Horizon) {
            instances::set_version(id, &remote.mc, loader, remote.loader_version.clone()).await?;
        }
    }
    update_index(id, &now).await;
    if waits {
        // What landed counts as the shared state path by path; the rest lands once the game closes.
        for (path, e) in &now {
            match e {
                Some(e) => link.base.files.insert(path.clone(), e.clone()),
                None => link.base.files.remove(path),
            };
        }
        link.pending = Some(rev);
        // A locked file this copy now gets is the shared one again.
        link.locked_out.retain(|p| !link.base.files.contains_key(p));
        for c in &conflicts {
            if !link.conflicts.contains(c) {
                link.conflicts.push(c.clone());
            }
        }
    } else {
        link.rev = rev;
        link.base = remote;
        link.pending = None;
        link.worlds.retain(|w| !link.base.files.contains_key(&format!("saves/{w}")));
        link.conflicts = plan.conflicts.clone();
        // A locked file this copy now gets is the shared one again.
        link.locked_out.retain(|p| !link.base.files.contains_key(p));
    }
    save_link(id, &link).await?;
    // The panel's "who changed what" first, so the list refreshed for "changed" carries it.
    let change = SyncChange { by: by.clone(), paths: now.keys().take(3).cloned().collect(), count: now.len(), at: chrono::Utc::now().timestamp() };
    edit_sync(id, |s| {
        s.restart = if waits { restart } else { 0 };
        if change.count > 0 {
            s.last = Some(change.clone());
            // In step with the others just now.
            s.at = change.at;
        }
    });
    events::list_changed("instances");
    events::emit("sharedInst:changed", json!({ "instanceId": id }));
    if change.count > 0 || waits {
        events::emit("sharedInst:applied", json!({ "instanceId": id, "instance": inst.name, "change": change, "restart": if waits { restart } else { 0 } }));
    }
    Ok(Pulled { rev, changes, conflicts: plan.conflicts, local_only: plan.local_only, deferred: waits })
}

type Changes = BTreeMap<String, Option<FileEntry>>;

/// What of an update lands while the game runs, and what waits for it to close: configs land (mods read them at their
/// next look, or the next start), mods added land when the game has live mods (it takes them in); mods changed or
/// removed (a running game holds their jars), packs, shaders and worlds wait.
fn while_running(apply: &Changes, local: &Manifest, live: bool) -> (Changes, Changes) {
    apply.clone().into_iter().partition(|(path, e)| match model::category(path) {
        "configs" => true,
        "mods" => live && e.is_some() && !local.files.contains_key(path),
        _ => false,
    })
}

/// An update's files, put in place by [`Landing::land`].
struct Landing {
    share: String,
    game: PathBuf,
    tmp: PathBuf,
    aside: PathBuf,
    apply: BTreeMap<String, Option<FileEntry>>,
    conflicts: Vec<String>,
    have: HashMap<String, Vec<PathBuf>>,
}

impl Landing {
    /// Fetches everything first (so a failed download leaves the copy as it was, and what was fetched stays in
    /// shared-tmp for the next try), then puts it in place all at once (apply_files). `task`: the dock's progress.
    async fn land(self, task: Option<std::sync::Arc<Task>>) -> Result<()> {
        let Landing { share, game, tmp, aside, apply, conflicts, have } = self;
        tokio::fs::create_dir_all(&tmp).await?;
        let writes: Vec<(&String, &FileEntry)> = apply.iter().filter_map(|(path, e)| e.as_ref().map(|e| (path, e))).collect();
        let files = fetch_all(&share, &writes.iter().map(|(_, e)| *e).collect::<Vec<_>>(), &tmp, &have, task.as_ref()).await?;
        let fetched: Vec<(String, PathBuf, bool)> = writes.iter().map(|(path, e)| ((*path).clone(), files[&e.sha1].clone(), e.world)).collect();
        // A world taken out of the share stays on this PC as an ordinary world.
        let removes: Vec<String> = apply.iter().filter(|(path, e)| e.is_none() && !model::is_world_path(path) && !conflicts.contains(*path)).map(|(path, _)| path.clone()).collect();
        let old = tmp.join(OLD);
        tokio::task::spawn_blocking(move || apply_files(&game, &fetched, &removes, &conflicts, &aside, &old)).await??;
        let _ = tokio::fs::remove_dir_all(&tmp).await;
        Ok(())
    }
}

/// The Content tab's index follows what landed: each mod, pack and shader with its project and version.
async fn update_index(id: &str, apply: &BTreeMap<String, Option<FileEntry>>) {
    let mut idx = index::load_index(id).await;
    for (path, e) in apply {
        let Some((top, name)) = path.split_once('/').filter(|(_, n)| !n.contains('/')) else { continue };
        let kind = match top {
            "mods" => ContentKind::Mod,
            "resourcepacks" => ContentKind::Resourcepack,
            "shaderpacks" => ContentKind::Shader,
            _ => continue,
        };
        let key = index::index_key(kind, name);
        match e {
            Some(e) if e.project.is_some() => {
                idx.insert(
                    key,
                    IndexEntry {
                        project_id: e.project.clone().unwrap_or_default(),
                        version_id: e.version.clone().unwrap_or_default(),
                        version_number: e.version_number.clone().unwrap_or_default(),
                        title: e.title.clone().unwrap_or_default(),
                        icon_url: e.icon_url.clone(),
                        sha1: e.sha1.clone(),
                    },
                );
            }
            Some(_) => {}
            None => {
                idx.remove(&key);
            }
        }
    }
    let _ = index::save_index(id, &idx).await;
}

/// Puts the shared copy back over this copy's own changes (all, or the paths given); this copy's go aside.
pub async fn reset(id: &str, paths_only: Option<Vec<String>>) -> Result<Pulled> {
    let _busy = BUSY.lock().await;
    let link = need_link(id).await?;
    if running(id) {
        bail_tr!("sharedInst.closeGame", "Close the game first: a shared instance changes only while it isn't running.");
    }
    let local = local_manifest(id, &link).await?;
    let mut put_back: BTreeSet<String> = model::diff(&link.base, &local).files.into_iter().map(|f| f.path).collect();
    if let Some(only) = paths_only {
        let only: BTreeSet<String> = only.into_iter().collect();
        put_back.retain(|p| only.contains(p));
    }
    let game = paths::game_dir(id);
    let aside = conflict_dir(id, link.rev);
    for p in &put_back {
        if link.base.files.get(p).is_some_and(|e| e.world) {
            continue;
        }
        put_aside(&game, p, &aside).await?;
    }
    // With those gone, an update brings the shared files back (the base says this copy lacks them).
    let mut stale = link.clone();
    stale.base = Manifest { files: link.base.files.iter().filter(|(p, _)| !put_back.contains(*p)).map(|(p, e)| (p.clone(), e.clone())).collect(), ..link.base.clone() };
    stale.pending = Some(link.rev);
    save_link(id, &stale).await?;
    pull_locked(id).await
}

// ---------- The share ----------

/// Turns an instance into a shared one, owned by this account, and publishes all of it.
pub async fn create(id: &str, name: Option<String>) -> Result<LinkInfo> {
    if let Some(old) = link_of(id).await.filter(|l| !l.removed) {
        // Made here, but its first publish didn't finish (an upload failed): Share again finishes it.
        if first_publish_unfinished(&old) {
            return first_publish(id).await;
        }
        bail_tr!("sharedInst.already", "This instance is already shared.");
    }
    let inst = instances::get(id).await?;
    if inst.loader == LoaderType::Horizon {
        bail_tr!("sharedInst.horizon", "Horizon instances can't be shared.");
    }
    let header = Manifest { format: 1, mc: inst.mc_version.clone(), loader: loader_name(&inst), loader_version: inst.loader_version.clone(), files: BTreeMap::new() };
    let name = name.map(|n| n.trim().to_string()).filter(|n| !n.is_empty()).unwrap_or_else(|| inst.name.clone());
    let me = relay("GET", "/api/chat/shares", None).await?["me"].as_str().unwrap_or("").to_string();
    let made = relay("POST", "/api/chat/shares/create", Some(json!({ "name": name, "manifest": header }))).await?;
    let link = Link { share: made["id"].as_str().unwrap_or("").to_string(), name, account: me, role: "owner".into(), perms: model::PERMS.iter().map(|p| p.to_string()).collect(), rev: made["rev"].as_i64().unwrap_or(1), base: header, ..Default::default() };
    save_link(id, &link).await?;
    first_publish(id).await
}

/// A share this account owns that is still at the empty revision `create` makes: its first publish never got through.
fn first_publish_unfinished(link: &Link) -> bool {
    link.role == "owner" && link.rev <= 1 && link.base.files.is_empty()
}

/// Everything this copy has goes in the first real revision. The instance shows as shared even when that fails, so
/// the Share tab can publish the rest (or Share is pressed again).
async fn first_publish(id: &str) -> Result<LinkInfo> {
    let link = need_link(id).await?;
    let local = local_manifest(id, &link).await?;
    let all: Vec<String> = model::diff(&link.base, &local).files.into_iter().map(|f| f.path).collect();
    let done = publish(id, all, false, String::new()).await;
    events::list_changed("instances");
    done?;
    Ok(info_of(id, &need_link(id).await?))
}

/// Accepts (a new instance with the shared copy) or declines an invite.
pub async fn respond(share: &str, accept: bool) -> Result<Option<Instance>> {
    let answer = relay("POST", "/api/chat/shares/respond", Some(json!({ "id": share, "accept": accept }))).await?;
    if !accept {
        return Ok(None);
    }
    copy_of(share, answer["name"].as_str().unwrap_or("Shared instance")).await.map(Some)
}

/// Joins a share by its share code (`S-ABCD-EF23`, from whoever may invite): a new instance with the shared copy, or
/// the copy this PC already has when this account is in it already.
pub async fn join_code(code: &str) -> Result<Instance> {
    let answer = relay("POST", "/api/chat/shares/join", Some(json!({ "code": code.trim() }))).await?;
    let share = answer["id"].as_str().unwrap_or("").to_string();
    if share.is_empty() {
        bail!("ResinCraft Relay didn't say which shared instance that code is for");
    }
    if let Some(id) = copy_here(&share).await {
        return instances::get(&id).await;
    }
    copy_of(&share, answer["name"].as_str().unwrap_or("Shared instance")).await
}

/// The Share manager's Download: the copy this PC has of `share` (one this account is in), or a new one. The relay
/// keeps each share under its own id with its owner's account, so an owner who deleted their copy, or who is on
/// another PC, gets it back still owning it: it updates and publishes as before, and no second share is made.
pub async fn download(share: &str) -> Result<Instance> {
    if let Some(id) = copy_here(share).await {
        return instances::get(&id).await;
    }
    let v = relay("GET", &format!("/api/chat/shares/get?id={}", q(share)), None).await?;
    copy_of(share, v["name"].as_str().unwrap_or("Shared instance")).await
}

/// Ties an instance that isn't shared (the same pack set up again by hand, say) to a share this account is in, in
/// place of making a second share. It then updates like any copy: files only here stay as this copy's own changes,
/// files the share has are taken, and a file that differs takes the shared one, this copy's going to
/// `shared-conflicts/`.
pub async fn relink(id: &str, share: &str) -> Result<LinkInfo> {
    if link_of(id).await.is_some_and(|l| !l.removed) {
        bail_tr!("sharedInst.already", "This instance is already shared.");
    }
    if copy_here(share).await.is_some_and(|other| other != id) {
        bail_tr!("sharedInst.copyHere", "This shared instance is already on this PC as another instance.");
    }
    let inst = instances::get(id).await?;
    if inst.loader == LoaderType::Horizon {
        bail_tr!("sharedInst.horizon", "Horizon instances can't be shared.");
    }
    let v = relay("GET", &format!("/api/chat/shares/get?id={}", q(share)), None).await?;
    let me = relay("GET", "/api/chat/shares", None).await?["me"].as_str().unwrap_or("").to_string();
    let (_, remote) = remote_manifest(share, 0).await?;
    let link = Link {
        share: share.to_string(),
        name: v["name"].as_str().unwrap_or(&inst.name).to_string(),
        account: me,
        role: v["role"].as_str().unwrap_or("").to_string(),
        perms: perms_from(&v),
        rev: 0,
        base: remote.header(),
        ..Default::default()
    };
    save_link(id, &link).await?;
    events::list_changed("instances");
    events::emit("sharedInst:changed", json!({ "instanceId": id }));
    pull(id).await?;
    Ok(info_of(id, &need_link(id).await?))
}

/// Every instance on this PC tied to `share`, the ones removed from it included.
async fn copies_of(share: &str) -> Vec<String> {
    let mut out = Vec::new();
    for inst in instances::list().await.unwrap_or_default() {
        if link_of(&inst.id).await.is_some_and(|l| l.share == share) {
            out.push(inst.id);
        }
    }
    out
}

/// The Share manager's Delete (the owner, for everyone) or Leave, by the share's id: works with no copy on this PC
/// too. The owner's copies stay as ordinary instances; a member's go as the owner chose (`depart`).
async fn drop_share(share: &str, action: &str) -> Result<()> {
    let v = relay("POST", &format!("/api/chat/shares/{action}"), Some(json!({ "id": share }))).await?;
    for id in copies_of(share).await {
        if action == "leave" {
            // The owner's choice for members' copies (the owner's own copy, on a delete, is theirs to keep).
            depart(&id, &on_leave_of(&v), "left").await?;
        } else {
            unlink(&id).await?;
        }
    }
    events::list_changed("instances");
    Ok(())
}

/// The instance on this PC that is a copy of `share`, if there is one.
pub(crate) async fn copy_here(share: &str) -> Option<String> {
    for inst in instances::list().await.unwrap_or_default() {
        if link_of(&inst.id).await.is_some_and(|l| l.share == share && !l.removed) {
            return Some(inst.id);
        }
    }
    None
}

/// A new instance holding this account's copy of `share`, downloaded to its newest revision.
pub(crate) async fn copy_of(share: &str, name: &str) -> Result<Instance> {
    let me = relay("GET", "/api/chat/shares", None).await?["me"].as_str().unwrap_or("").to_string();
    let (_, remote) = remote_manifest(share, 0).await?;
    let loader = index::parse_loader(&remote.loader).unwrap_or(LoaderType::Vanilla);
    let name = name.to_string();
    let inst = instances::create(NewInstance { name: name.clone(), mc_version: remote.mc.clone(), loader, loader_version: remote.loader_version.clone(), color: None, group: None, library: None }, |_| {}).await?;
    let link = Link { share: share.to_string(), name, account: me, role: String::new(), rev: 0, base: remote.header(), ..Default::default() };
    save_link(&inst.id, &link).await?;
    events::list_changed("instances");
    pull(&inst.id).await?;
    refresh_role(&inst.id).await;
    instances::get(&inst.id).await
}

async fn refresh_role(id: &str) {
    if let Some(mut l) = link_of(id).await {
        if let Ok(v) = relay("GET", &format!("/api/chat/shares/get?id={}", q(&l.share)), None).await {
            l.role = v["role"].as_str().unwrap_or("").to_string();
            l.name = v["name"].as_str().unwrap_or(&l.name).to_string();
            l.perms = perms_from(&v);
            l.on_leave = on_leave_of(&v);
            let _ = save_link(id, &l).await;
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldInfo {
    pub name: String,
    pub shared: bool,
    /// Picked here, not published yet.
    pub picked: bool,
    /// Shared, and played here since: picking it again sends this copy's progress to everyone.
    pub changed: bool,
}

/// What the Share panel shows: the share (from the relay), this copy's own changes, and its worlds.
pub async fn info(id: &str) -> Result<Value> {
    let mut link = need_link(id).await?;
    let (share, error) = match relay("GET", &format!("/api/chat/shares/get?id={}", q(&link.share)), None).await {
        Ok(v) => (v, None),
        Err(e) => (Value::Null, Some(e.to_string())),
    };
    if share.is_object() {
        let role = share["role"].as_str().unwrap_or("").to_string();
        let name = share["name"].as_str().unwrap_or(&link.name).to_string();
        let perms = perms_from(&share);
        let on_leave = on_leave_of(&share);
        if role != link.role || name != link.name || perms != link.perms || on_leave != link.on_leave || (link.removed && link.out.is_none()) {
            link.role = role;
            link.name = name;
            link.perms = perms;
            link.on_leave = on_leave;
            link.removed = false;
            save_link(id, &link).await?;
        }
    } else if error.as_deref().is_some_and(|e| e.contains("not in that shared instance") || e.contains("no such shared instance")) && !link.removed {
        // Out of it: the relay's note says what the owner chose for this copy (it may be deleted right here).
        if check_departures().await.is_err() {
            link.removed = true;
            save_link(id, &link).await?;
        }
        link = need_link(id).await?;
    }
    let local = local_manifest(id, &link).await?;
    let mine = model::diff(&link.base, &local);
    let (sending, _) = model::auto_pick(&link.base, &local, &perms_of_link(&link), &link.worlds);
    let game = paths::game_dir(id);
    let mut worlds = Vec::new();
    if let Ok(mut rd) = tokio::fs::read_dir(game.join("saves")).await {
        while let Ok(Some(e)) = rd.next_entry().await {
            let n = e.file_name().to_string_lossy().to_string();
            if n.starts_with('.') || !e.file_type().await.map(|t| t.is_dir()).unwrap_or(false) {
                continue;
            }
            let path = format!("saves/{n}");
            worlds.push(WorldInfo { shared: link.base.files.contains_key(&path), picked: link.worlds.contains(&n), changed: mine.files.iter().any(|f| f.path == path), name: n });
        }
    }
    worlds.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    let remote_rev = share["rev"].as_i64().unwrap_or(link.rev);
    Ok(json!({
        "link": info_of(id, &link),
        "share": share,
        "error": error,
        "local": mine,
        // This copy's own changes that live sync doesn't send (its role may not make them, or a shared world played
        // here): they stay on this PC.
        "kept": mine.files.iter().map(|f| f.path.clone()).filter(|p| !sending.contains(p)).collect::<Vec<_>>(),
        "behind": remote_rev > link.rev,
        "remoteRev": remote_rev,
        "running": running(id),
        "worlds": worlds,
        "base": model::base_label(&link.base),
        "files": link.base.files.len(),
    }))
}

/// What a revision changed (against the one before it).
pub async fn revision(id: &str, rev: i64) -> Result<model::Diff> {
    let link = need_link(id).await?;
    let (_, after) = remote_manifest(&link.share, rev).await?;
    let before = if rev > 1 { remote_manifest(&link.share, rev - 1).await?.1 } else { after.header() };
    Ok(model::diff(&before, &after))
}

/// Picks a world to share with the next publish (or takes back the pick).
pub async fn pick_world(id: &str, world: &str, on: bool) -> Result<()> {
    let mut link = need_link(id).await?;
    if !model::is_world_path(&format!("saves/{world}")) {
        bail!("not a world: {world}");
    }
    link.worlds.retain(|w| w != world);
    if on {
        link.worlds.push(world.to_string());
    }
    save_link(id, &link).await?;
    // Live sync sends it now (a shared world picked again: its progress here).
    nudge(id);
    Ok(())
}

/// Calls one of the share's own actions on the relay (invite, kick, role, …) with the share's id filled in.
async fn act(id: &str, action: &str, mut body: Value) -> Result<Value> {
    let link = need_link(id).await?;
    body["id"] = json!(link.share);
    let v = relay("POST", &format!("/api/chat/shares/{action}"), Some(body)).await?;
    events::emit("sharedInst:changed", json!({ "instanceId": id }));
    Ok(v)
}

/// Stops sharing this copy here (it stays as an ordinary instance).
async fn unlink(id: &str) -> Result<()> {
    let _ = tokio::fs::remove_file(link_file(id)).await;
    events::list_changed("instances");
    events::emit("sharedInst:changed", json!({ "instanceId": id }));
    Ok(())
}

// ---------- Out of a share ----------

/// Kept from a copy that's deleted because its owner chose so: what's this player's own and was never shared.
const KEEP_FILES: [&str; 5] = ["options.txt", "optionsof.txt", "optionsshaders.txt", "servers.dat", "servers.dat_old"];
/// Under a library's folder: what removed copies left behind, one folder each.
const KEPT_DIR: &str = "kept";

fn on_leave_str(v: &str) -> &'static str {
    if v == "remove" {
        "remove"
    } else {
        "keep"
    }
}

/// The owner's choice in a relay answer (`/get`, `/leave`): "keep" when it doesn't say (relays from before).
fn on_leave_of(v: &Value) -> String {
    on_leave_str(v["onLeave"].as_str().unwrap_or("")).to_string()
}

/// This account is out of copy `id`'s share (`why`: left, kicked, deleted); `on_leave`: what its owner chose.
/// "keep": as before (leaving here unlinks it; otherwise it shows as removed until the player keeps it). "remove": the
/// copy is deleted now, or once its game closes.
async fn depart(id: &str, on_leave: &str, why: &str) -> Result<()> {
    let Some(mut link) = link_of(id).await else { return Ok(()) };
    if on_leave_str(on_leave) == "keep" {
        if why == "left" {
            return unlink(id).await;
        }
        if !link.removed {
            link.removed = true;
            save_link(id, &link).await?;
            events::emit("sharedInst:changed", json!({ "instanceId": id }));
        }
        return Ok(());
    }
    link.removed = true;
    link.on_leave = "remove".into();
    link.out = Some(why.to_string());
    save_link(id, &link).await?;
    SYNC.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
    events::emit("sharedInst:changed", json!({ "instanceId": id }));
    if running(id) {
        // Never while the game runs: the live sync loop deletes it once it has closed.
        return Ok(());
    }
    remove_copy(id).await
}

/// The relay's notes of the shares this account is out of: each copy here goes as its owner chose. A copy whose share
/// this account isn't in, with no note (relays from before, or long ago), shows as removed and stays.
async fn check_departures() -> Result<()> {
    let v = relay("GET", "/api/chat/shares", None).await?;
    let me = v["me"].as_str().unwrap_or("").to_string();
    let member: BTreeSet<String> = v["shares"].as_array().into_iter().flatten().filter_map(|s| s["id"].as_str().map(str::to_string)).collect();
    let departed = v["departed"].as_array().cloned().unwrap_or_default();
    for inst in instances::list().await? {
        let Some(link) = link_of(&inst.id).await else { continue };
        // Another account's copy, one still in the share, or one already on its way out.
        if (!link.account.is_empty() && link.account != me) || member.contains(&link.share) || link.out.is_some() {
            continue;
        }
        match departed.iter().find(|d| d["id"].as_str() == Some(link.share.as_str())) {
            Some(d) => depart(&inst.id, &on_leave_of(d), d["why"].as_str().unwrap_or("removed")).await?,
            None => depart(&inst.id, "keep", "removed").await?,
        }
    }
    Ok(())
}

/// What a removed copy left for its player to read (the next start too, if the launcher wasn't showing).
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RemovedCopy {
    pub instance: String,
    pub share: String,
    /// left, kicked, deleted.
    pub why: String,
    pub at: i64,
    /// The folder its own files went to, and what they were (relative to the game folder).
    pub kept: Option<String>,
    pub kept_items: Vec<String>,
    /// It was checked to be in the Recycle Bin (false: it may be gone for good; its own files were moved out first).
    pub recycled: bool,
    /// It wasn't deleted (a removable disk with no Recycle Bin, or an error): it stays as an ordinary instance.
    pub stayed: bool,
    pub error: Option<String>,
}

static NOTICES: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn notices_file() -> PathBuf {
    paths::root().join("shared-removed.json")
}

async fn add_notice(n: RemovedCopy) {
    let _g = NOTICES.lock().await;
    let mut all: Vec<RemovedCopy> = read_json(&notices_file()).await.unwrap_or_default();
    all.push(n.clone());
    let skip = all.len().saturating_sub(20);
    let _ = write_json(&notices_file(), &all[skip..].to_vec()).await;
    events::emit("sharedInst:removedCopy", json!(n));
}

/// The notices not shown yet (the renderer shows each once).
async fn take_notices() -> Vec<RemovedCopy> {
    let _g = NOTICES.lock().await;
    let all: Vec<RemovedCopy> = read_json(&notices_file()).await.unwrap_or_default();
    let _ = tokio::fs::remove_file(notices_file()).await;
    all
}

/// What of a copy is its player's own and never shared: worlds not in the share, screenshots, options and the server
/// list (relative to the game folder; only what's there).
fn own_items(game: &Path, base: &Manifest) -> Vec<String> {
    let mut out = Vec::new();
    if let Ok(rd) = std::fs::read_dir(game.join("saves")) {
        let mut worlds: Vec<String> = rd
            .flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
            .map(|e| e.file_name().to_string_lossy().to_string())
            .filter(|n| !n.starts_with('.') && !base.files.contains_key(&format!("saves/{n}")))
            .collect();
        worlds.sort();
        out.extend(worlds.into_iter().map(|n| format!("saves/{n}")));
    }
    if std::fs::read_dir(game.join("screenshots")).is_ok_and(|mut rd| rd.next().is_some()) {
        out.push("screenshots".into());
    }
    out.extend(KEEP_FILES.iter().filter(|f| game.join(f).is_file()).map(|f| f.to_string()));
    out
}

/// A folder name from an instance's name (Windows' rules).
fn folder_name(name: &str) -> String {
    let n: String = name.chars().map(|c| if "<>:\"/\\|?*".contains(c) || c.is_control() { '_' } else { c }).take(60).collect();
    let n = n.trim().trim_end_matches(['.', ' ']).to_string();
    if n.is_empty() {
        "instance".into()
    } else {
        n
    }
}

/// Moves `items` out of `game` into a new folder under `kept` (renames: the same disk). A failure stops before
/// anything is deleted.
fn move_own(game: &Path, items: &[String], kept: &Path, stem: &str) -> Result<PathBuf> {
    let mut dest = kept.join(stem);
    let mut n = 2;
    while dest.exists() {
        dest = kept.join(format!("{stem} ({n})"));
        n += 1;
    }
    std::fs::create_dir_all(&dest).with_context(|| format!("couldn't make {}", dest.display()))?;
    for it in items {
        let to = dest.join(it);
        if let Some(parent) = to.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::rename(game.join(it), &to).with_context(|| format!("couldn't move {it} to {}", dest.display()))?;
    }
    Ok(dest)
}

/// Whether `path` is in the Recycle Bin now (`shell::trash` has been seen to delete for good without a word).
async fn in_recycle_bin(path: &Path) -> bool {
    #[cfg(windows)]
    {
        let p = path.to_path_buf();
        let key = |x: &Path| x.to_string_lossy().trim_start_matches(r"\\?\").replace('/', "\\").trim_end_matches('\\').to_lowercase();
        tokio::task::spawn_blocking(move || {
            let (Some(name), Some(parent)) = (p.file_name(), p.parent()) else { return false };
            trash::os_limited::list().is_ok_and(|items| items.iter().any(|i| i.name.as_os_str() == name && key(&i.original_parent) == key(parent)))
        })
        .await
        .unwrap_or(false)
    }
    #[cfg(not(windows))]
    {
        !path.exists()
    }
}

/// Deletes copy `id` of a share its owner chose "remove" for: its player's own files go to `kept/<name> <date>` in
/// its library first, then the copy to the Recycle Bin (checked). On a removable disk (no Recycle Bin, game
/// libraries' rule) nothing is deleted: it stays as an ordinary instance. Never while its game runs.
async fn remove_copy(id: &str) -> Result<()> {
    let _one = BUSY.lock().await;
    if running(id) {
        return Ok(());
    }
    let Some(link) = link_of(id).await.filter(|l| l.out.is_some()) else { return Ok(()) };
    let inst = instances::get(id).await?;
    let mut note = RemovedCopy { instance: inst.name.clone(), share: link.name.clone(), why: link.out.clone().unwrap_or_default(), at: chrono::Utc::now().timestamp(), ..Default::default() };
    let stay = |note: &mut RemovedCopy, e: String| {
        note.stayed = true;
        note.error = Some(e);
    };
    if let Err(e) = crate::core::gamelib::ensure_recyclable(&inst) {
        stay(&mut note, e.to_string());
    } else {
        let dir = paths::instance_dir(id);
        let game = paths::game_dir(id);
        let items = own_items(&game, &link.base);
        let moved = if items.is_empty() {
            Ok(None)
        } else {
            match dir.parent().and_then(Path::parent) {
                Some(root) => {
                    let (kept, stem) = (root.join(KEPT_DIR), format!("{} {}", folder_name(&inst.name), chrono::Local::now().format("%Y-%m-%d")));
                    let items = items.clone();
                    tokio::task::spawn_blocking(move || move_own(&game, &items, &kept, &stem)).await?.map(Some)
                }
                None => Err(anyhow::anyhow!("no library folder for {}", dir.display())),
            }
        };
        match moved {
            Err(e) => stay(&mut note, format!("{e:#}")),
            Ok(kept) => {
                note.kept = kept.map(|k| k.to_string_lossy().to_string());
                note.kept_items = items;
                match shell::trash(&dir).await {
                    Ok(()) => note.recycled = in_recycle_bin(&dir).await,
                    Err(e) => stay(&mut note, e.to_string()),
                }
            }
        }
    }
    if note.stayed {
        // Not deleted: an ordinary instance from now on.
        let _ = tokio::fs::remove_file(link_file(id)).await;
    }
    SYNC.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
    events::list_changed("instances");
    events::emit("sharedInst:changed", json!({ "instanceId": id }));
    add_notice(note).await;
    Ok(())
}

/// The chat sync's `shares` ({share: rev}): copies behind it update now (one after another), unless their game runs.
pub async fn on_relay(revs: BTreeMap<String, i64>) -> Result<Vec<String>> {
    let mut updated = Vec::new();
    let all = links().await?;
    // A copy whose share isn't among this account's any more: out of it (left elsewhere, kicked, deleted).
    if all.iter().any(|l| !l.removed && !revs.contains_key(&l.share)) {
        if let Err(e) = check_departures().await {
            eprintln!("shared instances: couldn't read which shares this account is out of: {e:#}");
        }
    }
    for l in links().await? {
        let Some(rev) = revs.get(&l.share) else { continue };
        if running(&l.instance_id) && link_of(&l.instance_id).await.is_some_and(|k| k.pending == Some(*rev)) {
            // What can land while the game runs already has; the rest waits for it to close.
            continue;
        }
        if *rev > l.rev || (l.pending && !running(&l.instance_id)) {
            match pull(&l.instance_id).await {
                Ok(p) if !p.deferred => updated.push(l.instance_id.clone()),
                Ok(_) => {}
                Err(e) => eprintln!("shared instance {} couldn't update: {e:#}", l.instance_id),
            }
        }
    }
    Ok(updated)
}

pub async fn handle(channel: &str, args: Args) -> Result<Value> {
    match channel {
        "sharedInst:list" => {
            let mut v = relay("GET", "/api/chat/shares", None).await?;
            v["links"] = json!(links().await?);
            Ok(v)
        }
        "sharedInst:links" => json(links().await?),
        "sharedInst:info" => info(&args.get::<String>(0)?).await,
        "sharedInst:create" => json(create(&args.get::<String>(0)?, args.get::<Option<String>>(1)?).await?),
        "sharedInst:respond" => json(respond(&args.get::<String>(0)?, args.get::<bool>(1)?).await?),
        "sharedInst:publish" => json(publish(&args.get::<String>(0)?, args.get::<Vec<String>>(1)?, args.get::<Option<bool>>(2)?.unwrap_or(false), args.get::<Option<String>>(3)?.unwrap_or_default()).await?),
        "sharedInst:pull" => json(pull(&args.get::<String>(0)?).await?),
        "sharedInst:reset" => json(reset(&args.get::<String>(0)?, args.get::<Option<Vec<String>>>(1)?).await?),
        "sharedInst:revision" => json(revision(&args.get::<String>(0)?, args.get::<i64>(1)?).await?),
        "sharedInst:pickWorld" => {
            pick_world(&args.get::<String>(0)?, &args.get::<String>(1)?, args.get::<bool>(2)?).await?;
            done()
        }
        "sharedInst:invite" => {
            let (id, who, role) = (args.get::<String>(0)?, args.get::<String>(1)?, args.get::<String>(2)?);
            // A name or a friend code: the relay tries a friend's name first, then a friend code (`name` for relays from before).
            let body = if who.len() >= 32 && who.chars().all(|c| c.is_ascii_hexdigit() || c == '-') { json!({ "uuid": who, "role": role }) } else { json!({ "who": who, "name": who, "role": role }) };
            act(&id, "invite", body).await
        }
        "sharedInst:shareCode" => {
            let (id, on, role, reset) = (args.get::<String>(0)?, args.get::<bool>(1)?, args.get::<Option<String>>(2)?, args.get::<Option<bool>>(3)?.unwrap_or(false));
            act(&id, "code", json!({ "on": on, "role": role.unwrap_or_else(|| "viewer".into()), "reset": reset })).await
        }
        "sharedInst:joinCode" => json(join_code(&args.get::<String>(0)?).await?),
        "sharedInst:uninvite" => act(&args.get::<String>(0)?, "uninvite", json!({ "uuid": args.get::<String>(1)? })).await,
        "sharedInst:kick" => act(&args.get::<String>(0)?, "kick", json!({ "uuid": args.get::<String>(1)? })).await,
        "sharedInst:setRole" => act(&args.get::<String>(0)?, "role", json!({ "uuid": args.get::<String>(1)?, "role": args.get::<String>(2)? })).await,
        "sharedInst:saveRoles" => act(&args.get::<String>(0)?, "roles", json!({ "roles": args.get::<Vec<model::CustomRole>>(1)? })).await,
        "sharedInst:transfer" => act(&args.get::<String>(0)?, "transfer", json!({ "uuid": args.get::<String>(1)? })).await,
        "sharedInst:rename" => act(&args.get::<String>(0)?, "rename", json!({ "name": args.get::<String>(1)? })).await,
        "sharedInst:leave" => {
            let id = args.get::<String>(0)?;
            let v = act(&id, "leave", json!({})).await?;
            depart(&id, &on_leave_of(&v), "left").await?;
            done()
        }
        "sharedInst:setOnLeave" => {
            let (id, value) = (args.get::<String>(0)?, args.get::<String>(1)?);
            act(&id, "settings", json!({ "onLeave": on_leave_str(&value) })).await
        }
        "sharedInst:removedCopies" => json(take_notices().await),
        "sharedInst:openKept" => {
            // Only a folder removed copies left (`<library>/kept/<name>`).
            let p = PathBuf::from(args.get::<String>(0)?);
            if !p.is_dir() || p.parent().and_then(Path::file_name).is_none_or(|n| n != KEPT_DIR) {
                bail!("not a kept folder");
            }
            shell::open_path(&p)?;
            done()
        }
        "sharedInst:delete" => {
            let id = args.get::<String>(0)?;
            act(&id, "delete", json!({})).await?;
            unlink(&id).await?;
            done()
        }
        "sharedInst:download" => json(download(&args.get::<String>(0)?).await?),
        "sharedInst:relink" => json(relink(&args.get::<String>(0)?, &args.get::<String>(1)?).await?),
        "sharedInst:deleteShare" => {
            drop_share(&args.get::<String>(0)?, "delete").await?;
            done()
        }
        "sharedInst:leaveShare" => {
            drop_share(&args.get::<String>(0)?, "leave").await?;
            done()
        }
        "sharedInst:unlink" => {
            unlink(&args.get::<String>(0)?).await?;
            done()
        }
        "sharedInst:openConflicts" => {
            let dir = paths::instance_dir(&args.get::<String>(0)?).join(CONFLICTS);
            tokio::fs::create_dir_all(&dir).await?;
            shell::open_path(&dir)?;
            done()
        }
        "sharedInst:syncNow" => {
            let id = args.get::<String>(0)?;
            need_link(&id).await?;
            start_live_sync();
            nudge(&id);
            WAKE.notify_one();
            done()
        }
        "sharedInst:onRelay" => json(on_relay(args.get::<BTreeMap<String, i64>>(0)?).await?),
        _ => bail!("Unknown channel {channel}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tree(root: &Path) -> BTreeMap<String, String> {
        fn walk(base: &Path, dir: &Path, out: &mut BTreeMap<String, String>) {
            for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
                let p = e.path();
                if p.is_dir() {
                    walk(base, &p, out);
                } else {
                    out.insert(p.strip_prefix(base).unwrap().to_string_lossy().replace('\\', "/"), std::fs::read_to_string(&p).unwrap_or_default());
                }
            }
        }
        let mut out = BTreeMap::new();
        walk(root, root, &mut out);
        out
    }

    fn scratch(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("rc-apply-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        root
    }

    #[test]
    fn configs_land_while_the_game_runs_and_mods_wait_unless_live() {
        let e = |sha: &str| Some(FileEntry { sha1: sha.repeat(40), size: 1, ..Default::default() });
        let apply: Changes = [
            ("config/sodium-options.json".to_string(), e("a")),
            ("config/old.toml".to_string(), None),
            ("mods/new.jar".to_string(), e("b")),
            ("mods/updated.jar".to_string(), e("c")),
            ("mods/gone.jar".to_string(), None),
            ("resourcepacks/pack.zip".to_string(), e("d")),
        ]
        .into_iter()
        .collect();
        let mut local = Manifest::default();
        for p in ["config/sodium-options.json", "config/old.toml", "mods/updated.jar", "mods/gone.jar"] {
            local.files.insert(p.to_string(), FileEntry { sha1: "0".repeat(40), ..Default::default() });
        }
        let keys = |m: &Changes| m.keys().cloned().collect::<Vec<_>>();
        let (now, later) = while_running(&apply, &local, false);
        assert_eq!(keys(&now), ["config/old.toml", "config/sodium-options.json"]);
        assert_eq!(keys(&later), ["mods/gone.jar", "mods/new.jar", "mods/updated.jar", "resourcepacks/pack.zip"]);
        let (now, later) = while_running(&apply, &local, true);
        assert_eq!(keys(&now), ["config/old.toml", "config/sodium-options.json", "mods/new.jar"], "live mods take a new jar in");
        assert_eq!(keys(&later), ["mods/gone.jar", "mods/updated.jar", "resourcepacks/pack.zip"]);
    }

    #[test]
    fn a_bundle_reads_the_same_in_pieces_of_any_size() {
        let (a, b, c) = ("a".repeat(40), "b".repeat(40), "c".repeat(40));
        let mut body = format!("{a} 5\nhello{b} -\n{c} 0\n").into_bytes();
        body.extend_from_slice(b"more\nend\n");
        for step in [1, 2, 3, 7, body.len()] {
            let mut r = BundleReader::new([a.as_str(), b.as_str(), c.as_str()].into_iter().collect());
            let mut got = Vec::new();
            let mut ended = false;
            for piece in body.chunks(step) {
                let (files, end) = r.feed(piece).unwrap();
                got.extend(files);
                ended = end;
            }
            assert!(ended, "step {step}");
            assert_eq!(got, vec![(a.clone(), b"hello".to_vec()), (c.clone(), Vec::new())], "step {step}");
        }
        // A file nobody asked for: refused.
        let mut r = BundleReader::new([a.as_str()].into_iter().collect());
        assert!(r.feed(format!("{b} 3\nabc").as_bytes()).is_err());
    }

    #[test]
    fn entries_that_share_a_temp_file_all_land() {
        let root = scratch("dupes");
        let (game, tmp) = (root.join("game"), root.join("tmp"));
        std::fs::create_dir_all(game.join("config")).unwrap();
        std::fs::create_dir_all(&tmp).unwrap();
        std::fs::write(game.join("config/a.toml"), "old a").unwrap();
        std::fs::write(game.join("config/gone.toml"), "bye").unwrap();
        // Temp files by SHA-1: one empty file, one config two paths have, one jar under two names.
        for (sha, body) in [("e", ""), ("c", "same"), ("j", "jar")] {
            std::fs::write(tmp.join(sha), body).unwrap();
        }
        let w = |p: &str, sha: &str| (p.to_string(), tmp.join(sha), false);
        let writes = [w("config/empty1.txt", "e"), w("config/empty2.txt", "e"), w("config/a.toml", "c"), w("config/b.toml", "c"), w("mods/x.jar", "j"), w("mods/x-copy.jar", "j")];
        apply_files(&game, &writes, &["config/gone.toml".into()], &[], &root.join("aside"), &tmp.join(OLD)).unwrap();
        let got = tree(&game);
        let want: BTreeMap<String, String> = [("config/a.toml", "same"), ("config/b.toml", "same"), ("config/empty1.txt", ""), ("config/empty2.txt", ""), ("mods/x-copy.jar", "jar"), ("mods/x.jar", "jar")].into_iter().map(|(a, b)| (a.to_string(), b.to_string())).collect();
        assert_eq!(got, want);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_world_sharing_a_temp_file_with_a_file_lands_too() {
        let root = scratch("world");
        let (game, tmp) = (root.join("game"), root.join("tmp"));
        std::fs::create_dir_all(game.join("saves")).unwrap();
        std::fs::create_dir_all(&tmp).unwrap();
        let zip = tmp.join("z");
        {
            let mut z = zip::ZipWriter::new(std::fs::File::create(&zip).unwrap());
            z.start_file("level.dat", zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(b"lvl").unwrap();
            z.finish().unwrap();
        }
        let writes = [("saves/World".to_string(), zip.clone(), true), ("config/odd.bin".to_string(), zip.clone(), false)];
        apply_files(&game, &writes, &[], &[], &root.join("aside"), &tmp.join(OLD)).unwrap();
        assert_eq!(std::fs::read_to_string(game.join("saves/World/level.dat")).unwrap(), "lvl");
        assert!(game.join("config/odd.bin").is_file());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_failed_update_leaves_the_copy_as_it_was() {
        let root = scratch("rollback");
        let (game, tmp) = (root.join("game"), root.join("tmp"));
        std::fs::create_dir_all(game.join("config")).unwrap();
        std::fs::create_dir_all(game.join("mods")).unwrap();
        std::fs::create_dir_all(&tmp).unwrap();
        std::fs::write(game.join("config/a.toml"), "mine").unwrap();
        std::fs::write(game.join("config/c.toml"), "conflict here").unwrap();
        std::fs::write(game.join("mods/old.jar"), "old").unwrap();
        std::fs::write(tmp.join("n"), "new").unwrap();
        let before = tree(&game);
        // The second file's temp file is missing: it fails after the first has landed.
        let writes = [("config/a.toml".to_string(), tmp.join("n"), false), ("config/b.toml".to_string(), tmp.join("missing"), false)];
        let err = apply_files(&game, &writes, &["mods/old.jar".into()], &["config/c.toml".into()], &root.join("aside"), &tmp.join(OLD));
        assert!(err.is_err());
        assert_eq!(tree(&game), before, "everything put back");
        assert_eq!(std::fs::read_to_string(tmp.join("n")).unwrap(), "new", "the fetched file stays for the next try");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_removed_copy_keeps_its_players_own_files_aside() {
        let root = std::env::temp_dir().join(format!("rc-kept-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let game = root.join("instances").join("pack").join(".minecraft");
        for d in ["saves/Shared World", "saves/My World", "saves/.backup", "screenshots", "mods", "config"] {
            std::fs::create_dir_all(game.join(d)).unwrap();
        }
        for f in ["saves/My World/level.dat", "screenshots/a.png", "options.txt", "servers.dat", "mods/a.jar", "config/x.toml"] {
            std::fs::write(game.join(f), b"x").unwrap();
        }
        let mut base = Manifest::default();
        base.files.insert("saves/Shared World".into(), FileEntry::default());
        let items = own_items(&game, &base);
        assert_eq!(items, ["saves/My World", "screenshots", "options.txt", "servers.dat"], "only what was never shared");
        let kept = root.join(KEPT_DIR);
        std::fs::create_dir_all(kept.join("Pack 2026-12-15")).unwrap();
        let dest = move_own(&game, &items, &kept, "Pack 2026-12-15").unwrap();
        assert_eq!(dest, kept.join("Pack 2026-12-15 (2)"), "an earlier folder of the same name stays");
        assert!(dest.join("saves/My World/level.dat").is_file() && dest.join("screenshots/a.png").is_file() && dest.join("options.txt").is_file());
        assert!(!game.join("saves/My World").exists() && game.join("saves/Shared World").exists() && game.join("mods/a.jar").exists());
        assert_eq!(folder_name("Cozy: \"Pack\"/2. "), "Cozy_ _Pack__2");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn the_owners_choice_reads_keep_unless_it_says_remove() {
        assert_eq!(on_leave_of(&json!({ "onLeave": "remove" })), "remove");
        assert_eq!(on_leave_of(&json!({ "onLeave": "burn" })), "keep");
        assert_eq!(on_leave_of(&json!({})), "keep");
    }

    #[test]
    fn share_again_finishes_a_first_publish_that_failed() {
        let made = Link { share: "abc".into(), role: "owner".into(), rev: 1, ..Default::default() };
        assert!(first_publish_unfinished(&made));
        // Published once: really shared.
        assert!(!first_publish_unfinished(&Link { rev: 2, ..made.clone() }));
        let mut files = made.clone();
        files.base.files.insert("mods/a.jar".into(), model::FileEntry::default());
        assert!(!first_publish_unfinished(&files));
        // Someone else's share at revision 1 isn't this copy's to publish.
        assert!(!first_publish_unfinished(&Link { role: "editor".into(), ..made }));
    }

    #[test]
    fn worlds_hash_by_content_and_round_trip_through_a_zip() {
        let root = std::env::temp_dir().join(format!("rc-share-world-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let w = root.join("World");
        std::fs::create_dir_all(w.join("region")).unwrap();
        std::fs::write(w.join("level.dat"), b"level").unwrap();
        std::fs::write(w.join("region/r.0.0.mca"), b"region").unwrap();
        std::fs::write(w.join("session.lock"), b"lock1").unwrap();
        let (a, size) = world_hash(&w).unwrap();
        assert_eq!(size, 11);
        std::fs::write(w.join("session.lock"), b"another").unwrap();
        assert_eq!(world_hash(&w).unwrap().0, a, "session.lock doesn't count");
        let zip = root.join("w.zip");
        zip_world(&w, &zip).unwrap();
        let back = root.join("Back");
        unzip_world(&zip, &back).unwrap();
        assert_eq!(world_hash(&back).unwrap().0, a);
        assert!(!back.join("session.lock").exists());
        std::fs::write(back.join("level.dat"), b"changed").unwrap();
        assert_ne!(world_hash(&back).unwrap().0, a);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn scanning_takes_only_shared_folders() {
        let root = std::env::temp_dir().join(format!("rc-share-scan-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        for (p, body) in [("mods/a.jar", "a"), ("config/a.toml", "x=1"), ("options.txt", "key_jump:32"), ("screenshots/s.png", "png"), ("logs/latest.log", "log"), ("saves/Mine/level.dat", "m"), ("saves/Ours/level.dat", "o")] {
            let f = root.join(p);
            std::fs::create_dir_all(f.parent().unwrap()).unwrap();
            std::fs::write(f, body).unwrap();
        }
        let inst: Instance = serde_json::from_value(json!({ "id": "t", "name": "T", "mcVersion": "1.21.1", "loader": "fabric", "color": "#fff", "createdAt": 0 })).unwrap();
        let link = Link { worlds: vec!["Ours".into()], ..Default::default() };
        let m = scan(&root, &inst, &link, &Default::default()).unwrap();
        let paths: Vec<&str> = m.files.keys().map(String::as_str).collect();
        assert_eq!(paths, vec!["config/a.toml", "mods/a.jar", "saves/Ours"]);
        assert!(m.files["saves/Ours"].world);
        assert_eq!((m.mc.as_str(), m.loader.as_str()), ("1.21.1", "fabric"));
        let _ = std::fs::remove_dir_all(&root);
    }
}
