//! Hosted servers on disk: `<games folder>/servers/<id>/` is the server's own folder (its working directory),
//! with ResinCraft's metadata in `server.json` next to the server files. A server made in another game library
//! (Settings → Storage, another drive) is in `<library>/servers/<id>/` instead; [`dir`] finds it either way.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{OnceLock, RwLock};

use anyhow::{anyhow, bail, Result};
use serde_json::Value;

use crate::core::fsutil::{now_ms, read_json, safe_join, slugify, write_json};
use crate::core::paths;
use crate::core::types::{ServerInfo, ServerMeta};

use super::runtime;

pub fn root() -> PathBuf {
    paths::servers()
}

/// Server id → the servers folder it is in, for servers outside the main games folder.
fn elsewhere() -> &'static RwLock<HashMap<String, PathBuf>> {
    static MAP: OnceLock<RwLock<HashMap<String, PathBuf>>> = OnceLock::new();
    MAP.get_or_init(Default::default)
}

/// A server's folder: in the main games folder, or in the game library it was made in. Ids come from the UI, so
/// only a single plain folder name is accepted.
pub fn dir(id: &str) -> Result<PathBuf> {
    if id.is_empty() || id.starts_with('.') || id.contains(['/', '\\', ':']) {
        bail!("That server no longer exists");
    }
    let main = safe_join(&root(), id)?;
    if main.is_dir() {
        return Ok(main);
    }
    if let Some(folder) = elsewhere().read().unwrap().get(id) {
        if folder.join(id).is_dir() {
            return safe_join(folder, id);
        }
    }
    for folder in crate::core::gamelib::server_roots() {
        if folder.join(id).join("server.json").is_file() {
            elsewhere().write().unwrap().insert(id.to_string(), folder.clone());
            return safe_join(&folder, id);
        }
    }
    Ok(main)
}

/// Makes the folder of a new server `id` in game library `library` (None or "main": the main games folder).
pub fn place_new(id: &str, library: Option<&str>) -> Result<PathBuf> {
    let Some(folder) = crate::core::gamelib::servers_folder(library.unwrap_or_default())? else {
        let dir = dir(id)?;
        std::fs::create_dir_all(&dir)?;
        return Ok(dir);
    };
    let dir = safe_join(&folder, id)?;
    std::fs::create_dir_all(&dir)?;
    elsewhere().write().unwrap().insert(id.to_string(), folder);
    Ok(dir)
}

async fn read_servers(root: &Path, out: &mut Vec<ServerMeta>) -> Result<()> {
    let mut rd = tokio::fs::read_dir(root).await?;
    while let Some(e) = rd.next_entry().await? {
        if e.file_type().await.map(|t| t.is_dir()).unwrap_or(false) {
            if let Some(m) = read_json::<ServerMeta>(&e.path().join("server.json")).await {
                // One entry per id (the main folder's wins, as in `dir`).
                if !out.iter().any(|x| x.id == m.id) {
                    out.push(m);
                }
            }
        }
    }
    Ok(())
}

fn meta_file(id: &str) -> Result<PathBuf> {
    Ok(dir(id)?.join("server.json"))
}

pub async fn get(id: &str) -> Result<ServerMeta> {
    read_json(&meta_file(id)?).await.ok_or_else(|| anyhow!("That server no longer exists"))
}

pub async fn save(meta: &ServerMeta) -> Result<()> {
    write_json(&meta_file(&meta.id)?, meta).await
}

pub async fn list() -> Result<Vec<ServerMeta>> {
    let root = root();
    tokio::fs::create_dir_all(&root).await?;
    let mut out = Vec::new();
    read_servers(&root, &mut out).await?;
    for folder in crate::core::gamelib::server_roots() {
        let _ = read_servers(&folder, &mut out).await;
    }
    out.sort_by_key(|m| std::cmp::Reverse(m.last_started.unwrap_or(m.created_at)));
    Ok(out)
}

/// A new, unused folder name for a server called `name`.
pub fn new_id(name: &str) -> String {
    let hex = uuid::Uuid::new_v4().simple().to_string();
    let base = slugify(name);
    let base = if base == "instance" { "server".to_string() } else { base };
    format!("{base}-{}", &hex[..6])
}

/// Applies the settings the UI may change. Unknown keys are ignored.
pub async fn update(id: &str, patch: Value) -> Result<ServerMeta> {
    let mut m = get(id).await?;
    let Value::Object(p) = patch else { bail!("Invalid server settings") };
    let text = |v: &Value| v.as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
    for (k, v) in p {
        match k.as_str() {
            "name" => {
                if let Some(n) = text(&v) {
                    m.name = n;
                }
            }
            "memoryMb" => {
                let mb = v.as_u64().ok_or_else(|| anyhow!("Invalid memory amount"))?;
                if mb < 512 {
                    bail!("A server needs at least 512 MB of memory");
                }
                m.memory_mb = mb as u32;
            }
            "port" => {
                let port = v.as_u64().filter(|p| (1..=65535).contains(p)).ok_or_else(|| anyhow!("The port must be a number from 1 to 65535"))?;
                m.port = port as u16;
            }
            "javaPath" => m.java_path = text(&v),
            "jvmArgs" => m.jvm_args = text(&v),
            "public" => m.public = v.as_bool().unwrap_or(m.public),
            "optimizedFlags" => m.optimized_flags = v.as_bool().unwrap_or(m.optimized_flags),
            "packFlags" => m.pack_flags = v.as_bool().unwrap_or(m.pack_flags),
            "joinRequests" => m.join_requests = serde_json::from_value(v).map_err(|_| anyhow!("Unknown whitelist request settings"))?,
            "tunnel" => m.tunnel = serde_json::from_value(v).map_err(|_| anyhow!("Unknown way to share the server"))?,
            "relayHost" => m.relay_host = text(&v),
            "relaySecret" => m.relay_secret = text(&v),
            "domain" => m.domain = text(&v).map(|d| super::domain::normalize(&d)).transpose()?,
            "dnsAuto" => m.dns_auto = v.as_bool().unwrap_or(m.dns_auto),
            "iconUrl" => m.icon_url = text(&v),
            // null or 0: no limit.
            "storageLimitMb" => {
                m.storage_limit_mb = match v.as_u64() {
                    _ if v.is_null() => None,
                    Some(0) => None,
                    Some(mb) => Some(u32::try_from(mb).map_err(|_| anyhow!("Invalid storage limit"))?),
                    None => bail!("Invalid storage limit"),
                }
            }
            "cpuLimitPercent" => {
                m.cpu_limit_percent = match v.as_u64() {
                    _ if v.is_null() => None,
                    Some(0) => None,
                    Some(p) => Some(super::limits::clamp_cpu(p)),
                    None => bail!("Invalid CPU limit"),
                }
            }
            _ => {}
        }
    }
    save(&m).await?;
    Ok(m)
}

/// True once the player agreed to the Minecraft EULA for this server (eula.txt says so).
pub async fn eula_accepted(id: &str) -> bool {
    let Ok(dir) = dir(id) else { return false };
    let text = tokio::fs::read_to_string(dir.join("eula.txt")).await.unwrap_or_default();
    text.lines().any(|l| l.trim().replace(' ', "").eq_ignore_ascii_case("eula=true"))
}

/// Writes eula.txt. Only called after the player ticked "I agree to the Minecraft EULA".
pub async fn accept_eula(id: &str) -> Result<()> {
    get(id).await?;
    let date = chrono::Local::now().format("%a %b %d %H:%M:%S %Y");
    let text = format!(
        "#By changing the setting below to TRUE you are indicating your agreement to our EULA (https://aka.ms/MinecraftEULA).\n#Agreed in ResinCraft Launcher on {date}\neula=true\n"
    );
    tokio::fs::write(dir(id)?.join("eula.txt"), text).await?;
    Ok(())
}

pub async fn info(meta: ServerMeta) -> ServerInfo {
    let id = meta.id.clone();
    let storage_bytes = super::limits::storage_bytes(&meta);
    ServerInfo {
        eula_accepted: !meta.kind.needs_eula() || eula_accepted(&id).await,
        state: runtime::state(&id),
        players: runtime::players(&id),
        online: runtime::online(&id),
        net: runtime::net(&id),
        storage_bytes,
        meta,
    }
}

pub async fn touch_started(id: &str) {
    if let Ok(mut m) = get(id).await {
        m.last_started = Some(now_ms());
        let _ = save(&m).await;
    }
}
