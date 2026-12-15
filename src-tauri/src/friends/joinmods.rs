//! "Prepare and join": a friend's launcher gets the world's mods right before joining, instead of the player matching
//! them by hand.
//!
//! - **The list.** When the host starts an invite, their launcher lists the world's mods (modlist.rs): Minecraft
//!   version, loader, and per jar the SHA-1, mod ids and the Modrinth and CurseForge ids where known (the content
//!   index, Modrinth by hash, CurseForge by fingerprint). Client-only mods are marked as such.
//! - **The way.** A friend's launcher asks for it through the invite's own tunnel (direct, or through ResinCraft Relay
//!   when that's the way in): a connection whose first message is `MAGIC` is answered by the host's launcher instead of
//!   reaching the game. It is sealed with the code's keys like the game's traffic, so only someone holding the code can
//!   ask, and nothing else on the way can read or change the answer. A host whose launcher predates this closes or
//!   ignores the request, and the friend's launcher goes on as before.
//! - **The files.** Everything the sites have is downloaded from Modrinth (by SHA-1, from its CDN) or CurseForge (by
//!   project and file id), each checked against the host's SHA-1. Nothing comes from the host's PC unless no site has
//!   the file and the player said yes to it; such a file is checked by SHA-1 and ResinCraft's mod scanner
//!   (content/scan.rs) before it goes into mods/, and refused when the scanner finds anything.
//! - **Where.** Into a copy of the player's best matching instance (made once per instance, its mods taken from the
//!   instance again each time) or a new instance, so the player's own instance stays as it is. Gameplay mods only the
//!   player has are turned off in the copy; their client-only mods stay on.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::Result;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::Notify;

use super::guest::Door;
use super::modlist::{self, CfRef, HostMod, LocalMod, ModDiff, MrRef, Source, WorldMods};
use crate::content::index::{folder_of, index_key, load_index};
use crate::content::{curseforge, modrinth, scan};
use crate::core::events::Task;
use crate::core::fsutil::{read_json, write_json};
use crate::core::net::{download_all, hash_bytes, DownloadItem, Hash, HashAlgo};
use crate::core::types::{ContentKind, Instance, NewInstance};
use crate::core::{instances, paths};
use crate::server::clientplan::{loader_name, loader_of};
use crate::{bail_tr, err_tr, tr};

/// Starts a launcher's request. A game's first byte is its handshake's length (never 0) or 0xFE (an old ping).
pub const MAGIC: &[u8] = b"\0RC-MODS/1\n";
const MAX_REQUEST: u64 = 4096;
const MAX_LIST: u64 = 4 << 20;
/// The biggest file the host sends: mods are rarely over 50 MB.
const MAX_FILE: u64 = 256 << 20;
/// How long the host's answer may take to start (the list is made when the invite starts).
const ANSWER_WAIT: Duration = Duration::from_secs(25);
/// A site that's slow to answer leaves that part of the list out rather than holding the invite.
const LOOKUP_WAIT: Duration = Duration::from_secs(20);
/// Marks an instance as a copy made for joining friends, and which instance it copies.
const COPY_MARK: &str = "friend-copy.json";
/// Folders of the game directory a copy doesn't take: it joins other people's worlds.
const COPY_SKIP: [&str; 6] = ["saves", "screenshots", "logs", "crash-reports", "backups", "mods"];

// ---------- The host: the list, and answering ----------

/// What the host offers for one invite: the list, and the files only the host's PC has (SHA-1 → path).
pub struct Published {
    list: Vec<u8>,
    files: HashMap<String, PathBuf>,
}

/// The host's list once it's made; requests that come earlier wait for it.
#[derive(Default)]
pub struct Shelf {
    slot: Mutex<Option<Arc<Published>>>,
    ready: Notify,
}

impl Shelf {
    fn put(&self, p: Published) {
        *self.slot.lock().unwrap() = Some(Arc::new(p));
        self.ready.notify_waiters();
    }

    async fn wait(&self, max: Duration) -> Option<Arc<Published>> {
        let deadline = tokio::time::Instant::now() + max;
        loop {
            let notified = self.ready.notified();
            if let Some(p) = self.slot.lock().unwrap().clone() {
                return Some(p);
            }
            if tokio::time::timeout_at(deadline, notified).await.is_err() {
                return self.slot.lock().unwrap().clone();
            }
        }
    }
}

pub fn is_request(first: &[u8]) -> bool {
    first.starts_with(MAGIC)
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum Request {
    List,
    File { sha1: String },
}

/// Answers one request on `io` (the tunnel's plain end): a header line (`{"size":N}` or `{"error":…}`), then N bytes.
pub async fn answer<S: tokio::io::AsyncRead + AsyncWrite + Unpin>(shelf: Arc<Shelf>, io: S) {
    if let Err(e) = answer_inner(&shelf, io).await {
        eprintln!("[friends] a mods request ended: {e:#}");
    }
}

async fn answer_inner<S: tokio::io::AsyncRead + AsyncWrite + Unpin>(shelf: &Shelf, io: S) -> Result<()> {
    let (r, mut w) = tokio::io::split(io);
    let mut r = BufReader::new(r.take(MAGIC.len() as u64 + MAX_REQUEST));
    let mut magic = vec![0u8; MAGIC.len()];
    r.read_exact(&mut magic).await?;
    let mut line = Vec::new();
    r.read_until(b'\n', &mut line).await?;
    let req: Request = serde_json::from_slice(&line)?;
    let header = |v: Value| format!("{v}\n").into_bytes();
    let Some(p) = shelf.wait(ANSWER_WAIT).await else {
        w.write_all(&header(json!({ "error": "notReady" }))).await?;
        return Ok(w.shutdown().await?);
    };
    match req {
        Request::List => {
            w.write_all(&header(json!({ "size": p.list.len() }))).await?;
            w.write_all(&p.list).await?;
        }
        Request::File { sha1 } => {
            // Only the files this list says only the host has, by their hash: nothing else on this PC is reachable.
            let path = modlist::is_sha1(&sha1).then(|| p.files.get(&sha1.to_lowercase())).flatten();
            let file = match path {
                Some(path) => tokio::fs::File::open(path).await.ok(),
                None => None,
            };
            let size = match &file {
                Some(f) => f.metadata().await.map(|m| m.len()).unwrap_or(u64::MAX),
                None => u64::MAX,
            };
            match file {
                Some(f) if size <= MAX_FILE => {
                    w.write_all(&header(json!({ "size": size }))).await?;
                    tokio::io::copy(&mut f.take(size), &mut w).await?;
                }
                _ => w.write_all(&header(json!({ "error": "notShared" }))).await?,
            }
        }
    }
    w.flush().await?;
    Ok(w.shutdown().await?)
}

/// One jar in an instance's mods/ (enabled ones only).
struct Jar {
    local: LocalMod,
    path: PathBuf,
    size: u64,
    /// From the content index, when it installed this very file.
    version_id: Option<String>,
}

/// Reads an instance's enabled mods: hash, ids, name and version, client-only marker, and the content index's ids.
async fn read_jars(inst: &Instance) -> Result<Vec<Jar>> {
    let dir = folder_of(inst, ContentKind::Mod);
    let idx = load_index(&inst.id).await;
    tokio::task::spawn_blocking(move || {
        let mut out = Vec::new();
        let Ok(rd) = std::fs::read_dir(&dir) else { return out };
        let mut names: Vec<(String, PathBuf)> =
            rd.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_file())).map(|e| (e.file_name().to_string_lossy().into_owned(), e.path())).filter(|(n, _)| n.to_lowercase().ends_with(".jar")).collect();
        names.sort();
        for (file, path) in names {
            let Ok(data) = std::fs::read(&path) else { continue };
            let sha1 = hash_bytes(&data, HashAlgo::Sha1).to_lowercase();
            let size = data.len() as u64;
            drop(data);
            let meta = crate::content::jarmeta::read_jar(&path);
            let entry = idx.get(&index_key(ContentKind::Mod, &file)).filter(|e| e.sha1.eq_ignore_ascii_case(&sha1) && !e.project_id.is_empty());
            let local = LocalMod {
                name: entry.map(|e| e.title.clone()).filter(|t| !t.is_empty()).or(meta.name),
                version: entry.map(|e| e.version_number.clone()).filter(|v| !v.is_empty()).or(meta.version),
                ids: meta.ids,
                project: entry.map(|e| e.project_id.clone()),
                client_only: crate::server::clientmods::client_only_jar(&path),
                file,
                sha1,
            };
            out.push(Jar { version_id: entry.map(|e| e.version_id.clone()), local, path, size });
        }
        out
    })
    .await
    .map_err(Into::into)
}

/// SHA-1s Modrinth calls client-only (it says the mod doesn't run on servers). Remembered for the session: the same
/// mods are asked about for every instance and every look at the list.
async fn modrinth_client_only(sha1s: &[String]) -> HashSet<String> {
    static KNOWN: Mutex<Option<HashMap<String, bool>>> = Mutex::new(None);
    let ask: Vec<String> = {
        let k = KNOWN.lock().unwrap();
        sha1s.iter().filter(|h| !k.as_ref().is_some_and(|m| m.contains_key(*h))).cloned().collect()
    };
    if !ask.is_empty() {
        if let Ok(Ok(found)) = tokio::time::timeout(LOOKUP_WAIT, crate::server::create::client_only_sha1s(&ask)).await {
            let mut k = KNOWN.lock().unwrap();
            let k = k.get_or_insert_with(HashMap::new);
            for h in ask {
                let client = found.contains_key(&h);
                k.insert(h, client);
            }
        }
    }
    let k = KNOWN.lock().unwrap();
    sha1s.iter().filter(|h| k.as_ref().and_then(|m| m.get(*h)).copied().unwrap_or(false)).cloned().collect()
}

/// The host's list for `instance_id`, and the files only this PC has.
async fn build(instance_id: &str) -> Result<Published> {
    let inst = instances::get(instance_id).await?;
    let jars = read_jars(&inst).await?;
    let sha1s: Vec<String> = jars.iter().map(|j| j.local.sha1.clone()).collect();
    let not_marked: Vec<String> = jars.iter().filter(|j| !j.local.client_only).map(|j| j.local.sha1.clone()).collect();
    let (on_modrinth, client) = tokio::join!(
        async { tokio::time::timeout(LOOKUP_WAIT, modrinth::files_by_sha1(&sha1s)).await.ok().and_then(|r| r.ok()).unwrap_or_default() },
        modrinth_client_only(&not_marked)
    );
    let mut mods: Vec<HostMod> = jars
        .iter()
        .map(|j| {
            let l = &j.local;
            let modrinth = on_modrinth.get(&l.sha1).map(|f| MrRef { project: f.project_id.clone(), version: f.version_id.clone() }).or_else(|| match (&l.project, &j.version_id) {
                (Some(p), Some(v)) if !p.contains(':') => Some(MrRef { project: p.clone(), version: v.clone() }),
                _ => None,
            });
            let curseforge = match (&l.project, &j.version_id) {
                (Some(p), Some(v)) if p.starts_with("cf:") => v.parse().ok().map(|file| CfRef { project: curseforge::cf_id(p), file }),
                _ => None,
            };
            HostMod {
                file: l.file.clone(),
                sha1: l.sha1.clone(),
                size: j.size,
                name: l.name.clone(),
                version: l.version.clone().or_else(|| on_modrinth.get(&l.sha1).map(|f| f.version_number.clone())),
                ids: l.ids.clone(),
                modrinth,
                curseforge,
                client_only: l.client_only || client.contains(&l.sha1),
            }
        })
        .collect();
    // Hand-added jars Modrinth doesn't know: CurseForge by fingerprint.
    let unknown: Vec<PathBuf> = jars.iter().zip(&mods).filter(|(_, m)| m.modrinth.is_none() && m.curseforge.is_none()).map(|(j, _)| j.path.clone()).collect();
    if !unknown.is_empty() {
        if let Ok(Ok(found)) = tokio::time::timeout(LOOKUP_WAIT, curseforge::lookup_files(unknown)).await {
            for (j, m) in jars.iter().zip(mods.iter_mut()) {
                if let Some((project, file)) = found.get(&j.path) {
                    m.curseforge = Some(CfRef { project: *project, file: *file });
                }
            }
        }
    }
    let files = jars.iter().zip(&mods).filter(|(_, m)| m.modrinth.is_none() && m.curseforge.is_none()).map(|(j, m)| (m.sha1.clone(), j.path.clone())).collect();
    let world = WorldMods { format: 1, mc_version: inst.mc_version.clone(), loader: loader_name(inst.loader).to_string(), loader_version: inst.loader_version.clone().filter(|v| !v.is_empty()), mods };
    Ok(Published { list: serde_json::to_vec(&world)?, files })
}

/// Makes the list for an invite of `instance_id`'s world (called as the invite starts).
pub async fn publish(shelf: Arc<Shelf>, instance_id: String) {
    match build(&instance_id).await {
        Ok(p) => shelf.put(p),
        Err(e) => eprintln!("[friends] couldn't list the world's mods: {e:#}"),
    }
}

// ---------- The friend: asking ----------

/// What a request got back before the body: Ok(size), or the host's reason.
#[derive(Deserialize)]
struct Header {
    #[serde(default)]
    size: Option<u64>,
    #[serde(default)]
    error: Option<String>,
}

/// Sends one request through a new tunnel and copies the answer's body into `out`. Ok(None): the host's launcher
/// didn't answer it (an older one), or has no list.
async fn ask<W: AsyncWrite + Unpin>(door: &Door, req: &Request, max: u64, out: &mut W) -> Result<Option<u64>> {
    let io = door.open().await?;
    let (r, mut w) = tokio::io::split(io);
    let mut msg = MAGIC.to_vec();
    msg.extend_from_slice(&serde_json::to_vec(req)?);
    msg.push(b'\n');
    w.write_all(&msg).await?;
    w.flush().await?;
    let mut r = BufReader::new(r);
    let mut line = Vec::new();
    let got = tokio::time::timeout(ANSWER_WAIT + Duration::from_secs(5), (&mut r).take(MAX_REQUEST).read_until(b'\n', &mut line)).await;
    let header: Header = match got {
        Ok(Ok(n)) if n > 0 => match serde_json::from_slice(&line) {
            Ok(h) => h,
            // An older host passed the request to the game, which answered as a game does.
            Err(_) => return Ok(None),
        },
        _ => return Ok(None),
    };
    let Some(size) = header.size.filter(|_| header.error.is_none()) else { return Ok(None) };
    if size > max {
        anyhow::bail!("the answer is too big ({size} bytes)");
    }
    let copied = tokio::io::copy(&mut r.take(size), out).await?;
    if copied != size {
        anyhow::bail!("the connection ended early ({copied} of {size} bytes)");
    }
    Ok(Some(size))
}

async fn fetch_list(door: &Door) -> Result<Option<WorldMods>> {
    let mut body = Vec::new();
    if ask(door, &Request::List, MAX_LIST, &mut body).await?.is_none() {
        return Ok(None);
    }
    Ok(serde_json::from_slice(&body).ok())
}

/// The host's file `sha1` into `dest`, checked by hash. False when the host didn't send it.
async fn fetch_file(door: &Door, sha1: &str, size: u64, dest: &Path) -> Result<bool> {
    if let Some(dir) = dest.parent() {
        tokio::fs::create_dir_all(dir).await?;
    }
    let mut f = tokio::fs::File::create(dest).await?;
    let got = ask(door, &Request::File { sha1: sha1.to_string() }, MAX_FILE.min(size.max(1)), &mut f).await;
    f.flush().await?;
    drop(f);
    let ok = matches!(got, Ok(Some(_))) && crate::core::net::hash_file(dest, HashAlgo::Sha1).await.is_ok_and(|h| h.eq_ignore_ascii_case(sha1));
    if !ok {
        let _ = tokio::fs::remove_file(dest).await;
    }
    got.map(|_| ok)
}

/// The list of the world the player is connected to, fetched once per connection (keyed by its local address).
static WORLD: Mutex<Option<(String, Option<WorldMods>)>> = Mutex::new(None);

/// Forgets the last world's list (a new code, or leaving).
pub fn forget() {
    *WORLD.lock().unwrap() = None;
}

async fn world(door: &Door, key: &str) -> Result<Option<WorldMods>> {
    if let Some((k, w)) = WORLD.lock().unwrap().as_ref() {
        if k == key {
            return Ok(w.clone());
        }
    }
    let w = fetch_list(door).await?;
    *WORLD.lock().unwrap() = Some((key.to_string(), w.clone()));
    Ok(w)
}

/// One of the player's instances that can join the world, and how much preparing it would change.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fit {
    pub id: String,
    pub name: String,
    pub changes: usize,
}

/// What `friends:mods` shows before joining.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FriendMods {
    /// The host's launcher sent a list (false: an older launcher, or it couldn't make one).
    pub available: bool,
    pub mc_version: String,
    pub loader: String,
    pub loader_version: Option<String>,
    /// The host's gameplay mods, and their client-only ones (not needed).
    pub total: usize,
    pub client_only: usize,
    /// Instances with the world's version and loader, fewest changes first (copies made for joining aren't listed).
    pub instances: Vec<Fit>,
    /// The instance `diff` is for; None: a new instance.
    pub instance_id: Option<String>,
    pub diff: ModDiff,
}

fn is_copy(id: &str) -> bool {
    paths::instance_dir(id).join(COPY_MARK).is_file()
}

/// The player's mods in `inst`, with what Modrinth knows about client-only mods filled in.
async fn locals(inst: &Instance) -> Result<Vec<LocalMod>> {
    let mut mine: Vec<LocalMod> = read_jars(inst).await?.into_iter().map(|j| j.local).collect();
    let ask: Vec<String> = mine.iter().filter(|l| !l.client_only).map(|l| l.sha1.clone()).collect();
    let client = modrinth_client_only(&ask).await;
    for l in &mut mine {
        l.client_only |= client.contains(&l.sha1);
    }
    Ok(mine)
}

fn fits(w: &WorldMods, inst: &Instance) -> bool {
    inst.mc_version == w.mc_version && modlist::loader_fits(&w.loader, loader_name(inst.loader))
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ModsRequest {
    /// The instance to compare with; None: the best fit.
    instance_id: Option<String>,
    /// Compare with a new instance instead.
    fresh: bool,
}

pub async fn check(door: Door, key: &str, req: ModsRequest) -> Result<FriendMods> {
    let Some(w) = world(&door, key).await? else { return Ok(FriendMods::default()) };
    let mut fits_here: Vec<(Fit, ModDiff)> = Vec::new();
    for inst in instances::list().await?.into_iter().filter(|i| fits(&w, i) && !is_copy(&i.id)) {
        let d = modlist::diff(&w, &locals(&inst).await?);
        fits_here.push((Fit { id: inst.id.clone(), name: inst.name.clone(), changes: d.changes() }, d));
    }
    fits_here.sort_by_key(|(f, _)| f.changes);
    let chosen = if req.fresh {
        None
    } else {
        match &req.instance_id {
            Some(id) => fits_here.iter().position(|(f, _)| &f.id == id),
            None => (!fits_here.is_empty()).then_some(0),
        }
    };
    let (instance_id, diff) = match chosen {
        Some(i) => (Some(fits_here[i].0.id.clone()), fits_here[i].1.clone()),
        None => (None, modlist::diff(&w, &[])),
    };
    Ok(FriendMods {
        available: true,
        total: w.mods.iter().filter(|m| !m.client_only).count(),
        client_only: w.mods.iter().filter(|m| m.client_only).count(),
        mc_version: w.mc_version,
        loader: w.loader,
        loader_version: w.loader_version,
        instances: fits_here.into_iter().map(|(f, _)| f).collect(),
        instance_id,
        diff,
    })
}

// ---------- The friend: preparing ----------

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrepareRequest {
    /// The instance to copy; None: a new instance.
    #[serde(default)]
    instance_id: Option<String>,
    /// The new instance's or the copy's name (the UI words it in the player's language).
    name: String,
    /// SHA-1s of files only the host has that the player agreed to take from the host's PC.
    #[serde(default)]
    host_files: Vec<String>,
}

/// A host file the mod scanner found something in: not installed.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Flagged {
    pub name: String,
    pub reasons: Vec<String>,
}

/// A CurseForge file whose author allows downloads only on CurseForge's site.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Manual {
    pub name: String,
    pub url: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Prepared {
    pub instance_id: String,
    /// Mods downloaded (from the sites and, if agreed, the host).
    pub installed: usize,
    /// The player's gameplay mods turned off in the copy.
    pub turned_off: usize,
    pub flagged: Vec<Flagged>,
    pub manual: Vec<Manual>,
    /// Mods left out: only the host has them and the player said no, or a site no longer has them.
    pub skipped: Vec<String>,
}

#[derive(Serialize, Deserialize)]
struct CopyMark {
    base: String,
}

/// The copy of `base` that joins friends: made once, its mods taken from `base` again each time.
async fn friend_copy(base: &Instance, name: &str) -> Result<Instance> {
    let mut found = None;
    for inst in instances::list().await? {
        if read_json::<CopyMark>(&paths::instance_dir(&inst.id).join(COPY_MARK)).await.is_some_and(|m| m.base == base.id) {
            found = Some(inst);
            break;
        }
    }
    let copy = match found {
        Some(c) if c.mc_version == base.mc_version && c.loader == base.loader && c.loader_version == base.loader_version => c,
        Some(c) => instances::set_version(&c.id, &base.mc_version, base.loader, base.loader_version.clone()).await?,
        None => {
            let new = NewInstance {
                name: name.to_string(),
                mc_version: base.mc_version.clone(),
                loader: base.loader,
                loader_version: base.loader_version.clone(),
                color: Some(base.color.clone()),
                group: base.group.clone(),
                library: Some(base.library.clone().unwrap_or_else(|| crate::core::gamelib::MAIN.into())),
            };
            let s = base.clone();
            let copy = instances::create(new, move |i| {
                i.memory_mb = s.memory_mb;
                i.memory_auto = s.memory_auto;
                i.java_path = s.java_path;
                i.jvm_args = s.jvm_args;
                i.icon_url = s.icon_url;
            })
            .await?;
            // Settings, configs, resource packs and shaders come along; worlds and logs don't.
            let (from, to) = (paths::game_dir(&base.id), paths::game_dir(&copy.id));
            tokio::task::spawn_blocking(move || if from.is_dir() { instances::copy_dir(&from, &to, &COPY_SKIP) } else { Ok(()) }).await??;
            write_json(&paths::instance_dir(&copy.id).join(COPY_MARK), &CopyMark { base: base.id.clone() }).await?;
            copy
        }
    };
    // The mods, as the player has them now.
    let (from, to) = (folder_of(base, ContentKind::Mod), folder_of(&copy, ContentKind::Mod));
    let _ = tokio::fs::remove_dir_all(&to).await;
    tokio::fs::create_dir_all(&to).await?;
    tokio::task::spawn_blocking(move || if from.is_dir() { instances::copy_dir(&from, &to, &[]) } else { Ok(()) }).await??;
    let index = paths::instance_dir(&base.id).join("content-index.json");
    if index.is_file() {
        tokio::fs::copy(&index, paths::instance_dir(&copy.id).join("content-index.json")).await?;
    }
    Ok(copy)
}

/// Gets the instance ready for the world: a copy of `instance_id` (or a new one) with the host's gameplay mods.
pub async fn prepare(door: Door, key: &str, req: PrepareRequest) -> Result<Prepared> {
    let Some(w) = world(&door, key).await? else {
        bail_tr!("joinMods.noList", "Your friend's launcher didn't send its mod list. Ask them to update ResinCraft Launcher.");
    };
    let inst = match &req.instance_id {
        Some(id) => {
            let base = instances::get(id).await?;
            if !fits(&w, &base) {
                bail_tr!("joinMods.otherVersion", "That instance isn't Minecraft {version} with {loader}.", version = w.mc_version.clone(), loader = w.loader.clone());
            }
            if crate::game::running_ids().contains(&base.id) {
                bail_tr!("joinMods.running", "Close the game first: its mods are copied as they are now.");
            }
            friend_copy(&base, &req.name).await?
        }
        None => {
            let new = NewInstance { name: req.name.clone(), mc_version: w.mc_version.clone(), loader: loader_of(&w.loader), loader_version: w.loader_version.clone(), color: None, group: None, library: None };
            instances::create(new, |_| {}).await?
        }
    };
    if crate::game::running_ids().contains(&inst.id) {
        bail_tr!("joinMods.copyRunning", "The copy for joining friends is already running. Close it first.");
    }
    // Minecraft and the loader download while the mods do.
    crate::game::launch::get_ready(&inst.id);
    let agreed: HashSet<String> = req.host_files.iter().map(|h| h.to_lowercase()).collect();
    let task_title = tr!("joinMods.task", "Getting {name} ready for your friend's world", name = inst.name.clone());
    Task::run(task_title, Some(inst.id.clone()), |t| async move { apply(&door, &w, &inst, &agreed, &t).await }).await
}

async fn apply(door: &Door, w: &WorldMods, inst: &Instance, agreed: &HashSet<String>, task: &Task) -> Result<Prepared> {
    let mods_dir = folder_of(inst, ContentKind::Mod);
    tokio::fs::create_dir_all(&mods_dir).await?;
    let d = modlist::diff(w, &locals(inst).await?);
    let mut out = Prepared { instance_id: inst.id.clone(), installed: 0, turned_off: 0, flagged: vec![], manual: vec![], skipped: vec![] };

    // Wrong versions go, the player's own gameplay mods are turned off (in this copy only).
    for n in &d.wrong {
        if let Some(old) = &n.replaces {
            let _ = tokio::fs::remove_file(mods_dir.join(old)).await;
        }
    }
    for e in &d.extra {
        let from = mods_dir.join(&e.file);
        if tokio::fs::rename(&from, mods_dir.join(format!("{}.disabled", e.file))).await.is_ok() {
            out.turned_off += 1;
        }
    }

    // Where each file comes from: Modrinth by hash (also for files the host didn't know were there), then
    // CurseForge by id, then the host if the player agreed.
    task.update(tr!("joinMods.finding", "Finding the mods on Modrinth and CurseForge"), None);
    let needs: Vec<_> = d.needs().cloned().collect();
    let on_modrinth = modrinth::files_by_sha1(&needs.iter().map(|n| n.sha1.clone()).collect::<Vec<_>>()).await.unwrap_or_default();
    let mut items: Vec<DownloadItem> = Vec::new();
    let mut from_host = Vec::new();
    let cf_of: HashMap<&str, &CfRef> = w.mods.iter().filter_map(|m| Some((m.sha1.as_str(), m.curseforge.as_ref()?))).collect();
    for n in &needs {
        let dest = mods_dir.join(modlist::safe_file_name(&n.file, &n.sha1));
        let item = |url: String| DownloadItem { url, dest: dest.clone(), hash: Some(Hash::sha1(n.sha1.clone())), size: Some(n.size), trust_size: false, bearer: None };
        if let Some(f) = on_modrinth.get(&n.sha1).filter(|f| f.url.starts_with("https://cdn.modrinth.com/")) {
            items.push(item(f.url.clone()));
            continue;
        }
        if let Some(cf) = cf_of.get(n.sha1.as_str()) {
            match curseforge::planned_file(inst, &format!("cf:{}", cf.project), ContentKind::Mod, Some(&cf.file.to_string())).await {
                Ok(Some(f)) => items.push(item(f.url)),
                Ok(None) => out.manual.push(Manual { name: n.name.clone(), url: format!("https://www.curseforge.com/projects/{}", cf.project) }),
                Err(e) => {
                    eprintln!("[friends] CurseForge file {} of {}: {e:#}", cf.file, cf.project);
                    out.skipped.push(n.name.clone());
                }
            }
            continue;
        }
        if n.source == Source::Host && agreed.contains(&n.sha1) {
            from_host.push((n.clone(), dest));
        } else {
            out.skipped.push(n.name.clone());
        }
    }
    let downloads = items.len();
    if downloads > 0 {
        download_all(items, 4, |done, all| task.update(tr!("joinMods.files", "Mods ({done}/{total})", done = done, total = all), Some(done as f64 / all.max(1) as f64)))
            .await
            .map_err(|e| err_tr!("joinMods.downloadFailed", "Some mods didn't download ({error}). Try again in a moment.", error = e.to_string()))?;
        out.installed += downloads;
    }

    // Files only the host has: checked by hash and by the mod scanner before they go into mods/.
    let staging = paths::cache().join("friend-mods");
    for (n, dest) in from_host {
        task.update(tr!("joinMods.fromHost", "Getting {name} from your friend's PC", name = n.name.clone()), None);
        let tmp = staging.join(format!("{}.jar", n.sha1));
        if !fetch_file(door, &n.sha1, n.size, &tmp).await.unwrap_or(false) {
            out.skipped.push(n.name.clone());
            continue;
        }
        let looked = tmp.clone();
        let finding = tokio::task::spawn_blocking(move || scan::scan_file(&looked)).await?;
        if let Some(f) = finding {
            let _ = tokio::fs::remove_file(&tmp).await;
            out.flagged.push(Flagged { name: n.name.clone(), reasons: f.reasons });
            continue;
        }
        if tokio::fs::rename(&tmp, &dest).await.is_err() {
            tokio::fs::copy(&tmp, &dest).await?;
            let _ = tokio::fs::remove_file(&tmp).await;
        }
        out.installed += 1;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::duplex;

    fn shelf_with(files: HashMap<String, PathBuf>) -> Arc<Shelf> {
        let shelf = Arc::new(Shelf::default());
        let w = WorldMods { format: 1, mc_version: "1.21.1".into(), loader: "fabric".into(), ..Default::default() };
        shelf.put(Published { list: serde_json::to_vec(&w).unwrap(), files });
        shelf
    }

    async fn request(shelf: Arc<Shelf>, req: &Request) -> (Header, Vec<u8>) {
        let (mut near, far) = duplex(1 << 20);
        tokio::spawn(answer(shelf, far));
        let mut msg = MAGIC.to_vec();
        msg.extend_from_slice(&serde_json::to_vec(req).unwrap());
        msg.push(b'\n');
        near.write_all(&msg).await.unwrap();
        let mut all = Vec::new();
        near.read_to_end(&mut all).await.unwrap();
        let at = all.iter().position(|b| *b == b'\n').unwrap();
        (serde_json::from_slice(&all[..at]).unwrap(), all[at + 1..].to_vec())
    }

    #[test]
    fn a_game_never_looks_like_a_request() {
        assert!(is_request(MAGIC));
        // A Minecraft handshake starts with its length, a legacy ping with 0xFE.
        assert!(!is_request(&crate::friends::guest::mc_handshake("127.0.0.1", 25565)));
        assert!(!is_request(&[0xfe, 0x01]));
    }

    #[tokio::test]
    async fn the_host_sends_the_list_and_only_its_own_files() {
        let dir = std::env::temp_dir().join(format!("rc-joinmods-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let jar = dir.join("mine.jar");
        std::fs::write(&jar, b"PK fake jar").unwrap();
        let sha1 = hash_bytes(b"PK fake jar", HashAlgo::Sha1);
        let shelf = shelf_with(HashMap::from([(sha1.clone(), jar)]));

        let (h, body) = request(shelf.clone(), &Request::List).await;
        assert_eq!(h.size, Some(body.len() as u64));
        assert_eq!(serde_json::from_slice::<WorldMods>(&body).unwrap().mc_version, "1.21.1");

        let (h, body) = request(shelf.clone(), &Request::File { sha1: sha1.to_uppercase() }).await;
        assert_eq!(h.size, Some(11));
        assert_eq!(body, b"PK fake jar");

        // Any other file on the PC, by hash or by path, gets nothing.
        for other in ["0000000000000000000000000000000000000000", "../../../Windows/win.ini", "C:/Users/x/.minecraft/launcher_accounts.json"] {
            let (h, body) = request(shelf.clone(), &Request::File { sha1: other.into() }).await;
            assert_eq!(h.error.as_deref(), Some("notShared"), "{other}");
            assert!(body.is_empty());
        }
        let _ = std::fs::remove_dir_all(dir);
    }

    /// Through a real invite tunnel: the friend's launcher gets the list and a host-only file, and the game's own
    /// connections still reach the game.
    #[tokio::test]
    async fn requests_go_through_the_invite_tunnel() {
        use super::super::code::{Invite, Route};
        use super::super::{guest, host};
        use std::net::{Ipv4Addr, SocketAddr};
        let secret = [7u8; 12];
        // The "game": answers anything with "GAME".
        let game = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let game_port = game.local_addr().unwrap().port();
        tokio::spawn(async move {
            while let Ok((mut s, _)) = game.accept().await {
                tokio::spawn(async move {
                    let mut b = [0u8; 64];
                    if s.read(&mut b).await.unwrap_or(0) > 0 {
                        let _ = s.write_all(b"GAME").await;
                    }
                });
            }
        });
        let gate = host::Gate::new(secret, game_port);
        let data = b"host-only jar".to_vec();
        let sha1 = hash_bytes(&data, HashAlgo::Sha1);
        let dir = std::env::temp_dir().join(format!("rc-joinmods-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("own.jar"), &data).unwrap();
        let w = WorldMods { format: 1, mc_version: "1.20.1".into(), loader: "forge".into(), ..Default::default() };
        gate.mods.put(Published { list: serde_json::to_vec(&w).unwrap(), files: HashMap::from([(sha1.clone(), dir.join("own.jar"))]) });
        let l = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let port = l.local_addr().unwrap().port();
        tokio::spawn(host::serve(gate.clone(), l, false));
        let invite = Invite { secret, expires: u32::MAX, routes: vec![Route::Direct(SocketAddr::from((Ipv4Addr::LOCALHOST, port)))], offline: false };
        let joined = guest::open(invite, None).await.unwrap();

        assert_eq!(fetch_list(&joined.door).await.unwrap(), Some(w));
        let dest = dir.join("got").join("own.jar");
        assert!(fetch_file(&joined.door, &sha1, data.len() as u64, &dest).await.unwrap());
        assert_eq!(std::fs::read(&dest).unwrap(), data);
        assert!(!fetch_file(&joined.door, "0000000000000000000000000000000000000000", 10, &dir.join("no.jar")).await.unwrap());
        assert!(!dir.join("no.jar").exists());
        assert_eq!(gate.connected.load(std::sync::atomic::Ordering::SeqCst), 0, "a launcher's request isn't a player");

        let mut c = tokio::net::TcpStream::connect((Ipv4Addr::LOCALHOST, joined.local_port)).await.unwrap();
        c.write_all(b"\x10handshake").await.unwrap();
        let mut b = [0u8; 4];
        tokio::time::timeout(Duration::from_secs(3), c.read_exact(&mut b)).await.unwrap().unwrap();
        assert_eq!(&b, b"GAME");
        joined.stop.cancel();
        gate.stop.cancel();
        let _ = std::fs::remove_dir_all(dir);
    }

    /// A host whose launcher predates mod lists hands the request to the game: the friend's launcher sees no list.
    #[tokio::test]
    async fn an_older_host_has_no_list() {
        use super::super::code::{Invite, Route};
        use super::super::{guest, host};
        use std::net::{Ipv4Addr, SocketAddr};
        let secret = [8u8; 12];
        let game = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let game_port = game.local_addr().unwrap().port();
        // A game that drops a connection it can't read.
        tokio::spawn(async move {
            while let Ok((mut s, _)) = game.accept().await {
                let mut b = [0u8; 64];
                let _ = s.read(&mut b).await;
            }
        });
        // An old host: every connection goes to the game.
        let gate = host::Gate::new(secret, game_port);
        let l = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let port = l.local_addr().unwrap().port();
        let g = gate.clone();
        tokio::spawn(async move {
            while let Ok((mut io, _)) = l.accept().await {
                let g = g.clone();
                tokio::spawn(async move {
                    let keys = super::super::secure::accept(&mut io, &g.secret).await.unwrap();
                    let game = tokio::net::TcpStream::connect((Ipv4Addr::LOCALHOST, g.lan_port)).await.unwrap();
                    let _ = super::super::secure::pump(io, game, keys).await;
                });
            }
        });
        let invite = Invite { secret, expires: u32::MAX, routes: vec![Route::Direct(SocketAddr::from((Ipv4Addr::LOCALHOST, port)))], offline: false };
        let joined = guest::open(invite, None).await.unwrap();
        assert_eq!(fetch_list(&joined.door).await.unwrap(), None);
        joined.stop.cancel();
    }

    #[tokio::test]
    async fn an_early_request_waits_for_the_list() {
        let shelf = Arc::new(Shelf::default());
        let later = shelf.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(200)).await;
            later.put(Published { list: b"{}".to_vec(), files: HashMap::new() });
        });
        let (h, body) = request(shelf, &Request::List).await;
        assert_eq!(h.size, Some(2));
        assert_eq!(body, b"{}");
    }
}
