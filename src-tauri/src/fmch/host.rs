//! Host this instance on FreeMcHosting: the instance's server side (its mods without the client-only ones, and its
//! configs, as `server/create.rs` takes them for a server on this PC) is built in a folder here and uploaded to a new
//! FMCH server through the relay.
//!
//! FMCH starts `server.jar` and nothing else, so only loaders that start from one jar can be hosted there: vanilla,
//! and Fabric (its launcher goes in as `server.jar`, pointing at Minecraft's own jar). Quilt, Forge and NeoForge start
//! from scripts or libraries folders: those are hosted on this PC (the window says so before anything is made).
//!
//! Sync does it again for a server hosted this way (which instance is remembered in fmch-hosted.json): changed files
//! are uploaded over the old ones, and mods the instance no longer has are taken out (not ones added on the server's
//! Mods tab, remote.rs).

use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};

use anyhow::Result;
use serde::Serialize;

use super::client::{FmchClient, FmchError, PowerAction, ServerStatus, UPLOAD_MAX};
use crate::core::events::Task;
use crate::core::fsutil::{read_json, write_json};
use crate::core::net::{hash_file, HashAlgo};
use crate::core::types::{LoaderType, ServerKind};
use crate::core::{instances, paths};

/// Where Fabric's launcher finds Minecraft's own jar once the launcher itself is `server.jar`.
const VANILLA_JAR: &str = "minecraft-server.jar";
/// FMCH server id → the instance it was hosted from.
const HOSTED_FILE: &str = "fmch-hosted.json";

async fn hosted() -> BTreeMap<String, String> {
    read_json(&paths::root().join(HOSTED_FILE)).await.unwrap_or_default()
}

/// The instance FMCH server `id` was hosted from, while that instance is still here.
pub async fn hosted_from(id: &str) -> Option<String> {
    let inst = hosted().await.remove(id)?;
    instances::get(&inst).await.ok().map(|_| inst)
}

async fn remember(id: &str, instance_id: &str) -> Result<()> {
    let mut map = hosted().await;
    map.insert(id.to_string(), instance_id.to_string());
    write_json(&paths::root().join(HOSTED_FILE), &map).await
}

/// What hosting did: how many files went up, the mods left out (client-only, by name) and what the server runs.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hosted {
    pub files: usize,
    pub bytes: u64,
    pub dropped: Vec<String>,
    pub software: String,
    pub version: String,
}

/// True for the loaders FMCH can run from an instance (see the module comment).
pub fn can_host(loader: LoaderType) -> bool {
    matches!(loader, LoaderType::Vanilla | LoaderType::Fabric)
}

/// Builds `instance_id`'s server files and uploads them to FMCH server `id` (a new, empty one). Shown as a task on the
/// instance; Cancel stops it between files.
pub async fn host<C: FmchClient>(c: &C, tok: &str, id: &str, instance_id: &str) -> Result<Hosted> {
    let inst = instances::get(instance_id).await?;
    if !can_host(inst.loader) {
        return Err(crate::err_tr!(
            "fmch.host.unsupported",
            "FreeMcHosting can only run vanilla and Fabric servers made from an instance. Host this {loader} instance on this PC instead.",
            loader = inst.loader.label()
        ));
    }
    let work = paths::cache().join("fmch-host").join(id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect::<String>());
    let _ = tokio::fs::remove_dir_all(&work).await;
    tokio::fs::create_dir_all(&work).await?;
    // What the server will run, for its page at once (the upload takes a while; FMCH only sees server.jar).
    let old = super::remote::remembered(id).await;
    let _ = super::remote::pick(id, if inst.loader == LoaderType::Fabric { "fabric" } else { "vanilla" }, &inst.mc_version).await;
    let title = crate::tr!("fmch.host.title", "Hosting {name} on FreeMcHosting", name = inst.name.clone());
    let result = Task::run(title, Some(inst.id.clone()), |task| {
        let work = work.clone();
        let inst = inst.clone();
        async move {
            task.update(crate::tr!("fmch.host.building", "Building the server files…"), None);
            crate::server::create::fill_instance(&work, &inst, &task).await?;
            let dropped = drop_client_only(&work.join("mods")).await;
            let software = server_jar(&work, &inst, &task).await?;
            let (files, bytes) = upload_all(c, tok, id, &work, &task).await?;
            prune_mods(c, tok, id, &work.join("mods")).await;
            remember(id, &inst.id).await?;
            // What the server runs, for its page (FMCH can't tell: it only sees server.jar).
            let _ = super::remote::pick(id, &software, &inst.mc_version).await;
            Ok(Hosted { files, bytes, dropped, software, version: inst.mc_version.clone() })
        }
    })
    .await;
    let _ = tokio::fs::remove_dir_all(&work).await;
    if result.is_err() {
        // It didn't go on: the server's page goes back to what it said before.
        let _ = super::remote::restore(id, old).await;
    }
    result
}

/// Takes out the mods Modrinth marks as client-only (a server on FMCH can't be fixed up after a crash the way one on
/// this PC is, see server/clientmods.rs). Their names; nothing is taken out when Modrinth can't be asked.
async fn drop_client_only(mods: &Path) -> Vec<String> {
    let mut jars: Vec<(String, PathBuf)> = Vec::new();
    if let Ok(mut rd) = tokio::fs::read_dir(mods).await {
        while let Ok(Some(e)) = rd.next_entry().await {
            let p = e.path();
            if let Ok(h) = hash_file(&p, HashAlgo::Sha1).await {
                jars.push((h, p));
            }
        }
    }
    let hashes: Vec<String> = jars.iter().map(|(h, _)| h.clone()).collect();
    let lookup = tokio::time::timeout(std::time::Duration::from_secs(20), crate::server::create::client_only_sha1s(&hashes)).await;
    let Ok(Ok(found)) = lookup else { return Vec::new() };
    let mut out = Vec::new();
    for (h, p) in jars {
        if let Some(name) = found.get(&h) {
            if tokio::fs::remove_file(&p).await.is_ok() {
                out.push(name.clone());
            }
        }
    }
    out.sort();
    out
}

/// Puts the jar FMCH starts in place as `server.jar`. What the server runs ("vanilla" or "fabric").
async fn server_jar(work: &Path, inst: &crate::core::types::Instance, task: &std::sync::Arc<Task>) -> Result<String> {
    let software = if inst.loader == LoaderType::Fabric { "fabric" } else { "vanilla" };
    software_jar(work, software, &inst.mc_version, inst.loader_version.clone(), task).await?;
    Ok(software.into())
}

/// Puts `software` for Minecraft `mc` in `work` the way FMCH starts it: its jar as `server.jar` (Fabric's launcher, with
/// Minecraft's own jar beside it). The build, when the software has builds.
async fn software_jar(work: &Path, software: &str, mc: &str, loader: Option<String>, task: &std::sync::Arc<Task>) -> Result<Option<String>> {
    if software == "fabric" {
        let loader = match loader.filter(|v| !v.is_empty()) {
            Some(v) => v,
            None => crate::game::loaders::latest_loader(LoaderType::Fabric, mc).await?,
        };
        crate::server::installers::fabric(mc, &loader, work, task).await?;
        tokio::fs::rename(work.join("server.jar"), work.join(VANILLA_JAR)).await?;
        tokio::fs::rename(work.join("fabric-server-launch.jar"), work.join("server.jar")).await?;
        tokio::fs::write(work.join("fabric-server-launcher.properties"), fabric_properties()).await?;
        return Ok(Some(loader));
    }
    let kind = kind_of(software).ok_or_else(|| unsupported(software))?;
    if crate::server::installers::ONE_JAR.contains(&kind) {
        let (jar, build) = crate::server::installers::one_jar(kind, mc, work, task).await?;
        if jar != "server.jar" {
            tokio::fs::rename(work.join(&jar), work.join("server.jar")).await?;
        }
        return Ok(build);
    }
    // Everything else is installed the way a server on this PC is, then made to start from server.jar.
    let mut meta: crate::core::types::ServerMeta = serde_json::from_value(serde_json::json!({
        "id": "fmch-software", "name": "FreeMcHosting", "type": kind, "mcVersion": mc, "memoryMb": 2048, "port": 25565, "createdAt": 0,
        "loaderVersion": loader.filter(|v| !v.is_empty()),
    }))?;
    crate::server::installers::install(&mut meta, work, task).await?;
    let build = meta.loader_version.clone();
    let launch = meta.launch;
    if launch.exe.is_some() {
        return Err(unsupported(software));
    }
    if let Some(args) = launch.args_file {
        // Forge and NeoForge 1.17+ start from run.sh and an @argument file: NeoForged's ServerStarterJar is a
        // server.jar that reads run.sh and starts the server in its own process.
        starter_files(work, &args).await?;
        crate::core::net::download_file(&crate::core::net::DownloadItem::new(SERVER_STARTER, work.join("server.jar"))).await?;
    } else if let Some(jar) = launch.jar {
        match jar.as_str() {
            // Fabric's and Quilt's launchers start Minecraft's own jar, which can't keep the name server.jar.
            "fabric-server-launch.jar" | "quilt-server-launch.jar" => {
                if work.join("server.jar").is_file() {
                    tokio::fs::rename(work.join("server.jar"), work.join(VANILLA_JAR)).await?;
                }
                tokio::fs::rename(work.join(&jar), work.join("server.jar")).await?;
                let props = if jar.starts_with("quilt") { "quilt-server-launcher.properties" } else { "fabric-server-launcher.properties" };
                tokio::fs::write(work.join(props), fabric_properties()).await?;
            }
            "server.jar" => {}
            _ => tokio::fs::rename(work.join(&jar), work.join("server.jar")).await?,
        }
    } else {
        return Err(unsupported(software));
    }
    // The installers' logs stay here.
    let mut rd = tokio::fs::read_dir(work).await?;
    while let Some(e) = rd.next_entry().await? {
        if e.file_name().to_string_lossy().ends_with(".log") {
            let _ = tokio::fs::remove_file(e.path()).await;
        }
    }
    Ok(build)
}

/// NeoForged's ServerStarterJar (MIT): a `server.jar` for Forge 1.17+ and NeoForge, which only start from run.sh.
const SERVER_STARTER: &str = "https://github.com/neoforged/ServerStarterJar/releases/latest/download/server.jar";

/// Makes sure run.sh is there for the starter to read (FreeMcHosting runs Linux): the installer writes it, but one run on
/// Windows may not have, so it's written from the @argument file next to win_args.txt.
async fn starter_files(work: &Path, args_file: &str) -> Result<()> {
    if work.join("run.sh").is_file() {
        return Ok(());
    }
    let unix = args_file.replace("win_args.txt", "unix_args.txt");
    if !work.join(&unix).is_file() {
        anyhow::bail!("The installer didn't leave {unix}, which the server needs to start on FreeMcHosting");
    }
    let jvm = if work.join("user_jvm_args.txt").is_file() { "@user_jvm_args.txt " } else { "" };
    tokio::fs::write(work.join("run.sh"), format!("#!/usr/bin/env sh\n# Written by ResinCraft\njava {jvm}@{unix} \"$@\"\n")).await?;
    Ok(())
}

/// The software an FMCH server can be switched to with `change_software`: every Java Edition server the launcher
/// installs, each made to start from `server.jar` (FMCH starts nothing else). Paper first: FMCH puts it on every new
/// server. Not here: Bedrock Edition servers and Bedrock proxies (FMCH's servers are for Java players), and servers that
/// aren't Java programs (Cuberite, Pumpkin, Horizon).
pub const SWITCHABLE: [&str; 35] = [
    "paper", "purpur", "fabric", "vanilla", "folia", "leaf", "pufferfish", "canvas", "divinemc", "leaves", "aspaper", "pluto", "youer", "legacyfabric",
    "spigot", "craftbukkit", "sponge", "forge", "neoforge", "quilt", "arclight", "mohist", "magma", "catserver", "crucible", "spongeforge", "cardboard",
    "velocity", "velocityctd", "bungeecord", "waterfall", "travertine", "glowstone", "loohplimbo", "nanolimbo",
];

fn kind_of(software: &str) -> Option<ServerKind> {
    if !SWITCHABLE.contains(&software) {
        return None;
    }
    serde_json::from_value(serde_json::Value::String(software.to_string())).ok()
}

fn unsupported(software: &str) -> anyhow::Error {
    crate::err_tr!("fmch.software.unsupported", "The launcher can't put {software} on a FreeMcHosting server.", software = software.to_string())
}

/// What a software switch did.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Switched {
    pub software: String,
    pub version: String,
    pub build: Option<String>,
    /// The server was running, and was started again.
    pub restarted: bool,
}

/// Puts `software` for Minecraft `mc` on FMCH server `id` the way FMCH's own dashboard does (FMCH puts Paper on every
/// new server): the jar is built here and uploaded over `server.jar` through the files API. The world, configs, mods
/// and plugins stay. A running server is stopped first and started again after. The server is no longer synced from
/// an instance (Sync would put the instance's software back).
pub async fn change_software<C: FmchClient>(c: &C, tok: &str, id: &str, software: &str, mc: &str) -> Result<Switched> {
    let software = software.trim().to_ascii_lowercase();
    let mc = mc.trim().to_string();
    if !SWITCHABLE.contains(&software.as_str()) {
        return Err(unsupported(&software));
    }
    if mc.is_empty() {
        anyhow::bail!("No Minecraft version was picked");
    }
    // What the server will run, for its page at once: a new server waits here for FMCH (up to 5 minutes) first.
    let old = super::remote::remembered(id).await;
    let _ = super::remote::pick(id, &software, &mc).await;
    let mut server = match c.server(tok, id).await {
        Ok(s) => s,
        Err(e) => {
            let _ = super::remote::restore(id, old).await;
            return Err(anyhow::Error::from(e));
        }
    };
    // A new server: FMCH is still putting Paper on it, which would overwrite ours (up to 5 minutes).
    for _ in 0..60 {
        if server.status != ServerStatus::Creating {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        server = c.server(tok, id).await.map_err(anyhow::Error::from)?;
    }
    let work = paths::cache().join("fmch-software").join(id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect::<String>());
    let _ = tokio::fs::remove_dir_all(&work).await;
    tokio::fs::create_dir_all(&work).await?;
    let label = software_label(&software);
    let title = crate::tr!("fmch.software.title", "Switching {name} to {software} {version}", name = server.name.clone(), software = label.clone(), version = mc.clone());
    let result = Task::run(title, None, |task| {
        let work = work.clone();
        let software = software.clone();
        let mc = mc.clone();
        async move {
            task.update(crate::tr!("fmch.software.getting", "Getting {software} {version}…", software = label.clone(), version = mc.clone()), None);
            let build = software_jar(&work, &software, &mc, None, &task).await?;
            let running = !matches!(server.status, ServerStatus::Offline | ServerStatus::Creating);
            if running {
                task.update(crate::tr!("fmch.software.stopping", "Stopping the server…"), None);
                c.power(tok, id, PowerAction::Stop).await.map_err(anyhow::Error::from)?;
                wait_offline(c, tok, id).await;
            }
            upload_all(c, tok, id, &work, &task).await?;
            if software != "fabric" {
                // Fabric's leftovers do nothing for other software; best effort (FMCH may not offer deleting yet).
                let _ = c.delete_files(tok, id, "/", &[VANILLA_JAR.to_string(), "fabric-server-launcher.properties".to_string()]).await;
            }
            let _ = super::remote::pick(id, &software, &mc).await;
            forget(id).await;
            if running {
                task.update(crate::tr!("fmch.software.starting", "Starting the server…"), None);
                c.power(tok, id, PowerAction::Start).await.map_err(anyhow::Error::from)?;
            }
            Ok(Switched { software, version: mc, build, restarted: running })
        }
    })
    .await;
    let _ = tokio::fs::remove_dir_all(&work).await;
    if result.is_err() {
        // It didn't go on: the server's page goes back to what it said before.
        let _ = super::remote::restore(id, old).await;
    }
    result
}

/// Waits (up to a minute) for a stopping server to be offline, so its jar isn't replaced while it runs.
async fn wait_offline<C: FmchClient>(c: &C, tok: &str, id: &str) {
    for _ in 0..30 {
        tokio::time::sleep(std::time::Duration::from_secs(2)).await;
        if c.server(tok, id).await.is_ok_and(|s| s.status == ServerStatus::Offline) {
            return;
        }
    }
}

/// The server isn't synced from an instance any more.
async fn forget(id: &str) {
    let mut map = hosted().await;
    if map.remove(id).is_some() {
        let _ = write_json(&paths::root().join(HOSTED_FILE), &map).await;
    }
}

fn software_label(software: &str) -> String {
    if let Some(kind) = kind_of(software) {
        return kind.label().to_string();
    }
    let mut c = software.chars();
    c.next().map(|f| f.to_uppercase().chain(c).collect()).unwrap_or_default()
}

fn fabric_properties() -> String {
    format!("#Written by ResinCraft: Fabric's launcher is server.jar here\nserverJar={VANILLA_JAR}\n")
}

/// Every file under `work`, as (folder on the server, file name, local path): folders first (parents before children).
fn plan(work: &Path) -> Result<(Vec<String>, Vec<(String, String, PathBuf)>)> {
    let mut dirs = Vec::new();
    let mut files = Vec::new();
    let mut stack = vec![(work.to_path_buf(), String::from("/"))];
    while let Some((local, remote)) = stack.pop() {
        let mut entries: Vec<_> = std::fs::read_dir(&local)?.flatten().collect();
        entries.sort_by_key(|e| e.file_name());
        for e in entries {
            let name = e.file_name().to_string_lossy().into_owned();
            let ty = e.file_type()?;
            if ty.is_dir() {
                let sub = if remote == "/" { format!("/{name}") } else { format!("{remote}/{name}") };
                dirs.push(sub.clone());
                stack.push((e.path(), sub));
            } else if ty.is_file() {
                files.push((remote.clone(), name, e.path()));
            }
        }
    }
    dirs.sort_by_key(|d| d.matches('/').count());
    Ok((dirs, files))
}

async fn upload_all<C: FmchClient>(c: &C, tok: &str, id: &str, work: &Path, task: &std::sync::Arc<Task>) -> Result<(usize, u64)> {
    let (dirs, files) = plan(work)?;
    let mut sizes = Vec::with_capacity(files.len());
    for (_, name, p) in &files {
        let len = tokio::fs::metadata(p).await?.len();
        if len > UPLOAD_MAX {
            return Err(crate::err_tr!("fmch.host.tooBig", "{file} is too big to upload to FreeMcHosting.", file = name.clone()));
        }
        sizes.push(len);
    }
    let total: u64 = sizes.iter().sum::<u64>().max(1);
    for d in &dirs {
        let (root, name) = d.rsplit_once('/').unwrap_or(("", d));
        // Already there is fine (FMCH answers an error then).
        let _ = c.mkdir(tok, id, if root.is_empty() { "/" } else { root }, name).await;
    }
    let mut sent = 0u64;
    for ((dir, name, p), len) in files.iter().zip(sizes) {
        task.update(crate::tr!("fmch.host.uploading", "Uploading {file}", file = name.clone()), Some(sent as f64 / total as f64));
        c.upload(tok, id, dir, name, p).await.map_err(anyhow::Error::from)?;
        sent += len;
    }
    Ok((files.len(), sent))
}

/// Mods on the server that the instance doesn't have (any more), except those added on the server's Mods tab. Best
/// effort: a server whose files can't be listed keeps its mods.
async fn prune_mods<C: FmchClient>(c: &C, tok: &str, id: &str, local: &Path) {
    let mut keep: HashSet<String> = super::remote::installed_of(id).await.into_iter().map(|a| a.file).collect();
    if let Ok(mut rd) = tokio::fs::read_dir(local).await {
        while let Ok(Some(e)) = rd.next_entry().await {
            keep.insert(e.file_name().to_string_lossy().into_owned());
        }
    }
    let mut gone = Vec::new();
    let mut page = 1;
    loop {
        let Ok(list) = c.files(tok, id, "/mods", page, 200).await else { return };
        gone.extend(list.entries.iter().filter(|e| !e.dir && e.name.to_lowercase().ends_with(".jar") && !keep.contains(&e.name)).map(|e| e.name.clone()));
        if !list.has_more || page >= 20 {
            break;
        }
        page += 1;
    }
    if !gone.is_empty() {
        let _ = c.delete_files(tok, id, "/mods", &gone).await;
    }
}

/// For `fmch:host`'s caller: an FMCH failure stays one (so the UI can say "relink" and such), anything else as is.
pub fn fmch_error(e: anyhow::Error) -> std::result::Result<FmchError, anyhow::Error> {
    e.downcast::<FmchError>()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn forge_gets_a_run_sh_the_starter_can_read() {
        let dir = std::env::temp_dir().join(format!("resincraft-fmch-starter-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let args = "libraries/net/neoforged/neoforge/21.1.1";
        std::fs::create_dir_all(dir.join(args)).unwrap();
        std::fs::write(dir.join(args).join("unix_args.txt"), b"-p x").unwrap();
        std::fs::write(dir.join("user_jvm_args.txt"), b"").unwrap();
        starter_files(&dir, &format!("{args}/win_args.txt")).await.unwrap();
        let sh = std::fs::read_to_string(dir.join("run.sh")).unwrap();
        assert!(sh.contains(&format!("java @user_jvm_args.txt @{args}/unix_args.txt \"$@\"")), "{sh}");
        // One the installer wrote stays as it is.
        std::fs::write(dir.join("run.sh"), "mine").unwrap();
        starter_files(&dir, &format!("{args}/win_args.txt")).await.unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("run.sh")).unwrap(), "mine");
        // Without unix_args.txt it can't start there.
        std::fs::remove_file(dir.join("run.sh")).unwrap();
        assert!(starter_files(&dir, "libraries/none/win_args.txt").await.is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn plans_folders_before_their_files() {
        let dir = std::env::temp_dir().join(format!("resincraft-fmch-host-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("config/sub")).unwrap();
        std::fs::create_dir_all(dir.join("mods")).unwrap();
        std::fs::write(dir.join("server.jar"), b"x").unwrap();
        std::fs::write(dir.join("mods/a.jar"), b"x").unwrap();
        std::fs::write(dir.join("config/sub/b.toml"), b"x").unwrap();
        let (dirs, files) = plan(&dir).unwrap();
        assert_eq!(dirs, vec!["/config", "/mods", "/config/sub"]);
        let mut got: Vec<String> = files.iter().map(|(d, n, _)| format!("{d}|{n}")).collect();
        got.sort();
        assert_eq!(got, vec!["/config/sub|b.toml", "/mods|a.jar", "/|server.jar"]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn fabric_starts_minecraft_from_its_new_name() {
        assert!(fabric_properties().contains("serverJar=minecraft-server.jar"));
        assert!(can_host(LoaderType::Fabric) && can_host(LoaderType::Vanilla));
        assert!(!can_host(LoaderType::Forge) && !can_host(LoaderType::Quilt));
    }

    #[test]
    fn switches_to_every_java_server_but_not_bedrock_or_native_ones() {
        for s in SWITCHABLE.iter().filter(|s| **s != "fabric") {
            assert!(kind_of(s).is_some(), "{s}");
        }
        for s in ["bedrock", "pocketmine", "nukkit", "geyser", "waterdogpe", "cuberite", "pumpkin", "horizon", "nope"] {
            assert!(kind_of(s).is_none(), "{s}");
        }
        assert_eq!(software_label("purpur"), "Purpur");
        assert_eq!(software_label("neoforge"), "NeoForge");
    }
}
