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

use super::client::{FmchClient, FmchError, UPLOAD_MAX};
use crate::core::events::Task;
use crate::core::fsutil::{read_json, write_json};
use crate::core::net::{hash_file, HashAlgo};
use crate::core::types::LoaderType;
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
    let mc = &inst.mc_version;
    match inst.loader {
        LoaderType::Fabric => {
            let loader = match inst.loader_version.clone().filter(|v| !v.is_empty()) {
                Some(v) => v,
                None => crate::game::loaders::latest_loader(LoaderType::Fabric, mc).await?,
            };
            crate::server::installers::fabric(mc, &loader, work, task).await?;
            tokio::fs::rename(work.join("server.jar"), work.join(VANILLA_JAR)).await?;
            tokio::fs::rename(work.join("fabric-server-launch.jar"), work.join("server.jar")).await?;
            tokio::fs::write(work.join("fabric-server-launcher.properties"), fabric_properties()).await?;
            Ok("fabric".into())
        }
        _ => {
            crate::server::installers::vanilla_jar(mc, &work.join("server.jar"), task).await?;
            Ok("vanilla".into())
        }
    }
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
}
