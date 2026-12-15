//! Client packs as a plan (format 2): what players need for a hosted server, without shipping a big pack file.
//!
//! - A server made from a modpack: players install that modpack from its own site (same version), then only what the
//!   owner added or changed.
//! - Otherwise: an instance with the server's Minecraft version and loader, then the mods.
//! - Resource packs and shaders the owner picks go along too.
//!
//! Each file comes from where it lives: Modrinth (a CDN link), CurseForge (project and file ids, downloaded by each
//! player's launcher), or the owner's own PC, served by the owner's launcher through ResinCraft Relay (clientfiles.rs).
//! The relay keeps only the small plan (`PUT /api/packs/<listing id>`, JSON) and serves it at
//! `https://<base>/packs/<id>.json`.
//!
//! When the owner publishes again, a player's instance of the pack is updated in place (`update`), keeping worlds,
//! settings and anything the player added: the modpack switches version the way packswitch does, a plain instance
//! changes Minecraft version or loader, files the owner took out go and new or changed ones come. Only a change of
//! modpack (another pack, or none any more) installs it anew, as a new instance that gets the old one's worlds and
//! settings.

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::Result;
use serde::{Deserialize, Serialize};

use crate::content::index::{index_key, load_index};
use crate::content::packswitch::{self, Keep, Side};
use crate::content::{curseforge, modrinth, sources};
use crate::core::events::Task;
use crate::core::fsutil::{read_json, safe_join, write_json};
use crate::core::instances;
use crate::core::net::{download_all, hash_bytes, DownloadItem, Hash, HashAlgo};
use crate::core::paths;
use crate::core::types::{ContentKind, Instance, LoaderType, NewInstance};
use crate::{err_tr, tr};

use super::relay;

/// Where one file of the plan comes from.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum From {
    /// A Modrinth CDN link.
    Modrinth(String),
    /// CurseForge project and file ids (each player's launcher downloads it from CurseForge).
    Curseforge(CfRef),
    /// The owner's own file, served by their launcher through the relay.
    Owner(bool),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CfRef {
    pub project: u64,
    pub file: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PlanFile {
    /// Relative to the game directory: mods/, resourcepacks/ or shaderpacks/.
    pub path: String,
    pub sha1: String,
    pub size: u64,
    pub from: From,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PlanModpack {
    /// "modrinth", "curseforge", "ftb", "atlauncher", "technic".
    pub source: String,
    /// The site's own id (no ResinCraft prefix).
    pub project_id: String,
    pub version_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Plan {
    pub format: u32,
    pub name: String,
    pub version: String,
    pub mc_version: String,
    pub loader: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub loader_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub modpack: Option<PlanModpack>,
    #[serde(default)]
    pub files: Vec<PlanFile>,
    /// Files of the modpack the owner took out (players delete them after installing it).
    #[serde(default)]
    pub remove: Vec<String>,
}

/// ResinCraft's project id ("cf:123", "ftb:5"…) → (site, the site's own id).
fn split_project(id: &str) -> (&'static str, String) {
    for (prefix, site) in [("cf:", "curseforge"), ("ftb:", "ftb"), ("atl:", "atlauncher"), ("technic:", "technic")] {
        if let Some(rest) = id.strip_prefix(prefix) {
            return (site, rest.to_string());
        }
    }
    ("modrinth", id.to_string())
}

/// The other way round, for installing.
fn join_project(m: &PlanModpack) -> String {
    match m.source.as_str() {
        "curseforge" => format!("cf:{}", m.project_id),
        "ftb" => format!("ftb:{}", m.project_id),
        "atlauncher" => format!("atl:{}", m.project_id),
        "technic" => format!("technic:{}", m.project_id),
        _ => m.project_id.clone(),
    }
}

pub(crate) fn loader_name(l: LoaderType) -> &'static str {
    match l {
        LoaderType::Fabric => "fabric",
        LoaderType::Quilt => "quilt",
        LoaderType::Forge | LoaderType::Liteloader => "forge",
        LoaderType::Neoforge => "neoforge",
        LoaderType::Legacyfabric => "legacyfabric",
        LoaderType::Ornithe => "ornithe",
        LoaderType::Vanilla | LoaderType::Horizon => "vanilla",
    }
}

pub(crate) fn loader_of(name: &str) -> LoaderType {
    match name {
        "fabric" => LoaderType::Fabric,
        "quilt" => LoaderType::Quilt,
        "forge" => LoaderType::Forge,
        "neoforge" => LoaderType::Neoforge,
        "legacyfabric" => LoaderType::Legacyfabric,
        "ornithe" => LoaderType::Ornithe,
        _ => LoaderType::Vanilla,
    }
}

/// What the owner can send along: the instance's resource packs and shaders (mods always go).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Choices {
    pub resourcepacks: Vec<String>,
    pub shaderpacks: Vec<String>,
    /// Made from this modpack (players install it from its site).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modpack: Option<String>,
}

fn list_folder(dir: &Path, exts: &[&str]) -> Vec<String> {
    let Ok(rd) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut out: Vec<String> = rd
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| !n.ends_with(".disabled") && exts.iter().any(|x| n.to_lowercase().ends_with(x)))
        .collect();
    out.sort();
    out
}

pub async fn choices(instance_id: &str) -> Result<Choices> {
    let inst = instances::get(instance_id).await?;
    let game = paths::game_dir(&inst.id);
    Ok(Choices {
        resourcepacks: list_folder(&game.join("resourcepacks"), &[".zip"]),
        shaderpacks: list_folder(&game.join("shaderpacks"), &[".zip"]),
        modpack: inst.modpack.as_ref().filter(|m| m.version_id.is_some() && m.project_id.is_some()).map(|m| m.name.clone()),
    })
}

/// One file of the instance that goes into the plan.
struct Local {
    rel: String,
    abs: PathBuf,
    sha1: String,
    size: u64,
}

fn read_local(game: &Path, rel: &str) -> Option<Local> {
    let abs = safe_join(game, rel).ok()?;
    let data = std::fs::read(&abs).ok()?;
    Some(Local { rel: rel.to_string(), sha1: hash_bytes(&data, HashAlgo::Sha1), size: data.len() as u64, abs })
}

/// The plan for `instance_id`, and the owner's own files it names (sha1 → path on this PC).
pub async fn build(instance_id: &str, resourcepacks: &[String], shaderpacks: &[String], version: &str) -> Result<(Plan, HashMap<String, PathBuf>)> {
    let inst = instances::get(instance_id).await?;
    let game = paths::game_dir(&inst.id);
    let modpack = inst
        .modpack
        .as_ref()
        .and_then(|m| Some((m.project_id.clone()?, m.version_id.clone()?)))
        .map(|(pid, vid)| {
            let (source, project_id) = split_project(&pid);
            (pid, PlanModpack { source: source.to_string(), project_id, version_id: vid })
        });

    // What the modpack itself installs (path → hash), to send only what differs.
    let base: BTreeMap<String, Option<Hash>> = match &modpack {
        Some((pid, m)) => {
            let work = paths::cache().join("client-plan").join(&inst.id);
            let (root, vid, pid) = (paths::instance_dir(&inst.id), m.version_id.clone(), pid.clone());
            Task::run_to_end(tr!("clientPack.readingPack", "Reading the modpack's files…"), None, |t| async move {
                Ok(packswitch::installed_files(&root, Some(&vid), &pid, &work, &t, Side::Client, &Keep::client()).await.unwrap_or_default())
            })
            .await?
        }
        None => BTreeMap::new(),
    };

    // The instance's mods, and the resource packs and shaders the owner picked.
    let g = game.clone();
    let (rp, sp) = (resourcepacks.to_vec(), shaderpacks.to_vec());
    let locals: Vec<Local> = tokio::task::spawn_blocking(move || {
        let mut names: Vec<String> = list_folder(&g.join("mods"), &[".jar"]).into_iter().map(|n| format!("mods/{n}")).collect();
        names.extend(rp.iter().filter(|n| !n.contains(['/', '\\'])).map(|n| format!("resourcepacks/{n}")));
        names.extend(sp.iter().filter(|n| !n.contains(['/', '\\'])).map(|n| format!("shaderpacks/{n}")));
        names.iter().filter_map(|rel| read_local(&g, rel)).collect()
    })
    .await?;

    let same = |l: &Local| base.get(&l.rel).is_some_and(|h| h.as_ref().is_some_and(|h| h.value.eq_ignore_ascii_case(&l.sha1)));
    let extras: Vec<Local> = locals.into_iter().filter(|l| !same(l)).collect();
    // Mods the owner took out of the pack: players remove them too.
    let present: std::collections::HashSet<String> = list_folder(&game.join("mods"), &[".jar"]).into_iter().map(|n| format!("mods/{n}")).collect();
    let remove: Vec<String> = base.keys().filter(|p| p.starts_with("mods/") && p.ends_with(".jar") && !present.contains(*p)).cloned().collect();

    // Where each extra comes from: Modrinth by hash, CurseForge from what ResinCraft installed, else the owner's PC.
    let found = modrinth::lookup_hashes(&extras.iter().map(|l| l.sha1.clone()).collect::<Vec<_>>()).await.unwrap_or_default();
    let idx = load_index(&inst.id).await;
    let mut owned = HashMap::new();
    let files = extras
        .into_iter()
        .map(|l| {
            let (folder, name) = l.rel.split_once('/').unwrap_or_default();
            let kind = match folder {
                "mods" => ContentKind::Mod,
                "resourcepacks" => ContentKind::Resourcepack,
                _ => ContentKind::Shader,
            };
            let from = if let Some(hit) = found.get(&l.sha1).filter(|h| h.url.starts_with("https://cdn.modrinth.com/")) {
                From::Modrinth(hit.url.clone())
            } else if let Some(e) = idx.get(&index_key(kind, name)).filter(|e| e.project_id.starts_with("cf:") && e.sha1.eq_ignore_ascii_case(&l.sha1)) {
                From::Curseforge(CfRef { project: curseforge::cf_id(&e.project_id), file: e.version_id.parse().unwrap_or(0) })
            } else {
                owned.insert(l.sha1.to_lowercase(), l.abs.clone());
                From::Owner(true)
            };
            PlanFile { path: l.rel, sha1: l.sha1.to_lowercase(), size: l.size, from }
        })
        .collect();

    let plan = Plan {
        format: 2,
        name: inst.name.clone(),
        version: version.to_string(),
        mc_version: inst.mc_version.clone(),
        loader: loader_name(inst.loader).to_string(),
        loader_version: inst.loader_version.clone().filter(|v| !v.is_empty()),
        modpack: modpack.map(|(_, m)| m),
        files,
        remove,
    };
    Ok((plan, owned))
}

// ---------- Players: installing a plan ----------

#[derive(Debug, Default, Serialize, Deserialize)]
struct Installed {
    /// Listing id → (instance id, plan hash).
    #[serde(default)]
    plans: HashMap<String, (String, String)>,
}

fn installed_file() -> PathBuf {
    paths::root().join("server-list-plans.json")
}

/// The plan an instance was last installed or updated from, to know what the next one changes.
fn last_plan_file(listing_id: &str) -> PathBuf {
    let safe: String = listing_id.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' }).collect();
    paths::root().join("server-list-plans").join(format!("{safe}.json"))
}

/// The instance a listing's plan was installed as, while it still exists.
pub async fn instance_of(listing_id: &str) -> Option<String> {
    let known: Installed = read_json(&installed_file()).await.unwrap_or_default();
    let (iid, _) = known.plans.get(listing_id)?;
    instances::get(iid).await.ok().map(|i| i.id)
}

/// The listing whose plan made `instance_id`, if one did.
pub async fn listing_of(instance_id: &str) -> Option<String> {
    let known: Installed = read_json(&installed_file()).await.unwrap_or_default();
    known.plans.into_iter().find(|(_, (iid, _))| iid == instance_id).map(|(listing, _)| listing)
}

async fn record(listing_id: &str, instance_id: &str, plan_hash: &str, plan: &Plan) -> Result<()> {
    let mut known: Installed = read_json(&installed_file()).await.unwrap_or_default();
    known.plans.insert(listing_id.to_string(), (instance_id.to_string(), plan_hash.to_string()));
    write_json(&installed_file(), &known).await?;
    let file = last_plan_file(listing_id);
    if let Some(dir) = file.parent() {
        tokio::fs::create_dir_all(dir).await?;
    }
    write_json(&file, plan).await
}

/// The instance for a listing's plan: the one installed before (updated in place when the plan changed), else a
/// fresh install.
pub async fn install(listing_id: &str, plan_url: &str) -> Result<String> {
    install_with(listing_id, plan_url, true).await
}

/// `install`; with `fresh_ok` false (Play on the instance), a plan that would need a fresh install leaves the
/// instance as it is: only joining the server makes a new one.
pub async fn install_with(listing_id: &str, plan_url: &str, fresh_ok: bool) -> Result<String> {
    let Some(s) = relay::settings() else { return Err(err_tr!("serverList.noRelay", "This build has no ResinCraft Relay, so there's no server list.")) };
    let base = format!("https://{}/", s.domain);
    if !plan_url.starts_with(&format!("{base}packs/")) {
        return Err(err_tr!("clientPack.badUrl", "That pack doesn't come from ResinCraft Relay."));
    }
    let bytes = crate::core::ctx::http()
        .get(plan_url)
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| err_tr!("clientPack.download", "Couldn't download the server's pack ({error}).", error = e.to_string()))?
        .bytes()
        .await?;
    let plan: Plan = serde_json::from_slice(&bytes).map_err(|e| err_tr!("clientPack.badPlan", "The server's pack can't be read ({error}).", error = e.to_string()))?;
    let plan_hash = hash_bytes(&bytes, HashAlgo::Sha1);
    let known: Installed = read_json(&installed_file()).await.unwrap_or_default();
    // The instance whose worlds and settings a fresh install takes over.
    let mut carry: Option<String> = None;
    if let Some((iid, h)) = known.plans.get(listing_id).cloned() {
        if let Ok(inst) = instances::get(&iid).await {
            if h == plan_hash {
                return Ok(iid);
            }
            let old: Option<Plan> = read_json(&last_plan_file(listing_id)).await;
            match base_change(&Facts::of(&inst), old.as_ref(), &plan) {
                BaseChange::Fresh if !fresh_ok => return Ok(iid),
                BaseChange::Fresh => carry = Some(iid),
                change => {
                    update(&inst, change, old.as_ref(), &plan, &base, listing_id).await?;
                    record(listing_id, &iid, &plan_hash, &plan).await?;
                    return Ok(iid);
                }
            }
        }
    }

    // The base: the modpack from its own site, or an instance with the server's version and loader.
    let inst: Instance = match &plan.modpack {
        Some(m) => sources::install_modpack(&join_project(m), Some(m.version_id.clone())).await?,
        None => {
            let new = NewInstance {
                name: plan.name.clone(),
                mc_version: plan.mc_version.clone(),
                loader: loader_of(&plan.loader),
                loader_version: plan.loader_version.clone(),
                color: None,
                group: None,
                library: None,
            };
            instances::create(new, |_| {}).await?
        }
    };
    // Minecraft and the loader come while the owner's files download (a modpack's started already).
    crate::game::launch::get_ready(&inst.id);
    let game = paths::game_dir(&inst.id);

    // What the owner took out of the modpack.
    for rel in &plan.remove {
        if let Ok(p) = safe_join(&game, rel) {
            let _ = tokio::fs::remove_file(p).await;
        }
    }
    put_files(&inst.id, &plan, &plan.files, &base, listing_id).await?;
    if let Some(from) = carry {
        keep_worlds(&from, &inst.id).await;
    }
    record(listing_id, &inst.id, &plan_hash, &plan).await?;
    Ok(inst.id)
}

/// Downloads `files` of `plan` into the instance: Modrinth and the owner's own files straight (checked by SHA-1,
/// skipped when already there), CurseForge files through CurseForge itself (its rules: no re-hosting).
async fn put_files(instance_id: &str, plan: &Plan, files: &[PlanFile], base: &str, listing_id: &str) -> Result<()> {
    let game = paths::game_dir(instance_id);
    let mut items: Vec<DownloadItem> = Vec::new();
    for f in files {
        let url = match &f.from {
            From::Modrinth(u) if u.starts_with("https://cdn.modrinth.com/") => u.clone(),
            From::Owner(_) => format!("{base}files/{listing_id}/{}", f.sha1),
            _ => continue,
        };
        let Ok(dest) = safe_join(&game, &f.path) else { continue };
        if dest.is_file() && crate::core::net::hash_file(&dest, HashAlgo::Sha1).await.is_ok_and(|h| h.eq_ignore_ascii_case(&f.sha1)) {
            continue;
        }
        items.push(DownloadItem { url, dest, hash: Some(Hash::sha1(f.sha1.clone())), size: Some(f.size), trust_size: false, bearer: None });
    }
    if !items.is_empty() {
        let task_name = tr!("clientPack.installing", "Installing {name}'s files", name = plan.name.clone());
        Task::run_to_end(task_name, Some(instance_id.to_string()), |t| async move {
            download_all(items, 4, move |done, all| t.update(tr!("clientPack.files", "Files ({done}/{total})", done = done, total = all), Some(done as f64 / all.max(1) as f64))).await
        })
        .await
        .map_err(|e| err_tr!("clientPack.filesFailed", "Some of the server's files didn't download ({error}). If they come from the owner's PC, the owner may be offline.", error = e.to_string()))?;
    }
    for f in files {
        if let From::Curseforge(cf) = &f.from {
            curseforge::install(instance_id, &format!("cf:{}", cf.project), kind_of(&f.path), Some(cf.file.to_string())).await?;
        }
    }
    Ok(())
}

fn kind_of(path: &str) -> ContentKind {
    match path.split('/').next().unwrap_or_default() {
        "mods" => ContentKind::Mod,
        "resourcepacks" => ContentKind::Resourcepack,
        _ => ContentKind::Shader,
    }
}

/// What an instance is now, as far as a plan is concerned.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Facts {
    /// The modpack's ResinCraft project id and installed version.
    pub modpack: Option<(String, Option<String>)>,
    pub mc_version: String,
    pub loader: String,
    pub loader_version: Option<String>,
}

impl Facts {
    fn of(inst: &Instance) -> Facts {
        Facts {
            modpack: inst.modpack.as_ref().and_then(|m| Some((m.project_id.clone().filter(|p| !p.is_empty())?, m.version_id.clone()))),
            mc_version: inst.mc_version.clone(),
            loader: loader_name(inst.loader).to_string(),
            loader_version: inst.loader_version.clone().filter(|v| !v.is_empty()),
        }
    }
}

/// What a new plan changes under the files: the modpack's version, the game version or loader, or the whole base.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum BaseChange {
    None,
    /// The same modpack at another version (packswitch).
    PackVersion(String),
    /// The same modpack and version, but files the owner had taken out are wanted again: its files go back first.
    Reinstall,
    /// No modpack: another Minecraft version or loader.
    Version,
    /// Another modpack, or a modpack instead of none (or none instead of one): a fresh install.
    Fresh,
}

pub(crate) fn base_change(inst: &Facts, old: Option<&Plan>, new: &Plan) -> BaseChange {
    match (&new.modpack, &inst.modpack) {
        (Some(m), Some((project, version))) if *project == join_project(m) => {
            if version.as_deref() != Some(m.version_id.as_str()) {
                BaseChange::PackVersion(m.version_id.clone())
            } else if old.is_some_and(|o| o.remove.iter().any(|r| !new.remove.contains(r))) {
                BaseChange::Reinstall
            } else {
                BaseChange::None
            }
        }
        (Some(_), _) | (None, Some(_)) => BaseChange::Fresh,
        (None, None) => {
            let loader_version_differs = new.loader_version.is_some() && new.loader_version != inst.loader_version;
            if inst.mc_version != new.mc_version || inst.loader != new.loader || loader_version_differs {
                BaseChange::Version
            } else {
                BaseChange::None
            }
        }
    }
}

/// The files the old plan put in that the new one doesn't want (by path), and what the owner took out of the
/// modpack: deleted. Without the old plan (installed by an older launcher) only the new `remove` list is known.
pub(crate) fn files_to_remove(old: Option<&Plan>, new: &Plan) -> Vec<String> {
    let wanted: std::collections::HashSet<&str> = new.files.iter().map(|f| f.path.as_str()).collect();
    let mut out: Vec<String> = old.map(|o| o.files.iter().filter(|f| !wanted.contains(f.path.as_str())).map(|f| f.path.clone()).collect()).unwrap_or_default();
    for r in &new.remove {
        if !out.contains(r) && !wanted.contains(r.as_str()) {
            out.push(r.clone());
        }
    }
    out
}

/// CurseForge files that are new or changed (the others are left alone: no call to CurseForge for them).
fn cf_changed(old: Option<&Plan>, new: &Plan) -> Vec<PlanFile> {
    new.files
        .iter()
        .filter(|f| matches!(f.from, From::Curseforge(_)))
        .filter(|f| !old.is_some_and(|o| o.files.iter().any(|x| x.path == f.path && x.sha1.eq_ignore_ascii_case(&f.sha1))))
        .cloned()
        .collect()
}

/// Brings `inst` to `new` in place: the base first (modpack version, game version or loader), then the files.
async fn update(inst: &Instance, change: BaseChange, old: Option<&Plan>, new: &Plan, base: &str, listing_id: &str) -> Result<()> {
    if crate::game::running_ids().iter().any(|r| *r == inst.id) {
        return Err(err_tr!("clientPack.closeFirst", "Close {name} first, so its pack can be updated to the server's newest one.", name = inst.name.clone()));
    }
    match change {
        BaseChange::PackVersion(v) => {
            packswitch::switch_version(&inst.id, &v).await?;
        }
        BaseChange::Reinstall => {
            packswitch::reinstall_pack(&inst.id).await?;
        }
        BaseChange::Version => {
            instances::update(
                &inst.id,
                serde_json::json!({ "mcVersion": new.mc_version, "loader": loader_of(&new.loader), "loaderVersion": new.loader_version }),
            )
            .await?;
        }
        BaseChange::None | BaseChange::Fresh => {}
    }

    // Files the owner dropped, with their content-index entries.
    let game = paths::game_dir(&inst.id);
    let gone = files_to_remove(old, new);
    if !gone.is_empty() {
        let mut idx = load_index(&inst.id).await;
        for rel in &gone {
            if let Ok(p) = safe_join(&game, rel) {
                let _ = tokio::fs::remove_file(p).await;
            }
            if let Some((_, name)) = rel.split_once('/') {
                idx.remove(&index_key(kind_of(rel), name));
            }
        }
        crate::content::index::save_index(&inst.id, &idx).await?;
    }

    // New and changed files (direct ones already in place are skipped); CurseForge only for what changed.
    let mut files: Vec<PlanFile> = new.files.iter().filter(|f| !matches!(f.from, From::Curseforge(_))).cloned().collect();
    files.extend(cf_changed(old, new));
    put_files(&inst.id, new, &files, base, listing_id).await?;
    crate::game::launch::get_ready(&inst.id);
    Ok(())
}

/// A fresh install of a pack that changed its base keeps the old instance's worlds and settings. Best effort; the
/// old instance stays as it was.
async fn keep_worlds(from: &str, to: &str) {
    let (src, dst) = (paths::game_dir(from), paths::game_dir(to));
    let _ = tokio::task::spawn_blocking(move || {
        let saves = src.join("saves");
        if saves.is_dir() {
            let _ = instances::copy_dir(&saves, &dst.join("saves"), &[]);
        }
        for f in ["options.txt", "optionsof.txt", "optionsshaders.txt", "servers.dat"] {
            if src.join(f).is_file() {
                let _ = std::fs::copy(src.join(f), dst.join(f));
            }
        }
    })
    .await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sources_round_trip() {
        for id in ["cf:285109", "1KVo5zza", "ftb:23", "atl:SkyFactory", "technic:tekkit"] {
            let (source, project_id) = split_project(id);
            let m = PlanModpack { source: source.into(), project_id, version_id: "1".into() };
            assert_eq!(join_project(&m), id);
        }
    }

    fn file(path: &str, sha: char, from: From) -> PlanFile {
        PlanFile { path: path.into(), sha1: sha.to_string().repeat(40), size: 1, from }
    }

    fn plan(modpack: Option<(&str, &str)>, files: Vec<PlanFile>, remove: &[&str]) -> Plan {
        Plan {
            format: 2,
            name: "SMP".into(),
            version: "1".into(),
            mc_version: "1.20.1".into(),
            loader: "forge".into(),
            loader_version: Some("47.4.10".into()),
            modpack: modpack.map(|(project, version)| PlanModpack { source: "curseforge".into(), project_id: project.into(), version_id: version.into() }),
            files,
            remove: remove.iter().map(|r| r.to_string()).collect(),
        }
    }

    fn facts(modpack: Option<(&str, &str)>) -> Facts {
        Facts {
            modpack: modpack.map(|(p, v)| (p.to_string(), Some(v.to_string()))),
            mc_version: "1.20.1".into(),
            loader: "forge".into(),
            loader_version: Some("47.4.10".into()),
        }
    }

    #[test]
    fn a_new_plan_changes_the_base_only_as_much_as_it_must() {
        let cf = Some(("cf:1", "10"));
        assert_eq!(base_change(&facts(cf), None, &plan(Some(("1", "10")), vec![], &[])), BaseChange::None);
        assert_eq!(base_change(&facts(cf), None, &plan(Some(("1", "11")), vec![], &[])), BaseChange::PackVersion("11".into()), "the owner moved to a newer pack version");
        assert_eq!(base_change(&facts(cf), None, &plan(Some(("2", "10")), vec![], &[])), BaseChange::Fresh, "another modpack");
        assert_eq!(base_change(&facts(None), None, &plan(Some(("1", "10")), vec![], &[])), BaseChange::Fresh, "a modpack where there was none");
        assert_eq!(base_change(&facts(cf), None, &plan(None, vec![], &[])), BaseChange::Fresh, "no modpack any more");
        // A mod the owner had taken out of the pack is wanted again: the pack's files go back first.
        let old = plan(Some(("1", "10")), vec![], &["mods/a.jar"]);
        assert_eq!(base_change(&facts(cf), Some(&old), &plan(Some(("1", "10")), vec![], &[])), BaseChange::Reinstall);
        assert_eq!(base_change(&facts(cf), Some(&old), &plan(Some(("1", "10")), vec![], &["mods/a.jar"])), BaseChange::None);
        // No modpack: the game version or loader.
        assert_eq!(base_change(&facts(None), None, &plan(None, vec![], &[])), BaseChange::None);
        assert_eq!(base_change(&facts(None), None, &Plan { mc_version: "1.21.1".into(), ..plan(None, vec![], &[]) }), BaseChange::Version);
        assert_eq!(base_change(&facts(None), None, &Plan { loader: "neoforge".into(), ..plan(None, vec![], &[]) }), BaseChange::Version);
        assert_eq!(base_change(&facts(None), None, &Plan { loader_version: Some("47.4.13".into()), ..plan(None, vec![], &[]) }), BaseChange::Version);
        assert_eq!(base_change(&facts(None), None, &Plan { loader_version: None, ..plan(None, vec![], &[]) }), BaseChange::None, "no loader version named: any");
    }

    #[test]
    fn an_update_removes_what_the_owner_dropped_and_keeps_the_rest() {
        let mr = || From::Modrinth("https://cdn.modrinth.com/x".into());
        let old = plan(None, vec![file("mods/a.jar", 'a', mr()), file("mods/b.jar", 'b', From::Owner(true)), file("shaderpacks/s.zip", 's', mr())], &[]);
        let new = plan(None, vec![file("mods/a.jar", 'c', mr()), file("mods/d.jar", 'd', mr())], &["mods/pack-mod.jar"]);
        assert_eq!(files_to_remove(Some(&old), &new), ["mods/b.jar", "shaderpacks/s.zip", "mods/pack-mod.jar"]);
        // Installed by an older launcher: only what the plan itself says to remove.
        assert_eq!(files_to_remove(None, &new), ["mods/pack-mod.jar"]);
        // A file at the same path is replaced by the download, never deleted.
        assert!(!files_to_remove(Some(&old), &new).contains(&"mods/a.jar".to_string()));
    }

    #[test]
    fn curseforge_is_asked_only_for_new_or_changed_files() {
        let cf = |project, file| From::Curseforge(CfRef { project, file });
        let old = plan(None, vec![file("mods/a.jar", 'a', cf(1, 1)), file("mods/b.jar", 'b', cf(2, 1))], &[]);
        let new = plan(None, vec![file("mods/a.jar", 'a', cf(1, 1)), file("mods/b2.jar", 'c', cf(2, 2)), file("mods/m.jar", 'm', From::Owner(true))], &[]);
        let changed: Vec<String> = cf_changed(Some(&old), &new).into_iter().map(|f| f.path).collect();
        assert_eq!(changed, ["mods/b2.jar"]);
        assert_eq!(cf_changed(None, &new).len(), 2, "without the old plan every CurseForge file is installed");
    }

    #[test]
    fn plan_wire_shape() {
        let plan = Plan {
            format: 2,
            name: "SMP".into(),
            version: "1".into(),
            mc_version: "1.20.1".into(),
            loader: "forge".into(),
            loader_version: Some("47.4.10".into()),
            modpack: None,
            files: vec![
                PlanFile { path: "mods/a.jar".into(), sha1: "a".repeat(40), size: 1, from: From::Modrinth("https://cdn.modrinth.com/x".into()) },
                PlanFile { path: "mods/b.jar".into(), sha1: "b".repeat(40), size: 2, from: From::Curseforge(CfRef { project: 1, file: 2 }) },
                PlanFile { path: "mods/c.jar".into(), sha1: "c".repeat(40), size: 3, from: From::Owner(true) },
            ],
            remove: vec![],
        };
        let text = serde_json::to_string(&plan).unwrap();
        assert!(text.contains(r#""from":{"modrinth":"https://cdn.modrinth.com/x"}"#), "{text}");
        assert!(text.contains(r#""from":{"curseforge":{"project":1,"file":2}}"#), "{text}");
        assert!(text.contains(r#""from":{"owner":true}"#), "{text}");
        assert_eq!(serde_json::from_str::<Plan>(&text).unwrap(), plan);
    }
}
