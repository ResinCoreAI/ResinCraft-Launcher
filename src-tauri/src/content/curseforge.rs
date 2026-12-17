//! CurseForge's public API (https://docs.curseforge.com/rest-api/). Every call needs the user's API key.

use std::collections::{HashMap, HashSet};
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use anyhow::Result;
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Value};

use super::details;
use super::dupes::{dedupe_pack, dep_facts, skipped_text, Guard, ModFacts, ModPick};
use super::fit::{Cand, Fit};
use super::index::{
    discard_instance, folder_of, index_key, load_index, loaders_for, open_zip, parse_date_ms, read_zip_text, remove_project_files, safe_name, save_index, ContentIndex, IndexEntry, InstanceGuard,
};
use super::jarmeta::RemoteFile;
use super::packswitch::{Layer, PackTarget, Side, TargetFile};
use crate::core::ctx::http;
use crate::core::events::Task;
use crate::core::fsutil::safe_join;
use crate::core::instances;
use crate::core::net::{body_of, download_all, download_file, known_fingerprint, learn_fingerprint, save_verified, send_json, status_of, DownloadItem, Hash};
use crate::core::paths;
use crate::core::settings;
use crate::core::text::Text;
use crate::core::types::{
    ContentItem, ContentKind, ContentSource, GalleryImage, Instance, LoaderType, ModpackRef, NewInstance, PendingDownload, ProjectDependency, ProjectDetails,
    ProjectHit, ProjectLink, ProjectVersion, SearchQuery, SearchResult, UpdateRef, VersionInfo, WorldInfo,
};
use crate::{bail_tr, err_tr, tr};

const API: &str = "https://api.curseforge.com/v1";
const MINECRAFT: u32 = 432;
const REQUIRED_DEPENDENCY: u32 = 3;
const SHA1: u32 = 1;
/// CurseForge's class for maps and worlds.
const WORLDS: u32 = 17;

fn class_of(kind: ContentKind) -> u32 {
    match kind {
        ContentKind::Mod => 6,
        ContentKind::Modpack => 4471,
        ContentKind::Resourcepack => 12,
        ContentKind::Shader => 6552,
        ContentKind::World => WORLDS,
        // Bukkit plugins (dev.bukkit.org).
        ContentKind::Plugin => 5,
    }
}

fn kind_of_class(class: u32) -> Option<ContentKind> {
    match class {
        6 => Some(ContentKind::Mod),
        4471 => Some(ContentKind::Modpack),
        12 => Some(ContentKind::Resourcepack),
        6552 => Some(ContentKind::Shader),
        WORLDS => Some(ContentKind::World),
        _ => None,
    }
}

fn folder_of_class(class: u32) -> &'static str {
    match class {
        12 => "resourcepacks",
        6552 => "shaderpacks",
        _ => "mods",
    }
}

fn loader_id(l: LoaderType) -> Option<u32> {
    match l {
        LoaderType::Forge => Some(1),
        // CurseForge files old-version Fabric mods (Legacy Fabric, Ornithe) under Fabric.
        LoaderType::Fabric | LoaderType::Legacyfabric | LoaderType::Ornithe => Some(4),
        LoaderType::Quilt => Some(5),
        LoaderType::Neoforge => Some(6),
        LoaderType::Liteloader => Some(3),
        LoaderType::Vanilla | LoaderType::Horizon => None,
    }
}

const LOADER_NAMES: [&str; 5] = ["forge", "fabric", "quilt", "neoforge", "liteloader"];

/// "cf:238222" → 238222.
pub fn cf_id(project_id: &str) -> u64 {
    project_id.strip_prefix("cf:").unwrap_or(project_id).parse().unwrap_or(0)
}

fn prefixed(id: u64) -> String {
    format!("cf:{id}")
}

// ---------- API shapes ----------

#[derive(Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
struct CfLogo {
    thumbnail_url: String,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct CfName {
    name: String,
}

#[derive(Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
struct CfLinks {
    website_url: String,
    source_url: Option<String>,
    issues_url: Option<String>,
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct CfMod {
    id: u64,
    name: String,
    #[serde(default)]
    slug: String,
    #[serde(default)]
    summary: String,
    #[serde(default)]
    class_id: Option<u32>,
    #[serde(default)]
    download_count: f64,
    #[serde(default)]
    thumbs_up_count: f64,
    #[serde(default)]
    date_modified: String,
    #[serde(default)]
    logo: Option<CfLogo>,
    #[serde(default)]
    authors: Vec<CfName>,
    #[serde(default)]
    categories: Vec<CfName>,
    #[serde(default)]
    links: CfLinks,
    /// The newest file per game version and loader.
    #[serde(default)]
    latest_files: Vec<CfFile>,
}

impl CfMod {
    fn icon(&self) -> Option<String> {
        self.logo.as_ref().map(|l| l.thumbnail_url.clone()).filter(|u| !u.is_empty())
    }

    /// What identifies this mod on other sites: names, links and the hashes of `file` plus its recent files.
    fn facts(&self, file: Option<&CfFile>) -> ModFacts {
        let links = [&self.links.source_url, &self.links.issues_url].into_iter().flatten().filter(|l| !l.is_empty()).cloned().collect();
        let sha1s = file.into_iter().chain(&self.latest_files).filter_map(CfFile::sha1).collect();
        dep_facts(prefixed(self.id), &self.name, &self.slug, self.authors.iter().map(|a| a.name.clone()).collect(), links, sha1s)
    }
}

#[derive(Deserialize, Clone)]
struct CfHash {
    value: String,
    algo: u32,
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct CfDependency {
    mod_id: u64,
    relation_type: u32,
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct CfFile {
    id: u64,
    mod_id: u64,
    #[serde(default)]
    display_name: String,
    file_name: String,
    #[serde(default)]
    release_type: u32,
    #[serde(default)]
    file_date: String,
    #[serde(default)]
    file_length: Option<u64>,
    #[serde(default)]
    download_count: f64,
    #[serde(default)]
    download_url: Option<String>,
    #[serde(default)]
    game_versions: Vec<String>,
    #[serde(default)]
    hashes: Vec<CfHash>,
    #[serde(default)]
    dependencies: Vec<CfDependency>,
    #[serde(default)]
    is_server_pack: Option<bool>,
    #[serde(default)]
    server_pack_file_id: Option<u64>,
    #[serde(default)]
    file_fingerprint: Option<u64>,
}

impl CfFile {
    fn sha1(&self) -> Option<String> {
        self.hashes.iter().find(|h| h.algo == SHA1).map(|h| h.value.clone())
    }
    fn mc_versions(&self) -> Vec<String> {
        self.game_versions.iter().filter(|v| v.starts_with(|c: char| c.is_ascii_digit())).cloned().collect()
    }
    fn loaders(&self) -> Vec<String> {
        self.game_versions.iter().map(|v| v.to_lowercase()).filter(|v| LOADER_NAMES.contains(&v.as_str())).collect()
    }
    fn url(&self) -> Option<&str> {
        self.download_url.as_deref().filter(|u| !u.is_empty())
    }
}

// ---------- Requests ----------

async fn has_key() -> bool {
    settings::curseforge_available().await
}

/// `path` as CurseForge's API reads it (after /v1), with anything a URL can't carry as it is (spaces in a search)
/// percent-encoded, the same way a request straight to CurseForge would be.
fn api_path(path: &str) -> Result<String> {
    let url = reqwest::Url::parse(&format!("{API}{path}"))?;
    let full = match url.query() {
        Some(q) => format!("{}?{q}", url.path()),
        None => url.path().to_string(),
    };
    Ok(full.strip_prefix("/v1").unwrap_or(&full).to_string())
}

/// Raw response (data + pagination). With a key of the player's own, straight to CurseForge; otherwise through
/// ResinCraft Relay, which adds the key: the launcher is open source, so builds don't carry it (the relay's
/// keyproxy.rs, `POST /api/community/curseforge`).
pub(crate) async fn cf_raw<T: DeserializeOwned>(path: &str, body: Option<Value>) -> Result<T> {
    let own = settings::curseforge_key().await;
    if !own.is_empty() {
        let url = format!("{API}{path}");
        let req = match body {
            Some(b) => http().post(&url).json(&b),
            None => http().get(&url),
        };
        return match send_json(req.header("x-api-key", own)).await {
            Err(e) if matches!(status_of(&e), Some(401 | 403)) => bail_tr!("curseforge.badKey", "CurseForge rejected this build's API key. Try again later, or update ResinCraft."),
            r => r,
        };
    }
    let Some(relay) = crate::server::relay::settings() else {
        bail_tr!("curseforge.unavailable", "CurseForge isn't available in this build of ResinCraft.");
    };
    let url = format!("https://{}/api/community/curseforge", relay.domain);
    let req = http().post(&url).json(&serde_json::json!({ "path": api_path(path)?, "body": body }));
    send_json(req).await.map_err(relay_error)
}

/// What a failed call through ResinCraft Relay tells the player. CurseForge's own answers (a 404 for a file that's
/// gone, a 400) pass through as they are.
fn relay_error(e: anyhow::Error) -> anyhow::Error {
    let body = body_of(&e).unwrap_or_default();
    match status_of(&e) {
        // The relay has no CurseForge key, or is from before it asked CurseForge for launchers: CurseForge is hidden
        // again for a while (`settings::curseforge_available`).
        Some(503) => {
            settings::curseforge_relay_off();
            err_tr!("curseforge.unavailable", "CurseForge isn't available in this build of ResinCraft.")
        }
        Some(404) if body.contains("no such community request") => {
            settings::curseforge_relay_off();
            err_tr!("curseforge.unavailable", "CurseForge isn't available in this build of ResinCraft.")
        }
        Some(429) => err_tr!("curseforge.relayBusy", "Too many CurseForge requests from your network right now. Try again in a few minutes."),
        Some(s) if s < 500 => e,
        // 5xx, or the relay didn't answer at all (offline, no connection, timed out).
        _ => err_tr!("curseforge.relayDown", "CurseForge isn't reachable right now: ResinCraft Relay couldn't get an answer from it. Try again in a few minutes."),
    }
}

/// An error that only says CurseForge can't be asked through the relay right now (`relay_error`): the lookups that
/// skip CurseForge without a key skip it then too, instead of failing what they're part of (an export, the mods list).
fn relay_unavailable(e: &anyhow::Error) -> bool {
    crate::core::text::text_of(e).is_some_and(|t| matches!(t.key.as_str(), "curseforge.unavailable" | "curseforge.relayDown" | "curseforge.relayBusy"))
}

pub(crate) async fn cf<T: DeserializeOwned>(path: &str, body: Option<Value>) -> Result<T> {
    #[derive(Deserialize)]
    struct Data<T> {
        data: T,
    }
    Ok(cf_raw::<Data<T>>(path, body).await?.data)
}

fn fits(f: &CfFile, inst: &Instance, kind: ContentKind) -> bool {
    if f.is_server_pack == Some(true) || !f.game_versions.contains(&inst.mc_version) {
        return false;
    }
    if kind != ContentKind::Mod {
        return true;
    }
    let l = f.loaders();
    // Old files often carry no loader tag at all; trust the version match then.
    l.is_empty() || l.iter().any(|x| loaders_for(inst).contains(x))
}

// ---------- Search ----------

/// CurseForge's categories of a class (id, slug, name), asked once per class.
static CATEGORIES: std::sync::Mutex<Option<HashMap<u32, Vec<(u64, String, String)>>>> = std::sync::Mutex::new(None);

/// Where Modrinth's id and CurseForge's slug differ.
fn category_aliases(id: &str) -> &'static [&'static str] {
    match id {
        "adventure" => &["adventure-rpg", "adventure-and-rpg", "exploration"],
        "worldgen" => &["world-gen", "biomes", "structures", "dimensions"],
        "library" => &["api-and-library", "library-api"],
        "utility" => &["utility-qol", "utility"],
        "decoration" => &["cosmetic", "decoration"],
        "equipment" => &["armor-weapons-tools", "armor-tools-weapons"],
        "transportation" => &["player-transport", "transportation"],
        "optimization" => &["performance", "optimization"],
        "technology" => &["technology", "tech"],
        "combat" => &["combat-pvp", "combat"],
        "lightweight" => &["small-light", "lightweight"],
        "kitchen-sink" => &["extra-large", "kitchen-sink"],
        "minigame" => &["mini-game", "minigame"],
        "realistic" => &["photo-realistic", "realistic"],
        "512x+" => &["512x-and-higher", "512x"],
        "8x-" => &["8x-and-lower", "8x"],
        _ => &[],
    }
}

/// CurseForge's category ids for Discover's categories (those it has; the rest are left out).
async fn category_ids(class: u32, wanted: &[String]) -> Vec<u64> {
    let cached = CATEGORIES.lock().unwrap().as_ref().and_then(|m| m.get(&class).cloned());
    let list = match cached {
        Some(l) => l,
        None => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Cat {
                id: u64,
                #[serde(default)]
                slug: String,
                #[serde(default)]
                name: String,
            }
            let Ok(cats) = cf::<Vec<Cat>>(&format!("/categories?gameId={MINECRAFT}&classId={class}"), None).await else { return Vec::new() };
            let l: Vec<(u64, String, String)> = cats.into_iter().map(|c| (c.id, c.slug.to_lowercase(), c.name.to_lowercase())).collect();
            CATEGORIES.lock().unwrap().get_or_insert_with(HashMap::new).insert(class, l.clone());
            l
        }
    };
    let mut out = Vec::new();
    for w in wanted {
        let w = w.to_lowercase();
        let names: Vec<String> = std::iter::once(w.clone()).chain(category_aliases(&w).iter().map(|a| a.to_string())).collect();
        let hit = list.iter().find(|(_, slug, _)| names.contains(slug)).or_else(|| list.iter().find(|(_, _, name)| name.replace(' ', "-") == w || name == &w.replace('-', " ")));
        if let Some((id, _, _)) = hit {
            if !out.contains(id) {
                out.push(*id);
            }
        }
    }
    out
}

/// The search's parameters but categories (they need CurseForge's own ids). The relay loads the lists Discover opens
/// with ahead, by these very addresses (its discover.rs `preload_lists`; `tests::discover_opens_with_what_the_relay_preloads`).
fn search_params(q: &SearchQuery, page_size: u32) -> Vec<String> {
    let mut params = vec![
        format!("gameId={MINECRAFT}"),
        format!("classId={}", class_of(q.kind)),
        format!("index={}", q.offset.unwrap_or(0)),
        format!("pageSize={page_size}"),
        "sortOrder=desc".to_string(),
    ];
    if !q.query.is_empty() {
        params.push(format!("searchFilter={}", urlencoding::encode(&q.query)));
    }
    // CurseForge has no "relevance" sort: with a search term its default order is relevance, without one use popularity.
    let sort = match q.sort.as_deref().unwrap_or("relevance") {
        "relevance" => (q.query.is_empty()).then_some(2),
        "downloads" => Some(6),
        "follows" => Some(2),
        "newest" => Some(11),
        "updated" => Some(3),
        _ => None,
    };
    if let Some(s) = sort {
        params.push(format!("sortField={s}"));
    }
    let gv = q.game_version.as_deref().filter(|v| !v.is_empty());
    if let Some(v) = gv {
        params.push(format!("gameVersion={}", urlencoding::encode(v)));
    }
    // The loader filter only works together with a game version.
    let loader = match q.loader {
        Some(LoaderType::Quilt) => loader_id(LoaderType::Fabric),
        Some(l) => loader_id(l),
        None => None,
    };
    if let (ContentKind::Mod | ContentKind::Modpack, Some(l), Some(_)) = (q.kind, loader, gv) {
        params.push(format!("modLoaderType={l}"));
    }
    params
}

pub async fn search(q: &SearchQuery) -> Result<SearchResult> {
    let page_size = q.limit.unwrap_or(20).min(50);
    let mut params = search_params(q, page_size);
    // Discover's categories are Modrinth's ids: matched to CurseForge's own by slug or name.
    if !q.categories.is_empty() {
        let ids = category_ids(class_of(q.kind), &q.categories).await;
        if !ids.is_empty() {
            params.push(format!("categoryIds={}", urlencoding::encode(&serde_json::to_string(&ids)?)));
        }
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Pagination {
        index: u64,
        total_count: u64,
    }
    #[derive(Deserialize)]
    struct Res {
        data: Vec<CfMod>,
        pagination: Pagination,
    }
    let path = format!("/mods/search?{}", params.join("&"));
    let res: Res = super::relaycache::json(&format!("{API}{path}"), cf_raw(&path, None)).await?;
    Ok(SearchResult {
        // CurseForge refuses offsets past 10,000.
        total: res.pagination.total_count.min(10_000 - page_size as u64),
        offset: res.pagination.index,
        hits: res.data.iter().map(to_hit).collect(),
    })
}

fn to_hit(m: &CfMod) -> ProjectHit {
    ProjectHit {
        id: prefixed(m.id),
        slug: m.slug.clone(),
        title: m.name.clone(),
        description: m.summary.clone(),
        icon_url: m.icon(),
        author: m.authors.first().map(|a| a.name.clone()).unwrap_or_else(|| "Unknown".into()),
        downloads: m.download_count as u64,
        follows: m.thumbs_up_count as u64,
        categories: m.categories.iter().map(|c| c.name.clone()).collect(),
        kind: m.class_id.and_then(kind_of_class).unwrap_or(ContentKind::Mod),
        updated: m.date_modified.clone(),
        source: ContentSource::Curseforge,
        url: m.links.website_url.clone(),
        horizon: None,
    }
}

// ---------- Versions ----------

/// File lists asked lately (by request): one install asks about the same mod several times.
const FILE_LISTS_KEPT: Duration = Duration::from_secs(180);
static FILE_LISTS: Mutex<Option<HashMap<String, (Instant, Vec<CfFile>)>>> = Mutex::new(None);

fn cand_of(f: &CfFile) -> Cand {
    Cand { version_id: f.id.to_string(), number: f.display_name.clone(), url: f.url().map(str::to_string), size: f.file_length }
}

/// A mod's files for the instance, newest first, for fitting (content/fit.rs).
pub(crate) async fn candidates(inst: &Instance, project_id: &str) -> Result<Vec<Cand>> {
    Ok(files(cf_id(project_id), Some(inst), Some(ContentKind::Mod)).await?.iter().map(cand_of).collect())
}

async fn files(mod_id: u64, inst: Option<&Instance>, kind: Option<ContentKind>) -> Result<Vec<CfFile>> {
    let mut params = vec!["pageSize=50".to_string()];
    // A map's files are listed whatever their Minecraft version: the player is warned about a mismatch instead.
    let inst = inst.filter(|_| kind != Some(ContentKind::World));
    if let Some(inst) = inst {
        params.push(format!("gameVersion={}", urlencoding::encode(&inst.mc_version)));
        if kind == Some(ContentKind::Mod) {
            let l = if inst.loader == LoaderType::Quilt { LoaderType::Fabric } else { inst.loader };
            // Quilt and NeoForge-1.20.1 instances also accept other loaders' files, so filter those locally instead.
            let lenient = inst.loader == LoaderType::Quilt || (inst.loader == LoaderType::Neoforge && inst.mc_version == "1.20.1");
            if let (Some(id), false) = (loader_id(l), lenient) {
                params.push(format!("modLoaderType={id}"));
            }
        }
    }
    let path = format!("/mods/{mod_id}/files?{}", params.join("&"));
    let kept = {
        let mut kept = FILE_LISTS.lock().unwrap();
        let kept = kept.get_or_insert_with(HashMap::new);
        kept.retain(|_, (at, _)| at.elapsed() < FILE_LISTS_KEPT);
        kept.get(&path).map(|(_, l)| l.clone())
    };
    let list: Vec<CfFile> = match kept {
        Some(l) => l,
        None => {
            let l: Vec<CfFile> = cf(&path, None).await?;
            FILE_LISTS.lock().unwrap().get_or_insert_with(HashMap::new).insert(path, (Instant::now(), l.clone()));
            l
        }
    };
    let mut list: Vec<CfFile> = list
        .into_iter()
        .filter(|f| {
            f.is_server_pack != Some(true)
                && match (inst, kind) {
                    (Some(i), Some(k)) => fits(f, i, k),
                    _ => true,
                }
        })
        .collect();
    list.sort_by_key(|f| std::cmp::Reverse(parse_date_ms(&f.file_date)));
    Ok(list)
}

fn release_name(t: u32) -> &'static str {
    match t {
        2 => "beta",
        3 => "alpha",
        _ => "release",
    }
}

pub async fn versions(project_id: &str, instance_id: Option<&str>) -> Result<Vec<ProjectVersion>> {
    let inst = match instance_id {
        Some(id) => Some(instances::get(id).await?),
        None => None,
    };
    let m: CfMod = cf(&format!("/mods/{}", cf_id(project_id)), None).await?;
    let kind = m.class_id.and_then(kind_of_class);
    Ok(files(m.id, inst.as_ref(), kind)
        .await?
        .into_iter()
        .map(|f| ProjectVersion {
            id: f.id.to_string(),
            game_versions: f.mc_versions(),
            loaders: f.loaders(),
            kind: release_name(f.release_type).into(),
            published: f.file_date.clone(),
            downloads: f.download_count as u64,
            name: f.file_name,
            version_number: f.display_name,
        })
        .collect())
}

// ---------- Details page ----------

pub async fn details(project_id: &str) -> Result<ProjectDetails> {
    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    struct Shot {
        title: String,
        description: String,
        url: String,
        thumbnail_url: String,
    }
    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    struct Extra {
        screenshots: Vec<Shot>,
        links: Links,
    }
    #[derive(Deserialize, Default)]
    #[serde(rename_all = "camelCase", default)]
    struct Links {
        wiki_url: Option<String>,
    }
    let id = cf_id(project_id);
    let (page, description) = (format!("/mods/{id}"), format!("/mods/{id}/description"));
    let (raw, body) = futures::try_join!(cf::<Value>(&page, None), cf::<String>(&description, None))?;
    let m: CfMod = serde_json::from_value(raw.clone())?;
    let extra: Extra = serde_json::from_value(raw).unwrap_or_default();
    let some = |s: String| Some(s).filter(|s| !s.trim().is_empty());
    Ok(ProjectDetails {
        body,
        gallery: extra
            .screenshots
            .into_iter()
            .filter(|s| !s.url.is_empty())
            .map(|s| GalleryImage { thumb: some(s.thumbnail_url), title: some(s.title), description: some(s.description), url: s.url })
            .collect(),
        links: ProjectLink::list([("source", m.links.source_url.clone()), ("issues", m.links.issues_url.clone()), ("wiki", extra.links.wiki_url)]),
        license: None,
        changelogs: true,
        dependencies: true,
        hit: to_hit(&m),
    })
}

pub async fn version_info(project_id: &str, version_id: &str) -> Result<VersionInfo> {
    let id = cf_id(project_id);
    let file_id: u64 = version_id.parse().unwrap_or(0);
    let (path, notes) = (format!("/mods/{id}/files/{file_id}"), format!("/mods/{id}/files/{file_id}/changelog"));
    let (file, changelog) = futures::try_join!(cf::<CfFile>(&path, None), cf::<String>(&notes, None))?;
    let kind = |relation: u32| match relation {
        REQUIRED_DEPENDENCY => "required",
        2 | 4 => "optional",
        1 | 6 => "embedded",
        _ => "incompatible",
    };
    let ids: Vec<u64> = file.dependencies.iter().map(|d| d.mod_id).collect();
    let mods: Vec<CfMod> = if ids.is_empty() { Vec::new() } else { cf("/mods", Some(json!({ "modIds": ids }))).await.unwrap_or_default() };
    let mut dependencies: Vec<ProjectDependency> = file
        .dependencies
        .iter()
        .map(|d| {
            let m = mods.iter().find(|m| m.id == d.mod_id);
            ProjectDependency {
                id: Some(prefixed(d.mod_id)),
                title: m.map(|m| m.name.clone()).unwrap_or_else(|| format!("#{}", d.mod_id)),
                icon_url: m.and_then(CfMod::icon),
                kind: kind(d.relation_type).into(),
            }
        })
        .collect();
    dependencies.sort_by_key(|d| details::dependency_rank(&d.kind));
    Ok(VersionInfo { changelog: Some(changelog).filter(|c| !c.trim().is_empty()), dependencies })
}

// ---------- Install ----------

/// Returned when an author has turned off third-party downloads for a file.
#[derive(Debug)]
pub struct BlockedDownloadError {
    pub pending: PendingDownload,
}

impl BlockedDownloadError {
    fn text(&self) -> Text {
        let p = &self.pending;
        tr!(
            "curseforge.blockedDownload",
            "{name}'s author only allows downloads from the CurseForge website. Download {file} there and put it in the {folder} folder.",
            name = p.title,
            file = p.file_name,
            folder = p.folder
        )
    }
}

impl fmt::Display for BlockedDownloadError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.text().fmt(f)
    }
}
impl std::error::Error for BlockedDownloadError {}

fn file_url(m: &CfMod, f: &CfFile) -> String {
    format!("{}/files/{}", m.links.website_url, f.id)
}

async fn install_file(inst: &Instance, kind: ContentKind, m: &CfMod, f: &CfFile, idx: &mut ContentIndex, fit: &mut Fit) -> Result<()> {
    if fit.already_there(inst, idx, &prefixed(m.id), &f.id.to_string()) {
        return Ok(());
    }
    let folder = folder_of(inst, kind);
    let Some(url) = f.url() else {
        return Err(BlockedDownloadError {
            pending: PendingDownload {
                title: m.name.clone(),
                file_name: f.file_name.clone(),
                url: file_url(m, f),
                folder: kind.folder().to_string(),
                size: f.file_length.filter(|n| *n > 0),
                sha1: f.sha1(),
                project_id: Some(prefixed(m.id)),
                version_id: Some(f.id.to_string()),
            },
        }
        .into());
    };
    remove_project_files(inst, kind, &prefixed(m.id), idx).await?;
    let sha1 = f.sha1();
    let item = DownloadItem::new(url, safe_join(&folder, safe_name(&f.file_name)?)?).hash(sha1.clone().map(Hash::sha1)).size(f.file_length);
    download_file(&item).await?;
    idx.insert(
        index_key(kind, &f.file_name),
        IndexEntry {
            project_id: prefixed(m.id),
            version_id: f.id.to_string(),
            version_number: f.display_name.clone(),
            title: m.name.clone(),
            icon_url: m.icon(),
            sha1: sha1.unwrap_or_default(),
        },
    );
    fit.installed(&prefixed(m.id), &f.file_name);
    Ok(())
}

pub async fn install(instance_id: &str, project_id: &str, kind: ContentKind, version_id: Option<String>) -> Result<()> {
    if kind == ContentKind::World {
        return install_world(instance_id, project_id, version_id).await.map(|_| ());
    }
    let inst = instances::get(instance_id).await?;
    if kind == ContentKind::Mod && matches!(inst.loader, LoaderType::Vanilla | LoaderType::Horizon) {
        bail_tr!("curseforge.vanillaInstance", "{name} is a vanilla instance. Mods need a mod loader; create a modded instance first.", name = inst.name);
    }
    let project_id = project_id.to_string();
    Task::run(tr!("curseforge.installing", "Installing from CurseForge"), Some(inst.id.clone()), move |task| async move {
        let mut idx = load_index(&inst.id).await;
        let mut guard = Guard::open(&inst, kind, &idx).await;
        let mut blocked: Vec<PendingDownload> = Vec::new();
        // A file asked for by id is installed as it is; otherwise the newest that fits (content/fit.rs).
        let mut fit = if version_id.is_none() && kind == ContentKind::Mod { Fit::on() } else { Fit::off() };
        fit.pick = Some(ModPick { id: project_id.clone(), kind, title: String::new(), author: String::new(), slug: String::new(), version_id: version_id.clone() });
        let result = super::fit::install_pick(&inst, &task, &mut idx, &mut guard, &mut blocked, &project_id, kind, version_id, &mut fit).await;
        guard.save().await;
        fit.report(&inst.id);
        save_index(&inst.id, &idx).await?;
        if !blocked.is_empty() {
            add_pending(&inst.id, blocked).await?;
        }
        result
    })
    .await
}

/// Installs a mod and the required dependencies the instance doesn't have yet, recording them in `idx`.
/// A dependency the instance already has from Modrinth (see `guard`) is skipped rather than installed twice;
/// one whose author blocks third-party downloads is added to `blocked` for the user to fetch by hand.
/// With `fit` on, each mod's file is the newest whose needs the instance meets (content/fit.rs).
#[allow(clippy::too_many_arguments)]
pub(crate) async fn install_into(
    inst: &Instance,
    task: &Task,
    idx: &mut ContentIndex,
    guard: &mut Guard,
    project_id: &str,
    kind: ContentKind,
    version_id: Option<String>,
    blocked: &mut Vec<PendingDownload>,
    fit: &mut Fit,
) -> Result<()> {
    let mut installed: HashSet<String> = idx.values().map(|e| e.project_id.clone()).collect();
    let file_id: Option<u64> = version_id.and_then(|v| v.parse().ok());
    // Depth-first over (mod, pinned file, is a dependency).
    let mut stack: Vec<(u64, Option<u64>, bool)> = vec![(cf_id(project_id), file_id, false)];
    while let Some((mod_id, fid, is_dep)) = stack.pop() {
        if is_dep && installed.contains(&prefixed(mod_id)) {
            continue;
        }
        let m: CfMod = cf(&format!("/mods/{mod_id}"), None).await?;
        task.update(tr!("content.installingItem", "Installing {name}…", name = m.name), None);
        let fitting = fit.is_on() && kind == ContentKind::Mod;
        let f = match fid {
            Some(fid) => Some(cf::<CfFile>(&format!("/mods/{mod_id}/files/{fid}"), None).await?),
            None if fitting => {
                let list = files(mod_id, Some(inst), Some(kind)).await?;
                let cands: Vec<Cand> = list.iter().map(cand_of).collect();
                let at = fit.choose(inst, &prefixed(m.id), &m.name, &cands, false).await?;
                list.into_iter().nth(at)
            }
            None => files(mod_id, Some(inst), Some(kind)).await?.into_iter().next(),
        };
        // A file asked for by id: checked, never swapped for another.
        if let (Some(f), Some(_), true) = (&f, fid, fitting) {
            fit.choose(inst, &prefixed(m.id), &m.name, &[cand_of(f)], true).await?;
        }
        let Some(f) = f else {
            if kind == ContentKind::Mod {
                bail_tr!(
                    "curseforge.noFileWithLoader",
                    "{name} has no file for Minecraft {mc} with {loader}",
                    name = m.name,
                    mc = inst.mc_version,
                    loader = inst.loader.as_str()
                );
            }
            bail_tr!("curseforge.noFile", "{name} has no file for Minecraft {mc}", name = m.name, mc = inst.mc_version);
        };
        let mut facts = m.facts(Some(&f));
        if is_dep {
            if let Some((copy, _)) = guard.copy_of(&mut facts).await {
                task.update(skipped_text(&m.name, &copy), None);
                installed.insert(prefixed(m.id));
                continue;
            }
        }
        if let Err(e) = install_file(inst, kind, &m, &f, idx, fit).await {
            // A blocked dependency shouldn't stop the main install; list it for the user instead.
            match e.downcast::<BlockedDownloadError>() {
                Ok(b) if is_dep => blocked.push(b.pending),
                Ok(b) => return Err(b.text().into()),
                Err(e) => return Err(e),
            }
        }
        installed.insert(prefixed(m.id));
        guard.add(facts);
        let deps: Vec<_> = f
            .dependencies
            .iter()
            .filter(|d| d.relation_type == REQUIRED_DEPENDENCY && !installed.contains(&prefixed(d.mod_id)))
            .map(|d| (d.mod_id, None, true))
            .collect();
        stack.extend(deps.into_iter().rev());
    }
    Ok(())
}

// ---------- Worlds ----------

/// The file to install when none was picked: the newest one made for `mc`, else the newest one.
fn pick_world_file(newest_first: Vec<CfFile>, mc: &str) -> Option<CfFile> {
    let i = newest_first.iter().position(|f| f.game_versions.iter().any(|v| v == mc)).unwrap_or(0);
    newest_first.into_iter().nth(i)
}

/// Downloads a map (`version_id`, or [`pick_world_file`]), checks its SHA-1 and unpacks it into the instance's
/// saves/ under the map's name (a free variant of it when taken). The download is deleted afterwards.
pub async fn install_world(instance_id: &str, project_id: &str, version_id: Option<String>) -> Result<WorldInfo> {
    let inst = instances::get(instance_id).await?;
    let mod_id = cf_id(project_id);
    Task::run(tr!("curseforge.installingWorld", "Downloading a world from CurseForge"), Some(inst.id.clone()), move |task| async move {
        let m: CfMod = cf(&format!("/mods/{mod_id}"), None).await?;
        if m.class_id != Some(WORLDS) {
            bail_tr!("curseforge.notAWorld", "{name} isn't a world", name = m.name);
        }
        task.update(tr!("curseforge.downloadingWorld", "Downloading {name}…", name = m.name), None);
        let f = match version_id.and_then(|v| v.parse::<u64>().ok()) {
            Some(fid) => Some(cf::<CfFile>(&format!("/mods/{mod_id}/files/{fid}"), None).await?),
            None => pick_world_file(files(mod_id, None, Some(ContentKind::World)).await?, &inst.mc_version),
        };
        let Some(f) = f.filter(|f| f.mod_id == mod_id) else {
            bail_tr!("curseforge.noWorldFile", "{name} has no file to download", name = m.name);
        };
        let Some(url) = f.url() else {
            bail_tr!(
                "curseforge.blockedWorld",
                "{name}'s author only allows downloads from the CurseForge website. Download {file} there, then import it in the instance's Worlds tab.",
                name = m.name,
                file = f.file_name
            );
        };
        let tmp = paths::cache().join("world-downloads").join(format!("{mod_id}-{}.zip", f.id));
        let item = DownloadItem::new(url, &tmp).hash(f.sha1().map(Hash::sha1)).size(f.file_length.filter(|n| *n > 0));
        let result = async {
            download_file(&item).await?;
            let t = task.clone();
            crate::player::worlds::install_downloaded(&inst.id, &tmp, &m.name, move |done, total| {
                t.update(tr!("worlds.extracting", "Extracting ({done}/{total})", done = done, total = total), Some(done as f64 / total as f64))
            })
            .await
        }
        .await;
        let _ = tokio::fs::remove_file(&tmp).await;
        result
    })
    .await
}

pub(crate) async fn add_pending(instance_id: &str, list: Vec<PendingDownload>) -> Result<()> {
    let inst = instances::get(instance_id).await?;
    let mut merged = inst.pending_downloads.unwrap_or_default();
    for p in list {
        if !merged.iter().any(|e| e.file_name == p.file_name) {
            merged.push(p);
        }
    }
    instances::update(instance_id, json!({ "pendingDownloads": merged })).await?;
    Ok(())
}

// ---------- Updates & identification ----------

/// Fills in `update` for CurseForge-tracked mods in `mods`.
pub async fn check_updates(inst: &Instance, mods: &mut [ContentItem]) -> Result<()> {
    let idx = load_index(&inst.id).await;
    let tracked: Vec<usize> = mods
        .iter()
        .enumerate()
        .filter(|(_, m)| m.project_id.as_deref().is_some_and(|p| p.starts_with("cf:")) && idx.contains_key(&index_key(ContentKind::Mod, &m.filename)))
        .map(|(i, _)| i)
        .collect();
    for chunk in tracked.chunks(6) {
        let results = futures::future::join_all(chunk.iter().map(|&i| {
            let pid = cf_id(mods[i].project_id.as_deref().unwrap_or_default());
            async move { files(pid, Some(inst), Some(ContentKind::Mod)).await.map(|l| (i, l.into_iter().next())) }
        }))
        .await;
        for r in results {
            let (i, latest) = r?;
            if let Some(latest) = latest {
                if mods[i].version_id.as_deref() != Some(latest.id.to_string().as_str()) {
                    mods[i].update = Some(UpdateRef { version_id: latest.id.to_string(), version_number: latest.display_name });
                }
            }
        }
    }
    Ok(())
}

/// CurseForge identifies files by a MurmurHash2 (seed 1) of the file with all whitespace bytes
/// (tab, LF, CR, space) removed.
pub fn fingerprint(data: &[u8]) -> u32 {
    let buf: Vec<u8> = data.iter().copied().filter(|&b| b != 9 && b != 10 && b != 13 && b != 32).collect();
    const M: u32 = 0x5bd1_e995;
    let mut len = buf.len();
    let mut h: u32 = 1 ^ (len as u32);
    let mut i = 0;
    while len >= 4 {
        let mut k = u32::from_le_bytes([buf[i], buf[i + 1], buf[i + 2], buf[i + 3]]);
        k = k.wrapping_mul(M);
        k ^= k >> 24;
        k = k.wrapping_mul(M);
        h = h.wrapping_mul(M) ^ k;
        i += 4;
        len -= 4;
    }
    if len >= 3 {
        h ^= (buf[i + 2] as u32) << 16;
    }
    if len >= 2 {
        h ^= (buf[i + 1] as u32) << 8;
    }
    if len >= 1 {
        h ^= buf[i] as u32;
        h = h.wrapping_mul(M);
    }
    h ^= h >> 13;
    h = h.wrapping_mul(M);
    h ^= h >> 15;
    h
}

/// `fingerprint` of a file, read in pieces (blocking): reading it whole and then copying it without its whitespace
/// held a file in memory twice over, 600 MB for a 300 MB resource pack. The seed needs the length without
/// whitespace, so the file is read twice instead: once to count, once to hash.
pub fn fingerprint_file(path: &Path) -> std::io::Result<u32> {
    use std::io::{Read, Seek, SeekFrom};
    const M: u32 = 0x5bd1_e995;
    let counts = |b: &&u8| !matches!(**b, 9 | 10 | 13 | 32);
    let mut file = std::fs::File::open(path)?;
    let mut buf = vec![0u8; 1 << 16];
    let mut len: u64 = 0;
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        len += buf[..n].iter().filter(counts).count() as u64;
    }
    file.seek(SeekFrom::Start(0))?;
    let mut h: u32 = 1 ^ (len as u32);
    // The bytes of the four-byte group being put together, and how many there are.
    let (mut k, mut have, mut seen) = (0u32, 0u32, 0u64);
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        for &b in buf[..n].iter().filter(counts) {
            seen += 1;
            k |= (b as u32) << (8 * have);
            have += 1;
            if have == 4 {
                k = k.wrapping_mul(M);
                k ^= k >> 24;
                k = k.wrapping_mul(M);
                h = h.wrapping_mul(M) ^ k;
                (k, have) = (0, 0);
            }
        }
    }
    if seen != len {
        // The file changed between the two readings: fingerprint one reading of it, as before.
        return Ok(fingerprint(&std::fs::read(path)?));
    }
    if have > 0 {
        h ^= k;
        h = h.wrapping_mul(M);
    }
    h ^= h >> 13;
    h = h.wrapping_mul(M);
    h ^= h >> 15;
    Ok(h)
}

/// Fingerprints files without blocking the async runtime. A file fingerprinted before is only read again if it
/// changed since (its size or modified time; see `net::file_hash_now`).
async fn fingerprints(files: Vec<PathBuf>) -> Result<Vec<(u32, PathBuf)>> {
    let prints = tokio::task::spawn_blocking(move || {
        files
            .into_iter()
            .map(|p| {
                let meta = std::fs::metadata(&p)?;
                if let Some(known) = known_fingerprint(&p, &meta) {
                    return Ok((known, p));
                }
                let print = fingerprint_file(&p)?;
                learn_fingerprint(&p, &meta, print);
                Ok((print, p))
            })
            .collect::<Result<Vec<_>>>()
    })
    .await?;
    save_verified().await;
    prints
}

/// How long CurseForge's answer about a fingerprint is reused: the mods list and the duplicate check ask about the
/// same hand-added files every time they run.
const PRINT_ANSWER_KEPT: Duration = Duration::from_secs(600);

/// What CurseForge said about a fingerprint lately: the (project, file) it belongs to, or None for one it doesn't know.
static PRINT_ANSWERS: Mutex<Option<HashMap<u32, (Instant, Option<(u64, u64)>)>>> = Mutex::new(None);

fn print_answers<R>(f: impl FnOnce(&mut HashMap<u32, (Instant, Option<(u64, u64)>)>) -> R) -> R {
    let mut answers = PRINT_ANSWERS.lock().unwrap();
    let answers = answers.get_or_insert_with(HashMap::new);
    answers.retain(|_, (at, _)| at.elapsed() < PRINT_ANSWER_KEPT);
    f(answers)
}

/// Asks CurseForge which files have these fingerprints, and keeps what it said about each.
async fn exact_matches(prints: &[u32]) -> Result<Vec<FingerprintMatch>> {
    let mut out = Vec::new();
    // In pieces: ResinCraft Relay takes requests of up to 64 KB, and a fingerprint is up to 11 bytes of it.
    for chunk in prints.chunks(2000) {
        let res: FingerprintRes = cf(&format!("/fingerprints/{MINECRAFT}"), Some(json!({ "fingerprints": chunk }))).await?;
        // Which fingerprints it didn't know is only certain when every match says which one it is for.
        if res.exact_matches.iter().all(|m| m.file.file_fingerprint.is_some()) {
            let now = Instant::now();
            print_answers(|answers| {
                for p in chunk {
                    answers.insert(*p, (now, None));
                }
                for m in &res.exact_matches {
                    if let Some(p) = m.file.file_fingerprint {
                        answers.insert(p as u32, (now, Some((m.id, m.file.id))));
                    }
                }
            });
        }
        out.extend(res.exact_matches);
    }
    Ok(out)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FingerprintMatch {
    id: u64,
    file: CfFile,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FingerprintRes {
    #[serde(default)]
    exact_matches: Vec<FingerprintMatch>,
}

/// Recognises hand-added files Modrinth didn't know, by asking CurseForge about their fingerprints. Silently skips without a key.
pub async fn identify(inst: &Instance, kind: ContentKind, filenames: &[String]) -> Result<()> {
    if filenames.is_empty() || !has_key().await {
        return Ok(());
    }
    let folder = folder_of(inst, kind);
    let prints = fingerprints(filenames.iter().map(|n| folder.join(n)).collect()).await?;
    // Not the ones it said it didn't know a moment ago.
    let ask: Vec<u32> = print_answers(|answers| prints.iter().map(|p| p.0).filter(|p| !matches!(answers.get(p), Some((_, None)))).collect());
    let matches = match exact_matches(&ask).await {
        Err(e) if relay_unavailable(&e) => return Ok(()),
        r => r?,
    };
    if matches.is_empty() {
        return Ok(());
    }
    let ids: Vec<u64> = matches.iter().map(|x| x.id).collect::<HashSet<_>>().into_iter().collect();
    let mods: Vec<CfMod> = match cf("/mods", Some(json!({ "modIds": ids }))).await {
        Err(e) if relay_unavailable(&e) => return Ok(()),
        r => r?,
    };
    let mut idx = load_index(&inst.id).await;
    let names: Vec<String> = prints.iter().map(|(_, p)| p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()).collect();
    for FingerprintMatch { id, file } in matches {
        let Some(m) = mods.iter().find(|x| x.id == id) else { continue };
        let name = filenames
            .iter()
            .find(|n| n.strip_suffix(".disabled").unwrap_or(n) == file.file_name)
            .or_else(|| names.iter().find(|n| n.starts_with(&file.file_name)));
        let Some(name) = name else { continue };
        idx.insert(
            index_key(kind, name),
            IndexEntry {
                project_id: prefixed(id),
                version_id: file.id.to_string(),
                version_number: file.display_name.clone(),
                title: m.name.clone(),
                icon_url: m.icon(),
                sha1: file.sha1().unwrap_or_default(),
            },
        );
    }
    save_index(&inst.id, &idx).await
}

/// The file installing `project_id` into `inst` would download (file `version_id`, else the newest compatible one).
/// None for a file whose author blocks downloads outside CurseForge.
pub(crate) async fn planned_file(inst: &Instance, project_id: &str, kind: ContentKind, version_id: Option<&str>) -> Result<Option<RemoteFile>> {
    let mod_id = cf_id(project_id);
    let f = match version_id.and_then(|v| v.parse::<u64>().ok()) {
        Some(fid) => Some(cf::<CfFile>(&format!("/mods/{mod_id}/files/{fid}"), None).await?),
        None => files(mod_id, Some(inst), Some(kind)).await?.into_iter().next(),
    };
    Ok(f.and_then(|f| f.url().map(|u| RemoteFile { url: u.to_string(), size: f.file_length })))
}

/// Names, slugs, authors, links and recent file hashes of CurseForge mods, for spotting the same mod on Modrinth.
/// Returns nothing without an API key.
pub(crate) async fn facts(ids: &[String]) -> Result<Vec<ModFacts>> {
    if ids.is_empty() || !has_key().await {
        return Ok(vec![]);
    }
    let mut out = Vec::new();
    for chunk in ids.chunks(500) {
        let mods: Vec<CfMod> = match cf("/mods", Some(json!({ "modIds": chunk.iter().map(|i| cf_id(i)).collect::<Vec<_>>() }))).await {
            Err(e) if relay_unavailable(&e) => return Ok(vec![]),
            r => r?,
        };
        out.extend(mods.iter().map(|m| m.facts(None)));
    }
    Ok(out)
}

/// Finds the CurseForge project/file for each local file by fingerprint (used by modpack export and duplicate checks).
/// Returns an empty map without an API key.
pub async fn lookup_files(files: Vec<PathBuf>) -> Result<HashMap<PathBuf, (u64, u64)>> {
    let mut out = HashMap::new();
    if files.is_empty() || !has_key().await {
        return Ok(out);
    }
    let by_print: HashMap<u32, PathBuf> = fingerprints(files).await?.into_iter().collect();
    // What it said about a fingerprint lately stands; the rest is asked about in one request.
    let mut ask: Vec<u32> = Vec::new();
    print_answers(|answers| {
        for (print, path) in &by_print {
            match answers.get(print) {
                Some((_, Some(owner))) => {
                    out.insert(path.clone(), *owner);
                }
                Some((_, None)) => {}
                None => ask.push(*print),
            }
        }
    });
    let matches = match exact_matches(&ask).await {
        Err(e) if relay_unavailable(&e) => return Ok(out),
        r => r?,
    };
    for FingerprintMatch { id, file } in matches {
        if let Some(path) = file.file_fingerprint.and_then(|fp| by_print.get(&(fp as u32))) {
            out.insert(path.clone(), (id, file.id));
        }
    }
    Ok(out)
}

// ---------- Modpacks ----------

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CfLoader {
    id: String,
    #[serde(default)]
    primary: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CfMinecraft {
    version: String,
    #[serde(default)]
    mod_loaders: Vec<CfLoader>,
    /// The memory the pack's author recommends, in MB (automatic memory starts there).
    #[serde(default)]
    recommended_ram: Option<u64>,
}

#[derive(Deserialize)]
struct CfManifestFile {
    #[serde(rename = "projectID")]
    project_id: u64,
    #[serde(rename = "fileID")]
    file_id: u64,
    #[serde(default)]
    required: Option<bool>,
}

#[derive(Deserialize)]
struct CfManifest {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    version: Option<String>,
    minecraft: CfMinecraft,
    #[serde(default)]
    files: Vec<CfManifestFile>,
    #[serde(default)]
    overrides: Option<String>,
}

fn parse_loader(id: Option<&str>) -> Result<(LoaderType, Option<String>)> {
    let Some(id) = id else { return Ok((LoaderType::Vanilla, None)) };
    let mut parts = id.split('-');
    let name = parts.next().unwrap_or_default();
    let rest = parts.collect::<Vec<_>>().join("-");
    let loader = match name.to_lowercase().as_str() {
        "forge" => LoaderType::Forge,
        "neoforge" => LoaderType::Neoforge,
        "fabric" => LoaderType::Fabric,
        "quilt" => LoaderType::Quilt,
        _ => bail_tr!("modpack.unsupportedLoader", "This modpack needs {name}, which ResinCraft doesn't support yet.", name = name),
    };
    Ok((loader, (!rest.is_empty()).then_some(rest)))
}

/// Where a CurseForge pack came from, stored on the new instance.
#[derive(Default, Clone)]
pub struct CfPackMeta {
    pub name: Option<String>,
    pub icon_url: Option<String>,
    pub project_id: Option<String>,
    pub version_id: Option<String>,
}

pub async fn install_modpack(project_id: &str, version_id: Option<String>) -> Result<Instance> {
    let m: CfMod = cf(&format!("/mods/{}", cf_id(project_id)), None).await?;
    let pack = match version_id {
        Some(v) => Some(cf::<CfFile>(&format!("/mods/{}/files/{v}", m.id), None).await?),
        None => files(m.id, None, None).await?.into_iter().next(),
    };
    let pack = pack.ok_or_else(|| err_tr!("curseforge.noDownloadableVersion", "{name} has no downloadable version", name = m.name))?;
    let Some(url) = pack.url() else {
        bail_tr!("curseforge.packBlocked", "{name}'s author only allows downloads from the CurseForge website.", name = m.name)
    };

    let archive = safe_join(&paths::cache().join("modpacks"), safe_name(&pack.file_name)?)?;
    let item = DownloadItem::new(url, &archive).size(pack.file_length);
    Task::run(tr!("modpack.downloading", "Downloading {name}", name = m.name), None, |_| async move { download_file(&item).await }).await?;
    let meta = CfPackMeta { name: Some(m.name.clone()), icon_url: m.icon(), project_id: Some(prefixed(m.id)), version_id: Some(pack.id.to_string()) };
    let res = install_cf_zip(&archive, meta).await;
    let _ = tokio::fs::remove_file(&archive).await;
    res
}

/// Installs a CurseForge modpack .zip (downloaded or imported from disk) as a new instance.
pub async fn install_cf_zip(archive: &Path, meta: CfPackMeta) -> Result<Instance> {
    let a = archive.to_path_buf();
    let raw = tokio::task::spawn_blocking(move || -> Result<Option<String>> {
        let mut zip = open_zip(&a).map_err(|_| err_tr!("curseforge.notModpack", "This file isn't a CurseForge modpack (it has no manifest.json)"))?;
        read_zip_text(&mut zip, "manifest.json")
    })
    .await??;
    let raw = raw.filter(|r| !r.is_empty()).ok_or_else(|| err_tr!("curseforge.notModpack", "This file isn't a CurseForge modpack (it has no manifest.json)"))?;
    let manifest: CfManifest = serde_json::from_str(&raw)?;
    let name = meta.name.clone().or(manifest.name.clone()).unwrap_or_else(|| "Imported modpack".into());
    let primary = manifest.minecraft.mod_loaders.iter().find(|l| l.primary == Some(true)).or(manifest.minecraft.mod_loaders.first());
    let (loader, loader_version) = parse_loader(primary.map(|l| l.id.as_str()))?;
    // Fail before creating anything if we can't resolve the mod list.
    if !manifest.files.is_empty() && !has_key().await {
        bail_tr!("curseforge.importUnavailable", "Importing CurseForge modpacks isn't available in this build of ResinCraft.");
    }

    let archive = archive.to_path_buf();
    Task::run(tr!("modpack.installing", "Installing {name}", name = name), None, move |task| async move {
        let modpack = ModpackRef { name: name.clone(), project_id: meta.project_id.clone(), version_id: meta.version_id.clone().or(manifest.version.clone()) };
        let icon = meta.icon_url.clone();
        let memory = manifest.minecraft.recommended_ram.and_then(crate::core::automemory::pack_mb);
        let new = NewInstance { name: name.clone(), mc_version: manifest.minecraft.version.clone(), loader, loader_version, color: None, group: None, library: None };
        let inst = instances::create(new, move |i| {
            i.icon_url = icon;
            i.pack_memory_mb = memory;
            i.modpack = Some(modpack);
        })
        .await?;
        let guard = InstanceGuard::new(&inst.id);
        // On the Library at once, with this task's progress on its card.
        task.set_instance(&inst.id);
        crate::core::events::list_changed("instances");
        // Minecraft and the loader come while the pack's files do.
        crate::game::launch::get_ready_early(&inst.id);
        let result: Result<Instance> = async {
            let pending = fill_pack(&inst, &manifest, &archive, &task).await?;
            if !pending.is_empty() {
                instances::update(&inst.id, json!({ "pendingDownloads": pending })).await?;
            }
            let inst = instances::get(&inst.id).await?;
            super::packswitch::record_install(&inst).await;
            Ok(inst)
        }
        .await;
        guard.keep();
        if result.is_err() {
            discard_instance(&inst.id).await;
        }
        result
    })
    .await
}

async fn fill_pack(inst: &Instance, manifest: &CfManifest, archive: &Path, task: &Arc<Task>) -> Result<Vec<PendingDownload>> {
    let dir = paths::game_dir(&inst.id);
    task.update(tr!("curseforge.lookingUpFiles", "Looking up modpack files…"), None);
    let (file_list, mod_list) = lookup_pack(manifest).await?;

    let mut idx = load_index(&inst.id).await;
    // The overrides are unpacked while the files download; a file an override replaces isn't downloaded at all.
    let mut prefix = manifest.overrides.clone().unwrap_or_else(|| "overrides".into());
    if !prefix.ends_with('/') {
        prefix.push('/');
    }
    let a2 = archive.to_path_buf();
    let overrides = tokio::task::spawn_blocking(move || super::index::override_entries(&a2, &[prefix])).await??;
    let replaced: std::collections::HashSet<String> = overrides.iter().map(|(_, rel)| super::index::path_key(rel)).collect();
    let mut pending = Vec::new();
    let mut items = Vec::new();
    for f in &file_list {
        let m = mod_list.iter().find(|m| m.id == f.mod_id);
        let class = m.and_then(|m| m.class_id).unwrap_or(class_of(ContentKind::Mod));
        let folder = folder_of_class(class);
        let Some(url) = f.url() else {
            pending.push(pending_of(m, f, folder));
            continue;
        };
        if replaced.contains(&super::index::path_key(&format!("{folder}/{}", f.file_name))) {
            continue;
        }
        let sha1 = f.sha1();
        items.push(DownloadItem::new(url, safe_join(&dir.join(folder), safe_name(&f.file_name)?)?).hash(sha1.clone().map(Hash::sha1)).size(f.file_length));
        idx.insert(index_key(kind_of_class(class).unwrap_or(ContentKind::Mod), &f.file_name), entry_of(m, f));
    }
    let (archive, dir2) = (archive.to_path_buf(), dir.clone());
    let unpacking = tokio::task::spawn_blocking(move || super::index::extract_entries(&archive, &dir2, &overrides));
    let downloaded = download_all(items, crate::core::settings::parallel_downloads().await, task.counter(tr!("modpack.downloadingFiles", "Downloading modpack files"))).await;
    task.update(tr!("modpack.applyingSettings", "Applying modpack settings…"), None);
    let unpacked = unpacking.await;
    downloaded?;
    unpacked??;
    save_index(&inst.id, &idx).await?;
    // The overrides may hold another copy of a listed mod.
    let class = |f: &CfFile| mod_list.iter().find(|m| m.id == f.mod_id).and_then(|m| m.class_id).unwrap_or(class_of(ContentKind::Mod));
    let listed: Vec<String> = file_list.iter().filter(|f| f.url().is_some() && folder_of_class(class(f)) == "mods").map(|f| f.file_name.clone()).collect();
    dedupe_pack(inst, task, &listed).await;
    Ok(pending)
}

/// The files and projects a pack's manifest lists (optional ones left out).
async fn lookup_pack(manifest: &CfManifest) -> Result<(Vec<CfFile>, Vec<CfMod>)> {
    let wanted: Vec<&CfManifestFile> = manifest.files.iter().filter(|f| f.required != Some(false)).collect();
    let mut file_list: Vec<CfFile> = Vec::new();
    let mut mod_list: Vec<CfMod> = Vec::new();
    for chunk in wanted.chunks(500) {
        // Both questions at once.
        let (files, mods) = tokio::join!(
            cf::<Vec<CfFile>>("/mods/files", Some(json!({ "fileIds": chunk.iter().map(|f| f.file_id).collect::<Vec<_>>() }))),
            cf::<Vec<CfMod>>("/mods", Some(json!({ "modIds": chunk.iter().map(|f| f.project_id).collect::<Vec<_>>() })))
        );
        file_list.extend(files?);
        mod_list.extend(mods?);
    }
    Ok((file_list, mod_list))
}

/// A pack file whose author only allows downloads from the CurseForge website.
fn pending_of(m: Option<&CfMod>, f: &CfFile, folder: &str) -> PendingDownload {
    PendingDownload {
        title: m.map(|m| m.name.clone()).unwrap_or_else(|| f.display_name.clone()),
        file_name: f.file_name.clone(),
        url: m.map(|m| file_url(m, f)).unwrap_or_else(|| "https://www.curseforge.com/".into()),
        folder: folder.into(),
        size: f.file_length.filter(|n| *n > 0),
        sha1: f.sha1(),
        project_id: Some(prefixed(f.mod_id)),
        version_id: Some(f.id.to_string()),
    }
}

fn entry_of(m: Option<&CfMod>, f: &CfFile) -> IndexEntry {
    IndexEntry {
        project_id: prefixed(f.mod_id),
        version_id: f.id.to_string(),
        version_number: f.display_name.clone(),
        title: m.map(|m| m.name.clone()).unwrap_or_else(|| f.display_name.clone()),
        icon_url: m.and_then(|m| m.icon()),
        sha1: f.sha1().unwrap_or_default(),
    }
}

/// File `version_id` of CurseForge pack `project_id`, for switching an instance to it (see packswitch.rs). Downloads
/// the pack's zip into `work`.
/// For a server: the pack's official server pack when it has one, else its mods (not the client-only ones) and overrides.
pub(crate) async fn pack_target(project_id: &str, version_id: &str, work: &Path, task: &Arc<Task>, side: Side) -> Result<PackTarget> {
    let m: CfMod = cf(&format!("/mods/{}", cf_id(project_id)), None).await?;
    let pack: CfFile = cf(&format!("/mods/{}/files/{version_id}", m.id), None).await?;
    let Some(url) = pack.url() else {
        bail_tr!("curseforge.packBlocked", "{name}'s author only allows downloads from the CurseForge website.", name = m.name)
    };
    let archive = safe_join(work, safe_name(&pack.file_name)?)?;
    task.update(tr!("modpack.downloading", "Downloading {name}", name = pack.display_name.clone()), None);
    download_file(&DownloadItem::new(url, &archive).size(pack.file_length)).await?;
    let a = archive.clone();
    let raw = tokio::task::spawn_blocking(move || -> Result<Option<String>> { read_zip_text(&mut open_zip(&a)?, "manifest.json") }).await??;
    let raw = raw.filter(|r| !r.is_empty()).ok_or_else(|| err_tr!("curseforge.notModpack", "This file isn't a CurseForge modpack (it has no manifest.json)"))?;
    let manifest: CfManifest = serde_json::from_str(&raw)?;
    let primary = manifest.minecraft.mod_loaders.iter().find(|l| l.primary == Some(true)).or(manifest.minecraft.mod_loaders.first());
    let (loader, loader_version) = parse_loader(primary.map(|l| l.id.as_str()))?;
    let base = PackTarget {
        version_id: pack.id.to_string(),
        version_name: pack.display_name.clone(),
        mc_version: manifest.minecraft.version.clone(),
        loader,
        loader_version: loader_version.clone(),
        files: vec![],
        layers: vec![],
        pending: vec![],
        index: vec![],
        server_pack: false,
        memory_mb: manifest.minecraft.recommended_ram.and_then(crate::core::automemory::pack_mb),
    };
    if side == Side::Server {
        if let Some(sp_id) = pack.server_pack_file_id.filter(|v| *v > 0) {
            let sp: CfFile = cf(&format!("/mods/{}/files/{sp_id}", m.id), None).await?;
            if let Some(sp_url) = sp.url() {
                let zip = safe_join(work, &format!("server-{}", safe_name(&sp.file_name)?))?;
                task.update(tr!("packswitch.serverPack", "Downloading the server pack…"), None);
                download_file(&DownloadItem::new(sp_url, &zip).hash(sp.sha1().map(Hash::sha1)).size(sp.file_length)).await?;
                let z = zip.clone();
                // Many server packs wrap everything in one top-level folder; look inside it.
                let prefix = tokio::task::spawn_blocking(move || -> Result<String> {
                    let names: Vec<String> = open_zip(&z)?.file_names().map(str::to_string).collect();
                    let tops: HashSet<&str> = names.iter().filter_map(|n| n.split_once('/').map(|(a, _)| a)).collect();
                    Ok(if tops.len() == 1 && names.iter().all(|n| n.contains('/')) { format!("{}/", tops.into_iter().next().unwrap_or_default()) } else { String::new() })
                })
                .await??;
                return Ok(PackTarget { layers: vec![Layer::new(zip, prefix)], server_pack: true, ..base });
            }
        }
    }
    if !manifest.files.is_empty() && !has_key().await {
        bail_tr!("curseforge.importUnavailable", "Importing CurseForge modpacks isn't available in this build of ResinCraft.");
    }
    task.update(tr!("curseforge.lookingUpFiles", "Looking up modpack files…"), None);
    let (file_list, mod_list) = lookup_pack(&manifest).await?;
    let (mut files, mut pending, mut index) = (Vec::new(), Vec::new(), Vec::new());
    for f in &file_list {
        let m = mod_list.iter().find(|m| m.id == f.mod_id);
        let class = m.and_then(|m| m.class_id).unwrap_or(class_of(ContentKind::Mod));
        // Only mods go to a server; client-only ones too (one that crashes the server is turned off then, see
        // server/clientmods.rs).
        if side == Side::Server && class != class_of(ContentKind::Mod) {
            continue;
        }
        let folder = folder_of_class(class);
        let path = format!("{folder}/{}", safe_name(&f.file_name)?);
        match f.url() {
            Some(url) => {
                files.push(TargetFile { path: path.clone(), url: url.to_string(), hash: f.sha1().map(Hash::sha1), size: f.file_length });
                index.push((path, entry_of(m, f)));
            }
            None => pending.push(pending_of(m, f, folder)),
        }
    }
    let mut prefix = manifest.overrides.clone().unwrap_or_else(|| "overrides".into());
    if !prefix.ends_with('/') {
        prefix.push('/');
    }
    Ok(PackTarget { files, layers: vec![Layer::new(archive, prefix)], pending, index, ..base })
}

/// Whether CurseForge can be asked (a key is configured or built in).
pub(crate) async fn available() -> bool {
    has_key().await
}

/// The mods a CurseForge modpack file lists in its manifest.json, named from CurseForge.
pub async fn pack_mods(project_id: &str, version_id: &str) -> Result<Vec<crate::core::types::PackMod>> {
    use crate::core::types::PackMod;
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct ManifestFile {
        #[serde(rename = "projectID")]
        project_id: u64,
    }
    #[derive(Deserialize)]
    struct Manifest {
        #[serde(default)]
        files: Vec<ManifestFile>,
    }
    let file: CfFile = cf(&format!("/mods/{}/files/{}", cf_id(project_id), version_id.trim_start_matches("cf:")), None).await?;
    // Some authors don't let other apps download the pack itself; then the list can't be read either.
    let (Some(url), Some(size)) = (file.url().map(str::to_string), file.file_length) else { return Ok(Vec::new()) };
    let Some(text) = super::jarmeta::remote_zip_texts(&url, size, &["manifest.json"]).await.and_then(|t| t.get("manifest.json").cloned()) else {
        return Ok(Vec::new());
    };
    let manifest: Manifest = serde_json::from_str(text.trim_start_matches('\u{feff}'))?;
    let ids: Vec<u64> = manifest.files.iter().map(|f| f.project_id).collect();
    let mut mods: Vec<CfMod> = Vec::new();
    for chunk in ids.chunks(500) {
        mods.extend(cf::<Vec<CfMod>>("/mods", Some(json!({ "modIds": chunk }))).await.unwrap_or_default());
    }
    // classId 6 = mods; resource packs and shaders a pack lists aren't mods.
    Ok(mods
        .iter()
        .filter(|m| m.class_id.is_none_or(|c| c == 6))
        .map(|m| {
            let h = to_hit(m);
            PackMod { title: h.title, id: Some(h.id), source: Some(ContentSource::Curseforge), icon_url: h.icon_url, file: None }
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discover_opens_with_what_the_relay_preloads() {
        for (kind, class) in [("mod", 6), ("modpack", 4471), ("resourcepack", 12), ("shader", 6552)] {
            for offset in [0, 20] {
                let q: SearchQuery =
                    serde_json::from_value(serde_json::json!({ "query": "", "kind": kind, "sort": "relevance", "categories": [], "offset": offset, "limit": 20 })).unwrap();
                assert_eq!(
                    format!("{API}/mods/search?{}", search_params(&q, 20).join("&")),
                    format!("https://api.curseforge.com/v1/mods/search?gameId=432&classId={class}&index={offset}&pageSize=20&sortOrder=desc&sortField=2")
                );
            }
        }
    }

    #[test]
    fn the_relay_gets_the_api_path_encoded() {
        assert_eq!(api_path("/mods/search?gameId=432&searchFilter=all the mods").unwrap(), "/mods/search?gameId=432&searchFilter=all%20the%20mods");
        assert_eq!(api_path("/mods/238222/files").unwrap(), "/mods/238222/files");
        assert_eq!(api_path("/fingerprints/432").unwrap(), "/fingerprints/432");
    }

    #[test]
    fn a_file_read_in_pieces_gets_the_same_fingerprint() {
        let dir = std::env::temp_dir().join(format!("resin-fingerprint-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("file.bin");
        // Every length around the four-byte groups and the 64 KiB reads, with whitespace bytes (which are left
        // out) at the start, the end and across the seams.
        let mut x: u32 = 12345;
        let mut byte = || {
            x = x.wrapping_mul(1_103_515_245).wrapping_add(12345);
            // One byte in five is one of the four left out.
            match (x >> 16) % 5 {
                0 => [9u8, 10, 13, 32][((x >> 20) % 4) as usize],
                _ => (x >> 24) as u8,
            }
        };
        for len in [0usize, 1, 2, 3, 4, 5, 6, 7, 8, 9, 1000, 65_535, 65_536, 65_537, 131_073, 200_001] {
            let data: Vec<u8> = (0..len).map(|_| byte()).collect();
            std::fs::write(&path, &data).unwrap();
            assert_eq!(fingerprint_file(&path).unwrap(), fingerprint(&data), "{len} bytes");
        }
        std::fs::write(&path, [32u8, 9, 13, 10, 32]).unwrap();
        assert_eq!(fingerprint_file(&path).unwrap(), fingerprint(b""));
        assert!(fingerprint_file(&dir.join("missing.bin")).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn file(id: u64, versions: &[&str]) -> CfFile {
        serde_json::from_value(json!({ "id": id, "modId": 1, "fileName": format!("{id}.zip"), "gameVersions": versions })).unwrap()
    }

    #[test]
    fn picks_the_newest_world_file_for_the_version() {
        let list = || vec![file(3, &["1.21.4"]), file(2, &["1.20.1", "1.20"]), file(1, &["1.20.1"])];
        assert_eq!(pick_world_file(list(), "1.20.1").map(|f| f.id), Some(2));
        assert_eq!(pick_world_file(list(), "1.21.4").map(|f| f.id), Some(3));
        // Nothing for this version: the newest file, and the UI warns.
        assert_eq!(pick_world_file(list(), "1.8.9").map(|f| f.id), Some(3));
        assert!(pick_world_file(Vec::new(), "1.20.1").is_none());
        assert_eq!(kind_of_class(17), Some(ContentKind::World));
        assert_eq!(class_of(ContentKind::World), 17);
    }
}
