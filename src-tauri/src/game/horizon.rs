//! Horizon (playhorizon.dev), a Rust rewrite of the Java Edition client, as an instance. Horizon's Launch API
//! (docs/api/launch.md in its repository) says how another launcher starts it: ask the build what it takes
//! (`--launch-api`), then run `horizon-client` with a folder per instance and the account's session on its standard
//! input. Horizon ships only its rolling `nightly` build and deletes dated builds after a week, so this follows
//! `nightly` and keeps the copy it has when Horizon's site can't be reached or an update fails. Builds come from
//! Horizon's own download site (dl.playhorizon.dev): its GitHub account (horizon-rust) was gone on 2026-12-03. Each build is prepared once,
//! by its own `horizon-prepare`, from Mojang's files in the launcher's folders (they're laid out like the official
//! launcher's), and shared by every Horizon instance. Hosted Horizon servers keep their own copy (installers.rs).

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use anyhow::{anyhow, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::core::events::Task;
use crate::core::net::{download_all, fetch_text, DownloadItem, Hash};
use crate::core::paths;
use crate::core::types::Instance;
use crate::err_tr;
use crate::player::accounts::LaunchAuth;
use crate::server::installers::{java_for, make_executable, run_tool, unpack_tar, unpack_zip};

use super::java::hidden_command;
use super::launch::Target;
use super::mojang::{asset_items, client_jar, get_vanilla_version, plain, resolve_libraries};

/// Horizon's download site: `nightly/` holds the newest build's archives, `SHA256SUMS` and `sdk.json`, which names the
/// build. A dated folder (`nightly-2026-11-22/`) keeps only its `sdk.json` and `SHA256SUMS`, not the archives.
const DL: &str = "https://dl.playhorizon.dev";
/// The one channel Horizon ships.
pub const NIGHTLY: &str = "nightly";
/// Written last, once a build is prepared: only such a build is used.
const CURRENT_FILE: &str = "current.txt";
const LOCK_FILE: &str = "research-lock.json";
const SDK_FILE: &str = "sdk.json";
const SUMS_FILE: &str = "SHA256SUMS";
/// The options ResinCraft can't start the game without.
const REQUIRED_OPTIONS: [&str; 4] = ["--resources", "--game-dir", "--home", "--session-stdin"];

/// A prepared build.
#[derive(Debug, Clone)]
pub struct Build {
    pub id: String,
    /// The folder holding the programs.
    pub root: PathBuf,
    /// The Minecraft version this build is pinned to.
    pub mc: String,
}

impl Build {
    pub(crate) fn client(&self) -> PathBuf {
        self.root.join(if cfg!(windows) { "horizon-client.exe" } else { "horizon-client" })
    }
    pub(crate) fn resources(&self) -> PathBuf {
        resources(&self.root, &self.mc)
    }
}

pub fn resources(root: &Path, mc: &str) -> PathBuf {
    root.join(".local").join("horizon-client").join(mc)
}

fn builds_dir() -> PathBuf {
    paths::root().join("horizon-builds")
}

/// A hosted server's archive and game program. Windows and macOS have only the full game (it runs without a window as
/// a server); Linux has a build without its sound and controller libraries.
pub fn server_archive(os: &str, arch: &str) -> Option<(&'static str, &'static str)> {
    match (os, arch) {
        ("windows", "x86_64") => Some(("horizon-windows-x64.zip", "horizon-client.exe")),
        ("linux", "x86_64") => Some(("horizon-server-linux-x86_64.tar.gz", "horizon-engine")),
        ("macos", "aarch64") => Some(("horizon-macos-arm64.zip", "horizon-client")),
        _ => None,
    }
}

/// The game's archive, for playing.
pub fn client_archive(os: &str, arch: &str) -> Option<&'static str> {
    match (os, arch) {
        ("windows", "x86_64") => Some("horizon-windows-x64.zip"),
        ("linux", "x86_64") => Some("horizon-linux-x86_64.tar.gz"),
        ("macos", "aarch64") => Some("horizon-macos-arm64.zip"),
        _ => None,
    }
}

/// The newest build on Horizon's download site, with the checksums of its archives.
#[derive(Debug, Clone)]
pub struct Release {
    folder: String,
    /// The Minecraft version the build is pinned to.
    pub mc: String,
    sums: Vec<(String, String)>,
}

impl Release {
    fn url(&self, name: &str) -> String {
        format!("{DL}/{}/{name}", self.folder)
    }
    fn sha256(&self, name: &str) -> Option<String> {
        self.sums.iter().find(|(n, _)| n == name).map(|(_, h)| h.clone())
    }
}

/// `SHA256SUMS` lines: "<hash>  <file>".
pub fn parse_sums(text: &str) -> Vec<(String, String)> {
    text.lines()
        .filter_map(|l| {
            let (hash, name) = l.trim().split_once(char::is_whitespace)?;
            let name = name.trim().trim_start_matches('*');
            (hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit()) && !name.is_empty()).then(|| (name.to_string(), hash.to_lowercase()))
        })
        .collect()
}

/// A build's id and Minecraft version from its sdk.json: date 2026-11-22 and commit f1bb66f… are
/// nightly-2026-11-22-f1bb66f, as Horizon's own tools name it.
pub fn read_sdk(sdk: &str) -> Option<(String, String)> {
    let v: Value = serde_json::from_str(sdk).ok()?;
    let date = v.pointer("/build/date")?.as_str()?.trim();
    let commit = v.pointer("/build/commit")?.as_str()?.trim();
    let mc = v.pointer("/build/game")?.as_str()?.trim();
    let commit = commit.get(..7).unwrap_or(commit);
    let ok = date.len() == 10 && date.chars().all(|c| c.is_ascii_digit() || c == '-') && !commit.is_empty() && commit.chars().all(|c| c.is_ascii_hexdigit()) && !mc.is_empty();
    ok.then(|| (format!("nightly-{date}-{}", commit.to_lowercase()), mc.to_string()))
}

/// The build in one folder of the download site, and its id.
async fn release_in(folder: &str) -> Result<(Release, String)> {
    let sdk = fetch_text(&format!("{DL}/{folder}/{SDK_FILE}")).await?;
    let (id, mc) = read_sdk(&sdk).ok_or_else(|| anyhow!("Couldn't read which Horizon build is in {folder}"))?;
    let sums = parse_sums(&fetch_text(&format!("{DL}/{folder}/{SUMS_FILE}")).await?);
    Ok((Release { folder: folder.to_string(), mc, sums }, id))
}

/// The Minecraft version a build is pinned to, from its research-lock.json.
pub fn mc_in_lock(lock: &str) -> Option<String> {
    serde_json::from_str::<Value>(lock).ok()?.pointer("/minecraft/version")?.as_str().map(str::to_string)
}

/// The newest build and its id. If `nightly` moves on during a download, the checksum stops it.
pub async fn latest() -> Result<(Release, String)> {
    release_in(NIGHTLY).await.map_err(|_| unreachable())
}

fn unreachable() -> anyhow::Error {
    anyhow!("Horizon's download site (dl.playhorizon.dev) can't be reached")
}

/// The newest build installed: the one `current.txt` names, else the newest prepared one in the folder.
async fn installed() -> Option<Build> {
    if let Ok(id) = tokio::fs::read_to_string(builds_dir().join(CURRENT_FILE)).await {
        if let Some(b) = installed_build(id.trim()).await {
            return Some(b);
        }
    }
    let mut ids = Vec::new();
    let mut dir = tokio::fs::read_dir(builds_dir()).await.ok()?;
    while let Ok(Some(e)) = dir.next_entry().await {
        let id = e.file_name().to_string_lossy().to_string();
        if tag_of(&id).is_some() {
            ids.push(id);
        }
    }
    // nightly-2026-11-05-…: the date sorts them.
    ids.sort_by(|a, b| b.cmp(a));
    for id in ids {
        if let Some(b) = installed_build(&id).await {
            return Some(b);
        }
    }
    None
}

/// The newest installed build's horizon-ctl (for the MCP server's list of Horizon tools), without downloading anything.
pub async fn installed_ctl() -> Option<PathBuf> {
    installed().await.map(|b| super::horizon_agent::ctl_next_to(&b.client()))
}

/// The id of the newest build installed, without asking GitHub.
pub async fn current_id() -> Option<String> {
    installed().await.map(|b| b.id)
}

/// A build that's downloaded and prepared.
async fn installed_build(id: &str) -> Option<Build> {
    let root = find_root(&builds_dir().join(id)).await?;
    let mc = mc_in_lock(&tokio::fs::read_to_string(root.join(LOCK_FILE)).await.ok()?)?;
    resources(&root, &mc).is_dir().then(|| Build { id: id.to_string(), root, mc })
}

/// The dated release a build comes from: nightly-2026-11-04-3fb4c31 is in nightly-2026-11-04.
pub fn tag_of(id: &str) -> Option<String> {
    let rest = id.strip_prefix("nightly-")?;
    let (date, commit) = rest.rsplit_once('-')?;
    (date.len() == 10 && !commit.is_empty() && commit.chars().all(|c| c.is_ascii_hexdigit())).then(|| format!("nightly-{date}"))
}

/// A build a player can pick for an instance.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildInfo {
    pub id: String,
    /// The day it was built (2026-11-04).
    pub date: String,
    pub commit: String,
    pub installed: bool,
    /// Still on Horizon's download site: Horizon deletes dated builds after a week, and an installed one keeps working.
    pub available: bool,
}

fn info(id: &str, installed: bool, available: bool) -> Option<BuildInfo> {
    let rest = id.strip_prefix("nightly-")?;
    let (date, commit) = rest.rsplit_once('-')?;
    Some(BuildInfo { id: id.to_string(), date: date.to_string(), commit: commit.to_string(), installed, available })
}

/// The newest build on Horizon's download site and the ones installed here, newest first. The site doesn't list its
/// dated builds, so older ones show only once installed.
pub async fn builds() -> Result<Vec<BuildInfo>> {
    let mut have = Vec::new();
    if let Ok(mut dir) = tokio::fs::read_dir(builds_dir()).await {
        while let Ok(Some(e)) = dir.next_entry().await {
            let id = e.file_name().to_string_lossy().to_string();
            if tag_of(&id).is_some() && installed_build(&id).await.is_some() {
                have.push(id);
            }
        }
    }
    let online: Vec<String> = match latest().await {
        Ok((_, id)) => vec![id],
        Err(e) if have.is_empty() => return Err(e),
        Err(_) => Vec::new(),
    };
    let mut all: Vec<BuildInfo> = online.iter().filter_map(|id| info(id, have.contains(id), true)).collect();
    all.extend(have.iter().filter(|id| !online.contains(id)).filter_map(|id| info(id, true, false)));
    all.sort_by(|a, b| b.date.cmp(&a.date).then_with(|| b.id.cmp(&a.id)));
    all.dedup_by(|a, b| a.id == b.id);
    Ok(all)
}

/// The Minecraft version Horizon plays now: the installed build's, else the one the rolling release pins.
pub async fn minecraft() -> Result<String> {
    if let Some(b) = installed().await {
        return Ok(b.mc);
    }
    let sdk = fetch_text(&format!("{DL}/{NIGHTLY}/{SDK_FILE}"))
        .await
        .map_err(|_| anyhow!("No Horizon build is installed, and Horizon's download site (dl.playhorizon.dev) can't be reached"))?;
    read_sdk(&sdk).map(|(_, mc)| mc).ok_or_else(|| anyhow!("Couldn't read which Minecraft version Horizon needs"))
}

async fn find_root(dir: &Path) -> Option<PathBuf> {
    let dir = dir.to_path_buf();
    tokio::task::spawn_blocking(move || {
        let mut locks = Vec::new();
        crate::server::installers::find_files(&dir, LOCK_FILE, 2, &mut locks);
        locks.into_iter().next().and_then(|l| l.parent().map(Path::to_path_buf))
    })
    .await
    .ok()
    .flatten()
}

/// Downloads a build's archive into `dir` and unpacks it there.
pub async fn fetch(release: &Release, name: &str, dir: &Path, task: &Arc<Task>) -> Result<()> {
    tokio::fs::create_dir_all(dir).await?;
    let sha = release.sha256(name).ok_or_else(|| anyhow!("Horizon's newest build has no {name}"))?;
    let file = dir.join(name);
    let item = DownloadItem::new(release.url(name), &file).hash(Some(Hash::sha256(sha)));
    download_all(vec![item], 1, task.counter("Downloading Horizon")).await?;
    task.update("Unpacking Horizon…", None);
    if name.ends_with(".zip") {
        unpack_zip(&file, dir, "Horizon").await?;
    } else {
        unpack_tar(&file, dir).await?;
    }
    let _ = tokio::fs::remove_file(&file).await;
    Ok(())
}

/// Runs an unpacked build's horizon-prepare on the Minecraft version it's pinned to, from Mojang's files in the
/// launcher's own folders. Returns the build's folder and that version.
pub async fn prepare(dir: &Path, owner: Option<String>, task: &Arc<Task>) -> Result<(PathBuf, String)> {
    let root = find_root(dir).await.ok_or_else(|| anyhow!("Horizon's download has no {LOCK_FILE}"))?;
    let mc = mc_in_lock(&tokio::fs::read_to_string(root.join(LOCK_FILE)).await?).ok_or_else(|| anyhow!("Couldn't read which Minecraft version Horizon needs"))?;

    task.update(format!("Downloading Minecraft {mc}…"), None);
    let vanilla = get_vanilla_version(&mc).await?;
    let mut items = vec![client_jar(&vanilla)?];
    items.extend(resolve_libraries(&vanilla).into_iter().map(|l| l.item));
    download_all(items, 8, task.counter("Downloading Minecraft")).await?;
    download_all(asset_items(&vanilla).await?.items, 16, task.counter("Downloading assets")).await?;
    let server_jar = paths::cache().join("server-installers").join(format!("horizon-server-{mc}.jar"));
    crate::server::installers::vanilla_jar(&mc, &server_jar, task).await?;

    let java = java_for(vanilla.java_major(), owner, &mc).await?;
    let java_home = Path::new(&java).parent().and_then(Path::parent).map(Path::to_path_buf);
    let tool = root.join(if cfg!(windows) { "horizon-prepare.exe" } else { "horizon-prepare" });
    make_executable(&tool).await?;
    let args = vec!["--prepare".to_string(), "--server-jar".into(), plain(&server_jar), "--minecraft-dir".into(), plain(&paths::root()), "--root".into(), plain(&root)];
    run_tool(&plain(&tool), &args, &root, task, "Horizon", java_home.as_deref().map(|h| ("JAVA_HOME", h))).await?;
    let _ = tokio::fs::remove_file(&server_jar).await;
    if !resources(&root, &mc).is_dir() {
        return Err(anyhow!("Preparing Horizon finished without its resources"));
    }
    Ok((root, mc))
}

/// Downloads and prepares a build. `newest` marks it as the one instances that follow nightly use.
async fn install(release: &Release, id: &str, newest: bool, owner: Option<String>, task: &Arc<Task>) -> Result<Build> {
    let name = client_archive(std::env::consts::OS, std::env::consts::ARCH).ok_or_else(|| anyhow!("Horizon has no build for this computer"))?;
    let dir = builds_dir().join(id);
    let _ = tokio::fs::remove_dir_all(&dir).await;
    let done: Result<(PathBuf, String)> = async {
        fetch(release, name, &dir, task).await?;
        prepare(&dir, owner, task).await
    }
    .await;
    let (root, mc) = match done {
        Ok(d) => d,
        Err(e) => {
            let _ = tokio::fs::remove_dir_all(&dir).await;
            return Err(e);
        }
    };
    make_executable(&root.join("horizon-client")).await?;
    if newest {
        tokio::fs::write(builds_dir().join(CURRENT_FILE), id).await?;
    }
    Ok(Build { id: id.to_string(), root, mc })
}

/// The newest build, installed if it has to be. Whatever goes wrong while updating, the copy that's there stays in use.
pub async fn ensure_build(owner: Option<String>, task: &Arc<Task>) -> Result<Build> {
    let have = installed().await;
    let (release, id) = match latest().await {
        Ok(l) => l,
        Err(e) => return have.ok_or(e),
    };
    if let Some(b) = have.as_ref().filter(|b| b.id == id) {
        return Ok(b.clone());
    }
    match install(&release, &id, true, owner, task).await {
        Ok(new) => {
            // A game that's still running holds its files: that copy goes next time. A build an instance is set to
            // stays.
            if let Some(old) = have.filter(|o| o.id != new.id) {
                if !pinned_builds().await.contains(&old.id) {
                    let _ = tokio::fs::remove_dir_all(builds_dir().join(&old.id)).await;
                }
            }
            Ok(new)
        }
        Err(e) => match have {
            Some(old) => {
                eprintln!("[horizon] keeping {}: {e:#}", old.id);
                Ok(old)
            }
            None => Err(e),
        },
    }
}

/// The builds instances are set to (their loader version), not the newest.
async fn pinned_builds() -> Vec<String> {
    let list = crate::core::instances::list().await.unwrap_or_default();
    list.into_iter().filter(|i| i.loader == crate::core::types::LoaderType::Horizon).filter_map(|i| i.loader_version).filter(|v| !v.is_empty()).collect()
}

/// One build an instance is set to, installed if it has to be.
pub async fn ensure_pinned(id: &str, owner: Option<String>, task: &Arc<Task>) -> Result<Build> {
    if let Some(b) = installed_build(id).await {
        return Ok(b);
    }
    // Only the newest build can be downloaded: dated folders keep no archives.
    let gone = || err_tr!("horizon.buildGone", "Horizon build {build} isn't on playhorizon.dev any more (Horizon deletes builds after a week). Pick another build in the instance's settings.", build = id);
    let (release, found) = latest().await.map_err(|_| gone())?;
    if found != id {
        return Err(gone());
    }
    install(&release, id, false, owner, task).await
}

/// Forgets the installed builds, so the next start installs the newest again.
pub async fn forget_builds() {
    let _ = tokio::fs::remove_dir_all(builds_dir()).await;
}

#[derive(Deserialize)]
struct ApiOption {
    name: String,
}
#[derive(Deserialize)]
struct ApiReply {
    launch_api: String,
    #[serde(default)]
    options: Vec<ApiOption>,
}

/// What a build says it takes, or why ResinCraft can't start it.
pub fn read_launch_api(reply: &str) -> Result<Vec<String>, String> {
    let api: ApiReply = serde_json::from_str(reply.trim()).map_err(|_| "its --launch-api reply couldn't be read".to_string())?;
    let options: Vec<String> = api.options.into_iter().map(|o| o.name).collect();
    match REQUIRED_OPTIONS.iter().find(|o| !options.iter().any(|have| have == *o)) {
        Some(missing) => Err(format!("Launch API {} doesn't offer {missing}", api.launch_api)),
        None => Ok(options),
    }
}

fn launch_api_error(why: &str) -> anyhow::Error {
    err_tr!("horizon.launchApi", "This Horizon build can't be started from ResinCraft ({why}). Try again after Horizon's next nightly build, or update ResinCraft.", why = why)
}

/// Asks the build what it takes, as the Launch API says to before every start.
pub async fn launch_options(exe: &Path) -> Result<Vec<String>> {
    let mut cmd = hidden_command(&plain(exe));
    cmd.arg("--launch-api").stdin(std::process::Stdio::null()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped()).kill_on_drop(true);
    let out = tokio::time::timeout(Duration::from_secs(30), cmd.output()).await.map_err(|_| launch_api_error("--launch-api didn't answer"))?;
    let out = out.map_err(|e| launch_api_error(&e.to_string()))?;
    if !out.status.success() {
        return Err(launch_api_error(&format!("--launch-api exited with {}", out.status)));
    }
    read_launch_api(&String::from_utf8_lossy(&out.stdout)).map_err(|why| launch_api_error(&why))
}

/// The game's arguments. Options a build doesn't list are left out: it would refuse them.
pub fn game_args(options: &[String], resources: &Path, game_dir: &Path, width: u32, height: u32, target: Option<&Target>) -> Vec<String> {
    let has = |name: &str| options.iter().any(|o| o == name);
    let mut args = vec!["--resources".to_string(), plain(resources), "--game-dir".into(), plain(game_dir), "--home".into(), plain(game_dir)];
    for (name, value) in [("--width", width), ("--height", height)] {
        if has(name) {
            args.extend([name.to_string(), value.to_string()]);
        }
    }
    match target {
        Some(Target::Server(address)) if has("--quickPlayMultiplayer") => args.extend(["--quickPlayMultiplayer".to_string(), address.clone()]),
        Some(Target::World(world)) if has("--quickPlaySingleplayer") => args.extend(["--quickPlaySingleplayer".to_string(), world.clone()]),
        _ => {}
    }
    args.push("--session-stdin".to_string());
    args
}

/// The account the game joins online-mode servers with, for its standard input: never on its command line.
pub fn session_json(auth: &LaunchAuth) -> String {
    let mut session = json!({ "name": auth.username, "uuid": auth.uuid, "access_token": auth.access_token, "user_type": "msa" });
    if let Some(xuid) = &auth.xuid {
        session["xuid"] = json!(xuid);
    }
    session.to_string()
}

/// Horizon's rule for every launcher: it starts only for a signed-in Microsoft account that owns Java Edition.
/// `launch_auth_for` has already turned away accounts that don't own it.
pub fn check_owner(auth: &LaunchAuth) -> Result<()> {
    if auth.user_type == "msa" {
        return Ok(());
    }
    Err(err_tr!("horizon.needsOwner", "Horizon only starts for a Microsoft account that owns Minecraft: Java Edition. {name} is an offline account: switch to your Microsoft account to play.", name = auth.username))
}

/// The build an instance plays: the one it is set to, else the newest (installed if it has to be).
pub async fn build_for(inst: &Instance, task: &Arc<Task>) -> Result<Build> {
    match inst.loader_version.as_deref().filter(|v| !v.is_empty()) {
        Some(id) => ensure_pinned(id, Some(inst.id.clone()), task).await,
        None => ensure_build(Some(inst.id.clone()), task).await,
    }
}

/// The newest build for an instance, and how to start it. The instance follows the Minecraft version of the build.
/// With native mods, it plays the game built with them (`horizon_native`), from the same game folder.
/// `control`: the agent-control endpoint when assistants may play (horizon_agent.rs); a build that offers no control
/// option starts without it.
pub async fn prepare_launch(inst: &Instance, width: u32, height: u32, target: Option<&Target>, control: Option<&Path>, task: &Arc<Task>) -> Result<(String, Vec<String>)> {
    let build = build_for(inst, task).await?;
    if build.mc != inst.mc_version {
        crate::core::instances::update(&inst.id, json!({ "mcVersion": build.mc })).await?;
    }
    let (exe, res) = match super::horizon_native::for_launch(inst, &build).await? {
        Some(dir) => (super::horizon_native::client(&dir), resources(&dir, &build.mc)),
        None => (build.client(), build.resources()),
    };
    let options = launch_options(&exe).await?;
    let game_dir = paths::game_dir(&inst.id);
    tokio::fs::create_dir_all(&game_dir).await.context("Couldn't make the game folder")?;
    let mut args = game_args(&options, &res, &game_dir, width, height, target);
    if let Some((control, _)) = control.and_then(|e| super::horizon_agent::control_args(&options, e)) {
        args.extend(control);
    }
    Ok((plain(&exe), args))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn auth(user_type: &'static str, xuid: Option<&str>) -> LaunchAuth {
        LaunchAuth { account_id: "a".into(), username: "Alex".into(), uuid: "069a79f444e94726a5befca90e38aaf5".into(), access_token: "t".into(), user_type, xuid: xuid.map(str::to_string) }
    }

    #[test]
    fn sdk_json_names_a_build() {
        let sdk = r#"{"schema":1,"build":{"commit":"f1bb66f353cf67f2aa4665293fc75c8d91186fc7","game":"26.3","date":"2026-11-22"}}"#;
        assert_eq!(read_sdk(sdk), Some(("nightly-2026-11-22-f1bb66f".to_string(), "26.3".to_string())));
        assert_eq!(read_sdk(r#"{"build":{"commit":"f1bb66f","game":"26.3","date":"../evil/.."}}"#), None);
        assert_eq!(read_sdk(r#"{"build":{"commit":"zzzz","game":"26.3","date":"2026-11-22"}}"#), None);
        assert_eq!(read_sdk("not json"), None);
    }

    #[test]
    fn checksums_name_each_archive() {
        let sums = parse_sums("479c3b70c2a7f2b83b86489d6686d6ce5a9dad7334ac3349eb383c6d637adfe5  horizon-windows-x64.zip
bad line

");
        assert_eq!(sums, vec![("horizon-windows-x64.zip".to_string(), "479c3b70c2a7f2b83b86489d6686d6ce5a9dad7334ac3349eb383c6d637adfe5".to_string())]);
    }

    #[test]
    fn a_build_is_in_its_dated_release() {
        assert_eq!(tag_of("nightly-2026-11-04-3fb4c31").as_deref(), Some("nightly-2026-11-04"));
        assert_eq!(tag_of("nightly-3fb4c31"), None);
        assert_eq!(tag_of("nightly-2026-11-04-zz"), None);
        let b = info("nightly-2026-11-04-3fb4c31", true, false).unwrap();
        assert_eq!((b.date.as_str(), b.commit.as_str()), ("2026-11-04", "3fb4c31"));
    }

    #[test]
    fn archives_per_computer() {
        assert_eq!(server_archive("windows", "x86_64"), Some(("horizon-windows-x64.zip", "horizon-client.exe")));
        assert_eq!(server_archive("linux", "x86_64"), Some(("horizon-server-linux-x86_64.tar.gz", "horizon-engine")));
        assert_eq!(server_archive("linux", "aarch64"), None);
        assert_eq!(client_archive("linux", "x86_64"), Some("horizon-linux-x86_64.tar.gz"));
        assert_eq!(client_archive("macos", "x86_64"), None);
    }

    #[test]
    fn lock_names_its_minecraft() {
        assert_eq!(mc_in_lock(r#"{"minecraft":{"version":"26.3","manifest_sha1":"x"}}"#).as_deref(), Some("26.3"));
        assert_eq!(mc_in_lock("{}"), None);
    }

    #[test]
    fn launch_api_reply_needs_what_we_pass() {
        let good = r#"{"launch_api":"0.1.0","future":1,"options":[{"name":"--resources","value":"DIR"},{"name":"--game-dir"},{"name":"--home"},{"name":"--session-stdin","value":null}]}"#;
        assert_eq!(read_launch_api(good).unwrap().len(), 4);
        let missing = r#"{"launch_api":"0.2.0","options":[{"name":"--resources"},{"name":"--game-dir"},{"name":"--home"}]}"#;
        assert_eq!(read_launch_api(missing).unwrap_err(), "Launch API 0.2.0 doesn't offer --session-stdin");
        assert!(read_launch_api("Horizon v1").is_err());
    }

    #[test]
    fn game_args_leave_out_what_a_build_refuses() {
        let basic: Vec<String> = REQUIRED_OPTIONS.iter().map(|o| o.to_string()).collect();
        let args = game_args(&basic, Path::new("res"), Path::new("game"), 854, 480, Some(&Target::Server("mc.test:25565".into())));
        assert_eq!(args, ["--resources", "res", "--game-dir", "game", "--home", "game", "--session-stdin"]);
        let mut all = basic;
        all.extend(["--width", "--height", "--quickPlayMultiplayer", "--quickPlaySingleplayer"].map(str::to_string));
        let args = game_args(&all, Path::new("res"), Path::new("game"), 854, 480, Some(&Target::Server("mc.test:25565".into())));
        assert!(args.windows(2).any(|w| w == ["--quickPlayMultiplayer", "mc.test:25565"]));
        assert!(args.windows(2).any(|w| w == ["--width", "854"]));
        let args = game_args(&all, Path::new("res"), Path::new("game"), 854, 480, Some(&Target::World("My World".into())));
        assert!(args.windows(2).any(|w| w == ["--quickPlaySingleplayer", "My World"]));
    }

    #[test]
    fn session_is_the_documented_json() {
        let v: Value = serde_json::from_str(&session_json(&auth("msa", Some("123")))).unwrap();
        assert_eq!((v["name"].as_str(), v["access_token"].as_str(), v["user_type"].as_str(), v["xuid"].as_str()), (Some("Alex"), Some("t"), Some("msa"), Some("123")));
        let v: Value = serde_json::from_str(&session_json(&auth("msa", None))).unwrap();
        assert!(v.get("xuid").is_none());
    }

    #[test]
    fn offline_accounts_are_refused() {
        assert!(check_owner(&auth("msa", None)).is_ok());
        assert!(check_owner(&auth("legacy", None)).is_err());
    }
}
