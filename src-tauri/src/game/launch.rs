//! Preparing (downloads, natives, Java), building the command line, running the game and streaming its log.

use std::collections::{BTreeMap, HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use anyhow::Result;
use serde_json::json;
use tokio::io::AsyncReadExt;
use tokio::sync::mpsc;

use crate::core::events::{emit, Task};
use crate::core::fsutil::now_ms;
use crate::core::instances;
use crate::core::net::{download_all, DownloadItem};
use crate::core::paths;
use crate::core::settings::Settings;
use crate::core::types::{GameEvent, Instance, LoaderType, LogEvent, LogLine, RunView};
use crate::player::accounts::LaunchAuth;
use crate::{bail_tr, err_tr, tr};

use super::commands;
use super::java::{cpu_for, hidden_command, host_cpu, install_java_for, resolve_java};
use super::loaders::{JavaPicker, ResolveContext};
use super::mojang::{asset_items, game_arch, os_name, plain,client_jar, logging_config, materialize_legacy_assets, resolve_libraries, rules_allow, ArgValue, Argument, VersionJson};

const LAUNCHER_NAME: &str = "ResinCraft";
const LAUNCHER_VERSION: &str = env!("CARGO_PKG_VERSION");

/// One start of an instance. An instance can run more than once at a time, each with a different account (two
/// players on one PC); runs are numbered from 1 and run 1's id is the instance id, so a single run looks as before.
struct Run {
    slot: u32,
    account_id: String,
    username: String,
    /// Asks the watcher to stop the game; `None` while still preparing.
    kill: Option<mpsc::UnboundedSender<()>>,
    /// The game's process (or its wrapper's) once started, and its memory limit, for the RAM display.
    pid: Option<u32>,
    max_mb: u32,
}

/// A running game's process, for the RAM display (see core/memory.rs) and Clips (clips/).
#[derive(Clone, Debug)]
pub struct GameProcess {
    pub instance_id: String,
    pub run_id: String,
    pub username: String,
    pub pid: u32,
    pub max_mb: u32,
}

pub fn game_processes() -> Vec<GameProcess> {
    running(|m| {
        m.iter()
            .flat_map(|(id, runs)| {
                runs.iter().filter_map(|r| {
                    Some(GameProcess { instance_id: id.clone(), run_id: run_id(id, r.slot), username: r.username.clone(), pid: r.pid?, max_mb: r.max_mb })
                })
            })
            .collect()
    })
}

/// Instance id → its runs (preparing or running).
static RUNNING: Mutex<Option<HashMap<String, Vec<Run>>>> = Mutex::new(None);

fn running<R>(f: impl FnOnce(&mut HashMap<String, Vec<Run>>) -> R) -> R {
    f(RUNNING.lock().unwrap().get_or_insert_with(HashMap::new))
}

fn run_id(instance: &str, slot: u32) -> String {
    if slot == 1 {
        instance.to_string()
    } else {
        format!("{instance}~{slot}")
    }
}

/// Instances with a game process running (not just preparing).
pub fn running_instances() -> Vec<String> {
    running(|m| m.iter().filter(|(_, runs)| runs.iter().any(|r| r.kill.is_some())).map(|(id, _)| id.clone()).collect())
}

/// Every run, preparing or running (the UI reads this after a reload).
pub fn runs() -> Vec<RunView> {
    running(|m| {
        let mut out: Vec<RunView> = m
            .iter()
            .flat_map(|(id, runs)| {
                runs.iter().map(|r| RunView {
                    instance_id: id.clone(),
                    run_id: run_id(id, r.slot),
                    account_id: r.account_id.clone(),
                    username: r.username.clone(),
                    state: if r.kill.is_some() { "running" } else { "preparing" },
                })
            })
            .collect();
        out.sort_by(|a, b| a.run_id.cmp(&b.run_id));
        out
    })
}

/// Stops every run of an instance, or only `run` (a run id) when given.
pub fn kill_instance(id: &str, run: Option<&str>) {
    running(|m| {
        for r in m.get(id).into_iter().flatten() {
            if run.is_none_or(|want| want == run_id(id, r.slot)) {
                if let Some(tx) = &r.kill {
                    let _ = tx.send(());
                }
            }
        }
    });
}

/// Asks a run's game to close the way the player would, so it saves its world first: its window gets a close message
/// on Windows (where stopping the process would lose what isn't saved), SIGTERM elsewhere (Minecraft saves on it).
/// False when there was nothing to ask.
pub fn ask_to_close(id: &str, run: &str) -> bool {
    #[cfg(windows)]
    {
        let pid = running(|m| m.get(id).and_then(|runs| runs.iter().find(|r| run_id(id, r.slot) == run)).and_then(|r| r.pid));
        pid.is_some_and(super::window::close)
    }
    #[cfg(not(windows))]
    {
        let known = running(|m| m.get(id).is_some_and(|runs| runs.iter().any(|r| run_id(id, r.slot) == run && r.kill.is_some())));
        if known {
            kill_instance(id, Some(run));
        }
        known
    }
}

/// Takes the lowest free run slot for `auth`'s account, or fails if that account is already playing the instance.
fn reserve(id: &str, auth: &LaunchAuth) -> Result<u32> {
    running(|m| {
        let runs = m.entry(id.to_string()).or_default();
        if let Some(r) = runs.iter().find(|r| r.account_id == auth.account_id) {
            bail_tr!("launch.alreadyRunningAs", "{name} is already playing this instance. Pick another account to play it a second time.", name = r.username);
        }
        let slot = (1..).find(|n| !runs.iter().any(|r| r.slot == *n)).unwrap_or(1);
        runs.push(Run { slot, account_id: auth.account_id.clone(), username: auth.username.clone(), kill: None, pid: None, max_mb: 0 });
        Ok(slot)
    })
}

fn release(id: &str, slot: u32) {
    running(|m| {
        if let Some(runs) = m.get_mut(id) {
            runs.retain(|r| r.slot != slot);
            if runs.is_empty() {
                m.remove(id);
            }
        }
    });
}

/// Instance → Reinstall: downloads the instance's Minecraft, mod loader, libraries and assets again. Every file is
/// checked against its hash again (a broken one is downloaded again) and the loader is installed again; worlds, mods,
/// settings and screenshots stay. Libraries and assets are shared, so other instances get the fresh copies too.
pub async fn reinstall(id: &str) -> Result<()> {
    if running_instances().iter().any(|r| r == id) {
        bail_tr!("reinstall.closeGame", "Close the game first, then reinstall.");
    }
    let inst = instances::get(id).await?;
    let settings = crate::core::settings::get().await;
    crate::core::net::forget_all_verified().await;
    if inst.loader == LoaderType::Horizon {
        super::horizon::check_owner(&crate::player::accounts::launch_auth_for(None).await?)?;
        super::horizon::forget_builds().await;
        let title = tr!("reinstall.instance", "Reinstalling {name}", name = inst.name);
        return Task::run(title, Some(id.to_string()), |t| async move { super::horizon::ensure_build(Some(inst.id.clone()), &t).await.map(|_| ()) }).await;
    }
    // The loader's own install record (Forge/NeoForge `installed.json`, Fabric/Quilt `profile.json`) and the game's
    // version files: both are fetched again. A file another running game has open is left as it is.
    let versions = paths::versions();
    let mut gone = vec![versions.join(&inst.mc_version)];
    if let (Some(ver), true) = (inst.loader_version.as_deref(), inst.loader != LoaderType::Vanilla) {
        let prefix = format!("{}-{}-", inst.loader.as_str(), inst.mc_version);
        if let Ok(rd) = std::fs::read_dir(&versions) {
            for e in rd.flatten() {
                let name = e.file_name().to_string_lossy().into_owned();
                if name.starts_with(&prefix) && name.ends_with(ver) {
                    gone.push(e.path());
                }
            }
        }
    }
    for dir in gone {
        let _ = tokio::fs::remove_dir_all(&dir).await;
    }
    // The natives too: unpacked again from the fresh jars, whatever the folder holds.
    let _ = tokio::fs::remove_dir_all(natives_for(&inst.id, 1)).await;
    let title = tr!("reinstall.instance", "Reinstalling {name}", name = inst.name);
    Task::run(title, Some(id.to_string()), |t| async move { prepare(&inst, &settings, natives_for(&inst.id, 1), &t).await.map(|_| ()) }).await
}

/// Where a run unpacks native libraries. Run 1 uses the instance's own folder; later runs get their own, because
/// re-unpacking would delete DLLs the first game has loaded (Windows refuses, and the second launch fails).
fn natives_for(id: &str, slot: u32) -> PathBuf {
    if slot == 1 {
        paths::natives_dir(id)
    } else {
        paths::cache().join("natives").join(format!("{id}-{slot}"))
    }
}

struct RunInfo {
    instance_id: String,
    run_id: String,
    account_id: String,
    username: String,
}

fn game_event(run: &RunInfo, state: &'static str, code: Option<i32>, message: Option<String>) {
    emit(
        "game",
        GameEvent {
            instance_id: run.instance_id.clone(),
            run_id: run.run_id.clone(),
            account_id: run.account_id.clone(),
            username: run.username.clone(),
            state,
            code,
            message,
        },
    );
}

fn delimiter() -> &'static str {
    if cfg!(windows) {
        ";"
    } else {
        ":"
    }
}

// ---------- Preparation ----------

struct Prepared {
    version: VersionJson,
    java: String,
    classpath: Vec<PathBuf>,
    assets_dir: PathBuf,
    game_assets: PathBuf,
    asset_index: String,
    log_argument: Option<String>,
    natives: PathBuf,
}

fn non_empty(s: Option<&str>) -> Option<String> {
    s.filter(|s| !s.is_empty()).map(str::to_string)
}

/// A Java for `required` that runs as `cpu` (Adoptium's "x64" / "aarch64"; it only differs from this computer's
/// on an Apple Silicon Mac playing a version without arm64 natives).
async fn choose_java(inst: &Instance, settings: &Settings, required: u32, cpu: &str, task: &Arc<Task>) -> Result<String> {
    if let Some(custom) = non_empty(inst.java_path.as_deref()).or_else(|| non_empty(Some(&settings.java_path))) {
        return Ok(custom);
    }
    // Live mixin mods (beta) need a JetBrains Runtime; without one, the game starts on its usual Java and mixin mods
    // wait for the restart as before.
    if super::livemods::mixins_wanted(inst, settings) {
        match super::java::jetbrains_runtime(required, cpu, settings.auto_java, task).await {
            Ok(Some(jbr)) => return Ok(jbr.path),
            Ok(None) => {}
            Err(e) => eprintln!("[live mods] no JetBrains Runtime {required}: {e:#}"),
        }
    }
    let download = settings.auto_java.then_some(|| install_java_for(required, cpu, task));
    if let Some(found) = resolve_java(required, cpu, download).await? {
        return Ok(found.path);
    }
    bail_tr!(
        "launch.needJava",
        "Minecraft {version} needs Java {major}. Install it, or turn on automatic Java downloads in Settings.",
        version = inst.mc_version,
        major = required
    )
}

/// Like `net::download_all`, but files that can't be downloaded (no URL) must already exist.
async fn download_checked(items: Vec<DownloadItem>, concurrency: usize, progress: impl Fn(usize, usize) + Send + Sync) -> Result<()> {
    let (local, remote): (Vec<_>, Vec<_>) = items.into_iter().partition(|i| i.url.is_empty());
    for item in local {
        if tokio::fs::metadata(&item.dest).await.is_err() {
            let file = item.dest.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            bail_tr!("launch.fileMissing", "{file} is missing and can't be downloaded. Try reinstalling the mod loader.", file = file);
        }
    }
    download_all(remote, concurrency, progress).await
}

/// One preparation of an instance at a time, by instance id: Play waits for a `get_ready` that is still downloading
/// (and the other way round) and then finds the files in place, instead of both fetching them.
static PREPARING: Mutex<Option<HashMap<String, Arc<tokio::sync::Mutex<()>>>>> = Mutex::new(None);

/// ResinCraft's own step before Play: gets everything a start of instance `id` needs (the game's version files, its
/// mod loader, libraries, assets, natives and a Java) in the background, so the first Play doesn't begin with a long
/// download. Called when an instance is made, its version changes or a modpack is installed; shown in the task
/// dock like Play's own preparation, and can be cancelled there. It is that same preparation, which still runs at
/// every Play and then finds everything in place. Quiet when it can't finish (offline, no Java to be had): Play
/// says what's wrong when it's pressed.
pub fn get_ready(id: &str) {
    if STARTED_EARLY.lock().unwrap().get_or_insert_with(HashMap::new).remove(id).is_some() {
        return;
    }
    start_getting_ready(id);
}

/// Instances whose `get_ready` began while their modpack was still being installed (`get_ready_early`), so the
/// one at the end of the install isn't run a second time, and a failed or cancelled install can stop it.
static STARTED_EARLY: Mutex<Option<HashMap<String, tokio::task::AbortHandle>>> = Mutex::new(None);

/// `get_ready` at once, for a modpack instance whose Minecraft version and mod loader are already settled while its
/// mods are still downloading: the game's own files come at the same time instead of after the last mod (the
/// install's own call to `get_ready` then does nothing). A failed or cancelled install stops it
/// (`stop_getting_ready`).
pub fn get_ready_early(id: &str) {
    let handle = start_getting_ready(id);
    STARTED_EARLY.lock().unwrap().get_or_insert_with(HashMap::new).insert(id.to_string(), handle);
}

/// Stops a `get_ready_early` whose instance is being thrown away (its task shows as cancelled).
pub fn stop_getting_ready(id: &str) {
    if let Some(handle) = STARTED_EARLY.lock().unwrap().get_or_insert_with(HashMap::new).remove(id) {
        handle.abort();
    }
}

fn start_getting_ready(id: &str) -> tokio::task::AbortHandle {
    let id = id.to_string();
    tokio::spawn(async move {
        let Ok(inst) = instances::get(&id).await else { return };
        // Horizon prepares its own way, with the player's account; a game being started is preparing already.
        if inst.loader == LoaderType::Horizon || running(|m| m.contains_key(&id)) {
            return;
        }
        let settings = crate::core::settings::get().await;
        let title = tr!("launch.preparing", "Preparing {name}", name = inst.name);
        let _ = Task::run(title, Some(id.clone()), |t| async move {
            let _ = prepare(&inst, &settings, natives_for(&inst.id, 1), &t).await;
            Ok(())
        })
        .await;
        // Deleted meanwhile: the natives just unpacked would be all that's left of its folder.
        if instances::get(&id).await.is_err() {
            let _ = tokio::fs::remove_dir_all(natives_for(&id, 1)).await;
            let _ = tokio::fs::remove_dir(paths::instance_dir(&id)).await;
        }
    })
    .abort_handle()
}

async fn prepare(inst: &Instance, settings: &Settings, natives: PathBuf, task: &Arc<Task>) -> Result<Prepared> {
    task.update(tr!("launch.readingVersion", "Reading version info…"), None);
    let turn = PREPARING.lock().unwrap().get_or_insert_with(HashMap::new).entry(inst.id.clone()).or_default().clone();
    let _turn = turn.lock().await;
    let picker: JavaPicker = {
        let (inst, settings, task) = (inst.clone(), settings.clone(), task.clone());
        Box::new(move |major| {
            let (inst, settings, task) = (inst.clone(), settings.clone(), task.clone());
            Box::pin(async move { choose_java(&inst, &settings, major, host_cpu(), &task).await })
        })
    };
    let ctx = ResolveContext { task: Some(task.clone()), concurrency: Some(settings.concurrency), java: Some(picker) };
    // The game's assets come with Minecraft's own version, not the mod loader's: they start downloading now, while
    // the loader installs (Forge and NeoForge patch the game for a while) and the libraries download, instead of
    // after both. The assets step below finds them in place, or waits for the ones still on their way.
    let early_assets = early_assets(&inst.mc_version, asset_downloads(settings.concurrency));
    let mut version = super::versionpatch::resolve_instance(inst, &ctx).await?;

    let libraries = resolve_libraries(&version);
    let arch = game_arch(&version);
    if arch == "arm64" && os_name() == "linux" && !libraries.iter().any(|l| l.extract) {
        bail_tr!(
            "launch.noArmLinux",
            "Minecraft {version} can't run on ARM Linux: its graphics library (LWJGL) has no ARM build. Minecraft 1.19 and newer work.",
            version = inst.mc_version
        );
    }
    if cpu_for(arch) != host_cpu() {
        need_rosetta(&inst.mc_version).await?;
    }
    let client = client_jar(&version)?;
    let logging = logging_config(&version);
    let assets = asset_items(&version).await?;

    let mut items = vec![client.clone()];
    items.extend(libraries.iter().map(|l| l.item.clone()));
    if let Some(l) = &logging {
        items.push(l.item.clone());
    }
    download_checked(items, settings.concurrency, task.counter(tr!("launch.downloadingLibraries", "Downloading libraries"))).await?;
    download_all(assets.items, asset_downloads(settings.concurrency), task.counter(tr!("launch.downloadingAssets", "Downloading assets"))).await?;
    drop(early_assets);
    let game_assets = materialize_legacy_assets(&assets.index, &assets.id, &paths::game_dir(&inst.id)).await?;

    task.update(tr!("launch.unpackingNatives", "Unpacking natives…"), None);
    let extract: Vec<(PathBuf, Vec<String>)> = libraries.iter().filter(|l| l.extract).map(|l| (l.item.dest.clone(), l.exclude.clone())).collect();
    // What the classpath needs for the fixed lwjgl.dll (game/lwjglfix.rs).
    let lwjgl = {
        let natives = natives.clone();
        let jars: Vec<PathBuf> = libraries.iter().filter(|l| l.classpath).map(|l| l.item.dest.clone()).collect();
        let cache = paths::cache().join("lwjglfix");
        tokio::task::spawn_blocking(move || unpack_natives(&natives, &extract).map(|()| super::lwjglfix::classpath(&natives, &jars, &cache))).await??
    };

    task.update(tr!("launch.checkingJava", "Checking Java…"), None);
    let java = choose_java(inst, settings, version.java_major(), cpu_for(arch), task).await?;

    // OptiFine on vanilla launches through launchwrapper; its jars go first on the classpath.
    let mut classpath: Vec<PathBuf> = Vec::new();
    if inst.loader == LoaderType::Vanilla && inst.optifine.is_some() {
        task.update(tr!("launch.settingUpOptifine", "Setting up OptiFine…"), None);
        classpath = super::optifine::apply_vanilla(inst, &mut version, &client.dest, &java, settings.concurrency).await?;
    }
    classpath.extend(libraries.iter().filter(|l| l.classpath && Some(&l.item.dest) != lwjgl.without.as_ref()).map(|l| match &lwjgl.instead {
        Some((jar, copy)) if *jar == l.item.dest => copy.clone(),
        _ => l.item.dest.clone(),
    }));
    classpath.push(super::jarmods::client_jar_for(inst, &version, &client.dest, task).await?);
    Ok(Prepared {
        java,
        classpath,
        assets_dir: paths::assets(),
        game_assets,
        asset_index: assets.id,
        log_argument: logging.map(|l| l.argument.replacen("${path}", &plain(&l.item.dest), 1)),
        version,
        natives,
    })
}

/// How many of a game's assets download at once, for a Parallel downloads setting of `parallel`: four times as many
/// (at most 64, at least twice as many as before). Assets are thousands of small files, and each one waits mostly on
/// its own request: 3,913 assets (829 MB) took 12.3-13.7 s 32 at a time and 9.6-9.8 s 64 at a time, for about 6 MB
/// more memory; 96 at a time was no faster.
pub fn asset_downloads(parallel: usize) -> usize {
    (parallel * 4).min(64).max(parallel * 2)
}

/// Minecraft `mc`'s assets downloading on the side (see `prepare`). Best effort and silent: the assets step after
/// it reports progress and gets whatever this didn't. Nothing when this version's asset index is saved already (its
/// assets came before: every Play after the first), so Play doesn't check thousands of files twice. Stops when
/// dropped.
fn early_assets(mc: &str, concurrency: usize) -> crate::core::net::BackgroundDownload {
    let mc = mc.to_string();
    let listing = async move {
        if assets_listed_before(&mc).await {
            return Ok(Vec::new());
        }
        let vanilla = super::mojang::get_vanilla_version(&mc).await?;
        asset_items(&vanilla).await.map(|a| a.items)
    };
    // Listing needs the version JSON and asset index (a request each the first time), so it goes on the side too.
    crate::core::net::download_in_background_after(listing, concurrency)
}

/// Whether Minecraft `mc`'s saved version JSON names an asset index that is saved too.
async fn assets_listed_before(mc: &str) -> bool {
    let Ok(text) = tokio::fs::read_to_string(paths::versions().join(mc).join(format!("{mc}.json"))).await else { return false };
    let Some(id) = serde_json::from_str::<VersionJson>(&text).ok().and_then(|v| v.asset_index).map(|a| a.id) else { return false };
    crate::core::fsutil::safe_join(&paths::assets().join("indexes"), &format!("{id}.json")).is_ok_and(|f| f.is_file())
}

/// What a natives folder holds and which jars it was unpacked from, kept in the folder itself, so the next start can
/// tell that nothing changed.
#[derive(serde::Serialize, serde::Deserialize, PartialEq)]
struct Unpacked {
    /// The native jars: path, size, modified time (ns since 1970) and what is left out of each.
    jars: Vec<(String, u64, u128, Vec<String>)>,
    /// The files unpacked from them: name, size and modified time.
    files: Vec<(String, u64, u128)>,
}

const UNPACKED: &str = ".unpacked.json";

fn stamp_of(meta: &std::fs::Metadata) -> Option<u128> {
    meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok().map(|d| d.as_nanos())
}

/// True when `natives` holds exactly the files the last start unpacked from these same `jars`, untouched since.
fn still_unpacked(natives: &std::path::Path, jars: &[(String, u64, u128, Vec<String>)]) -> bool {
    let Some(was) = std::fs::read_to_string(natives.join(UNPACKED)).ok().and_then(|t| serde_json::from_str::<Unpacked>(&t).ok()) else { return false };
    if was.jars != jars {
        return false;
    }
    let Ok(dir) = std::fs::read_dir(natives) else { return false };
    let mut there = 0;
    for e in dir.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if name == UNPACKED {
            continue;
        }
        // Anything else in the folder, or a file that isn't as it was written: unpack again.
        let Ok(meta) = std::fs::metadata(e.path()) else { return false };
        match was.files.iter().find(|f| f.0 == name) {
            Some(f) if meta.is_file() && meta.len() == f.1 && stamp_of(&meta) == Some(f.2) => there += 1,
            _ => return false,
        }
    }
    there == was.files.len()
}

/// Unpacks the native libraries (DLLs…) of `extract` (jar, entries to leave out) into `natives` (blocking). A folder
/// that already holds exactly what the last start unpacked from the same jars is left as it is: writing the same
/// DLLs again on every start took about half of the time between Play and Java starting (0.13 s → 0.07 s), and
/// virus scanners look at each freshly written DLL. Anything else (another jar, a changed jar, a missing, changed or
/// extra file) and the folder is emptied and filled again.
fn unpack_natives(natives: &std::path::Path, extract: &[(PathBuf, Vec<String>)]) -> Result<()> {
    let jars: Option<Vec<(String, u64, u128, Vec<String>)>> = extract
        .iter()
        .map(|(jar, exclude)| {
            let meta = std::fs::metadata(jar).ok()?;
            Some((jar.to_string_lossy().into_owned(), meta.len(), stamp_of(&meta)?, exclude.clone()))
        })
        .collect();
    // A folder unpacked before the lwjgl.dll fix (game/lwjglfix.rs) is unpacked again, so it gets it.
    if jars.as_ref().is_some_and(|j| still_unpacked(natives, j)) && !super::lwjglfix::needs_fix(natives) {
        return Ok(());
    }
    let _ = std::fs::remove_dir_all(natives);
    std::fs::create_dir_all(natives)?;
    let re = regex::Regex::new(r"(?i)\.(dll|so|dylib|jnilib)$").unwrap();
    let mut names: Vec<String> = Vec::new();
    for (jar, exclude) in extract {
        let mut zip = zip::ZipArchive::new(std::fs::File::open(jar)?).map_err(|e| err_tr!("shell.openFailed", "Couldn't open {path}: {error}", path = jar.display().to_string(), error = e.to_string()))?;
        for i in 0..zip.len() {
            let mut entry = zip.by_index(i)?;
            let name = entry.name().to_string();
            if entry.is_dir() || name.starts_with("META-INF/") || exclude.iter().any(|x| name.starts_with(x.as_str())) {
                continue;
            }
            if !re.is_match(&name) {
                continue;
            }
            let base = name.rsplit(['/', '\\']).next().unwrap_or(&name).to_string();
            std::io::copy(&mut entry, &mut std::fs::File::create(natives.join(&base))?)?;
            if !names.contains(&base) {
                names.push(base);
            }
        }
    }
    // LWJGL 3.2.2's and 3.3.x's lwjgl.dll can crash the game while it starts (game/lwjglfix.rs). Before the note, so
    // the note records the fixed file. Best effort: unfixed, the game still starts as it always did.
    let _ = super::lwjglfix::fix(natives);
    // Best effort: without the note, the next start unpacks again.
    let files: Option<Vec<(String, u64, u128)>> = names
        .into_iter()
        .map(|n| {
            let meta = std::fs::metadata(natives.join(&n)).ok()?;
            Some((n, meta.len(), stamp_of(&meta)?))
        })
        .collect();
    if let (Some(jars), Some(files)) = (jars, files) {
        if let Ok(text) = serde_json::to_vec(&Unpacked { jars, files }) {
            let _ = std::fs::write(natives.join(UNPACKED), text);
        }
    }
    Ok(())
}

/// Apple Silicon: versions before 1.19 run as x64 through Rosetta 2, which macOS doesn't install by itself.
async fn need_rosetta(mc_version: &str) -> Result<()> {
    let ok = hidden_command("/usr/bin/arch").args(["-x86_64", "/usr/bin/true"]).status().await.map(|s| s.success()).unwrap_or(false);
    if !ok {
        bail_tr!(
            "launch.needRosetta",
            "Minecraft {version} runs through Rosetta 2 on Apple Silicon. Install it by running \"softwareupdate --install-rosetta\" in Terminal, then play again.",
            version = mc_version
        );
    }
    Ok(())
}

// ---------- Arguments ----------

fn expand(args: &[Argument], features: &BTreeMap<String, bool>) -> Vec<String> {
    let mut out = Vec::new();
    for a in args {
        match a {
            Argument::Plain(s) => out.push(s.clone()),
            Argument::Ruled { rules, value } => {
                if rules_allow(rules.as_deref(), features) {
                    match value {
                        ArgValue::One(s) => out.push(s.clone()),
                        ArgValue::Many(v) => out.extend(v.iter().cloned()),
                    }
                }
            }
        }
    }
    out
}

/// Splits a user-typed JVM argument string, honouring double quotes.
pub fn split_args(s: &str) -> Vec<String> {
    let re = regex::Regex::new(r#""([^"]*)"|(\S+)"#).unwrap();
    re.captures_iter(s).map(|c| c.get(1).or_else(|| c.get(2)).map(|m| m.as_str().to_string()).unwrap_or_default()).collect()
}

/// Where the game goes once it's up, instead of the title screen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    /// Joins a server ("host:port").
    Server(String),
    /// Opens a singleplayer world (its folder in saves/). Minecraft 1.20+ only.
    World(String),
}

impl Target {
    fn server(&self) -> Option<&str> {
        match self {
            Target::Server(s) => Some(s),
            Target::World(_) => None,
        }
    }
    fn world(&self) -> Option<&str> {
        match self {
            Target::World(w) => Some(w),
            Target::Server(_) => None,
        }
    }
}

/// The rule features a launch turns on; quick play only when going straight to a server or world.
fn launch_features(target: Option<&Target>) -> BTreeMap<String, bool> {
    BTreeMap::from([
        ("has_custom_resolution".to_string(), true),
        ("is_demo_user".to_string(), false),
        ("is_quick_play_multiplayer".to_string(), target.and_then(Target::server).is_some()),
        ("is_quick_play_singleplayer".to_string(), target.and_then(Target::world).is_some()),
    ])
}

/// Splits "host", "host:port" and "[v6]:port" for `--server/--port` (the port defaults to 25565).
fn split_host_port(addr: &str) -> (String, String) {
    let addr = addr.trim();
    if let Some(rest) = addr.strip_prefix('[') {
        if let Some((host, tail)) = rest.split_once(']') {
            let port = tail.strip_prefix(':').filter(|p| !p.is_empty()).unwrap_or("25565");
            return (host.to_string(), port.to_string());
        }
    }
    match addr.rsplit_once(':') {
        // More than one colon without brackets: a bare IPv6 address.
        Some((host, port)) if !host.contains(':') && !port.is_empty() => (host.to_string(), port.to_string()),
        _ => (addr.to_string(), "25565".to_string()),
    }
}

/// Adds the target to the expanded game arguments. 1.20+ already got `--quickPlayMultiplayer` or
/// `--quickPlaySingleplayer` from the version's own rules. Before it there is no quick play: servers take
/// `--server/--port` instead, and worlds can't be opened from outside the game.
fn with_target(mut game: Vec<String>, target: Option<&Target>, mc: &str) -> Result<Vec<String>> {
    match target {
        Some(Target::Server(addr)) if !game.iter().any(|a| a == "--quickPlayMultiplayer") => {
            let (host, port) = split_host_port(addr);
            game.extend(["--server".to_string(), host, "--port".to_string(), port]);
        }
        Some(Target::World(_)) if !game.iter().any(|a| a == "--quickPlaySingleplayer") => {
            bail_tr!("launch.worldNeedsNewer", "Opening a world straight away needs Minecraft 1.20 or newer; this instance is {mc}. Start the game and pick the world there.", mc = mc);
        }
        _ => {}
    }
    Ok(game)
}

/// The servers' G1GC flags without the ones that only suit a server: AlwaysPreTouch, if ever back (touches the whole heap
/// before the window opens) and Aikar's marker properties. On a PC short of memory (`low_end`): smaller G1 regions and a
/// smaller young generation, so a 2–4 GB heap isn't cut into few big pieces and collects before it's full, and
/// string deduplication (Java 8u20 and newer), which saves a lot in big old modpacks full of repeated names.
fn client_flags(memory_mb: u32, low_end: bool) -> Vec<String> {
    let flags = crate::server::runtime::optimized_flags(memory_mb).into_iter().filter(|f| f != "-XX:+AlwaysPreTouch" && !f.starts_with("-D"));
    if !low_end {
        return flags.collect();
    }
    let mut out: Vec<String> = flags
        .map(|f| {
            let swap = [("-XX:G1HeapRegionSize=", "4M"), ("-XX:G1NewSizePercent=", "20"), ("-XX:G1MaxNewSizePercent=", "30"), ("-XX:G1ReservePercent=", "15")];
            swap.iter().find(|(k, _)| f.starts_with(k)).map(|(k, v)| format!("{k}{v}")).unwrap_or(f)
        })
        .collect();
    out.push("-XX:+UseStringDeduplication".into());
    out
}

/// Generational ZGC for a game on Java `java_major`, or None below Java 21, where ZGC isn't generational and
/// G1GC does better. A chosen Java can be newer than the one the version asks for, and new Javas drop
/// `ZGenerational`, so unknown flags are ignored. It aims 15% under the maximum heap and hands unused memory
/// back after a minute, or the heap looks full long after the game stopped needing it.
fn zgc_flags(memory_mb: u32, java_major: u32) -> Option<Vec<String>> {
    if java_major < 21 {
        return None;
    }
    let mut f = vec!["-XX:+UseZGC".to_string()];
    if java_major < 23 {
        f.push("-XX:+IgnoreUnrecognizedVMOptions".into());
        f.push("-XX:+ZGenerational".into());
    }
    f.push(format!("-XX:SoftMaxHeapSize={}M", memory_mb / 20 * 17));
    f.push("-XX:ZUncommitDelay=60".into());
    Some(f)
}

/// Whether the arguments already pick a garbage collector (two would stop Java from starting).
fn picks_gc(args: &[String]) -> bool {
    args.iter().any(|a| a.starts_with("-XX:+Use") && a.ends_with("GC"))
}

/// The memory flags, ResinCraft's flags (if on and the player's arguments don't pick a collector) and the
/// player's JVM arguments after them, so theirs win (also `$INST_JAVA_ARGS` for commands).
fn memory_and_user_flags(inst: &Instance, settings: &Settings, java_major: u32) -> Vec<String> {
    let memory = crate::core::automemory::effective(inst, settings);
    let low_end = crate::core::automemory::low_end(crate::core::settings::total_memory_mb() as u32);
    let user_jvm = non_empty(inst.jvm_args.as_deref()).unwrap_or_else(|| settings.jvm_args.clone());
    jvm_flags(memory, low_end, java_major, inst.optimized_flags.unwrap_or(settings.optimized_flags), inst.use_zgc.unwrap_or(settings.use_zgc), split_args(&user_jvm))
}

/// `memory_and_user_flags` for given values. A low-end PC starts with a smaller heap (-Xms) and gets G1GC even when ZGC
/// is chosen: ZGC needs more memory than such a PC has spare.
fn jvm_flags(memory: u32, low_end: bool, java_major: u32, optimized: bool, zgc: bool, user: Vec<String>) -> Vec<String> {
    let mut args = vec![format!("-Xmx{memory}M"), format!("-Xms{}M", memory.min(if low_end { 512 } else { 1024 }))];
    if optimized && !picks_gc(&user) {
        let zgc = (zgc && !low_end).then(|| zgc_flags(memory, java_major)).flatten();
        args.extend(zgc.unwrap_or_else(|| client_flags(memory, low_end)));
    }
    args.extend(user);
    args
}

/// `target` is where the game goes once it's up: a server (quick play on 1.20+, `--server` before) or a world.
/// Vanilla's main class, which Discord's game detection looks for (see build_args).
const MINECRAFT_MAIN: &str = "net.minecraft.client.main.Main";

fn build_args(inst: &Instance, settings: &Settings, p: &Prepared, auth: &LaunchAuth, target: Option<&Target>) -> Result<Vec<String>> {
    let v = &p.version;
    let dir = paths::game_dir(&inst.id);
    let uuid = auth.uuid.replace('-', "");
    let cp: Vec<String> = p.classpath.iter().map(|c| plain(c)).collect();
    let vars: HashMap<&str, String> = HashMap::from([
        ("auth_player_name", auth.username.clone()),
        ("auth_uuid", uuid.clone()),
        ("auth_access_token", auth.access_token.clone()),
        ("auth_session", format!("token:{}:{uuid}", auth.access_token)),
        ("auth_xuid", auth.xuid.clone().unwrap_or_else(|| "0".into())),
        ("clientid", "0".into()),
        ("user_type", auth.user_type.to_string()),
        ("user_properties", "{}".into()),
        ("version_name", v.id.clone()),
        ("version_type", v.kind.clone().unwrap_or_else(|| "release".into())),
        ("game_directory", plain(&dir)),
        ("assets_root", plain(&p.assets_dir)),
        ("game_assets", plain(&p.game_assets)),
        ("assets_index_name", p.asset_index.clone()),
        ("natives_directory", plain(&p.natives)),
        ("library_directory", plain(&paths::libraries())),
        ("classpath_separator", delimiter().into()),
        ("classpath", cp.join(delimiter())),
        ("launcher_name", LAUNCHER_NAME.into()),
        ("launcher_version", LAUNCHER_VERSION.into()),
        ("resolution_width", settings.game_width.to_string()),
        ("resolution_height", settings.game_height.to_string()),
        ("quickPlayMultiplayer", target.and_then(Target::server).unwrap_or_default().to_string()),
        ("quickPlaySingleplayer", target.and_then(Target::world).unwrap_or_default().to_string()),
    ]);
    let re = regex::Regex::new(r"\$\{([^}]+)\}").unwrap();
    let sub = |s: &String| -> String { re.replace_all(s, |c: &regex::Captures| vars.get(&c[1]).cloned().unwrap_or_else(|| c[0].to_string())).into_owned() };
    let features = launch_features(target);

    let (jvm, game): (Vec<String>, Vec<String>) = match v.minecraft_arguments.as_deref().filter(|s| !s.is_empty()) {
        Some(legacy) => {
            let mut jvm = vec!["-Djava.library.path=${natives_directory}".to_string(), "-cp".into(), "${classpath}".into()];
            jvm.extend(expand(v.arguments.as_ref().map(|a| a.jvm.as_slice()).unwrap_or(&[]), &features));
            let mut game: Vec<String> = legacy.split(' ').map(str::to_string).collect();
            game.extend(expand(v.arguments.as_ref().map(|a| a.game.as_slice()).unwrap_or(&[]), &features));
            game.extend(["--width".into(), "${resolution_width}".into(), "--height".into(), "${resolution_height}".into()]);
            (jvm, game)
        }
        None => (
            expand(v.arguments.as_ref().map(|a| a.jvm.as_slice()).unwrap_or(&[]), &features),
            expand(v.arguments.as_ref().map(|a| a.game.as_slice()).unwrap_or(&[]), &features),
        ),
    };

    let game = with_target(game, target, &inst.mc_version)?;

    let main_class = v.main_class.clone().filter(|m| !m.is_empty()).ok_or_else(|| err_tr!("launch.noMainClass", "Version {version} has no main class", version = v.id))?;
    let mut args = memory_and_user_flags(inst, settings, v.java_major());
    // Joining a server never hosts a world, so only other launches let offline friends in.
    if settings.friends_offline && !matches!(target, Some(Target::Server(_))) {
        args.push(crate::friends::offline::agent_argument()?);
    }
    if super::livemods::wanted(inst, settings) || super::livemods::stream_wanted(inst, settings) {
        args.push(super::livemods::agent_argument()?);
        args.extend(super::livemods::enhanced_argument(std::path::Path::new(&p.java)));
    }
    // Assistants may play this game (Settings → AI assistants): Resin Agent, given its token and the own servers.
    if super::agent::wanted(inst, settings) {
        args.extend(super::agent::launch_args(inst, settings)?);
    }
    // VR mode: Resin VR opens the game in the headset when a VR runtime is running (game/vr.rs).
    args.extend(super::vr::start_argument(inst, settings.vr_mode));
    args.extend(jvm.iter().map(sub));
    if let Some(l) = &p.log_argument {
        args.push(l.clone());
    }
    // Discord only lists games it recognises in the member list's and the profile's Activity, and it recognises
    // Minecraft as a javaw.exe whose command line names Minecraft's main class. Mod loaders start through their own
    // main class, so with "Show on Discord" on the name goes in as a property too (javaw: launch_instance_to).
    if settings.discord_presence && main_class != MINECRAFT_MAIN {
        args.push(format!("-Dresincraft.game={MINECRAFT_MAIN}"));
    }
    args.push(main_class);
    args.extend(game.iter().map(sub));
    Ok(args)
}

// ---------- Logs ----------

fn level_of(text: &str, hint: Option<&str>) -> &'static str {
    use std::sync::OnceLock;
    static RES: OnceLock<[regex::Regex; 3]> = OnceLock::new();
    let [err, warn, debug] = RES.get_or_init(|| {
        [
            regex::Regex::new(r"\b(ERROR|FATAL|SEVERE)\b|EXCEPTION").unwrap(),
            regex::Regex::new(r"\bWARN(ING)?\b").unwrap(),
            regex::Regex::new(r"\b(DEBUG|TRACE)\b").unwrap(),
        ]
    });
    let t = hint.unwrap_or(text).to_uppercase();
    if err.is_match(&t) {
        "error"
    } else if warn.is_match(&t) {
        "warn"
    } else if debug.is_match(&t) {
        "debug"
    } else {
        "info"
    }
}

fn unescape_xml(s: &str) -> String {
    s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")
}

const EVENT_START: &str = "<log4j:Event";
const EVENT_END: &str = "</log4j:Event>";

/// Mojang's log4j config prints XML events on stdout; turn them back into readable lines.
pub struct LogParser {
    buf: String,
    /// Bytes of a UTF-8 character split across reads.
    partial: Vec<u8>,
    push: Box<dyn FnMut(LogLine) + Send>,
}

impl LogParser {
    pub fn new(push: impl FnMut(LogLine) + Send + 'static) -> Self {
        LogParser { buf: String::new(), partial: Vec::new(), push: Box::new(push) }
    }

    /// Decodes raw output bytes (lossy UTF-8, keeping split characters for the next read).
    pub fn feed_bytes(&mut self, bytes: &[u8]) {
        self.partial.extend_from_slice(bytes);
        let data = std::mem::take(&mut self.partial);
        let mut text = String::new();
        let mut rest: &[u8] = &data;
        loop {
            match std::str::from_utf8(rest) {
                Ok(s) => {
                    text.push_str(s);
                    break;
                }
                Err(e) => {
                    let (good, bad) = rest.split_at(e.valid_up_to());
                    text.push_str(std::str::from_utf8(good).unwrap_or_default());
                    match e.error_len() {
                        Some(n) => {
                            text.push('\u{FFFD}');
                            rest = &bad[n..];
                        }
                        None => {
                            self.partial = bad.to_vec();
                            break;
                        }
                    }
                }
            }
        }
        self.feed(&text);
    }

    pub fn feed(&mut self, chunk: &str) {
        use std::sync::OnceLock;
        static RES: OnceLock<[regex::Regex; 5]> = OnceLock::new();
        let [level_re, thread_re, ts_re, msg_re, thrown_re] = RES.get_or_init(|| {
            [
                regex::Regex::new(r#"level="([^"]+)""#).unwrap(),
                regex::Regex::new(r#"thread="([^"]+)""#).unwrap(),
                regex::Regex::new(r#"timestamp="(\d+)""#).unwrap(),
                regex::Regex::new(r"(?s)<log4j:Message><!\[CDATA\[(.*?)\]\]></log4j:Message>").unwrap(),
                regex::Regex::new(r"(?s)<log4j:Throwable><!\[CDATA\[(.*?)\]\]></log4j:Throwable>").unwrap(),
            ]
        });
        self.buf.push_str(chunk);
        loop {
            let start = self.buf.find(EVENT_START);
            let nl = self.buf.find('\n');
            let plain_line = match (start, nl) {
                (None, _) => true,
                (Some(s), Some(n)) => n < s,
                (Some(_), None) => false,
            };
            if plain_line {
                let Some(nl) = nl else { return };
                let line = self.buf[..nl].trim_end_matches('\r').to_string();
                self.buf.drain(..=nl);
                if !line.trim().is_empty() {
                    let level = level_of(&line, None);
                    (self.push)(LogLine { text: line, level });
                }
                continue;
            }
            let start = start.unwrap_or(0);
            let Some(end) = self.buf[start..].find(EVENT_END).map(|e| e + start) else { return };
            let xml = self.buf[start..end].to_string();
            self.buf.drain(..end + EVENT_END.len());
            let cap = |re: &regex::Regex| re.captures(&xml).map(|c| c[1].to_string());
            let level = cap(level_re).unwrap_or_else(|| "INFO".into());
            let thread = cap(thread_re).unwrap_or_else(|| "main".into());
            let ts = cap(ts_re).and_then(|t| t.parse::<i64>().ok()).unwrap_or_else(now_ms);
            let msg = cap(msg_re).unwrap_or_default();
            let thrown = cap(thrown_re);
            let time = {
                use chrono::TimeZone;
                chrono::Local.timestamp_millis_opt(ts).single().map(|d| d.format("%H:%M:%S").to_string()).unwrap_or_default()
            };
            let lvl = level_of(&level, Some(&level));
            (self.push)(LogLine { text: format!("[{time}] [{}/{level}]: {}", unescape_xml(&thread), unescape_xml(&msg)), level: lvl });
            if let Some(thrown) = thrown {
                for t in thrown.trim_end().split('\n') {
                    (self.push)(LogLine { text: t.trim_end_matches('\r').to_string(), level: "error" });
                }
            }
        }
    }
}

// ---------- Launch ----------

#[derive(Default)]
pub struct LaunchHooks {
    pub on_started: Option<Box<dyn FnOnce() + Send>>,
    /// Once, when the game has finished loading (window.rs `ready_line`), or after `READY_WAIT` if it never says so;
    /// never when it exits first.
    pub on_ready: Option<Box<dyn FnOnce() + Send>>,
    /// The game said it's stopping (the player quit it): its window closes now, while Java takes about 5 s more to
    /// end. Not called when the game ends without saying so (a crash, Stop in the launcher).
    pub on_closing: Option<Box<dyn FnOnce() + Send>>,
    pub on_exit: Option<Box<dyn FnOnce(Option<i32>) + Send>>,
}

/// How long to wait for the game to say it has loaded before running `on_ready` anyway.
const READY_WAIT: Duration = Duration::from_secs(300);
/// `on_ready` runs this long after the line, so the launch screen's fold is seen before the window goes.
const READY_DELAY: Duration = Duration::from_millis(650);

/// The line Minecraft logs when the player quits, right before it closes its window: "[12:00:00] [Render
/// thread/INFO]: Stopping!" (older versions: "[Client thread/INFO]"). Java then runs for about 5 s more (Minecraft
/// waits for its background workers), and the launcher used to come back only then.
pub fn says_stopping(line: &str) -> bool {
    let line = line.trim_end();
    line.ends_with("]: Stopping!") && (line.contains("[Render thread/") || line.contains("[Client thread/"))
}

fn loader_label(inst: &Instance) -> String {
    if inst.loader == LoaderType::Vanilla {
        String::new()
    } else {
        format!(" + {} {}", inst.loader.as_str(), inst.loader_version.clone().unwrap_or_else(|| "undefined".into()))
    }
}

/// Prepares and starts the game. Returns once Java is running; the game is watched in the background.
pub async fn launch_instance(id: &str, settings: &Settings, auth: LaunchAuth, hooks: LaunchHooks) -> Result<()> {
    launch_instance_to(id, settings, auth, hooks, None).await
}

/// Like `launch_instance`, going to `target` (a server or a world) once the game is up.
/// The instance can already be running with other accounts; each run gets its own log and state (see `Run`).
pub async fn launch_instance_to(id: &str, settings: &Settings, auth: LaunchAuth, hooks: LaunchHooks, target: Option<&Target>) -> Result<()> {
    let mut inst = instances::get(id).await?;
    // VR on a vanilla instance: VR mode decides first (it may add the VR mod, or turn it off without a headset), then a
    // game whose VR mod is on starts with Fabric and that mod alone. The instance itself stays vanilla.
    let vanilla_vr = super::vr::vanilla_vr_possible(&inst);
    let mut vr_lines: Vec<(String, bool)> = Vec::new();
    if vanilla_vr {
        vr_lines = if settings.vr_mode { super::vr::before_launch(&inst).await } else { super::vr::one_vr_mod(&inst).await };
        if super::vr::has_vr_on(&inst) {
            match super::vr::with_fabric(&inst).await {
                Ok(game) => {
                    vr_lines.push((
                        format!("VR: {} is vanilla, so this game starts with Fabric {} for its VR mod; nothing else is added", inst.name, game.loader_version.clone().unwrap_or_default()),
                        false,
                    ));
                    inst = game;
                }
                Err(e) => vr_lines.push((format!("VR: Fabric couldn't be set up for Minecraft {} ({e}), so the game starts without VR", inst.mc_version), true)),
            }
        }
    }
    let horizon = inst.loader == LoaderType::Horizon;
    if horizon {
        super::horizon::check_owner(&auth)?;
    }
    // Mods turned off or removed while the last game had them open (content/held.rs).
    crate::content::held::apply(id).await;
    let slot = reserve(id, &auth)?;
    let run = RunInfo { instance_id: id.to_string(), run_id: run_id(id, slot), account_id: auth.account_id.clone(), username: auth.username.clone() };
    game_event(&run, "preparing", None, None);

    let title = if slot == 1 {
        tr!("launch.preparing", "Preparing {name}", name = inst.name)
    } else {
        tr!("launch.preparingAs", "Preparing {name} for {player}", name = inst.name, player = auth.username)
    };
    let natives = natives_for(id, slot);
    let busy = super::priority::preparing();
    let prepared = if horizon {
        Task::run(title, Some(id.to_string()), |t| {
            let (inst, width, height) = (inst.clone(), settings.game_width, settings.game_height);
            let control = super::horizon_agent::wanted(settings).then(|| super::horizon_agent::endpoint_for(&run.run_id));
            async move { super::horizon::prepare_launch(&inst, width, height, target, control.as_deref(), &t).await }
        })
        .await
        // Horizon runs no Java, so no Java version picks the memory flags shown to commands.
        .map(|(java, args)| (java, args, 0))
    } else {
        Task::run(title, Some(id.to_string()), |t| {
            let (inst, settings, natives) = (inst.clone(), settings.clone(), natives.clone());
            async move { prepare(&inst, &settings, natives, &t).await }
        })
        .await
        .and_then(|p| {
            let major = p.version.java_major();
            build_args(&inst, settings, &p, &auth, target).map(|args| (p.java, args, major))
        })
    };
    drop(busy);
    let (java, args, java_major) = match prepared {
        Ok(p) => p,
        Err(e) => {
            release(id, slot);
            game_event(&run, "stopped", None, None);
            return Err(e);
        }
    };

    let shown: Vec<&str> = args.iter().map(|a| if *a == auth.access_token { "<access token hidden>" } else { a.as_str() }).collect();

    // Batch log lines so a chatty game doesn't flood IPC.
    let pending: Arc<Mutex<Vec<LogLine>>> = Arc::new(Mutex::new(Vec::new()));
    let flush = {
        let (pending, id, run_id) = (pending.clone(), id.to_string(), run.run_id.clone());
        move || {
            let lines = std::mem::take(&mut *pending.lock().unwrap());
            if !lines.is_empty() {
                emit("log", LogEvent { instance_id: id.clone(), run_id: run_id.clone(), lines });
            }
        }
    };
    // The last console lines, for the crash fixer (a wrong Java fails before Minecraft writes any log).
    let console: Arc<Mutex<VecDeque<String>>> = Arc::new(Mutex::new(VecDeque::new()));
    let since = std::time::SystemTime::now();
    // Set once the "Minecraft crashed" window was shown for this run (Fabric's own error window keeps the game open,
    // so it's shown as soon as the loader says it gave up, not only when the game exits).
    let crash_shown = Arc::new(std::sync::atomic::AtomicBool::new(false));
    // Taken once: by the game's ready line, the fallback timer, or the exit (which drops it).
    type Hook = Box<dyn FnOnce() + Send>;
    let ready_hook: Arc<Mutex<Option<Hook>>> = Arc::new(Mutex::new(hooks.on_ready));
    // The game said it was quitting normally, or that it wrote a crash report: they decide a non-zero exit code.
    let clean_stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let crash_reported = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let on_closing = Arc::new(Mutex::new(hooks.on_closing));
    // Safety Mode's sandbox: what it stopped, read from the game's log (game/sandbox), once the game runs in it.
    let sandbox_watch: Arc<Mutex<Option<super::sandbox::Watcher>>> = Arc::new(Mutex::new(None));
    let push = {
        let (pending, console, crash_shown, ready_hook) = (pending.clone(), console.clone(), crash_shown.clone(), ready_hook.clone());
        let (clean_stop, crash_reported, on_closing) = (clean_stop.clone(), crash_reported.clone(), on_closing.clone());
        let (instance_id, run_id) = (id.to_string(), run.run_id.clone());
        let sandbox_watch = sandbox_watch.clone();
        move |l: LogLine| {
            let blocked = sandbox_watch.lock().unwrap().as_mut().and_then(|w| w.line(&l.text));
            if let Some(b) = blocked {
                let line = LogLine { text: super::sandbox::log_text(&b), level: "warn" };
                pending.lock().unwrap().push(line);
                super::sandbox::tell(b);
            }
            if super::priority::says_ready(&l.text) {
                super::priority::ready(&run_id);
            }
            if says_stopping(&l.text) {
                let hook = on_closing.lock().unwrap().take();
                if let Some(f) = hook {
                    f();
                }
            }
            {
                let mut c = console.lock().unwrap();
                c.push_back(l.text.clone());
                while c.len() > 400 {
                    c.pop_front();
                }
            }
            if super::crashfix::loader_gave_up(&l.text) && !crash_shown.swap(true, std::sync::atomic::Ordering::SeqCst) {
                let (console, instance_id, run_id) = (console.clone(), instance_id.clone(), run_id.clone());
                tokio::spawn(async move {
                    // The rest of the error (the mod and the cause) comes in the next lines.
                    tokio::time::sleep(Duration::from_millis(1500)).await;
                    let lines: Vec<String> = console.lock().unwrap().iter().cloned().collect();
                    if let Ok(inst) = instances::get(&instance_id).await {
                        emit("gameCrash", super::crashfix::report(&inst, &run_id, since, &lines, None).await);
                    }
                });
            }
            if super::window::clean_stop_line(&l.text) {
                clean_stop.store(true, std::sync::atomic::Ordering::SeqCst);
            }
            if super::window::crash_report_line(&l.text) {
                crash_reported.store(true, std::sync::atomic::Ordering::SeqCst);
            }
            if super::window::ready_line(&l.text) {
                emit("gameReady", super::window::GameWindow { instance_id: instance_id.clone(), run_id: run_id.clone() });
                if let Some(f) = ready_hook.lock().unwrap().take() {
                    tokio::spawn(async move {
                        tokio::time::sleep(READY_DELAY).await;
                        f();
                    });
                }
            }
            crate::friends::game_line(&run_id, &instance_id, &l.text);
            super::rejoin::line(&run_id, &l.text);
            crate::activity::line(&run_id, &l.text);
            crate::clips::game_line(&run_id, &l.text);
            super::livemods::line(&run_id, &l.text);
            super::agent::line(&run_id, &l.text);
            pending.lock().unwrap().push(l)
        }
    };
    push(LogLine { text: format!("ResinCraft is launching {} (Minecraft {}{})", inst.name, inst.mc_version, loader_label(&inst)), level: "info" });
    if slot > 1 {
        push(LogLine { text: format!("Playing as {} alongside another run of this instance (run {slot})", auth.username), level: "info" });
    }
    push(LogLine { text: format!("{}: {java}", if horizon { "Horizon" } else { "Java" }), level: "info" });
    push(LogLine { text: format!("Command: {}", shown.join(" ")), level: "debug" });

    let own = commands::effective(settings, &inst);
    let env = commands::merged_env(settings, &inst);
    let mut vars = commands::command_vars(&inst, &java, &memory_and_user_flags(&inst, settings, java_major), &env);
    // A Horizon game under agent control: where its control endpoint is, for horizon-ctl to find (horizon_agent.rs).
    let horizon_control = (horizon && args.iter().any(|a| a == "--control-socket" || a == "--control")).then(|| {
        let endpoint = args.iter().position(|a| a == "--control-socket").map(|_| super::horizon_agent::endpoint_for(&run.run_id));
        if let Some(e) = &endpoint {
            if let Some(dir) = e.parent() {
                let _ = std::fs::create_dir_all(dir);
            }
            vars.push(("HORIZON_CONTROL".into(), super::mojang::plain(e)));
        }
        endpoint
    });
    if horizon && super::horizon_agent::wanted(settings) && horizon_control.is_none() {
        push(LogLine { text: "Assistants can't play this Horizon build: it offers no agent control (update Horizon)".into(), level: "warn" });
    }
    if !env.is_empty() {
        push(LogLine { text: format!("Environment: {}", commands::shown_env(&env)), level: "info" });
    }
    let ticker = {
        let flush = flush.clone();
        tokio::spawn(async move {
            let mut iv = tokio::time::interval(Duration::from_millis(120));
            loop {
                iv.tick().await;
                flush();
            }
        })
    };
    let stop_early = |message: Option<String>| {
        flush();
        ticker.abort();
        release(id, slot);
        game_event(&run, "stopped", None, message);
    };

    let game_dir = paths::game_dir(id);
    let _ = tokio::fs::create_dir_all(&game_dir).await;
    // Game settings shared with other instances go in now (a second run of the instance finds them there already).
    if slot == 1 {
        match crate::player::settingsync::before_launch(&inst, settings).await {
            Ok(Some(synced)) => push(LogLine {
                text: if synced.first {
                    format!("Game settings are shared with the other instances from now on ({} settings); this instance's own were kept", synced.settings)
                } else {
                    format!("Game settings synced from the other instances ({} settings)", synced.settings)
                },
                level: "info",
            }),
            Ok(None) => {}
            Err(e) => push(LogLine { text: format!("Game settings couldn't be synced: {e}"), level: "warn" }),
        }
    }
    // Live mods: nearly every Fabric mod needs Fabric API, and Fabric API itself can't be added to a running game, so a
    // game started without it could never take a mod live. It goes in first.
    if inst.loader == LoaderType::Fabric && super::livemods::wanted(&inst, settings) && !super::livemods::has_fabric_api(&game_dir) {
        match crate::content::modrinth::install(id, "fabric-api", crate::core::types::ContentKind::Mod, None).await {
            Ok(_) => push(LogLine { text: "Live mods: Fabric API added, so mods can be added while the game runs".into(), level: "info" }),
            Err(e) => push(LogLine { text: format!("Live mods: Fabric API couldn't be added ({e}); mods added while the game runs will need a restart"), level: "warn" }),
        }
    }
    // Resin Cosmetics (custom capes): added unless the instance's switch is off; quietly nothing until it has a release.
    if let Some((text, warn)) = crate::content::cosmetics::before_launch(&inst).await {
        push(LogLine { text, level: if warn { "warn" } else { "info" } });
    }
    // ResinCraft Client: Resin HUD and Resin Tweaks with the Client page's settings, unless it's off (client/).
    for (text, warn) in crate::client::before_launch(&inst).await {
        push(LogLine { text, level: if warn { "warn" } else { "info" } });
    }
    // VR mode (Settings → Game): VR follows the headset, added or turned on while a VR runtime runs, off without one.
    // Without it, only one VR mod stays on (a Vivecraft the player added, or the one picked in Instance → Settings).
    if !vanilla_vr {
        vr_lines = if settings.vr_mode { super::vr::before_launch(&inst).await } else { super::vr::one_vr_mod(&inst).await };
    }
    for (text, warn) in vr_lines {
        push(LogLine { text, level: if warn { "warn" } else { "info" } });
    }
    let pre_launch = own.pre_launch.trim().to_string();
    if !pre_launch.is_empty() {
        push(LogLine { text: format!("Running pre-launch command: {pre_launch}"), level: "info" });
        let ran = Task::run(tr!("commands.runningPreLaunch", "Running the pre-launch command for {name}", name = inst.name), Some(id.to_string()), |_| {
            let (vars, dir, push) = (vars.clone(), game_dir.clone(), push.clone());
            async move {
                match commands::run(&pre_launch, &vars, &dir, commands::COMMAND_TIMEOUT, push).await? {
                    Some(f) if f.code == Some(0) => Ok(()),
                    Some(f) => {
                        let code = f.code.map(|c| c.to_string()).unwrap_or_else(|| "none".into());
                        let output = if f.tail.is_empty() { "(no output)".to_string() } else { f.tail.join("\n") };
                        bail_tr!("commands.preLaunchFailed", "The pre-launch command failed (exit code {code}), so the game didn't start:\n{output}", code = code, output = output)
                    }
                    None => bail_tr!(
                        "commands.preLaunchTimedOut",
                        "The pre-launch command was still running after {minutes} minutes, so it was stopped and the game didn't start.",
                        minutes = commands::COMMAND_TIMEOUT.as_secs() / 60
                    ),
                }
            }
        })
        .await;
        if let Err(e) = ran {
            push(LogLine { text: e.to_string(), level: "error" });
            stop_early(None);
            return Err(e);
        }
    }

    // javaw.exe, as Discord's game detection wants for Minecraft (build_args): the same Java without a console.
    let java = if settings.discord_presence { super::java::windowless(&java) } else { java };
    let wrapper = own.wrapper.trim().to_string();
    let (program, program_args) = if wrapper.is_empty() { (java.clone(), args.clone()) } else { commands::wrapped(&wrapper, &java, &args, &vars) };
    if !wrapper.is_empty() {
        push(LogLine { text: format!("Wrapper: {wrapper}"), level: "info" });
    }
    // Safety Mode's sandbox (game/sandbox): on for this instance, except for VR (SteamVR and OpenXR can't reach the
    // headset from it) and where it isn't built yet.
    let sandbox_plan = if super::sandbox::wanted(&inst, settings) {
        if super::vr::has_vr_on(&inst) {
            push(LogLine { text: "Safety Mode: VR games start without the sandbox (SteamVR and OpenXR can't reach the headset from it); the mod scan still ran".into(), level: "warn" });
            emit("sandboxSkipped", json!({ "instanceId": id, "runId": run.run_id, "reason": "vr" }));
            None
        } else if !super::sandbox::supported() {
            push(LogLine { text: "Safety Mode: the sandbox isn't available on this system yet, so the game starts normally".into(), level: "warn" });
            None
        } else {
            Some(super::sandbox::plan(&inst, settings, &game_dir, &natives, &java, &args))
        }
    } else {
        None
    };
    let (program_args, game_vars) = match &sandbox_plan {
        Some(plan) => {
            // The game's own home goes in as JVM options, right before Java's other arguments (after the wrapper's).
            let mut a = program_args;
            let at = if wrapper.is_empty() { 0 } else { a.iter().position(|x| *x == java).map_or(a.len(), |i| i + 1) };
            for (n, opt) in super::sandbox::jvm_args(plan).into_iter().enumerate() {
                a.insert((at + n).min(a.len()), opt);
            }
            let mut v = vars.clone();
            v.extend(super::sandbox::env(plan));
            (a, v)
        }
        None => (program_args, vars.clone()),
    };
    // Set below once the sandbox is ready; read by the sign-in stand-in.
    #[cfg(windows)]
    #[allow(unused_assignments)]
    let mut sandbox_loopback = false;
    #[cfg(windows)]
    if let Some(plan) = &sandbox_plan {
        let p = plan.clone();
        let prepared = Task::run(tr!("safety.preparing", "Preparing Safety Mode for {name}", name = inst.name), Some(id.to_string()), |_| async move {
            tokio::task::spawn_blocking(move || {
                let (granted, needs) = super::sandbox::windows::prepare(&p)?;
                // Folders above the game's files the player can't open to it (a drive's root, C:\Users: Java looks up
                // every path's real name in them) need the one-time admin step: Windows asks now if it wasn't done
                // from Settings, and the game doesn't start without it.
                let done = super::sandbox::windows::setup(!needs.is_empty(), &needs).unwrap_or(false);
                if !needs.is_empty() && !done {
                    bail_tr!("safety.setupNeeded", "Safety Mode needs a one-time permission from an administrator before sandboxed games can start. Allow it in Settings → Safety Mode, or turn the sandbox off for this instance.");
                }
                anyhow::Ok((granted, done))
            })
            .await?
        })
        .await;
        match prepared {
            Ok((granted, loopback)) => {
                sandbox_loopback = loopback;
                for g in granted {
                    push(LogLine { text: format!("Safety Mode: the sandbox may now use {g}"), level: "debug" });
                }
            }
            Err(e) => {
                let e = err_tr!("safety.prepareFailed", "Safety Mode couldn't set up the sandbox, so the game didn't start: {error}", error = e.to_string());
                push(LogLine { text: e.to_string(), level: "error" });
                stop_early(None);
                return Err(e);
            }
        }
        push(LogLine {
            text: format!(
                "Safety Mode: the game runs in a sandbox ({}); it can use its instance folder, the game's files, {} other allowed folders and the network{}",
                plan.container,
                plan.read_write.len().saturating_sub(2),
                if sandbox_loopback { "" } else { ", not this PC's own address (localhost)" }
            ),
            level: "info",
        });
        if !wrapper.is_empty() {
            push(LogLine { text: "Safety Mode: the wrapper command runs inside the sandbox too; if it fails, turn the sandbox off for this instance".into(), level: "warn" });
        }
        *sandbox_watch.lock().unwrap() = Some(super::sandbox::Watcher::new(plan.clone(), id, &run.run_id, sandbox_loopback));
    }
    // Safety Mode's sign-in stand-in (game/sandbox/token.rs): mods see a made-up token; a relay on this PC puts the
    // real one back for Mojang's sign-in servers only. It lives as long as the game (dropped in the exit task).
    #[cfg(windows)]
    let (program_args, token_relay) = if sandbox_plan.is_some() && settings.safety_hide_token {
        if !super::sandbox::token::possible(auth.user_type, &inst.mc_version) {
            push(LogLine { text: "Safety Mode: the sign-in stand-in needs a Microsoft account and Minecraft 1.19 or newer, so this game has the real token".into(), level: "info" });
            (program_args, None)
        } else if !sandbox_loopback {
            push(LogLine { text: "Safety Mode: the sign-in stand-in needs sandboxed games to reach this PC (Settings → Safety Mode), so this game has the real token".into(), level: "warn" });
            (program_args, None)
        } else {
            let fake = super::sandbox::token::stand_in();
            match super::sandbox::token::start(fake.clone(), auth.access_token.clone()).await {
                Ok(relay) => {
                    let mut a: Vec<String> = program_args.into_iter().map(|x| if auth.access_token.is_empty() { x } else { x.replace(&auth.access_token, &fake) }).collect();
                    let at = a.iter().position(|x| x.starts_with("-Duser.home=")).unwrap_or(0);
                    for (n, opt) in relay.jvm_args().into_iter().enumerate() {
                        a.insert(at + n, opt);
                    }
                    push(LogLine { text: "Safety Mode: mods see a stand-in sign-in token, not yours (Realms doesn't work in this game)".into(), level: "info" });
                    (a, Some(relay))
                }
                Err(e) => {
                    push(LogLine { text: format!("Safety Mode: the sign-in stand-in couldn't start ({e}), so this game has the real token"), level: "warn" });
                    (program_args, None)
                }
            }
        }
    } else {
        (program_args, None)
    };
    #[cfg(not(windows))]
    let token_relay: Option<super::sandbox::token::Relay> = None;
    let spawned: std::io::Result<GameChild> = match &sandbox_plan {
        #[cfg(windows)]
        Some(plan) => super::sandbox::windows::spawn(plan, &program, &program_args, &game_vars, &game_dir).map(GameChild::Sandboxed).map_err(std::io::Error::other),
        _ => {
            let mut cmd = hidden_command(&program);
            super::priority::starting(&mut cmd);
            cmd.args(&program_args)
                .envs(game_vars.iter().map(|(k, v)| (k, v)))
                .current_dir(&game_dir)
                .stdin(if horizon { std::process::Stdio::piped() } else { std::process::Stdio::null() })
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::piped());
            // Stop has to reach Java behind the wrapper too: give them a process group of their own.
            #[cfg(unix)]
            if !wrapper.is_empty() {
                cmd.process_group(0);
            }
            cmd.spawn().map(GameChild::Plain)
        }
    };
    let mut child = match spawned {
        Ok(c) => c,
        Err(e) => {
            stop_early(Some(e.to_string()));
            if !wrapper.is_empty() {
                bail_tr!("commands.wrapperStartFailed", "Couldn't start the wrapper command ({program}): {error}", program = program, error = e.to_string());
            }
            bail_tr!("launch.javaStartFailed", "Couldn't start Java ({java}): {error}", java = java, error = e.to_string());
        }
    };
    // Horizon's session goes in on its standard input, so the token is never on a command line.
    if let Some(mut stdin) = child.take_stdin() {
        use tokio::io::AsyncWriteExt;
        let session = super::horizon::session_json(&auth);
        let _ = stdin.write_all(session.as_bytes()).await;
        let _ = stdin.shutdown().await;
    }
    let (kill_tx, mut kill_rx) = mpsc::unbounded_channel::<()>();
    let (pid, max_mb) = (child.id(), crate::core::automemory::effective(&inst, settings));
    running(|m| {
        if let Some(r) = m.get_mut(id).and_then(|runs| runs.iter_mut().find(|r| r.slot == slot)) {
            r.kill = Some(kill_tx);
            r.pid = pid;
            r.max_mb = max_mb;
        }
    });
    let started = Instant::now();
    // The launch screen folds away when the game's window shows (game/window.rs).
    if let Some(pid) = pid {
        super::window::watch(pid, id.to_string(), run_id(id, slot));
    }
    super::priority::started(&run.run_id, pid);
    // Mods changed while it runs: the launcher offers to restart it, back where the player was (rejoin.rs).
    super::rejoin::started(&run.run_id, id);
    if super::livemods::wanted(&inst, settings) {
        super::livemods::started(&run.run_id, id, super::livemods::mixins_wanted(&inst, settings));
    } else if super::livemods::stream_wanted(&inst, settings) {
        super::livemods::started_for_stream(&run.run_id);
    }
    if super::agent::wanted(&inst, settings) {
        super::agent::started(&run.run_id, id);
    }
    if let Some(endpoint) = horizon_control {
        super::horizon_agent::started(&run.run_id, id, super::horizon_agent::ctl_next_to(std::path::Path::new(&java)), endpoint, settings);
    }

    // Readers: stdout as-is, stderr with "info" promoted to "warn".
    let mut readers = Vec::new();
    if let Some(mut out) = child.take_stdout() {
        let push = push.clone();
        readers.push(tokio::spawn(async move {
            let mut parser = LogParser::new(push);
            let mut buf = vec![0u8; 16 * 1024];
            while let Ok(n) = out.read(&mut buf).await {
                if n == 0 {
                    break;
                }
                parser.feed_bytes(&buf[..n]);
            }
            parser.feed("\n");
        }));
    }
    if let Some(mut err) = child.take_stderr() {
        let push = push.clone();
        readers.push(tokio::spawn(async move {
            let mut parser = LogParser::new(move |l: LogLine| push(LogLine { level: if l.level == "info" { "warn" } else { l.level }, ..l }));
            let mut buf = vec![0u8; 16 * 1024];
            while let Ok(n) = err.read(&mut buf).await {
                if n == 0 {
                    break;
                }
                parser.feed_bytes(&buf[..n]);
            }
            parser.feed("\n");
        }));
    }

    game_event(&run, "running", None, None);
    crate::discord::started(&run.run_id, &inst, target).await;
    // Friends' activity on the relay (activity.rs): what's being played, and when it ends.
    crate::activity::started(&run.run_id, &inst, target);
    if let Some(f) = hooks.on_started {
        f();
    }
    {
        let ready_hook = ready_hook.clone();
        tokio::spawn(async move {
            tokio::time::sleep(READY_WAIT).await;
            let f = ready_hook.lock().unwrap().take();
            if let Some(f) = f {
                f();
            }
        });
    }
    let _ = instances::update(id, json!({ "lastPlayed": now_ms() })).await;
    // The tray menu's recent games (tray.rs).
    crate::tray::refresh_soon();

    let id = id.to_string();
    let on_exit = hooks.on_exit;
    let exit_ready_hook = ready_hook.clone();
    let post_exit = own.post_exit.trim().to_string();
    let wrapped = !wrapper.is_empty();
    tokio::spawn(async move {
        // The sign-in relay stops with the game.
        let _relay = token_relay;
        let mut killed = false;
        let status = loop {
            tokio::select! {
                s = child.wait() => break s,
                Some(()) = kill_rx.recv(), if !killed => {
                    killed = true;
                    child.terminate(wrapped);
                }
            }
        };
        // The sandbox's last denial (its stack trace may have been the last lines).
        let last_blocked = sandbox_watch.lock().unwrap().as_mut().and_then(|w| w.flush());
        if let Some(b) = last_blocked {
            push(LogLine { text: super::sandbox::log_text(&b), level: "warn" });
            super::sandbox::tell(b);
        }
        release(&id, slot);
        // The game let go of its files: what was held for it is done now (content/held.rs).
        crate::content::held::apply(&id).await;
        crate::friends::game_exited(&run.run_id);
        super::rejoin::exited(&run.run_id);
        super::livemods::exited(&run.run_id);
        super::agent::exited(&run.run_id);
        super::horizon_agent::exited(&run.run_id);
        // Let the readers drain what's left in the pipes.
        for r in readers {
            let _ = tokio::time::timeout(Duration::from_secs(5), r).await;
        }
        let code = status.ok().flatten();
        let signal = killed || code.is_none();
        // A non-zero code after the game said it was quitting normally (and wrote no crash report) is a mod's native
        // library failing while Java shuts down: the player quit, so it isn't shown as a crash.
        let quit = clean_stop.load(std::sync::atomic::Ordering::SeqCst) && !crash_reported.load(std::sync::atomic::Ordering::SeqCst);
        let crashed = !signal && !quit && code.is_some_and(|c| c != 0);
        let shown_code = if killed {
            "SIGTERM".to_string()
        } else {
            code.map(|c| c.to_string()).unwrap_or_else(|| "null".into())
        };
        push(LogLine { text: format!("Game exited with code {shown_code}"), level: if crashed { "error" } else { "info" } });
        if quit && code.is_some_and(|c| c != 0) {
            push(LogLine { text: "The game had quit normally; the code comes from a mod's library while Java shut down, not a crash.".into(), level: "info" });
        }
        if !post_exit.is_empty() {
            push(LogLine { text: format!("Running post-exit command: {post_exit}"), level: "info" });
            let mut vars = vars;
            vars.push(("INST_EXIT_CODE".into(), if killed { String::new() } else { code.map(|c| c.to_string()).unwrap_or_default() }));
            let line = match commands::run(&post_exit, &vars, &paths::game_dir(&id), commands::COMMAND_TIMEOUT, push.clone()).await {
                Ok(Some(f)) => LogLine {
                    text: format!("Post-exit command finished with code {}", f.code.map(|c| c.to_string()).unwrap_or_else(|| "none".into())),
                    level: if f.code == Some(0) { "info" } else { "warn" },
                },
                Ok(None) => LogLine { text: format!("Post-exit command was still running after {} minutes and was stopped", commands::COMMAND_TIMEOUT.as_secs() / 60), level: "warn" },
                Err(e) => LogLine { text: format!("Post-exit command didn't run: {e}"), level: "error" },
            };
            push(line);
        }
        // What the player changed in the game's settings goes to the other instances (once the last run closed).
        if !running_instances().contains(&id) {
            // What was changed in Resin HUD or Resin Tweaks in game goes to the Client page's settings.
            crate::client::after_exit(&id).await;
            match crate::player::settingsync::after_exit(&id).await {
                Ok(0) => {}
                Ok(n) => push(LogLine { text: format!("{n} changed game settings were shared with the other instances"), level: "info" }),
                Err(e) => push(LogLine { text: format!("Game settings couldn't be synced: {e}"), level: "warn" }),
            }
        }
        flush();
        ticker.abort();
        let secs = (started.elapsed().as_millis() as f64 / 1000.0).round() as i64;
        // The total, and this account's share of it (the overview card lists who played how long).
        let now = instances::get(&id).await.ok();
        let playtime = now.as_ref().map(|i| i.playtime).unwrap_or(inst.playtime);
        let mut by = now.map(|i| i.playtime_by).unwrap_or_default();
        *by.entry(run.username.clone()).or_insert(0) += secs;
        let _ = instances::update(&id, json!({ "playtime": playtime + secs, "playtimeBy": by })).await;
        crate::tray::refresh_soon();
        let code = if signal { None } else { code };
        game_event(&run, if crashed { "crashed" } else { "stopped" }, code, None);
        if crashed && !crash_shown.load(std::sync::atomic::Ordering::SeqCst) {
            // Says what went wrong (and how to fix it) in the "Minecraft crashed" window.
            let lines: Vec<String> = console.lock().unwrap().iter().cloned().collect();
            if let Ok(inst) = instances::get(&id).await {
                emit("gameCrash", super::crashfix::report(&inst, &run.run_id, since, &lines, code).await);
            }
        }
        crate::discord::stopped(&run.run_id).await;
        crate::activity::stopped(&run.run_id);
        if slot > 1 {
            let _ = tokio::fs::remove_dir_all(natives_for(&id, slot)).await;
        }
        // Gone before it finished loading: no minimising a launcher nobody is playing from.
        exit_ready_hook.lock().unwrap().take();
        if let Some(f) = on_exit {
            f(code);
        }
    });
    Ok(())
}

/// The game's process: started as usual, or in Safety Mode's sandbox (game/sandbox).
enum GameChild {
    Plain(tokio::process::Child),
    #[cfg(windows)]
    Sandboxed(super::sandbox::windows::SandboxedChild),
}

type Pipe = Box<dyn tokio::io::AsyncRead + Unpin + Send>;

impl GameChild {
    fn id(&self) -> Option<u32> {
        match self {
            GameChild::Plain(c) => c.id(),
            #[cfg(windows)]
            GameChild::Sandboxed(c) => Some(c.pid),
        }
    }

    fn take_stdin(&mut self) -> Option<tokio::process::ChildStdin> {
        match self {
            GameChild::Plain(c) => c.stdin.take(),
            #[cfg(windows)]
            GameChild::Sandboxed(_) => None,
        }
    }

    fn take_stdout(&mut self) -> Option<Pipe> {
        match self {
            GameChild::Plain(c) => c.stdout.take().map(|p| Box::new(p) as Pipe),
            #[cfg(windows)]
            GameChild::Sandboxed(c) => c.stdout.take().map(|f| Box::new(tokio::fs::File::from_std(f)) as Pipe),
        }
    }

    fn take_stderr(&mut self) -> Option<Pipe> {
        match self {
            GameChild::Plain(c) => c.stderr.take().map(|p| Box::new(p) as Pipe),
            #[cfg(windows)]
            GameChild::Sandboxed(c) => c.stderr.take().map(|f| Box::new(tokio::fs::File::from_std(f)) as Pipe),
        }
    }

    /// Waits for it to exit; its exit code (none when a signal ended it).
    async fn wait(&mut self) -> std::io::Result<Option<i32>> {
        match self {
            GameChild::Plain(c) => c.wait().await.map(|s| s.code()),
            #[cfg(windows)]
            GameChild::Sandboxed(c) => c.wait().await.map(Some),
        }
    }

    fn terminate(&mut self, tree: bool) {
        match self {
            GameChild::Plain(c) => terminate(c, tree),
            // The job holds the game and everything it started.
            #[cfg(windows)]
            GameChild::Sandboxed(c) => c.kill(),
        }
    }
}

/// Asks the game to stop: SIGTERM on Unix (lets Minecraft save), TerminateProcess on Windows (as Node's kill does).
/// Behind a wrapper the child is the wrapper, so the whole tree (process group) gets it.
fn terminate(child: &mut tokio::process::Child, tree: bool) {
    #[cfg(unix)]
    if let Some(pid) = child.id() {
        let target = if tree { format!("-{pid}") } else { pid.to_string() };
        if std::process::Command::new("kill").args(["-TERM", "--", &target]).status().map(|s| s.success()).unwrap_or(false) {
            return;
        }
    }
    #[cfg(windows)]
    if tree {
        if let Some(pid) = child.id() {
            commands::kill_tree(pid);
        }
    }
    let _ = child.start_kill();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn client_flags_skip_server_only_ones_and_yield_to_a_chosen_gc() {
        let f = client_flags(4096, false);
        assert!(f.contains(&"-XX:+UseG1GC".to_string()));
        assert!(!f.iter().any(|a| a == "-XX:+AlwaysPreTouch" || a.starts_with("-D")));
        assert!(picks_gc(&["-XX:+UseZGC".to_string()]));
        assert!(!picks_gc(&["-XX:MaxGCPauseMillis=50".to_string(), "-Dfoo=GC".to_string()]));
    }

    #[test]
    fn a_low_end_pc_gets_lighter_flags() {
        let has = |f: &[String], a: &str| f.iter().any(|x| x == a);
        let normal = client_flags(4096, false);
        assert!(has(&normal, "-XX:G1HeapRegionSize=8M") && !has(&normal, "-XX:+UseStringDeduplication"));
        let low = client_flags(4096, true);
        for a in ["-XX:+UseG1GC", "-XX:G1HeapRegionSize=4M", "-XX:G1NewSizePercent=20", "-XX:G1MaxNewSizePercent=30", "-XX:G1ReservePercent=15", "-XX:+UseStringDeduplication"] {
            assert!(has(&low, a), "{a}");
        }
        assert_eq!(low.iter().filter(|x| x.starts_with("-XX:G1HeapRegionSize")).count(), 1);
        assert!(!low.iter().any(|a| a == "-XX:+AlwaysPreTouch" || a.starts_with("-D")));
        // The experimental G1 flags come after the unlock, or Java 8 refuses to start.
        let unlock = low.iter().position(|a| a == "-XX:+UnlockExperimentalVMOptions").unwrap();
        assert!(low.iter().position(|a| a.starts_with("-XX:G1NewSizePercent")).unwrap() > unlock);

        // RLCraft on an 8 GB PC (Java 8): 4 GB, starting at 512 MB, G1 with the light flags.
        let rl = jvm_flags(4096, true, 8, true, false, vec![]);
        assert_eq!(&rl[..2], ["-Xmx4096M", "-Xms512M"]);
        assert!(has(&rl, "-XX:G1HeapRegionSize=4M"));
        // ZGC was chosen, but a low-end PC keeps G1GC; a bigger PC gets ZGC on Java 21.
        assert!(has(&jvm_flags(4096, true, 21, true, true, vec![]), "-XX:+UseG1GC"));
        assert!(has(&jvm_flags(4096, false, 21, true, true, vec![]), "-XX:+UseZGC"));
        assert_eq!(&jvm_flags(8192, false, 21, false, false, vec![])[..2], ["-Xmx8192M", "-Xms1024M"]);
        // The player's own collector wins, with their arguments last.
        let own = jvm_flags(4096, true, 8, true, false, vec!["-XX:+UseParallelGC".into()]);
        assert_eq!(own, ["-Xmx4096M", "-Xms512M", "-XX:+UseParallelGC"]);
    }

    #[test]
    fn zgc_needs_java_21_and_only_old_javas_get_zgenerational() {
        assert_eq!(zgc_flags(4096, 17), None);
        let j21 = zgc_flags(4096, 21).unwrap();
        assert!(j21.contains(&"-XX:+ZGenerational".to_string()));
        assert!(j21.contains(&"-XX:SoftMaxHeapSize=3468M".to_string()));
        let j25 = zgc_flags(4096, 25).unwrap();
        assert_eq!(j25[0], "-XX:+UseZGC");
        assert!(!j25.iter().any(|a| a.contains("ZGenerational") || a.contains("G1")));
    }

    fn auth(id: &str, name: &str) -> LaunchAuth {
        LaunchAuth { account_id: id.into(), username: name.into(), uuid: String::new(), access_token: "0".into(), user_type: "legacy", xuid: None }
    }

    /// The game arguments of a 1.20+ version JSON, with its quick play rules.
    fn modern_args() -> Vec<Argument> {
        serde_json::from_value(serde_json::json!([
            "--username", "${auth_player_name}",
            { "rules": [{ "action": "allow", "features": { "is_quick_play_multiplayer": true } }], "value": ["--quickPlayMultiplayer", "${quickPlayMultiplayer}"] },
            { "rules": [{ "action": "allow", "features": { "is_quick_play_singleplayer": true } }], "value": ["--quickPlaySingleplayer", "${quickPlaySingleplayer}"] }
        ]))
        .unwrap()
    }

    #[test]
    fn joining_on_new_versions_uses_quick_play() {
        let to = Target::Server("play.example.org:25570".into());
        let game = with_target(expand(&modern_args(), &launch_features(Some(&to))), Some(&to), "1.21.1").unwrap();
        assert_eq!(game, ["--username", "${auth_player_name}", "--quickPlayMultiplayer", "${quickPlayMultiplayer}"]);
        assert!(!game.contains(&"--server".to_string()));
    }

    #[test]
    fn no_server_means_no_join_arguments() {
        let game = with_target(expand(&modern_args(), &launch_features(None)), None, "1.21.1").unwrap();
        assert_eq!(game, ["--username", "${auth_player_name}"]);
    }

    #[test]
    fn worlds_open_with_quick_play() {
        let to = Target::World("New World (2)".into());
        let game = with_target(expand(&modern_args(), &launch_features(Some(&to))), Some(&to), "1.21.1").unwrap();
        assert_eq!(game, ["--username", "${auth_player_name}", "--quickPlaySingleplayer", "${quickPlaySingleplayer}"]);
        // Versions without quick play can't open a world from outside the game.
        let legacy = vec!["--username".to_string(), "${auth_player_name}".to_string()];
        assert!(with_target(legacy, Some(&to), "1.12.2").is_err());
    }

    #[test]
    fn joining_old_versions_uses_server_and_port() {
        let legacy = vec!["--username".to_string(), "${auth_player_name}".to_string()];
        let join = |addr: &str| with_target(legacy.clone(), Some(&Target::Server(addr.into())), "1.12.2").unwrap()[2..].to_vec();
        assert_eq!(join("play.example.org:25570"), ["--server", "play.example.org", "--port", "25570"]);
        assert_eq!(join("play.example.org"), ["--server", "play.example.org", "--port", "25565"]);
        assert_eq!(join("[2001:db8::1]:25580"), ["--server", "2001:db8::1", "--port", "25580"]);
        assert_eq!(join("[::1]"), ["--server", "::1", "--port", "25565"]);
        assert_eq!(join("2001:db8::1"), ["--server", "2001:db8::1", "--port", "25565"]);
    }

    /// A jar holding native libraries, a text file and a signature, like LWJGL's.
    fn natives_jar(path: &std::path::Path, files: &[(&str, &[u8])]) {
        use std::io::Write;
        let mut w = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
        for (name, data) in files {
            w.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            w.write_all(data).unwrap();
        }
        w.finish().unwrap();
    }

    #[test]
    fn natives_are_unpacked_once_and_again_when_anything_changed() {
        let dir = std::env::temp_dir().join(format!("resin-natives-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let (jar, other, natives) = (dir.join("lwjgl-natives.jar"), dir.join("glfw-natives.jar"), dir.join("natives"));
        natives_jar(&jar, &[("windows/x64/org/lwjgl/lwjgl.dll", b"lwjgl"), ("META-INF/SIG.dll", b"no"), ("readme.txt", b"no"), ("skip/me.dll", b"no")]);
        natives_jar(&other, &[("glfw.dll", b"glfw"), ("libglfw.so", b"so")]);
        let extract = vec![(jar.clone(), vec!["skip/".to_string()]), (other.clone(), vec![])];
        let listing = |d: &std::path::Path| {
            let mut names: Vec<String> = std::fs::read_dir(d).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n != UNPACKED).collect();
            names.sort();
            names
        };
        let written = |name: &str| std::fs::metadata(natives.join(name)).unwrap().modified().unwrap();

        // Only the libraries, flat, without what the jar says to leave out.
        unpack_natives(&natives, &extract).unwrap();
        assert_eq!(listing(&natives), ["glfw.dll", "libglfw.so", "lwjgl.dll"]);
        assert_eq!(std::fs::read(natives.join("lwjgl.dll")).unwrap(), b"lwjgl");

        // Nothing changed: the files aren't written again.
        let first = written("lwjgl.dll");
        std::thread::sleep(Duration::from_millis(30));
        unpack_natives(&natives, &extract).unwrap();
        assert_eq!(written("lwjgl.dll"), first, "left as it was");

        // A library changed, went missing, or something else turned up: all unpacked afresh.
        std::fs::write(natives.join("lwjgl.dll"), b"LWJGL").unwrap();
        unpack_natives(&natives, &extract).unwrap();
        assert_eq!(std::fs::read(natives.join("lwjgl.dll")).unwrap(), b"lwjgl");
        std::fs::remove_file(natives.join("glfw.dll")).unwrap();
        unpack_natives(&natives, &extract).unwrap();
        assert_eq!(listing(&natives), ["glfw.dll", "libglfw.so", "lwjgl.dll"]);
        std::fs::write(natives.join("left-over.dll"), b"old version").unwrap();
        unpack_natives(&natives, &extract).unwrap();
        assert_eq!(listing(&natives), ["glfw.dll", "libglfw.so", "lwjgl.dll"]);

        // Another set of jars (the instance's version changed), or a jar that was downloaded again.
        let before = written("glfw.dll");
        std::thread::sleep(Duration::from_millis(30));
        unpack_natives(&natives, &extract[1..]).unwrap();
        assert_eq!(listing(&natives), ["glfw.dll", "libglfw.so"]);
        assert_ne!(written("glfw.dll"), before);
        std::thread::sleep(Duration::from_millis(30));
        natives_jar(&other, &[("glfw.dll", b"glfw 2")]);
        unpack_natives(&natives, &extract[1..]).unwrap();
        assert_eq!(listing(&natives), ["glfw.dll"]);
        assert_eq!(std::fs::read(natives.join("glfw.dll")).unwrap(), b"glfw 2");

        // A jar that's gone is an error, as before.
        std::fs::remove_file(&other).unwrap();
        assert!(unpack_natives(&natives, &extract[1..]).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn knows_when_the_game_says_it_stops() {
        assert!(says_stopping("[10:49:28] [Render thread/INFO]: Stopping!"));
        assert!(says_stopping("[10:49:28] [Client thread/INFO]: Stopping!\r"));
        // A server or a mod saying something like it isn't the game closing.
        assert!(!says_stopping("[10:49:28] [Server thread/INFO]: Stopping!"));
        assert!(!says_stopping("[10:49:28] [Server thread/INFO]: Stopping server"));
        assert!(!says_stopping("[10:49:28] [Render thread/INFO]: Stopping! (not yet)"));
        assert!(!says_stopping("Stopping!"));
    }

    #[test]
    fn runs_take_free_slots_one_per_account() {
        let inst = "test-runs-slots";
        assert_eq!(reserve(inst, &auth("a", "Alex")).unwrap(), 1);
        assert!(reserve(inst, &auth("a", "Alex")).is_err(), "the same account can't play one instance twice");
        assert_eq!(reserve(inst, &auth("b", "Steve")).unwrap(), 2);
        assert_eq!(run_id(inst, 1), inst);
        assert_eq!(run_id(inst, 2), format!("{inst}~2"));
        // Still preparing: listed as runs, but not as a running game.
        assert_eq!(runs().iter().filter(|r| r.instance_id == inst).count(), 2);
        assert!(!running_instances().contains(&inst.to_string()));
        release(inst, 1);
        assert_eq!(reserve(inst, &auth("c", "Kai")).unwrap(), 1, "a freed slot is reused");
        release(inst, 1);
        release(inst, 2);
        assert!(runs().iter().all(|r| r.instance_id != inst));
    }
}
