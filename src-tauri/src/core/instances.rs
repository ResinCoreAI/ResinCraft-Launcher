use std::path::{Path, PathBuf};

use anyhow::Result;
use serde_json::Value;

use super::fsutil::{now_ms, read_json, slugify, write_json};
use super::{gamelib, paths};
use super::types::{Instance, LoaderType, NewInstance};
use crate::err_tr;

pub const INSTANCE_COLORS: [&str; 8] = ["#b26bff", "#22d3ee", "#39e58c", "#6d7bff", "#f472b6", "#2dd4bf", "#a3e635", "#fb7185"];

fn meta_file(id: &str) -> PathBuf {
    paths::instance_dir(id).join("instance.json")
}

/// A custom icon (picked from a screenshot) is kept next to instance.json. `icon_url` carries it as a data URL,
/// since the webview can't load files from disk (the CSP allows `data:` images).
pub fn icon_file(id: &str) -> PathBuf {
    paths::instance_dir(id).join("icon.png")
}

pub fn banner_file(id: &str) -> PathBuf {
    paths::instance_dir(id).join("banner.jpg")
}

pub fn is_custom_icon(url: &str) -> bool {
    url.starts_with("data:")
}

/// Every instance in every game library (core/gamelib.rs), the last played first. Instances on an unplugged disk are
/// listed from what was remembered, marked `disk_missing`.
pub async fn list() -> Result<Vec<Instance>> {
    let mut out = gamelib::list_all(read_folder).await?;
    out.sort_by_key(|i| std::cmp::Reverse(i.last_played.unwrap_or(i.created_at)));
    Ok(out)
}

/// The instances in one library's `instances` folder.
async fn read_folder(root: PathBuf) -> Result<Vec<Instance>> {
    tokio::fs::create_dir_all(&root).await?;
    let mut out = Vec::new();
    let mut dir = tokio::fs::read_dir(&root).await?;
    while let Some(entry) = dir.next_entry().await? {
        if entry.file_type().await.map(|t| t.is_dir()).unwrap_or(false) {
            if let Some(mut inst) = read_json::<Instance>(&entry.path().join("instance.json")).await {
                inst.folder = Some(entry.path().to_string_lossy().into_owned());
                out.push(inst);
            }
        }
    }
    Ok(out)
}

pub async fn get(id: &str) -> Result<Instance> {
    match read_json::<Instance>(&meta_file(id)).await {
        Some(mut inst) => {
            inst.library = gamelib::library_of(id);
            inst.disk_missing = false;
            inst.folder = Some(paths::instance_dir(id).to_string_lossy().into_owned());
            Ok(inst)
        }
        // On a disk that isn't plugged in: say so, rather than "no longer exists".
        None => match gamelib::disconnected(id) {
            Some((name, path)) => Err(gamelib::not_connected(&name, &path)),
            None => Err(err_tr!("instance.missing", "That instance no longer exists")),
        },
    }
}

pub async fn save(inst: &Instance) -> Result<()> {
    if inst.library.is_some() || inst.disk_missing || inst.folder.is_some() {
        // Where it is isn't saved: it's worked out when read.
        let mut own = inst.clone();
        own.library = None;
        own.disk_missing = false;
        own.folder = None;
        return write_json(&meta_file(&inst.id), &own).await;
    }
    write_json(&meta_file(&inst.id), inst).await
}

fn random_hex(bytes: usize) -> String {
    uuid::Uuid::new_v4().simple().to_string()[..bytes * 2].to_string()
}

/// Creates an instance folder and metadata. `extra` can fill in fields like icon or modpack info.
pub async fn create(data: NewInstance, extra: impl FnOnce(&mut Instance)) -> Result<Instance> {
    let mut data = data;
    if data.loader == LoaderType::Horizon {
        data.mc_version = crate::game::horizon::minecraft().await?;
    }
    let name = if data.name.trim().is_empty() { format!("Minecraft {}", data.mc_version) } else { data.name.trim().to_string() };
    let id = format!("{}-{}", slugify(&name), random_hex(3));
    let loader_version = match (data.loader, data.loader_version) {
        (LoaderType::Vanilla, _) => None,
        (loader, Some(v)) if !v.is_empty() => Some(crate::game::loaders::normalize_loader_version(loader, &data.mc_version, &v)),
        (loader, _) => Some(crate::game::loaders::latest_loader(loader, &data.mc_version).await?),
    };
    let color = data.color.unwrap_or_else(|| INSTANCE_COLORS[(now_ms() as usize) % INSTANCE_COLORS.len()].to_string());
    let mut inst = Instance {
        id: id.clone(),
        name,
        mc_version: data.mc_version,
        loader: data.loader,
        loader_version,
        color,
        icon_url: None,
        pack_icon_url: None,
        created_at: now_ms(),
        last_played: None,
        playtime: 0,
        playtime_by: Default::default(),
        memory_mb: None,
        memory_auto: None,
        pack_memory_mb: None,
        memory_warning_off: None,
        java_path: None,
        jvm_args: None,
        optimized_flags: None,
        use_zgc: None,
        live_mods: None,
        live_mixins: None,
        resin_cosmetics: None,
        resin_client: None,
        sandbox: None,
        sandbox_folders: Vec::new(),
        modpack: None,
        pending_downloads: None,
        group: data.group.map(|g| g.trim().to_string()).filter(|g| !g.is_empty()),
        banner_url: None,
        optifine: None,
        own_pack: None,
        env: Vec::new(),
        commands: None,
        liteloader: None,
        jar_mods: Vec::new(),
        version_patch: None,
        sync_settings: None,
        sync_group: None,
        vr_mod: None,
        library: None,
        disk_missing: false,
        folder: None,
    };
    extra(&mut inst);
    // In the library picked for it ("Install to"), else the default one.
    let (id2, lib) = (id.clone(), data.library.clone().or_else(gamelib::chosen));
    tokio::task::spawn_blocking(move || gamelib::place_new(&id2, lib.as_deref())).await??;
    tokio::fs::create_dir_all(paths::game_dir(&id)).await?;
    save(&inst).await?;
    inst.library = gamelib::library_of(&id);
    inst.folder = Some(paths::instance_dir(&id).to_string_lossy().into_owned());
    Ok(inst)
}

/// Merges a partial instance (JSON object from the UI, or built in Rust) and saves. `null` clears a field.
pub async fn update(id: &str, patch: Value) -> Result<Instance> {
    let mut current = serde_json::to_value(get(id).await?)?;
    if let (Value::Object(cur), Value::Object(p)) = (&mut current, patch) {
        for (k, v) in p {
            if k == "id" {
                continue;
            }
            if v.is_null() {
                cur.remove(&k);
            } else {
                cur.insert(k, v);
            }
        }
    }
    let inst: Instance = serde_json::from_value(current)?;
    crate::game::commands::check_env(&inst.env)?;
    save(&inst).await?;
    Ok(inst)
}

/// Changes the instance's Minecraft version and mod loader (the next start installs what's needed). Without a loader
/// version, the newest one for that Minecraft is picked. LiteLoader stays only on Forge, OptiFine only on the same
/// Minecraft version.
pub async fn set_version(id: &str, mc_version: &str, loader: LoaderType, loader_version: Option<String>) -> Result<Instance> {
    if crate::game::running_ids().iter().any(|r| r == id) {
        return Err(err_tr!("instances.closeToChangeVersion", "Close the game before changing its version."));
    }
    let mut inst = get(id).await?;
    let mc = if loader == LoaderType::Horizon { crate::game::horizon::minecraft().await? } else { mc_version.trim().to_string() };
    let loader_version = match (loader, loader_version.map(|v| v.trim().to_string()).filter(|v| !v.is_empty())) {
        (LoaderType::Vanilla, _) => None,
        (l, Some(v)) => Some(crate::game::loaders::normalize_loader_version(l, &mc, &v)),
        (l, None) => Some(crate::game::loaders::latest_loader(l, &mc).await?),
    };
    if loader != LoaderType::Forge {
        inst.liteloader = None;
    }
    if inst.mc_version != mc {
        inst.optifine = None;
    }
    inst.mc_version = mc;
    inst.loader = loader;
    inst.loader_version = loader_version;
    save(&inst).await?;
    Ok(inst)
}

/// Shows `url` (a data URL of icon.png) as the instance's icon; a modpack's own icon is kept for [`reset_icon`].
pub async fn set_custom_icon(id: &str, url: String) -> Result<Instance> {
    let mut inst = get(id).await?;
    if let Some(pack) = inst.icon_url.take().filter(|u| !is_custom_icon(u)) {
        inst.pack_icon_url = Some(pack);
    }
    inst.icon_url = Some(url);
    save(&inst).await?;
    Ok(inst)
}

/// Drops the custom icon: back to the modpack's icon, or the generated block art.
pub async fn reset_icon(id: &str) -> Result<Instance> {
    let mut inst = get(id).await?;
    inst.icon_url = inst.pack_icon_url.take();
    save(&inst).await?;
    match tokio::fs::remove_file(icon_file(id)).await {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(inst),
    }
}

pub async fn duplicate(id: &str) -> Result<Instance> {
    let src = get(id).await?;
    let new = NewInstance {
        name: format!("{} (copy)", src.name),
        mc_version: src.mc_version.clone(),
        loader: src.loader,
        loader_version: src.loader_version.clone(),
        color: Some(src.color.clone()),
        group: src.group.clone(),
        // A copy goes next to the original.
        library: Some(src.library.clone().unwrap_or_else(|| super::gamelib::MAIN.into())),
    };
    let s = src.clone();
    let copy = create(new, move |i| {
        i.memory_mb = s.memory_mb;
        i.memory_auto = s.memory_auto;
        i.pack_memory_mb = s.pack_memory_mb;
        i.memory_warning_off = s.memory_warning_off;
        i.java_path = s.java_path;
        i.jvm_args = s.jvm_args;
        i.icon_url = s.icon_url;
        i.pack_icon_url = s.pack_icon_url;
        i.banner_url = s.banner_url;
        i.modpack = s.modpack;
        i.optifine = s.optifine;
        i.own_pack = s.own_pack;
        i.liteloader = s.liteloader;
        i.jar_mods = s.jar_mods;
        i.version_patch = s.version_patch;
    })
    .await?;
    // Copy everything except the metadata and per-launch natives (worlds, mods, notes, content index…).
    let (from, to) = (paths::instance_dir(id), paths::instance_dir(&copy.id));
    tokio::task::spawn_blocking(move || copy_dir(&from, &to, &["instance.json", "natives"])).await??;
    Ok(copy)
}

/// Recursively copies `from` into `to`, skipping top-level names in `skip` (several files at a time).
pub fn copy_dir(from: &Path, to: &Path, skip: &[&str]) -> Result<()> {
    use std::sync::atomic::{AtomicBool, AtomicU64};
    let jobs = crate::core::fsutil::list_copy(from, to, skip)?;
    match crate::core::fsutil::copy_many(&jobs, &AtomicBool::new(false), &AtomicU64::new(0)).into_iter().next() {
        Some((_, e)) => Err(e.into()),
        None => Ok(()),
    }
}
