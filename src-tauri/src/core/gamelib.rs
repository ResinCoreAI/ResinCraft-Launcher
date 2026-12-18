//! Game libraries (Settings → Storage), like Steam's library folders: besides the main games folder
//! (`paths::games()`, always library #1), the player can add folders on other drives, and each instance lives in
//! one of them. A library folder holds `instances/<id>`, hosted servers made there (`servers/<id>`, see
//! server/store.rs) and a `resincraft-library.json` marker; everything else (libraries, assets, versions, Java,
//! caches) stays in the main games folder, so an instance on a USB disk still shares the downloads every other
//! instance uses.
//!
//! The list is kept in `<launcher folder>/game-libraries.json`. Which library an instance is in is found by looking
//! (main first, then each library), and remembered. So an unplugged disk's instances don't vanish, each library's
//! instances are also remembered in `<launcher folder>/library-cache/<id>.json`: while its folder can't be found they
//! show as "Disk not connected", and come back as they were once it is plugged in again.
//!
//! Moving an instance to another library copies it into `<library>/.resin-moving/<id>` first (a rename on the same
//! drive), checks every file arrived whole, puts it in place, and only then removes the old copy. A failed or
//! cancelled move removes the half-made copy and leaves the instance where it was.

use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::time::Duration;

use anyhow::Result;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::core::events::{self, Task};
use crate::core::text::Text;
use crate::core::types::Instance;
use crate::core::{fsutil, paths, storage};
use crate::{bail_tr, err_tr, tr};

/// The main games folder's id.
pub const MAIN: &str = "main";
const FILE: &str = "game-libraries.json";
const MARKER: &str = "resincraft-library.json";
const CACHE: &str = "library-cache";
/// Where a moved instance waits (in the target library) until every file arrived.
const STAGING: &str = ".resin-moving";
/// An instance.json renamed in an old copy that couldn't be removed, so it isn't listed twice.
const LEFT_BEHIND: &str = "instance.json.moved";

// ---------- The list of libraries ----------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LibConf {
    pub id: String,
    pub path: PathBuf,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Conf {
    #[serde(default)]
    libraries: Vec<LibConf>,
    /// Where new instances go; None = the main games folder.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    default: Option<String>,
}

/// The libraries besides the main one, and where each instance was last found.
#[derive(Debug, Default)]
pub struct Libs {
    extra: Vec<LibConf>,
    default: Option<String>,
    /// Instance id → library id, for instances outside the main games folder.
    found: HashMap<String, String>,
}

impl LibConf {
    pub fn instances(&self) -> PathBuf {
        self.path.join("instances")
    }
    /// Hosted servers made in this library.
    pub fn servers(&self) -> PathBuf {
        self.path.join("servers")
    }
    /// The folder is there (the disk is plugged in).
    pub fn connected(&self) -> bool {
        self.path.is_dir()
    }
}

impl Libs {
    pub fn extra(&self) -> &[LibConf] {
        &self.extra
    }
    pub fn lib(&self, id: &str) -> Option<&LibConf> {
        self.extra.iter().find(|l| l.id == id)
    }
    /// The default library's id (main when it is unset or gone).
    pub fn default_id(&self) -> &str {
        self.default.as_deref().filter(|d| self.lib(d).is_some()).unwrap_or(MAIN)
    }

    /// The folder holding instance `id` and its library: where it was last found if that is still there (or its disk
    /// is unplugged), else the main games folder's `main` if it is there, else the first library that has it, else
    /// the main one (an instance being made, or none). Instances found in a library are remembered.
    pub fn locate(&mut self, id: &str, main: &Path) -> (PathBuf, String) {
        if let Some(lib) = self.found.get(id).and_then(|l| self.lib(l)) {
            let dir = lib.instances().join(id);
            if !lib.connected() || dir.is_dir() {
                return (dir, lib.id.clone());
            }
        }
        let in_main = main.join(id);
        if in_main.is_dir() {
            self.found.remove(id);
            return (in_main, MAIN.into());
        }
        for lib in &self.extra {
            let dir = lib.instances().join(id);
            if lib.connected() && dir.is_dir() {
                let lib = lib.id.clone();
                self.found.insert(id.into(), lib.clone());
                return (dir, lib);
            }
        }
        (in_main, MAIN.into())
    }

    /// Remembers that `id` is in `lib` (main forgets it: that's where it is looked for first).
    pub fn put(&mut self, id: &str, lib: &str) {
        if lib == MAIN {
            self.found.remove(id);
        } else {
            self.found.insert(id.into(), lib.into());
        }
    }

    /// The library instance `id` is remembered in, without looking on disk.
    pub fn remembered(&self, id: &str) -> Option<&LibConf> {
        self.found.get(id).and_then(|l| self.lib(l))
    }
}

fn conf_file(home: &Path) -> PathBuf {
    home.join(FILE)
}

fn cache_file(home: &Path, lib: &str) -> PathBuf {
    home.join(CACHE).join(format!("{lib}.json"))
}

/// The libraries named in `home`'s game-libraries.json, with the instances each one had last time.
pub fn load(home: &Path) -> Libs {
    let conf: Conf = std::fs::read_to_string(conf_file(home)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    let mut libs = Libs { extra: conf.libraries, default: conf.default, found: HashMap::new() };
    for lib in libs.extra.clone() {
        for inst in cached(home, &lib.id) {
            if let Some(id) = inst.get("id").and_then(Value::as_str) {
                libs.found.insert(id.into(), lib.id.clone());
            }
        }
    }
    libs
}

fn save_conf(home: &Path, libs: &Libs) -> Result<()> {
    let conf = Conf { libraries: libs.extra.clone(), default: libs.default.clone().filter(|d| d != MAIN) };
    let file = conf_file(home);
    let tmp = file.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(&conf)?)?;
    std::fs::rename(&tmp, &file)?;
    Ok(())
}

/// The instances (instance.json contents) `lib` had when it was last seen.
fn cached(home: &Path, lib: &str) -> Vec<Value> {
    std::fs::read_to_string(cache_file(home, lib)).ok().and_then(|t| serde_json::from_str::<Vec<Value>>(&t).ok()).unwrap_or_default()
}

/// Remembers `lib`'s instances, for when its disk is unplugged. Writes only when something changed.
fn remember_in(home: &Path, lib: &str, list: &[Instance]) {
    // Only the instance's own fields: where it is gets worked out again when it's read.
    let own: Vec<Value> = list
        .iter()
        .filter_map(|i| serde_json::to_value(i).ok())
        .map(|mut v| {
            if let Some(o) = v.as_object_mut() {
                o.remove("library");
                o.remove("diskMissing");
                o.remove("folder");
            }
            v
        })
        .collect();
    let Ok(text) = serde_json::to_string(&own) else { return };
    let file = cache_file(home, lib);
    if std::fs::read_to_string(&file).is_ok_and(|old| old == text) {
        return;
    }
    let _ = std::fs::create_dir_all(file.parent().unwrap_or(home));
    let _ = std::fs::write(file, text);
}

static LIBS: OnceLock<RwLock<Libs>> = OnceLock::new();

fn libs() -> &'static RwLock<Libs> {
    LIBS.get_or_init(|| RwLock::new(load(&paths::root())))
}

/// The folder of instance `id`, in whichever library it is (see `Libs::locate`).
pub fn instance_dir(id: &str) -> PathBuf {
    locate(id).0
}

/// The instance's folder and its library's id.
pub fn locate(id: &str) -> (PathBuf, String) {
    let main = paths::instances();
    {
        // Mostly answered from what is known, without a write lock.
        let l = libs().read().unwrap();
        if let Some(lib) = l.remembered(id) {
            let dir = lib.instances().join(id);
            if !lib.connected() || dir.is_dir() {
                return (dir, lib.id.clone());
            }
        } else if main.join(id).is_dir() {
            return (main.join(id), MAIN.into());
        }
    }
    libs().write().unwrap().locate(id, &main)
}

/// The library instance `id` is in (None = the main games folder).
pub fn library_of(id: &str) -> Option<String> {
    Some(locate(id).1).filter(|l| l != MAIN)
}

/// Whether `id` is an instance in a library whose disk is unplugged (its name from the last time it was seen).
pub fn disconnected(id: &str) -> Option<(String, PathBuf)> {
    let l = libs().read().unwrap();
    let lib = l.remembered(id).filter(|lib| !lib.connected())?;
    let name = cached(&paths::root(), &lib.id)
        .into_iter()
        .find(|v| v.get("id").and_then(Value::as_str) == Some(id))
        .and_then(|v| v.get("name").and_then(Value::as_str).map(String::from))
        .unwrap_or_else(|| id.to_string());
    Some((name, lib.path.clone()))
}

/// The error for an instance whose disk is unplugged.
pub fn not_connected(name: &str, path: &Path) -> anyhow::Error {
    err_tr!(
        "gamelib.notConnected",
        "{name} is on a disk that isn't connected ({path}). Plug it in to play.",
        name = name.to_string(),
        path = storage::display(path)
    )
}

/// Every instance in every library, for the list: each library's own instance folders read with `read`, and the
/// remembered ones of unplugged libraries (marked `disk_missing`). The main games folder comes first; an instance
/// found twice (an old copy a move couldn't remove) is listed once, where it is now.
pub async fn list_all<F, Fut>(read: F) -> Result<Vec<Instance>>
where
    F: Fn(PathBuf) -> Fut,
    Fut: std::future::Future<Output = Result<Vec<Instance>>>,
{
    let home = paths::root();
    let mut out = read(paths::instances()).await?;
    let extra = libs().read().unwrap().extra.clone();
    for lib in extra {
        if lib.connected() {
            let mut found = read(lib.instances()).await.unwrap_or_default();
            {
                let mut l = libs().write().unwrap();
                for i in &found {
                    // Main wins for an id that is in both (it's looked for there first).
                    if !paths::instances().join(&i.id).is_dir() {
                        l.put(&i.id, &lib.id);
                    }
                }
            }
            let (h, id, snapshot) = (home.clone(), lib.id.clone(), found.clone());
            let _ = tokio::task::spawn_blocking(move || remember_in(&h, &id, &snapshot)).await;
            for i in &mut found {
                i.library = Some(lib.id.clone());
            }
            out.extend(found);
        } else {
            for v in cached(&home, &lib.id) {
                if let Ok(mut i) = serde_json::from_value::<Instance>(v) {
                    i.folder = Some(storage::display(&lib.instances().join(&i.id)));
                    i.library = Some(lib.id.clone());
                    i.disk_missing = true;
                    out.push(i);
                }
            }
        }
    }
    // One entry per id: the one in the library it resolves to.
    let mut seen = std::collections::HashSet::new();
    let mut keep = Vec::with_capacity(out.len());
    for i in out {
        if seen.contains(&i.id) {
            continue;
        }
        let here = library_of(&i.id);
        if here.as_deref() == i.library.as_deref() || i.disk_missing {
            seen.insert(i.id.clone());
            keep.push(i);
        }
    }
    Ok(keep)
}

// ---------- Choosing a library for a new instance ----------

tokio::task_local! {
    /// The library the request being handled installs into ("Install to" in the UI).
    static INSTALL_TO: Option<String>;
}

/// Runs `fut` with new instances going to library `lib` (None: the default one).
pub async fn install_to<T>(lib: Option<String>, fut: impl std::future::Future<Output = T>) -> T {
    INSTALL_TO.scope(lib.filter(|l| !l.is_empty()), fut).await
}

/// The library picked for the request being handled (`install_to`), if any. Read it on the request's own task: a
/// blocking thread doesn't see it.
pub fn chosen() -> Option<String> {
    INSTALL_TO.try_with(|l| l.clone()).ok().flatten()
}

/// Makes the folder of a new instance `id` in library `lib` (None: the default one). A library whose disk is
/// unplugged is refused when it was asked for; the default one falls back to the main folder.
pub fn place_new(id: &str, lib: Option<&str>) -> Result<PathBuf> {
    let asked = lib.map(String::from);
    let mut l = libs().write().unwrap();
    let chosen = match asked.as_deref() {
        None => l.lib(l.default_id()).filter(|lib| lib.connected()).cloned(),
        Some(MAIN) => None,
        Some(want) => {
            let lib = l.lib(want).cloned().ok_or_else(|| err_tr!("gamelib.unknown", "That library isn't in Settings → Storage any more."))?;
            if !lib.connected() {
                return Err(not_connected_lib(&lib.path));
            }
            Some(lib)
        }
    };
    let dir = match &chosen {
        Some(lib) => {
            let dir = lib.instances().join(id);
            std::fs::create_dir_all(&dir)?;
            l.put(id, &lib.id);
            dir
        }
        None => {
            let dir = paths::instances().join(id);
            std::fs::create_dir_all(&dir)?;
            l.put(id, MAIN);
            dir
        }
    };
    Ok(dir)
}

fn not_connected_lib(path: &Path) -> anyhow::Error {
    err_tr!("gamelib.libNotConnected", "The disk of {path} isn't connected. Plug it in, or pick another library.", path = storage::display(path))
}

/// Whether an instance with this id is in any library (a new or restored instance needs another id).
pub fn id_taken(id: &str) -> bool {
    instance_dir(id).exists() || libs().read().unwrap().extra.iter().any(|l| l.instances().join(id).exists())
}

/// Every connected library's instances folder (for backups and the sandbox's admin step), main first.
pub fn instance_roots() -> Vec<PathBuf> {
    let mut out = vec![paths::instances()];
    out.extend(libs().read().unwrap().extra.iter().filter(|l| l.connected()).map(LibConf::instances));
    out
}

/// Every connected library's servers folder (besides the main games folder's), for the server list.
pub fn server_roots() -> Vec<PathBuf> {
    libs().read().unwrap().extra.iter().filter(|l| l.connected()).map(LibConf::servers).collect()
}

/// The servers folder a new server goes in for library `lib`: None for the main games folder. A library that is gone
/// or whose disk is unplugged is refused.
pub fn servers_folder(lib: &str) -> Result<Option<PathBuf>> {
    if lib.is_empty() || lib == MAIN {
        return Ok(None);
    }
    let l = libs().read().unwrap();
    let lib = l.lib(lib).cloned().ok_or_else(|| err_tr!("gamelib.unknown", "That library isn't in Settings → Storage any more."))?;
    if !lib.connected() {
        return Err(not_connected_lib(&lib.path));
    }
    Ok(Some(lib.servers()))
}

fn count_servers(dir: &Path) -> usize {
    std::fs::read_dir(dir).map(|rd| rd.flatten().filter(|e| e.path().join("server.json").is_file()).count()).unwrap_or(0)
}

/// The library folders besides the main one (connected or not).
pub fn library_folders() -> Vec<PathBuf> {
    libs().read().unwrap().extra.iter().map(|l| l.path.clone()).collect()
}

/// Refuses to "delete" an instance on a removable disk: it has no Recycle Bin, so it would be gone for good.
pub fn ensure_recyclable(inst: &Instance) -> Result<()> {
    let dir = instance_dir(&inst.id);
    if storage::drive_root(&dir).as_deref().is_some_and(storage::is_removable) {
        bail_tr!(
            "gamelib.noRecycleBin",
            "{name} is on a removable disk, which has no Recycle Bin: deleting it there would be permanent. Move it to another library first, or delete its folder yourself.",
            name = inst.name.clone()
        );
    }
    Ok(())
}

// ---------- Settings → Storage ----------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryInfo {
    pub id: String,
    pub path: String,
    /// The main games folder (library #1): it can't be removed.
    pub main: bool,
    pub is_default: bool,
    /// The drive or mount point, e.g. `E:\`.
    pub drive: String,
    /// The drive's own name ("Games"), if it has one.
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub free_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_bytes: Option<u64>,
    pub removable: bool,
    /// The folder can't be found: an unplugged disk.
    pub missing: bool,
    /// Instances in it (remembered ones while it is missing).
    pub instances: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryCheck {
    pub folder: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<Text>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub free_bytes: Option<u64>,
    /// Instances already in its `instances` folder (a disk used before): they show up once it is added.
    pub existing: usize,
}

/// Instance folders (with an instance.json) in `dir`.
fn count_instances(dir: &Path) -> usize {
    std::fs::read_dir(dir).map(|rd| rd.flatten().filter(|e| e.path().join("instance.json").is_file()).count()).unwrap_or(0)
}

fn info_of(path: &Path, id: &str, main: bool, default: &str, home: &Path) -> LibraryInfo {
    let missing = !path.is_dir();
    let space = if missing { None } else { storage::space(path) };
    let drive = storage::drive_root(path);
    LibraryInfo {
        id: id.into(),
        path: storage::display(path),
        main,
        is_default: id == default,
        label: drive.as_deref().filter(|_| !missing).map(storage::drive_label).unwrap_or_default(),
        removable: drive.as_deref().is_some_and(storage::is_removable),
        drive: drive.map(|d| storage::display(&d)).unwrap_or_else(|| storage::display(path.ancestors().last().unwrap_or(path))),
        free_bytes: space.map(|s| s.0),
        total_bytes: space.map(|s| s.1),
        missing,
        instances: if missing { cached(home, id).len() } else { count_instances(&path.join("instances")) },
    }
}

/// Every library, the main games folder first.
pub async fn list() -> Vec<LibraryInfo> {
    tokio::task::spawn_blocking(|| {
        let home = paths::root();
        let l = libs().read().unwrap();
        let default = l.default_id().to_string();
        let mut out = vec![info_of(&paths::games(), MAIN, true, &default, &home)];
        out.extend(l.extra.iter().map(|lib| info_of(&lib.path, &lib.id, false, &default, &home)));
        out
    })
    .await
    .unwrap_or_default()
}

/// How much each connected library's instances take, by library id (slow on big folders: asked for separately).
pub async fn usage() -> HashMap<String, u64> {
    tokio::task::spawn_blocking(|| {
        let mut out = HashMap::new();
        out.insert(MAIN.to_string(), fsutil::dir_size(&paths::instances()));
        for lib in libs().read().unwrap().extra.clone() {
            if lib.connected() {
                out.insert(lib.id.clone(), fsutil::dir_size(&lib.instances()));
            }
        }
        out
    })
    .await
    .unwrap_or_default()
}

/// Why `folder` can't be a new library, given the main games folder, the launcher folder and the other libraries.
pub fn library_problem(folder: &Path, games: &Path, home: &Path, others: &[PathBuf], base: Option<Text>) -> Option<Text> {
    let shown = |p: &Path| storage::display(p);
    if storage::same_path(folder, games) {
        return Some(tr!("gamelib.isMain", "That's your main library already."));
    }
    if storage::same_path(folder, home) {
        return Some(tr!("gamelib.isHome", "That's the launcher's own folder. Pick a folder on another drive."));
    }
    for other in others {
        if storage::same_path(folder, other) {
            return Some(tr!("gamelib.already", "{path} is a library already.", path = shown(other)));
        }
        if storage::inside(folder, other) || storage::inside(other, folder) {
            return Some(tr!("gamelib.nested", "That folder is inside another library, or holds one ({path}). Pick a folder of its own.", path = shown(other)));
        }
    }
    if storage::inside(folder, games) || storage::inside(games, folder) {
        return Some(tr!("gamelib.nestedMain", "That folder is inside your main library ({path}), or holds it. Pick a folder of its own.", path = shown(games)));
    }
    // The checks a games folder has to pass (drive, path length, "!", system folders, inside an instance…).
    base.filter(|t| t.key != "storage.same")
}

/// Everything the Add library dialog needs to know about a folder.
pub async fn check(raw: &str) -> Result<LibraryCheck> {
    let folder = storage::normalize(raw);
    tokio::task::spawn_blocking(move || {
        let rules = storage::Rules::system();
        let base = storage::check_folder(&folder, &rules, storage::drive_problem);
        let problem = library_problem(&folder, &paths::games(), &paths::root(), &library_folders(), base);
        LibraryCheck {
            folder: storage::display(&folder),
            free_bytes: storage::space(&folder).map(|s| s.0),
            existing: if problem.is_none() { count_instances(&folder.join("instances")) } else { 0 },
            problem,
        }
    })
    .await
    .map_err(Into::into)
}

/// A library id for `folder`: the one its marker names (a disk added before keeps its id), else a new one.
fn id_for(folder: &Path, taken: &[LibConf]) -> String {
    let marked = std::fs::read_to_string(folder.join(MARKER))
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .and_then(|v| v.get("id").and_then(Value::as_str).map(String::from))
        .filter(|id| id != MAIN && !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') && !taken.iter().any(|l| &l.id == id));
    marked.unwrap_or_else(|| format!("lib-{}", &uuid::Uuid::new_v4().simple().to_string()[..8]))
}

/// Adds `raw` as a library (making the folder). Instances already in it show up in the list.
pub async fn add(raw: &str) -> Result<Vec<LibraryInfo>> {
    let c = check(raw).await?;
    if let Some(p) = c.problem {
        return Err(p.into());
    }
    let folder = PathBuf::from(&c.folder);
    tokio::task::spawn_blocking(move || -> Result<()> {
        std::fs::create_dir_all(folder.join("instances"))?;
        let home = paths::root();
        let mut l = libs().write().unwrap();
        let id = id_for(&folder, &l.extra);
        std::fs::write(folder.join(MARKER), serde_json::to_vec_pretty(&serde_json::json!({ "id": id, "app": "ResinCraft Launcher" }))?)?;
        l.extra.push(LibConf { id, path: folder });
        save_conf(&home, &l)
    })
    .await??;
    events::list_changed("instances");
    Ok(list().await)
}

/// New instances go to library `id` from now on.
pub async fn set_default(id: &str) -> Result<Vec<LibraryInfo>> {
    {
        let mut l = libs().write().unwrap();
        if id != MAIN {
            let lib = l.lib(id).ok_or_else(|| err_tr!("gamelib.unknown", "That library isn't in Settings → Storage any more."))?;
            if !lib.connected() {
                return Err(not_connected_lib(&lib.path));
            }
        }
        l.default = (id != MAIN).then(|| id.to_string());
        save_conf(&paths::root(), &l)?;
    }
    Ok(list().await)
}

/// Takes library `id` off the list. One that still holds instances is refused (move them first), unless its disk is
/// gone and `forget` is set: its instances' files stay on that disk, the launcher just stops showing them. Files are
/// never deleted.
pub async fn remove(id: &str, forget: bool) -> Result<Vec<LibraryInfo>> {
    if id == MAIN {
        bail_tr!("gamelib.mainStays", "The main library can't be removed. Change where it is kept instead.");
    }
    {
        let home = paths::root();
        let mut l = libs().write().unwrap();
        let lib = l.lib(id).cloned().ok_or_else(|| err_tr!("gamelib.unknown", "That library isn't in Settings → Storage any more."))?;
        let count = if lib.connected() { count_instances(&lib.instances()) } else { cached(&home, id).len() };
        if count > 0 && !(forget && !lib.connected()) {
            if lib.connected() {
                bail_tr!("gamelib.notEmpty", "{path} still has {count} instances. Move them to another library first.", path = storage::display(&lib.path), count = count);
            }
            bail_tr!("gamelib.notEmptyMissing", "{path} had {count} instances, and its disk isn't connected. Plug it in to move them, or forget the library.", path = storage::display(&lib.path), count = count);
        }
        // Servers made there would drop off the list (they aren't remembered while a disk is unplugged).
        let servers = if lib.connected() { count_servers(&lib.servers()) } else { 0 };
        if servers > 0 {
            bail_tr!("gamelib.serversLeft", "{path} still has {count} servers. Delete them first.", path = storage::display(&lib.path), count = servers);
        }
        l.extra.retain(|x| x.id != id);
        l.found.retain(|_, lib| lib != id);
        if l.default.as_deref() == Some(id) {
            l.default = None;
        }
        save_conf(&home, &l)?;
        let _ = std::fs::remove_file(cache_file(&home, id));
    }
    events::list_changed("instances");
    Ok(list().await)
}

// ---------- Moving an instance ----------

/// The instance being moved right now (one at a time): it can't start meanwhile.
static MOVING: Mutex<Option<String>> = Mutex::new(None);

/// Refuses to start a game whose instance is being moved.
pub fn ensure_not_moving(id: &str) -> Result<()> {
    if MOVING.lock().unwrap().as_deref() == Some(id) {
        bail_tr!("gamelib.moving", "This instance is being moved to another library. Wait for that to finish.");
    }
    Ok(())
}

struct MovingGuard;
impl Drop for MovingGuard {
    fn drop(&mut self) {
        *MOVING.lock().unwrap() = None;
    }
}

/// Sets the stop flag when the task's work is dropped (Cancel in the task list).
struct StopOnDrop(Arc<AtomicBool>);
impl Drop for StopOnDrop {
    fn drop(&mut self) {
        self.0.store(true, Ordering::SeqCst);
    }
}

#[derive(Default)]
pub struct Progress {
    pub done: AtomicU64,
    pub total: AtomicU64,
}

/// How a move ended: the old copy was removed, or (a file in use) set aside where it was.
#[derive(Debug, PartialEq)]
pub enum Moved {
    Clean,
    LeftBehind(PathBuf),
}

/// Moves the instance folder `from` to `to` (which must not exist), all or nothing: a rename on the same drive, else a
/// copy into `staging` that is checked file by file before it is put in place. The old copy goes last; if it can't
/// (a file in use), its instance.json is renamed so the launcher doesn't list it twice.
pub fn move_dir(from: &Path, to: &Path, staging: &Path, same_drive: bool, stop: &AtomicBool, progress: &Progress) -> Result<Moved> {
    if to.exists() {
        bail_tr!("gamelib.inTheWay", "{path} is already there. Move or rename it first.", path = storage::display(to));
    }
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent)?;
    }
    if same_drive {
        match std::fs::rename(from, to) {
            Ok(()) => return Ok(Moved::Clean),
            // Same drive by its name, but not for the file system (a mounted folder): copy instead.
            Err(e) if matches!(e.raw_os_error(), Some(17) | Some(18)) => {}
            Err(e) => return Err(move_failed(e)),
        }
    }
    let _ = std::fs::remove_dir_all(staging);
    let clean = |e: anyhow::Error| {
        let _ = std::fs::remove_dir_all(staging);
        if let Some(parent) = staging.parent() {
            let _ = std::fs::remove_dir(parent);
        }
        e
    };
    // Natives are unpacked again at every start.
    let jobs = fsutil::list_copy(from, staging, &["natives"]).map_err(|e| clean(move_failed(e)))?;
    progress.total.store(jobs.iter().map(|j| j.2).sum::<u64>().max(1), Ordering::Relaxed);
    let failures = fsutil::copy_many(&jobs, stop, &progress.done);
    if stop.load(Ordering::SeqCst) {
        return Err(clean(events::cancelled_error()));
    }
    if let Some((i, e)) = failures.into_iter().next() {
        return Err(clean(if fsutil::is_disk_full(&e) {
            err_tr!("gamelib.diskFull", "That library's drive is full. The instance stays where it was.")
        } else {
            move_failed(io::Error::new(e.kind(), format!("{}: {e}", storage::display(&jobs[i].0))))
        }));
    }
    // Every file arrived whole?
    for (src, dst, size) in &jobs {
        if std::fs::metadata(dst).map(|m| m.len()).ok() != Some(*size) {
            return Err(clean(err_tr!(
                "gamelib.verifyFailed",
                "{path} didn't copy correctly. The instance stays where it was.",
                path = storage::display(src)
            )));
        }
    }
    std::fs::rename(staging, to).map_err(|e| clean(move_failed(e)))?;
    if let Some(parent) = staging.parent() {
        let _ = std::fs::remove_dir(parent);
    }
    if std::fs::remove_dir_all(from).is_ok() || !from.exists() {
        return Ok(Moved::Clean);
    }
    let _ = std::fs::rename(from.join("instance.json"), from.join(LEFT_BEHIND));
    Ok(Moved::LeftBehind(from.to_path_buf()))
}

fn move_failed(e: io::Error) -> anyhow::Error {
    err_tr!("gamelib.moveFailed", "Couldn't move the instance ({reason}). It stays where it was.", reason = e.to_string())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveResult {
    pub instance: Instance,
    /// The old copy couldn't all be removed (a file in use): it's safe to delete by hand.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub leftovers: Option<String>,
}

/// Moves instance `id` to library `to`, as a task in the task list (with progress, cancellable).
pub async fn move_instance(id: &str, to: &str) -> Result<MoveResult> {
    let inst = crate::core::instances::get(id).await?;
    if crate::game::running_ids().iter().any(|r| r == id) {
        bail_tr!("gamelib.running", "Close {name} first: it's still running.", name = inst.name.clone());
    }
    storage::ensure_not_moving()?;
    if events::running_tasks() > 0 {
        bail_tr!("storage.busy", "Wait for the downloads and installs in the task list to finish first.");
    }
    let (from, now) = locate(id);
    if now == to {
        bail_tr!("gamelib.alreadyThere", "{name} is in that library already.", name = inst.name.clone());
    }
    let target_root = if to == MAIN {
        paths::games()
    } else {
        let lib = libs().read().unwrap().lib(to).cloned().ok_or_else(|| err_tr!("gamelib.unknown", "That library isn't in Settings → Storage any more."))?;
        lib.path
    };
    if !target_root.is_dir() {
        return Err(not_connected_lib(&target_root));
    }
    let dest = target_root.join("instances").join(id);
    let staging = target_root.join(STAGING).join(id);
    let same_drive = storage::same_volume(&from, &target_root);
    let need = if same_drive { 0 } else { fsutil::dir_size(&from) };
    if let Some(free) = storage::space(&target_root).map(|s| s.0) {
        if need + (256 << 20) > free {
            bail_tr!("gamelib.noSpace", "Moving needs {need}, but that drive has only {free} free.", need = storage::gb(need), free = storage::gb(free));
        }
    }
    {
        let mut m = MOVING.lock().unwrap();
        if m.is_some() {
            bail_tr!("gamelib.oneAtATime", "Another instance is being moved. Wait for that to finish.");
        }
        *m = Some(id.to_string());
    }
    let guard = MovingGuard;
    let to_name = if to == MAIN { storage::display(&paths::games()) } else { storage::display(&target_root) };
    let title = tr!("gamelib.task", "Moving {name} to {path}", name = inst.name.clone(), path = to_name);
    let (id_s, to_s) = (id.to_string(), to.to_string());
    let moved = Task::run(title, Some(id.to_string()), move |task| async move {
        let _guard = guard;
        let stop = Arc::new(AtomicBool::new(false));
        let progress = Arc::new(Progress::default());
        let _stop = StopOnDrop(stop.clone());
        let (s, p) = (stop.clone(), progress.clone());
        let mut work = tokio::task::spawn_blocking(move || move_dir(&from, &dest, &staging, same_drive, &s, &p));
        loop {
            tokio::select! {
                r = &mut work => break r?,
                _ = tokio::time::sleep(Duration::from_millis(250)) => {
                    let (done, total) = (progress.done.load(Ordering::Relaxed), progress.total.load(Ordering::Relaxed));
                    if total > 0 {
                        let detail = tr!("storage.copying", "Copying {done} of {total}", done = storage::gb(done), total = storage::gb(total));
                        task.update(detail, Some(done as f64 / total as f64));
                    }
                }
            }
        }
    })
    .await?;
    libs().write().unwrap().put(&id_s, &to_s);
    // Remembered at once, so a restart before the next list still finds it.
    let _ = crate::core::instances::list().await;
    events::list_changed("instances");
    let leftovers = match moved {
        Moved::Clean => None,
        Moved::LeftBehind(p) => Some(storage::display(&p)),
    };
    Ok(MoveResult { instance: crate::core::instances::get(&id_s).await?, leftovers })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sandbox(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("resin-gamelib-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write(path: &Path, text: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn inst(dir: &Path, id: &str) {
        write(&dir.join(id).join("instance.json"), &format!(r#"{{"id":"{id}"}}"#));
        write(&dir.join(id).join("minecraft/saves/World/level.dat"), "level");
        write(&dir.join(id).join("minecraft/mods/sodium.jar"), &"jar".repeat(1000));
    }

    fn tree(dir: &Path) -> Vec<(String, String)> {
        fn walk(base: &Path, dir: &Path, out: &mut Vec<(String, String)>) {
            for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
                if e.path().is_dir() {
                    walk(base, &e.path(), out);
                } else {
                    let rel = e.path().strip_prefix(base).unwrap().to_string_lossy().replace('\\', "/");
                    out.push((rel, std::fs::read_to_string(e.path()).unwrap_or_default()));
                }
            }
        }
        let mut out = Vec::new();
        walk(dir, dir, &mut out);
        out.sort();
        out
    }

    fn libs_with(extra: Vec<LibConf>) -> Libs {
        Libs { extra, ..Libs::default() }
    }

    #[test]
    fn instances_are_found_in_the_library_that_has_them() {
        let dir = sandbox("locate");
        let main = dir.join("games/instances");
        let usb = LibConf { id: "lib-usb".into(), path: dir.join("usb/ResinCraft") };
        let ssd = LibConf { id: "lib-ssd".into(), path: dir.join("ssd/ResinCraft") };
        inst(&main, "cozy");
        inst(&usb.instances(), "big-pack");
        inst(&ssd.instances(), "fast");
        let mut l = libs_with(vec![usb.clone(), ssd.clone()]);

        assert_eq!(l.locate("cozy", &main), (main.join("cozy"), MAIN.to_string()));
        assert_eq!(l.locate("big-pack", &main), (usb.instances().join("big-pack"), "lib-usb".to_string()));
        assert_eq!(l.locate("fast", &main), (ssd.instances().join("fast"), "lib-ssd".to_string()));
        // Remembered once found.
        assert_eq!(l.remembered("fast").map(|x| x.id.as_str()), Some("lib-ssd"));
        // Not anywhere: the main folder (where a new one is made).
        assert_eq!(l.locate("new-one", &main), (main.join("new-one"), MAIN.to_string()));
        // The same id in main and a library: main wins.
        inst(&usb.instances(), "cozy");
        assert_eq!(l.locate("cozy", &main).1, MAIN);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_unplugged_disk_keeps_its_instances_where_they_were() {
        let dir = sandbox("unplugged");
        let main = dir.join("games/instances");
        let usb = LibConf { id: "lib-usb".into(), path: dir.join("usb/ResinCraft") };
        inst(&usb.instances(), "big-pack");
        let mut l = libs_with(vec![usb.clone()]);
        assert_eq!(l.locate("big-pack", &main).1, "lib-usb");

        // Unplugged: still the USB path (so nothing is made in the main folder by mistake), not main.
        std::fs::rename(dir.join("usb"), dir.join("usb-away")).unwrap();
        assert!(!usb.connected());
        assert_eq!(l.locate("big-pack", &main), (usb.instances().join("big-pack"), "lib-usb".to_string()));
        assert!(!main.join("big-pack").exists());

        // Plugged back in: there again.
        std::fs::rename(dir.join("usb-away"), dir.join("usb")).unwrap();
        assert_eq!(l.locate("big-pack", &main), (usb.instances().join("big-pack"), "lib-usb".to_string()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_list_and_what_each_library_had_survive_a_restart() {
        let home = sandbox("conf");
        let usb = LibConf { id: "lib-usb".into(), path: home.join("usb/ResinCraft") };
        let mut l = libs_with(vec![usb.clone()]);
        l.default = Some("lib-usb".into());
        save_conf(&home, &l).unwrap();
        let mut inst: Instance = serde_json::from_value(serde_json::json!({
            "id": "big-pack", "name": "Big Pack", "mcVersion": "1.20.1", "loader": "fabric", "color": "#fff", "createdAt": 1, "playtime": 0
        }))
        .unwrap();
        inst.library = Some("lib-usb".into());
        remember_in(&home, "lib-usb", &[inst]);

        let back = load(&home);
        assert_eq!(back.extra, vec![usb]);
        assert_eq!(back.default_id(), "lib-usb");
        assert_eq!(back.remembered("big-pack").map(|x| x.id.as_str()), Some("lib-usb"));
        let cached = cached(&home, "lib-usb");
        assert_eq!(cached[0]["name"], "Big Pack");
        assert!(cached[0].get("library").is_none() && cached[0].get("diskMissing").is_none(), "only the instance's own fields are kept");

        // A default that was removed falls back to main.
        let gone = Libs { default: Some("lib-gone".into()), ..Libs::default() };
        assert_eq!(gone.default_id(), MAIN);
        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn library_folders_that_overlap_are_refused() {
        let dir = sandbox("problems");
        let (games, home) = (dir.join("games"), dir.join("home"));
        let others = vec![dir.join("usb/ResinCraft")];
        let key = |p: &Path| library_problem(p, &games, &home, &others, None).map(|t| t.key).unwrap_or_default();
        assert_eq!(key(&games), "gamelib.isMain");
        assert_eq!(key(&home), "gamelib.isHome");
        assert_eq!(key(&dir.join("usb/ResinCraft")), "gamelib.already");
        assert_eq!(key(&dir.join("usb/ResinCraft/inner")), "gamelib.nested");
        assert_eq!(key(&dir.join("usb")), "gamelib.nested");
        assert_eq!(key(&games.join("more")), "gamelib.nestedMain");
        assert_eq!(key(&dir.join("ssd/ResinCraft")), "");
        // The games folder checks still count, except "already kept there".
        let base = Some(tr!("test.drive", "A drive problem"));
        assert_eq!(library_problem(&dir.join("x"), &games, &home, &others, base).map(|t| t.key), Some("test.drive".into()));
        let same = tr!("storage.same", "Your instances are already kept there.");
        assert_eq!(library_problem(&dir.join("x"), &games, &home, &others, Some(same)).map(|t| t.key), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_disk_used_before_keeps_its_library_id() {
        let dir = sandbox("marker");
        write(&dir.join(MARKER), r#"{"id":"lib-old"}"#);
        assert_eq!(id_for(&dir, &[]), "lib-old");
        // Taken already, or a strange id: a new one.
        assert_ne!(id_for(&dir, &[LibConf { id: "lib-old".into(), path: dir.join("x") }]), "lib-old");
        write(&dir.join(MARKER), r#"{"id":"..\\evil"}"#);
        assert!(id_for(&dir, &[]).starts_with("lib-"));
        assert_ne!(id_for(&dir, &[]), "..\\evil");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn moving_on_the_same_drive_renames() {
        let dir = sandbox("move-rename");
        let (from_root, to_root) = (dir.join("a/instances"), dir.join("b/instances"));
        inst(&from_root, "cozy");
        let before = tree(&from_root.join("cozy"));
        let r = move_dir(&from_root.join("cozy"), &to_root.join("cozy"), &dir.join("b/.resin-moving/cozy"), true, &AtomicBool::new(false), &Progress::default()).unwrap();
        assert_eq!(r, Moved::Clean);
        assert_eq!(tree(&to_root.join("cozy")), before);
        assert!(!from_root.join("cozy").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn moving_to_another_drive_copies_checks_and_removes_the_old_copy() {
        let dir = sandbox("move-copy");
        let (from_root, to_root) = (dir.join("a/instances"), dir.join("b/instances"));
        inst(&from_root, "cozy");
        write(&from_root.join("cozy/natives/lwjgl.dll"), "natives");
        let before: Vec<_> = tree(&from_root.join("cozy")).into_iter().filter(|(p, _)| !p.starts_with("natives/")).collect();
        let progress = Progress::default();
        let staging = dir.join("b/.resin-moving/cozy");
        let r = move_dir(&from_root.join("cozy"), &to_root.join("cozy"), &staging, false, &AtomicBool::new(false), &progress).unwrap();
        assert_eq!(r, Moved::Clean);
        assert_eq!(tree(&to_root.join("cozy")), before, "natives are left out: they're unpacked at every start");
        assert!(!from_root.join("cozy").exists());
        assert!(!dir.join("b/.resin-moving").exists());
        assert_eq!(progress.done.load(Ordering::Relaxed), progress.total.load(Ordering::Relaxed));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_cancelled_or_refused_move_changes_nothing() {
        let dir = sandbox("move-cancel");
        let (from_root, to_root) = (dir.join("a/instances"), dir.join("b/instances"));
        inst(&from_root, "cozy");
        let before = tree(&dir);
        let staging = dir.join("b/.resin-moving/cozy");
        let err = move_dir(&from_root.join("cozy"), &to_root.join("cozy"), &staging, false, &AtomicBool::new(true), &Progress::default()).unwrap_err();
        assert!(events::is_cancelled(&err));
        assert!(!staging.exists());
        assert_eq!(tree(&from_root), tree(&dir.join("a/instances")));
        assert_eq!(tree(&dir).len(), before.len());

        // Something already where it would go.
        write(&to_root.join("cozy/instance.json"), "{}");
        let err = move_dir(&from_root.join("cozy"), &to_root.join("cozy"), &staging, false, &AtomicBool::new(false), &Progress::default()).unwrap_err();
        assert_eq!(crate::core::text::text_of(&err).map(|t| t.key.as_str()), Some("gamelib.inTheWay"));
        assert!(from_root.join("cozy/minecraft/saves/World/level.dat").is_file());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn a_failed_copy_keeps_the_instance_where_it_was() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = sandbox("move-fail");
        let (from_root, to_root) = (dir.join("a/instances"), dir.join("b/instances"));
        inst(&from_root, "cozy");
        let before = tree(&from_root);
        let lock = std::fs::OpenOptions::new().read(true).share_mode(0).open(from_root.join("cozy/minecraft/mods/sodium.jar")).unwrap();
        let staging = dir.join("b/.resin-moving/cozy");
        let err = move_dir(&from_root.join("cozy"), &to_root.join("cozy"), &staging, false, &AtomicBool::new(false), &Progress::default()).unwrap_err();
        drop(lock);
        assert_eq!(crate::core::text::text_of(&err).map(|t| t.key.as_str()), Some("gamelib.moveFailed"));
        assert!(err.to_string().contains("sodium.jar"), "{err}");
        assert_eq!(tree(&from_root), before);
        assert!(!to_root.join("cozy").exists() && !staging.exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn an_old_copy_in_use_is_set_aside_not_listed_twice() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = sandbox("move-leftover");
        let (from_root, to_root) = (dir.join("a/instances"), dir.join("b/instances"));
        inst(&from_root, "cozy");
        write(&from_root.join("cozy/minecraft/logs/latest.log"), "log");
        // Readable (so it copies) but not deletable while open.
        let lock = std::fs::OpenOptions::new().read(true).share_mode(1).open(from_root.join("cozy/minecraft/logs/latest.log")).unwrap();
        let r = move_dir(&from_root.join("cozy"), &to_root.join("cozy"), &dir.join("b/.resin-moving/cozy"), false, &AtomicBool::new(false), &Progress::default()).unwrap();
        drop(lock);
        assert_eq!(r, Moved::LeftBehind(from_root.join("cozy")));
        assert!(to_root.join("cozy/instance.json").is_file());
        assert!(!from_root.join("cozy/instance.json").exists(), "the old copy isn't an instance any more");
        assert_eq!(count_instances(&from_root), 0);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
