//! Required mods that aren't there: every mod in an instance says which mods it can't run without (fabric.mod.json,
//! quilt.mod.json, mods.toml, neoforge.mods.toml; read by moddeps.rs). Mod ids no jar provides (not even bundled
//! inside another jar, or under `provides`) are found on Modrinth, then CurseForge, for the instance's loader and
//! Minecraft version, and installed, so a mod dropped in by hand, from a modpack or from a site whose dependency list
//! is short still starts. An id a turned-off jar provides is left alone: that jar was turned off on purpose (by the
//! player, the crash fixer or the mod test), and a second copy would only clash with it once it's back on.
//!
//! Each one gets the newest version inside the ranges the mods that need it ask for, that runs on the instance's
//! loader (content/fit.rs). Installed mods another mod needs in another version are switched to a version that fits
//! every mod, when there is one.
//!
//! It runs after installs and before each launch; the launch check is skipped while the mods folder is the same as at
//! its last check (so nothing changes until the player changes the mods). What it added is told to the UI as the
//! `modDeps` event.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;

use anyhow::Result;
use serde::Serialize;
use serde_json::Value;

use super::dupes::{Guard, ModPick};
use super::fit::Fit;
use super::index::{folder_of, load_index, save_index};
use super::jarmeta::{remote_zip_texts, RemoteFile};
use super::moddeps::{self, Links};
use super::{curseforge, modrinth};
use crate::core::events::{self, Task};
use crate::core::types::{source_of, ContentKind, ContentSource, Instance, LoaderType, SearchQuery};
use crate::core::{instances, paths};
use crate::tr;

/// One mod file in mods/.
#[derive(Debug, Clone)]
pub struct Jar {
    pub file: String,
    pub enabled: bool,
    pub name: String,
    pub links: Links,
}

/// A required mod id: who needs it.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Need {
    /// The mod's name (once installed) or its id.
    pub name: String,
    pub id: String,
    /// The mods that need it, by name.
    pub needed_by: Vec<String>,
}

/// What one check did (the `modDeps` event).
#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    pub instance_id: String,
    /// Installed from Modrinth or CurseForge.
    pub added: Vec<Need>,
    /// Not found for this loader and Minecraft version.
    pub not_found: Vec<Need>,
    /// Installed mods updated so other mods run.
    pub updated: Vec<super::fit::AlsoUpdated>,
    /// Mods held back until the instance's loader is updated.
    pub needs_loader: Vec<super::fit::LoaderNeed>,
}

impl Outcome {
    pub fn is_empty(&self) -> bool {
        self.added.is_empty() && self.not_found.is_empty() && self.updated.is_empty() && self.needs_loader.is_empty()
    }
}

// ---------- The mods folder ----------

type Stamp = (u64, Option<SystemTime>);

/// Links by path, kept while the file stays the same (a big pack is read once, not at every launch).
fn cached_links(path: &Path) -> Links {
    static CACHE: OnceLock<Mutex<HashMap<PathBuf, (Stamp, Links)>>> = OnceLock::new();
    let cache = CACHE.get_or_init(Default::default);
    let stamp: Stamp = std::fs::metadata(path).map(|m| (m.len(), m.modified().ok())).unwrap_or_default();
    if let Some((s, l)) = cache.lock().unwrap().get(path) {
        if *s == stamp {
            return l.clone();
        }
    }
    let links = moddeps::links_of(path);
    cache.lock().unwrap().insert(path.to_path_buf(), (stamp, links.clone()));
    links
}

/// The mod files in `dir` (on and off), with their links and names (blocking).
pub fn read_folder(dir: &Path) -> Vec<Jar> {
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| {
            let l = n.to_lowercase();
            l.ends_with(".jar") || l.ends_with(".jar.disabled")
        })
        .collect();
    names.sort_by_key(|n| n.to_lowercase());
    names
        .into_iter()
        .map(|file| {
            let path = dir.join(&file);
            let links = cached_links(&path);
            let name = super::jarmeta::read_jar(&path).name.or_else(|| links.ids.iter().next().cloned()).unwrap_or_else(|| file.clone());
            let enabled = !file.to_lowercase().ends_with(".disabled");
            Jar { file, enabled, name, links }
        })
        .collect()
}

/// A mod id as loaders compare them: Forge and NeoForge ids can't hold `-`, so Forge ports of Fabric mods (Forgified
/// Fabric API's `fabric_api_base`) and Sinytra Connector use `_` where Fabric uses `-`.
fn same_id(id: &str) -> String {
    id.replace('-', "_")
}

/// Mod ids the jars that are on need (as `loader` reads each jar) and no jar provides: id → the names of the mods
/// that need it. An id only a turned-off jar provides isn't listed (see the top of this file).
pub fn missing(jars: &[Jar], loader: LoaderType) -> BTreeMap<String, Vec<String>> {
    let have: BTreeSet<String> = jars.iter().flat_map(|j| j.links.ids.iter()).map(|i| same_id(i)).collect();
    let connector = have.contains("connector");
    let mut out: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for j in jars.iter().filter(|j| j.enabled) {
        let Some(needs) = j.links.needs_for(loader, connector) else { continue };
        for n in needs.iter().filter(|n| !have.contains(&same_id(n)) && !moddeps::builtin(n)) {
            let by = out.entry(n.clone()).or_default();
            if !by.contains(&j.name) {
                by.push(j.name.clone());
            }
        }
    }
    out
}

/// What the mods folder looks like: names, sizes and times of the jars that are on.
fn folder_stamp(dir: &Path) -> String {
    let mut parts: Vec<String> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if !name.to_lowercase().ends_with(".jar") {
                return None;
            }
            let m = e.metadata().ok()?;
            let t = m.modified().ok().and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
            Some(format!("{name}|{}|{t}", m.len()))
        })
        .collect();
    parts.sort();
    format!("{:x}", md5_like(&parts.join("\n")))
}

/// A short, stable hash of a string (FNV-1a, 64 bits): enough to tell two folder listings apart.
fn md5_like(s: &str) -> u64 {
    s.bytes().fold(0xcbf2_9ce4_8422_2325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100_0000_01b3))
}

// ---------- Finding a mod by its id ----------

/// Mods whose Modrinth slug isn't their mod id, and Fabric API's own modules.
fn alias(id: &str, loader: LoaderType) -> Option<&'static str> {
    let fabric_api = match loader {
        LoaderType::Quilt => "qsl",
        LoaderType::Legacyfabric => "legacy-fabric-api",
        // Ornithe Standard Libraries.
        LoaderType::Ornithe => "osl",
        _ => "fabric-api",
    };
    Some(match id {
        "fabric" | "fabric-api" | "fabric_api" => fabric_api,
        "quilted_fabric_api" | "qsl" | "quilt_base" => "qsl",
        "architectury" => "architectury-api",
        "cloth_config" | "cloth-config" | "cloth-config2" | "cloth_config2" | "cloth-config-forge" => "cloth-config",
        "owo" => "owo-lib",
        "kotlinforforge" => "kotlin-for-forge",
        "fabric-language-kotlin" | "fabric_language_kotlin" => "fabric-language-kotlin",
        "yet_another_config_lib_v3" | "yet-another-config-lib" | "yet_another_config_lib" | "yacl" => "yacl",
        "forgeconfigapiport" => "forge-config-api-port",
        "puzzleslib" => "puzzles-lib",
        "resourcefullib" => "resourceful-lib",
        "geckolib3" | "geckolib" => "geckolib",
        "bookshelf" => "bookshelf-lib",
        "supermartijn642corelib" => "supermartijn642s-core-lib",
        "supermartijn642configlib" => "supermartijn642s-config-lib",
        "cristellib" => "cristel-lib",
        "placeholder-api" => "placeholder-api",
        // Fabric API's modules: "fabric-networking-api-v1", "fabric-api-base", "fabric-rendering-v1"…
        _ if id.starts_with("fabric-") && (id.contains("-api") || id.rsplit('-').next().is_some_and(|v| v.len() > 1 && v.starts_with('v') && v[1..].chars().all(|c| c.is_ascii_digit()))) => fabric_api,
        _ => return None,
    })
}

/// The slugs to try first for mod id `id` before searching: its known project, then the id as a slug.
fn slugs(id: &str, loader: LoaderType) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    if let Some(a) = alias(id, loader) {
        out.push(a.to_string());
    }
    for s in [id.to_string(), id.replace('_', "-")] {
        if !out.contains(&s) {
            out.push(s);
        }
    }
    out
}

/// "fabric-api-base-0.4.42+6573ed8c19.jar" → "fabric-api-base": the mod id a bundled jar's file name starts with.
pub(super) fn nested_id(file: &str) -> Option<String> {
    let stem = file.rsplit('/').next()?.strip_suffix(".jar")?;
    let mut cut = stem.len();
    for (i, _) in stem.match_indices(['-', '_']) {
        if stem[i + 1..].chars().next().is_some_and(|c| c.is_ascii_digit()) {
            cut = i;
            break;
        }
    }
    let id = stem[..cut].to_lowercase();
    (!id.is_empty()).then_some(id)
}

const REMOTE_FILES: [&str; 5] = ["fabric.mod.json", "quilt.mod.json", "META-INF/mods.toml", "META-INF/neoforge.mods.toml", "META-INF/jarjar/metadata.json"];

/// The mod ids a jar provides, from its metadata texts: its own ids, `provides`, and the jars bundled in it by name.
pub(super) fn provided(texts: &BTreeMap<&str, String>) -> BTreeSet<String> {
    let mut links = Links::default();
    if let Some(t) = texts.get("fabric.mod.json") {
        moddeps::fabric(t, &mut links);
    }
    if let Some(t) = texts.get("quilt.mod.json") {
        moddeps::quilt(t, &mut links);
    }
    for f in ["META-INF/mods.toml", "META-INF/neoforge.mods.toml"] {
        if let Some(t) = texts.get(f) {
            moddeps::mods_toml(t, &mut links);
        }
    }
    let mut ids = links.ids;
    let json = |f: &str| texts.get(f).and_then(|t| serde_json::from_str::<Value>(t.trim_start_matches('\u{feff}')).ok());
    // Fabric's "jars": [{"file": "META-INF/jars/x-1.0.jar"}]; Quilt's under quilt_loader.
    for v in [json("fabric.mod.json"), json("quilt.mod.json").and_then(|q| q.get("quilt_loader").cloned())].into_iter().flatten() {
        for j in v.get("jars").and_then(Value::as_array).into_iter().flatten() {
            let file = j.get("file").and_then(Value::as_str).or(j.as_str());
            ids.extend(file.and_then(nested_id));
        }
    }
    // Forge/NeoForge jar-in-jar: {"jars": [{"identifier": {"group": …, "artifact": …}, "path": …}]}.
    if let Some(v) = json("META-INF/jarjar/metadata.json") {
        for j in v.get("jars").and_then(Value::as_array).into_iter().flatten() {
            ids.extend(j.pointer("/identifier/artifact").and_then(Value::as_str).map(str::to_lowercase));
            ids.extend(j.get("path").and_then(Value::as_str).and_then(nested_id));
        }
    }
    ids
}

/// Whether the jar a project would install provides `id`: Some(false) when it says it doesn't, None when it can't
/// be read.
async fn provides(file: &RemoteFile, id: &str) -> Option<bool> {
    let texts = remote_zip_texts(&file.url, file.size?, &REMOTE_FILES).await?;
    if texts.is_empty() {
        return None;
    }
    let ids = provided(&texts);
    Some(ids.contains(id) || ids.contains(&id.replace('_', "-")) || ids.contains(&id.replace('-', "_")))
}

async fn planned(inst: &Instance, project_id: &str) -> Option<RemoteFile> {
    let r = match source_of(project_id) {
        ContentSource::Curseforge => curseforge::planned_file(inst, project_id, ContentKind::Mod, None).await,
        _ => modrinth::planned_file(inst, project_id, ContentKind::Mod, None).await,
    };
    r.ok().flatten()
}

/// Whether `a` and `b` name the same thing, ignoring case, `-`, `_` and spaces.
fn same_name(a: &str, b: &str) -> bool {
    let norm = |s: &str| s.chars().filter(|c| c.is_alphanumeric()).collect::<String>().to_lowercase();
    norm(a) == norm(b)
}

/// The project (a Modrinth id or slug, or "cf:<id>") that has a version of mod `id` for this instance. A project is
/// only taken when its jar says it provides `id` (or, for a known alias or a slug equal to the id, when the jar
/// can't be read).
pub async fn find(inst: &Instance, id: &str) -> Option<String> {
    let id = id.to_lowercase();
    // Known projects and the id as a slug.
    for (i, slug) in slugs(&id, inst.loader).into_iter().enumerate() {
        let trusted = i == 0 && alias(&id, inst.loader).is_some();
        let Some(file) = planned(inst, &slug).await else { continue };
        match provides(&file, &id).await {
            Some(true) => return Some(slug),
            None if trusted || same_name(&slug, &id) => return Some(slug),
            Some(false) if trusted => return Some(slug),
            _ => {}
        }
    }
    // A search on each site, for this loader and Minecraft version; names closest to the id first.
    let mut sources = vec![ContentSource::Modrinth];
    if curseforge::available().await {
        sources.push(ContentSource::Curseforge);
    }
    for source in sources {
        let q = SearchQuery {
            query: id.replace(['_', '-'], " "),
            kind: ContentKind::Mod,
            source: Some(source),
            game_version: Some(inst.mc_version.clone()),
            loader: Some(inst.loader),
            sort: None,
            categories: Vec::new(),
            environment: None,
            open_source: false,
            offset: None,
            limit: Some(10),
        };
        let Ok(res) = super::sources::search(&q).await else { continue };
        let mut hits = res.hits;
        hits.sort_by_key(|h| !(same_name(&h.slug, &id) || same_name(&h.title, &id)));
        for h in hits.into_iter().take(5) {
            let Some(file) = planned(inst, &h.id).await else { continue };
            if provides(&file, &id).await == Some(true) {
                return Some(h.id);
            }
        }
    }
    None
}

// ---------- Installing what's missing ----------

/// Installs what the mods in `inst` need and don't have, a few rounds deep (a new mod can need
/// another), then updates installed mods others need in another version. `task` shows the progress.
pub async fn fill(inst: &Instance, task: &Task) -> Result<Outcome> {
    let mut out = Outcome { instance_id: inst.id.clone(), ..Default::default() };
    if !(inst.loader.fabric_based() || matches!(inst.loader, LoaderType::Forge | LoaderType::Neoforge)) {
        return Ok(out);
    }
    let dir = folder_of(inst, ContentKind::Mod);
    let mut tried: BTreeSet<String> = BTreeSet::new();
    let mut fit = Fit::on();
    for _round in 0..4 {
        let d = dir.clone();
        let jars = tokio::task::spawn_blocking(move || read_folder(&d)).await?;
        let wanted: Vec<(String, Vec<String>)> = missing(&jars, inst.loader).into_iter().filter(|(id, _)| !tried.contains(id)).collect();
        if wanted.is_empty() {
            break;
        }
        let mut idx = load_index(&inst.id).await;
        let mut guard = Guard::open(inst, ContentKind::Mod, &idx).await;
        let mut blocked = Vec::new();
        // Ids the jars installed this round provide (one mod's own dependencies can be another missing one).
        let mut now_have: BTreeSet<String> = BTreeSet::new();
        for (id, by) in wanted {
            tried.insert(id.clone());
            if now_have.contains(&same_id(&id)) {
                continue;
            }
            task.update(tr!("autodeps.finding", "Looking for {id} (needed by {by})", id = id.clone(), by = by.join(", ")), None);
            let Some(project) = find(inst, &id).await else {
                out.not_found.push(Need { name: id.clone(), id, needed_by: by });
                continue;
            };
            let before: BTreeSet<String> = idx.keys().cloned().collect();
            let files_before = super::clash::jar_names(&dir);
            fit.pick = Some(ModPick { id: project.clone(), kind: ContentKind::Mod, title: id.clone(), author: String::new(), slug: String::new(), version_id: None });
            let held_before = fit.needs.len();
            let r = super::fit::install_pick(inst, task, &mut idx, &mut guard, &mut blocked, &project, ContentKind::Mod, None, &mut fit).await;
            match r {
                Ok(()) => {
                    // Each new jar, named as its index entry says: the one that provides `id` first, then what came
                    // along with it (its own dependencies), as needed by it.
                    let titles: BTreeMap<String, String> =
                        idx.iter().filter(|(k, _)| !before.contains(*k)).map(|(k, e)| (k.rsplit('/').next().unwrap_or(k).to_string(), e.title.clone())).collect();
                    let mut main: Option<Need> = None;
                    let mut extras: Vec<Need> = Vec::new();
                    for f in super::clash::jar_names(&dir).difference(&files_before) {
                        let links = cached_links(&dir.join(f));
                        let name = titles.get(f).cloned().unwrap_or_else(|| f.clone());
                        if main.is_none() && links.ids.contains(&id) {
                            main = Some(Need { name, id: id.clone(), needed_by: by.clone() });
                        } else {
                            let own = super::jarmeta::read_jar(&dir.join(f)).ids.into_iter().next().or_else(|| links.ids.iter().next().cloned()).unwrap_or_else(|| name.clone());
                            extras.push(Need { name, id: own, needed_by: Vec::new() });
                        }
                        now_have.extend(links.ids.iter().map(|i| same_id(i)));
                    }
                    let main = main.unwrap_or_else(|| Need { name: id.clone(), id: id.clone(), needed_by: by.clone() });
                    for mut e in extras {
                        e.needed_by = vec![main.name.clone()];
                        out.added.push(e);
                    }
                    out.added.push(main);
                }
                // Held for a newer loader: the event asks the player.
                Err(_) if fit.needs.len() > held_before => {}
                Err(e) => {
                    eprintln!("[autodeps] couldn't install {project} for {id}: {e:#}");
                    out.not_found.push(Need { name: id.clone(), id, needed_by: by });
                }
            }
        }
        guard.save().await;
        save_index(&inst.id, &idx).await?;
        if !blocked.is_empty() {
            curseforge::add_pending(&inst.id, blocked).await?;
        }
    }
    // Installed mods outside a range another mod asks for: a version that fits every mod, where one exists.
    let mut idx = load_index(&inst.id).await;
    let mut guard = Guard::open(inst, ContentKind::Mod, &idx).await;
    let mut blocked = Vec::new();
    if let Err(e) = super::fit::fix_ranges(inst, task, &mut idx, &mut guard, &mut blocked, &mut fit).await {
        eprintln!("[autodeps] couldn't update a mod another one needs: {e:#}");
    }
    guard.save().await;
    save_index(&inst.id, &idx).await?;
    if !blocked.is_empty() {
        curseforge::add_pending(&inst.id, blocked).await?;
    }
    out.updated = std::mem::take(&mut fit.updated);
    out.needs_loader = std::mem::take(&mut fit.needs);
    Ok(out)
}

/// One check at a time per instance (an install's check and a launch's check wait for each other).
fn lock_for(id: &str) -> std::sync::Arc<tokio::sync::Mutex<()>> {
    static LOCKS: OnceLock<Mutex<HashMap<String, std::sync::Arc<tokio::sync::Mutex<()>>>>> = OnceLock::new();
    LOCKS.get_or_init(Default::default).lock().unwrap().entry(id.to_string()).or_default().clone()
}

fn stamp_file(id: &str) -> PathBuf {
    paths::instance_dir(id).join("moddeps-checked.txt")
}

/// Checks instance `id` unless its mods are as they were at the last check; tells the UI what changed.
async fn check(id: &str, force: bool) -> Result<Outcome> {
    let lock = lock_for(id);
    let _held = lock.lock().await;
    let inst = instances::get(id).await?;
    // The mod test turns mods off and on by itself.
    if crate::game::crashfix::bisect::load(&paths::instance_dir(id)).is_some_and(|b| !b.done) {
        return Ok(Outcome { instance_id: id.to_string(), ..Default::default() });
    }
    let dir = folder_of(&inst, ContentKind::Mod);
    let d = dir.clone();
    let stamp = tokio::task::spawn_blocking(move || folder_stamp(&d)).await?;
    if !force && std::fs::read_to_string(stamp_file(id)).ok().as_deref() == Some(stamp.as_str()) {
        return Ok(Outcome { instance_id: id.to_string(), ..Default::default() });
    }
    // Nothing missing and no mod outside another's range: no task in the dock, nothing online.
    let d = dir.clone();
    let loader = inst.loader;
    let (i, idx) = (inst.clone(), load_index(id).await);
    let any = tokio::task::spawn_blocking(move || !missing(&read_folder(&d), loader).is_empty() || super::fit::has_out_of_range(&i, &idx)).await?;
    let outcome = if any {
        let inst2 = inst.clone();
        Task::run(tr!("autodeps.title", "Adding mods that other mods need"), Some(id.to_string()), move |task| async move { fill(&inst2, &task).await }).await?
    } else {
        Outcome { instance_id: id.to_string(), ..Default::default() }
    };
    let d = dir.clone();
    let after = tokio::task::spawn_blocking(move || folder_stamp(&d)).await?;
    let _ = std::fs::write(stamp_file(id), after);
    if !outcome.is_empty() {
        events::emit("modDeps", outcome.clone());
    }
    Ok(outcome)
}

/// After content went into instance `id`: what its mods need comes along, in the background.
pub fn after_install(id: &str) {
    let id = id.to_string();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = check(&id, true).await {
            eprintln!("[autodeps] {id}: {e:#}");
        }
    });
}

/// Before a launch: what the mods need is installed first (offline or on error, the launch goes on as before).
pub async fn before_launch(id: &str) {
    match tokio::time::timeout(std::time::Duration::from_secs(120), check(id, false)).await {
        Ok(Err(e)) => eprintln!("[autodeps] {id}: {e:#}"),
        Err(_) => eprintln!("[autodeps] {id}: gave up after 2 minutes"),
        _ => {}
    }
}

/// Marks instance `id`'s mods as checked as they are now, so the next launch doesn't look (for tools and tests that
/// want the loader to meet a missing dependency).
pub fn mark_checked(id: &str) -> Result<()> {
    let inst_dir = paths::game_dir(id).join("mods");
    std::fs::write(stamp_file(id), folder_stamp(&inst_dir))?;
    Ok(())
}

/// `content:missingDeps` [id]: installs what the instance's mods need now, whatever the last check said.
pub async fn fill_now(id: &str) -> Result<Outcome> {
    check(id, true).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fabric_api_for_old_versions() {
        assert_eq!(alias("fabric-api", LoaderType::Legacyfabric), Some("legacy-fabric-api"));
        assert_eq!(alias("fabric-networking-api-v1", LoaderType::Ornithe), Some("osl"));
        assert_eq!(alias("fabric", LoaderType::Fabric), Some("fabric-api"));
        assert_eq!(crate::content::index::parse_loader("legacy-fabric"), Some(LoaderType::Legacyfabric));
        assert_eq!(crate::content::index::parse_loader("Ornithe"), Some(LoaderType::Ornithe));
    }

    fn jar(file: &str, enabled: bool, ids: &[&str], needs: &[&str]) -> Jar {
        Jar {
            file: file.into(),
            enabled,
            name: ids.first().map_or(file.to_string(), |s| s.to_string()),
            links: Links { ids: ids.iter().map(|s| s.to_string()).collect(), needs: needs.iter().map(|s| s.to_string()).collect(), ..Default::default() },
        }
    }

    #[test]
    fn finds_what_no_jar_provides() {
        let jars = vec![
            jar("api.jar", true, &["fabric-api", "fabric-api-base"], &[]),
            jar("sodium-extra.jar", true, &["sodium-extra"], &["sodium", "fabric-api-base"]),
            jar("iris.jar", true, &["iris"], &["sodium"]),
            jar("old.jar.disabled", false, &["old"], &["gone"]),
            jar("lib.jar.disabled", false, &["cloth-config"], &[]),
            jar("uses-lib.jar", true, &["uses"], &["cloth-config"]),
        ];
        let m = missing(&jars, LoaderType::Fabric);
        // cloth-config is in a turned-off jar: left alone, not installed twice. A turned-off jar's needs don't count.
        assert_eq!(m.keys().cloned().collect::<Vec<_>>(), ["sodium"]);
        assert_eq!(m["sodium"], ["sodium-extra", "iris"]);
    }

    #[test]
    fn reads_only_what_the_loader_reads() {
        use super::moddeps::Meta;
        let set = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<BTreeSet<String>>();
        // Incendium and Build Guide ship one jar for Fabric, Quilt and NeoForge: on NeoForge only its neoforge.mods.toml counts.
        let mut multi = jar("Incendium.jar", true, &["incendium"], &["fabric-api-base", "quilt_resource_loader", "lithostitched"]);
        multi.links.by_meta = vec![
            (Meta::Fabric, set(&["fabric-api-base", "lithostitched"])),
            (Meta::Quilt, set(&["quilt_resource_loader", "lithostitched"])),
            (Meta::NeoToml, set(&["lithostitched"])),
        ];
        let jars = vec![multi.clone(), jar("lithostitched.jar", true, &["lithostitched"], &[])];
        assert!(missing(&jars, LoaderType::Neoforge).is_empty());
        assert_eq!(missing(&jars, LoaderType::Fabric).keys().cloned().collect::<Vec<_>>(), ["fabric-api-base"]);
        assert_eq!(missing(&jars, LoaderType::Quilt).keys().cloned().collect::<Vec<_>>(), ["quilt_resource_loader"]);
        // A Fabric-only jar on NeoForge counts only with Sinytra Connector, whose Forgified Fabric API names its modules with `_`.
        let mut fabric_only = jar("BuildGuide.jar", true, &["buildguide"], &["fabric-key-binding-api-v1"]);
        fabric_only.links.by_meta = vec![(Meta::Fabric, set(&["fabric-key-binding-api-v1"]))];
        assert!(missing(&[fabric_only.clone()], LoaderType::Neoforge).is_empty());
        let with_connector = vec![fabric_only, jar("connector.jar", true, &["connector"], &[]), jar("ffapi.jar", true, &["fabric_key_binding_api_v1"], &[])];
        assert!(missing(&with_connector, LoaderType::Neoforge).is_empty());
    }

    #[test]
    fn mod_ids_map_to_projects() {
        assert_eq!(slugs("fabric-networking-api-v1", LoaderType::Fabric)[0], "fabric-api");
        assert_eq!(slugs("fabric-api-base", LoaderType::Fabric)[0], "fabric-api");
        assert_eq!(slugs("fabric-rendering-v1", LoaderType::Quilt)[0], "qsl");
        assert_eq!(slugs("cloth_config", LoaderType::Forge)[0], "cloth-config");
        assert_eq!(slugs("architectury", LoaderType::Fabric)[0], "architectury-api");
        // Not Fabric API: its own project.
        assert_eq!(slugs("fabric-language-kotlin", LoaderType::Fabric)[0], "fabric-language-kotlin");
        assert_eq!(slugs("some_mod", LoaderType::Neoforge), ["some_mod", "some-mod"]);
        assert_eq!(slugs("sodium", LoaderType::Fabric), ["sodium"]);
    }

    #[test]
    fn bundled_jars_are_named_by_file() {
        assert_eq!(nested_id("META-INF/jars/fabric-api-base-0.4.42+6573ed8c19.jar").as_deref(), Some("fabric-api-base"));
        assert_eq!(nested_id("META-INF/jarjar/mixinextras-forge-0.3.5.jar").as_deref(), Some("mixinextras-forge"));
        // A number after a separator starts the version, as in most bundled jars' names.
        assert_eq!(nested_id("META-INF/jars/cloth_config_2.jar").as_deref(), Some("cloth_config"));
        assert_eq!(nested_id("readme.txt"), None);
    }

    #[test]
    fn provided_ids_come_from_every_metadata_file() {
        let mut texts: BTreeMap<&str, String> = BTreeMap::new();
        texts.insert(
            "fabric.mod.json",
            r#"{"id":"fabric-api","provides":["fabric"],"jars":[{"file":"META-INF/jars/fabric-networking-api-v1-4.0.1+abc.jar"}],"depends":{"fabricloader":">=0.15"}}"#.into(),
        );
        let ids = provided(&texts);
        assert!(ids.contains("fabric-api") && ids.contains("fabric") && ids.contains("fabric-networking-api-v1"));
        assert!(!ids.contains("fabricloader"));

        let mut texts: BTreeMap<&str, String> = BTreeMap::new();
        texts.insert("META-INF/neoforge.mods.toml", "[[mods]]\nmodId=\"create\"\n[[dependencies.create]]\nmodId=\"ponder\"\ntype=\"required\"\n".into());
        texts.insert("META-INF/jarjar/metadata.json", r#"{"jars":[{"identifier":{"group":"com.tterrag","artifact":"Registrate"},"path":"META-INF/jarjar/registrate-1.3.jar"}]}"#.into());
        let ids = provided(&texts);
        assert!(ids.contains("create") && ids.contains("registrate"));
        assert!(!ids.contains("ponder"));
    }

    #[test]
    fn folder_stamp_changes_with_the_jars() {
        let dir = std::env::temp_dir().join(format!("autodeps-stamp-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let empty = folder_stamp(&dir);
        std::fs::write(dir.join("a.jar"), b"x").unwrap();
        let one = folder_stamp(&dir);
        assert_ne!(empty, one);
        std::fs::write(dir.join("b.jar.disabled"), b"x").unwrap();
        assert_eq!(one, folder_stamp(&dir), "turned-off jars don't count");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
