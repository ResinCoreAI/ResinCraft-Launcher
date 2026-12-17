//! Modrinth: search, versions, installs with dependencies, the content list, updates and .mrpack modpacks.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use anyhow::Result;
use serde::Deserialize;
use serde_json::{json, Value};

use super::details;
use super::dupes::{dedupe_pack, dep_facts, skipped_text, Guard, ModFacts, ModPick};
use super::fit::{Cand, Fit};
use super::index::{
    discard_instance, display_cmp, folder_of, index_key, load_index, loaders_for, open_zip, read_zip_text, remove_project_files, safe_name, save_index, ContentIndex, IndexEntry, InstanceGuard,
};
use super::jarmeta::RemoteFile;
use super::packswitch::{Layer, PackTarget, Side, TargetFile};
use crate::core::events::Task;
use crate::core::fsutil::safe_join;
use crate::core::instances;
use crate::core::net::{download_all, download_file, fetch_json, file_hash, post_json, save_verified, DownloadItem, Hash, HashAlgo};
use crate::core::paths;
use crate::core::types::{
    source_of, ContentItem, ContentKind, ContentSource, GalleryImage, Instance, LoaderType, ModpackRef, NewInstance, ProjectDependency, ProjectDetails,
    ProjectHit, ProjectLink, ProjectVersion, SearchQuery, SearchResult, UpdateRef, VersionInfo,
};
use crate::{bail_tr, err_tr, tr};

const API: &str = "https://api.modrinth.com/v2";

fn enc(s: &str) -> String {
    urlencoding::encode(s).into_owned()
}

// ---------- API shapes ----------

#[derive(Deserialize)]
struct MrHit {
    project_id: String,
    slug: String,
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    icon_url: Option<String>,
    #[serde(default)]
    author: String,
    #[serde(default)]
    downloads: u64,
    #[serde(default)]
    follows: u64,
    #[serde(default)]
    categories: Vec<String>,
    #[serde(default)]
    display_categories: Option<Vec<String>>,
    project_type: String,
    #[serde(default)]
    date_modified: String,
}

#[derive(Deserialize, Clone)]
struct MrHashes {
    sha1: String,
    #[serde(default)]
    sha512: String,
}

#[derive(Deserialize, Clone)]
struct MrFile {
    url: String,
    filename: String,
    #[serde(default)]
    primary: bool,
    #[serde(default)]
    size: u64,
    hashes: MrHashes,
}

#[derive(Deserialize, Clone)]
struct MrDependency {
    #[serde(default)]
    project_id: Option<String>,
    #[serde(default)]
    version_id: Option<String>,
    dependency_type: String,
}

#[derive(Deserialize, Clone)]
struct MrVersion {
    id: String,
    project_id: String,
    #[serde(default)]
    name: String,
    version_number: String,
    #[serde(default)]
    game_versions: Vec<String>,
    #[serde(default)]
    loaders: Vec<String>,
    #[serde(default)]
    version_type: String,
    #[serde(default)]
    date_published: String,
    #[serde(default)]
    downloads: u64,
    #[serde(default)]
    files: Vec<MrFile>,
    #[serde(default)]
    dependencies: Vec<MrDependency>,
    #[serde(default)]
    changelog: Option<String>,
}

#[derive(Deserialize, Clone)]
struct MrProject {
    id: String,
    title: String,
    #[serde(default)]
    icon_url: Option<String>,
    project_type: String,
    #[serde(default)]
    slug: String,
    #[serde(default)]
    team: String,
    #[serde(default)]
    source_url: Option<String>,
    #[serde(default)]
    issues_url: Option<String>,
}

impl MrProject {
    fn links(&self) -> Vec<String> {
        [&self.source_url, &self.issues_url].into_iter().flatten().filter(|l| !l.is_empty()).cloned().collect()
    }
}

fn kind_of(project_type: &str) -> Option<ContentKind> {
    serde_json::from_value(Value::String(project_type.to_string())).ok()
}

fn non_empty(s: Option<String>) -> Option<String> {
    s.filter(|x| !x.is_empty())
}

// ---------- Search ----------

/// A category id as Modrinth writes them ("game-mechanics", "16x", "512x+"): nothing that could break the facets.
pub(crate) fn is_category(c: &str) -> bool {
    (1..=32).contains(&c.len()) && c.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '+')
}

/// The search's facets: each inner list is "any of", the lists together "all of".
fn facets(q: &SearchQuery) -> Vec<Vec<String>> {
    let mut facets: Vec<Vec<String>> = vec![vec![format!("project_type:{}", q.kind.as_str())]];
    if let Some(v) = q.game_version.as_deref().filter(|v| !v.is_empty()) {
        facets.push(vec![format!("versions:{v}")]);
    }
    if q.kind == ContentKind::Mod {
        match q.loader {
            Some(LoaderType::Quilt) => facets.push(vec!["categories:quilt".into(), "categories:fabric".into()]),
            Some(LoaderType::Legacyfabric) => facets.push(vec!["categories:legacy-fabric".into(), "categories:fabric".into()]),
            Some(l) if l != LoaderType::Vanilla => facets.push(vec![format!("categories:{}", l.as_str())]),
            _ => {}
        }
    }
    if q.kind == ContentKind::Modpack {
        match q.loader {
            Some(LoaderType::Legacyfabric) => facets.push(vec!["categories:legacy-fabric".into()]),
            Some(l) if l != LoaderType::Vanilla => facets.push(vec![format!("categories:{}", l.as_str())]),
            _ => facets.push(["fabric", "quilt", "forge", "neoforge"].iter().map(|l| format!("categories:{l}")).collect()),
        }
    }
    // Each category is one more facet: a project needs all of them.
    for c in q.categories.iter().filter(|c| is_category(c)) {
        facets.push(vec![format!("categories:{c}")]);
    }
    // Where it runs, as Modrinth's own Environment filter: needed or optional there.
    match q.environment.as_deref() {
        Some(side @ ("client" | "server")) => facets.push(vec![format!("{side}_side:required"), format!("{side}_side:optional")]),
        _ => {}
    }
    if q.open_source {
        facets.push(vec!["open_source:true".into()]);
    }
    facets
}

/// The search's address. The relay loads the ones Discover opens with ahead, by these very addresses (its
/// discover.rs `preload_lists`; `tests::discover_opens_with_what_the_relay_preloads`).
fn search_url(q: &SearchQuery) -> Result<String> {
    Ok(format!(
        "{API}/search?query={}&facets={}&index={}&offset={}&limit={}",
        enc(&q.query),
        enc(&serde_json::to_string(&facets(q))?),
        enc(q.sort.as_deref().unwrap_or("relevance")),
        q.offset.unwrap_or(0),
        q.limit.unwrap_or(20)
    ))
}

pub async fn search(q: &SearchQuery) -> Result<SearchResult> {
    let url = search_url(q)?;
    #[derive(Deserialize)]
    struct Res {
        hits: Vec<MrHit>,
        total_hits: u64,
        offset: u64,
    }
    let res: Res = super::relaycache::json(&url, fetch_json(&url)).await?;
    Ok(SearchResult {
        total: res.total_hits,
        offset: res.offset,
        hits: res
            .hits
            .into_iter()
            .map(|h| ProjectHit {
                url: format!("https://modrinth.com/{}/{}", h.project_type, h.slug),
                kind: kind_of(&h.project_type).unwrap_or(q.kind),
                id: h.project_id,
                slug: h.slug,
                title: h.title,
                description: h.description,
                icon_url: non_empty(h.icon_url),
                author: h.author,
                downloads: h.downloads,
                follows: h.follows,
                categories: h.display_categories.unwrap_or(h.categories),
                updated: h.date_modified,
                source: ContentSource::Modrinth,
                horizon: None,
            })
            .collect(),
    })
}

async fn project(project_id: &str) -> Result<MrProject> {
    let url = format!("{API}/project/{}", enc(project_id));
    super::relaycache::json(&url, fetch_json(&url)).await
}

async fn version(version_id: &str) -> Result<MrVersion> {
    fetch_json(&format!("{API}/version/{}", enc(version_id))).await
}

/// Version lists asked lately (by URL): one install asks about the same mod several times (choosing its file,
/// its dependencies, fitting other mods), and a batch asks about shared dependencies again.
const VERSIONS_KEPT: Duration = Duration::from_secs(180);
static VERSIONS: Mutex<Option<HashMap<String, (Instant, Vec<MrVersion>)>>> = Mutex::new(None);

async fn project_versions(project_id: &str, inst: Option<&Instance>, kind: Option<ContentKind>) -> Result<Vec<MrVersion>> {
    let mut params = Vec::new();
    if let Some(inst) = inst {
        params.push(format!("game_versions={}", enc(&serde_json::to_string(&[&inst.mc_version])?)));
        if kind == Some(ContentKind::Mod) {
            params.push(format!("loaders={}", enc(&serde_json::to_string(&loaders_for(inst))?)));
        }
    }
    let url = format!("{API}/project/{}/version?{}", enc(project_id), params.join("&"));
    {
        let mut kept = VERSIONS.lock().unwrap();
        let kept = kept.get_or_insert_with(HashMap::new);
        kept.retain(|_, (at, _)| at.elapsed() < VERSIONS_KEPT);
        if let Some((_, list)) = kept.get(&url) {
            return Ok(list.clone());
        }
    }
    let list: Vec<MrVersion> = fetch_json(&url).await?;
    VERSIONS.lock().unwrap().get_or_insert_with(HashMap::new).insert(url, (Instant::now(), list.clone()));
    Ok(list)
}

fn cand_of(v: &MrVersion) -> Cand {
    let f = v.files.iter().find(|f| f.primary).or_else(|| v.files.first());
    Cand { version_id: v.id.clone(), number: v.version_number.clone(), url: f.map(|f| f.url.clone()), size: f.map(|f| f.size) }
}

/// A mod's files for the instance, newest first, for fitting (content/fit.rs).
pub(crate) async fn candidates(inst: &Instance, project_id: &str) -> Result<Vec<Cand>> {
    Ok(project_versions(project_id, Some(inst), Some(ContentKind::Mod)).await?.iter().map(cand_of).collect())
}

pub async fn versions(project_id: &str, instance_id: Option<&str>) -> Result<Vec<ProjectVersion>> {
    let inst = match instance_id {
        Some(id) => Some(instances::get(id).await?),
        None => None,
    };
    versions_for(project_id, inst.as_ref()).await
}

/// A project's versions for this instance's game and loader (all of them without one), newest first.
pub async fn versions_for(project_id: &str, inst: Option<&Instance>) -> Result<Vec<ProjectVersion>> {
    let p = project(project_id).await?;
    let list = project_versions(project_id, inst, kind_of(&p.project_type)).await?;
    Ok(list
        .into_iter()
        .map(|v| ProjectVersion {
            id: v.id,
            name: v.name,
            version_number: v.version_number,
            game_versions: v.game_versions,
            loaders: v.loaders,
            kind: v.version_type,
            published: v.date_published,
            downloads: v.downloads,
        })
        .collect())
}

// ---------- Details page ----------

#[derive(Deserialize)]
struct MrImage {
    url: String,
    #[serde(default)]
    raw_url: Option<String>,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    featured: bool,
    #[serde(default)]
    ordering: i64,
}

#[derive(Deserialize)]
struct MrLicense {
    #[serde(default)]
    id: String,
    #[serde(default)]
    name: String,
}

#[derive(Deserialize)]
struct MrDonation {
    url: String,
}

#[derive(Deserialize)]
struct MrPage {
    id: String,
    slug: String,
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    body: String,
    #[serde(default)]
    icon_url: Option<String>,
    project_type: String,
    #[serde(default)]
    downloads: u64,
    #[serde(default)]
    followers: u64,
    #[serde(default)]
    categories: Vec<String>,
    #[serde(default)]
    updated: String,
    #[serde(default)]
    team: String,
    #[serde(default)]
    organization: Option<String>,
    #[serde(default)]
    source_url: Option<String>,
    #[serde(default)]
    issues_url: Option<String>,
    #[serde(default)]
    wiki_url: Option<String>,
    #[serde(default)]
    discord_url: Option<String>,
    #[serde(default)]
    donation_urls: Vec<MrDonation>,
    #[serde(default)]
    gallery: Vec<MrImage>,
    #[serde(default)]
    license: Option<MrLicense>,
}

/// Who a project is by: its organization, else its team's owner.
async fn author_of(p: &MrPage) -> String {
    #[derive(Deserialize)]
    struct Named {
        #[serde(default)]
        name: String,
        #[serde(default)]
        username: String,
    }
    #[derive(Deserialize)]
    struct Member {
        user: Named,
        #[serde(default)]
        role: String,
        #[serde(default)]
        is_owner: bool,
    }
    if let Some(org) = p.organization.as_deref().filter(|o| !o.is_empty()) {
        if let Ok(o) = fetch_json::<Named>(&format!("{API}/organization/{}", enc(org))).await {
            return o.name;
        }
    }
    let members: Vec<Member> = fetch_json(&format!("{API}/team/{}/members", enc(&p.team))).await.unwrap_or_default();
    let owner = members.iter().find(|m| m.is_owner || m.role == "Owner").or(members.first());
    owner.map(|m| m.user.username.clone()).unwrap_or_default()
}

pub async fn details(project_id: &str) -> Result<ProjectDetails> {
    let p: MrPage = fetch_json(&format!("{API}/project/{}", enc(project_id))).await?;
    let author = author_of(&p).await;
    let mut gallery: Vec<&MrImage> = p.gallery.iter().collect();
    gallery.sort_by_key(|g| (!g.featured, g.ordering));
    let links = ProjectLink::list(
        [("source", p.source_url.clone()), ("issues", p.issues_url.clone()), ("wiki", p.wiki_url.clone()), ("discord", p.discord_url.clone())]
            .into_iter()
            .chain(p.donation_urls.iter().map(|d| ("donate", Some(d.url.clone())))),
    );
    // Custom licenses come as "LicenseRef-Polyform-Shield-1.0.0" with no name.
    let license = p.license.as_ref().map(|l| if l.name.is_empty() { l.id.trim_start_matches("LicenseRef-").replace('-', " ") } else { l.name.clone() }).filter(|l| !l.is_empty());
    Ok(ProjectDetails {
        body: details::markdown(&p.body, false),
        gallery: gallery
            .into_iter()
            .map(|g| GalleryImage {
                url: non_empty(g.raw_url.clone()).unwrap_or_else(|| g.url.clone()),
                thumb: Some(g.url.clone()),
                title: non_empty(g.title.clone()),
                description: non_empty(g.description.clone()),
            })
            .collect(),
        links,
        license,
        changelogs: true,
        dependencies: true,
        hit: ProjectHit {
            url: format!("https://modrinth.com/{}/{}", p.project_type, p.slug),
            kind: kind_of(&p.project_type).unwrap_or(ContentKind::Mod),
            id: p.id,
            slug: p.slug,
            title: p.title,
            description: p.description,
            icon_url: non_empty(p.icon_url),
            author,
            downloads: p.downloads,
            follows: p.followers,
            categories: p.categories,
            updated: p.updated,
            source: ContentSource::Modrinth,
            horizon: None,
        },
    })
}

/// A version's changelog and dependencies, with each dependency's name and icon.
pub async fn version_info(version_id: &str) -> Result<VersionInfo> {
    #[derive(Deserialize)]
    struct Brief {
        id: String,
        title: String,
        #[serde(default)]
        icon_url: Option<String>,
    }
    let v = version(version_id).await?;
    // Some dependencies only name a version; ask which projects those belong to.
    let by_version: Vec<&str> = v.dependencies.iter().filter(|d| d.project_id.is_none()).filter_map(|d| d.version_id.as_deref()).collect();
    let mut owners: HashMap<String, String> = HashMap::new();
    if !by_version.is_empty() {
        let list: Vec<MrVersion> = fetch_json(&format!("{API}/versions?ids={}", enc(&serde_json::to_string(&by_version)?))).await.unwrap_or_default();
        owners = list.into_iter().map(|x| (x.id, x.project_id)).collect();
    }
    let deps: Vec<(String, String)> = v
        .dependencies
        .iter()
        .filter_map(|d| {
            let id = d.project_id.clone().or_else(|| d.version_id.as_ref().and_then(|x| owners.get(x).cloned()))?;
            Some((id, d.dependency_type.clone()))
        })
        .collect();
    let mut names: HashMap<String, Brief> = HashMap::new();
    if !deps.is_empty() {
        let ids: Vec<&str> = deps.iter().map(|(id, _)| id.as_str()).collect();
        let list: Vec<Brief> = fetch_json(&format!("{API}/projects?ids={}", enc(&serde_json::to_string(&ids)?))).await.unwrap_or_default();
        names = list.into_iter().map(|b| (b.id.clone(), b)).collect();
    }
    let mut dependencies: Vec<ProjectDependency> = deps
        .into_iter()
        .map(|(id, kind)| {
            let b = names.get(&id);
            ProjectDependency { title: b.map(|b| b.title.clone()).unwrap_or_else(|| id.clone()), icon_url: b.and_then(|b| non_empty(b.icon_url.clone())), id: Some(id), kind }
        })
        .collect();
    dependencies.sort_by_key(|d| details::dependency_rank(&d.kind));
    Ok(VersionInfo { changelog: v.changelog.filter(|c| !c.trim().is_empty()).map(|c| details::markdown(&c, false)), dependencies })
}

// ---------- Install ----------

async fn install_version(inst: &Instance, kind: ContentKind, version: &MrVersion, project: &MrProject, idx: &mut ContentIndex, fit: &mut Fit) -> Result<()> {
    if fit.already_there(inst, idx, &project.id, &version.id) {
        return Ok(());
    }
    let file = version
        .files
        .iter()
        .find(|f| f.primary)
        .or_else(|| version.files.first())
        .ok_or_else(|| {
            err_tr!("modrinth.noFiles", "{name} {version} has no files to download", name = project.title, version = version.version_number)
        })?;
    let folder = folder_of(inst, kind);
    remove_project_files(inst, kind, &project.id, idx).await?;

    let item = DownloadItem::new(&file.url, safe_join(&folder, safe_name(&file.filename)?)?)
        .hash(Some(Hash::sha1(&file.hashes.sha1)))
        .size(Some(file.size));
    download_file(&item).await?;
    idx.insert(
        index_key(kind, &file.filename),
        IndexEntry {
            project_id: project.id.clone(),
            version_id: version.id.clone(),
            version_number: version.version_number.clone(),
            title: project.title.clone(),
            icon_url: project.icon_url.clone(),
            sha1: file.hashes.sha1.clone(),
        },
    );
    fit.installed(&project.id, &file.filename);
    Ok(())
}

pub async fn install(instance_id: &str, project_id: &str, kind: ContentKind, version_id: Option<String>) -> Result<()> {
    let inst = instances::get(instance_id).await?;
    if kind == ContentKind::Mod && matches!(inst.loader, LoaderType::Vanilla | LoaderType::Horizon) {
        bail_tr!(
            "modrinth.vanillaInstance",
            "{name} is a vanilla instance. Mods need a mod loader such as Fabric or NeoForge; create a modded instance first.",
            name = inst.name
        );
    }
    let id = inst.id.clone();
    let project_id = project_id.to_string();
    Task::run(tr!("modrinth.installing", "Installing content"), Some(id), move |task| async move {
        let mut idx = load_index(&inst.id).await;
        let mut guard = Guard::open(&inst, kind, &idx).await;
        // A file asked for by version is installed as it is; otherwise the newest that fits (content/fit.rs).
        let mut fit = if version_id.is_none() && kind == ContentKind::Mod { Fit::on() } else { Fit::off() };
        fit.pick = Some(ModPick { id: project_id.clone(), kind, title: String::new(), author: String::new(), slug: String::new(), version_id: version_id.clone() });
        let mut blocked = Vec::new();
        let res = super::fit::install_pick(&inst, &task, &mut idx, &mut guard, &mut blocked, &project_id, kind, version_id, &mut fit).await;
        guard.save().await;
        fit.report(&inst.id);
        if !blocked.is_empty() {
            super::curseforge::add_pending(&inst.id, blocked).await?;
        }
        res?;
        save_index(&inst.id, &idx).await
    })
    .await
}

/// Installs a project and the required dependencies the instance doesn't have yet, recording them in `idx`.
/// A dependency the instance already has from CurseForge (see `guard`) is skipped rather than installed twice.
/// With `fit` on, each mod's file is the newest whose needs the instance meets (content/fit.rs); the installed mods
/// it needs updated are left in `fit` for [`super::fit::apply`].
#[allow(clippy::too_many_arguments)]
pub(crate) async fn install_into(
    inst: &Instance,
    task: &Task,
    idx: &mut ContentIndex,
    guard: &mut Guard,
    project_id: &str,
    kind: ContentKind,
    version_id: Option<String>,
    fit: &mut Fit,
) -> Result<()> {
    let mut installed: HashSet<String> = idx.values().map(|e| e.project_id.clone()).collect();
    // Depth-first, like the recursive TypeScript version: (project, pinned version, is the root).
    let mut stack: Vec<(String, Option<String>, bool)> = vec![(project_id.to_string(), version_id, true)];
    while let Some((pid, vid, root)) = stack.pop() {
        if !root && installed.contains(&pid) {
            continue;
        }
        let project = project(&pid).await?;
        task.update(tr!("content.installingItem", "Installing {name}…", name = project.title), None);
        let version = match &vid {
            Some(v) => Some(version(v).await?),
            None if fit.is_on() && kind == ContentKind::Mod => {
                let list = project_versions(&pid, Some(inst), Some(kind)).await?;
                let cands: Vec<Cand> = list.iter().map(cand_of).collect();
                let at = fit.choose(inst, &project.id, &project.title, &cands, false).await?;
                list.into_iter().nth(at)
            }
            None => project_versions(&pid, Some(inst), Some(kind)).await?.into_iter().next(),
        };
        // A file asked for by version: checked, never swapped for another.
        if let (Some(v), Some(_), true) = (&version, &vid, fit.is_on() && kind == ContentKind::Mod) {
            fit.choose(inst, &project.id, &project.title, &[cand_of(v)], true).await?;
        }
        let Some(version) = version else {
            if kind == ContentKind::Mod {
                bail_tr!(
                    "modrinth.noVersionWithLoader",
                    "{name} has no version for Minecraft {mc} with {loader}",
                    name = project.title,
                    mc = inst.mc_version,
                    loader = inst.loader.as_str()
                );
            }
            bail_tr!("modrinth.noVersion", "{name} has no version for Minecraft {mc}", name = project.title, mc = inst.mc_version);
        };
        let mut facts = dep_facts(
            project.id.clone(),
            &project.title,
            &project.slug,
            vec![],
            project.links(),
            version.files.iter().map(|f| f.hashes.sha1.clone()).collect(),
        );
        if !root {
            if let Some((copy, _)) = guard.copy_of(&mut facts).await {
                task.update(skipped_text(&project.title, &copy), None);
                installed.insert(project.id.clone());
                continue;
            }
        }
        install_version(inst, kind, &version, &project, idx, fit).await?;
        installed.insert(project.id.clone());
        guard.add(facts);
        // Pull in required dependencies we don't already have.
        let mut deps = Vec::new();
        for dep in &version.dependencies {
            if dep.dependency_type != "required" {
                continue;
            }
            let mut dep_project = dep.project_id.clone();
            if dep_project.is_none() {
                if let Some(v) = &dep.version_id {
                    dep_project = Some(self::version(v).await?.project_id);
                }
            }
            let Some(dp) = dep_project else { continue };
            if installed.contains(&dp) {
                continue;
            }
            deps.push((dp, dep.version_id.clone(), false));
        }
        // Reverse so the first dependency is visited first.
        stack.extend(deps.into_iter().rev());
    }
    Ok(())
}

// ---------- Listing / toggling ----------

fn matches_kind(kind: ContentKind, name: &str) -> bool {
    let n = name.to_lowercase();
    let n = n.strip_suffix(".disabled").unwrap_or(&n);
    match kind {
        ContentKind::Mod => n.ends_with(".jar"),
        ContentKind::Resourcepack => n.ends_with(".zip"),
        // Horizon's own shader packs are .hshader files.
        ContentKind::Shader => n.ends_with(".zip") || n.ends_with(".hshader"),
        ContentKind::Modpack | ContentKind::World | ContentKind::Plugin => false,
    }
}

pub async fn list_content(instance_id: &str, kind: ContentKind) -> Result<Vec<ContentItem>> {
    list_files(instance_id, kind, true).await
}

/// `list_content` from what the content index already says: no file is hashed and Modrinth isn't asked. For listing
/// again right after files were looked up (asking twice in a row gets the same answer, a round trip later).
pub(crate) async fn list_known_content(instance_id: &str, kind: ContentKind) -> Result<Vec<ContentItem>> {
    list_files(instance_id, kind, false).await
}

async fn list_files(instance_id: &str, kind: ContentKind, identify: bool) -> Result<Vec<ContentItem>> {
    let inst = instances::get(instance_id).await?;
    // A Horizon instance's mods are turned on in horizon-mods.txt, not by their file names.
    if inst.loader == LoaderType::Horizon && kind == ContentKind::Mod {
        return super::horizon::list_mods(&inst).await;
    }
    let folder = folder_of(&inst, kind);
    tokio::fs::create_dir_all(&folder).await?;
    let mut names = Vec::new();
    let mut dir = tokio::fs::read_dir(&folder).await?;
    while let Some(e) = dir.next_entry().await? {
        let name = e.file_name().to_string_lossy().into_owned();
        if matches_kind(kind, &name) {
            names.push(name);
        }
    }
    // Files a running game has open, turned off or removed meanwhile, show as they will be once it closes.
    let shown = super::held::shown(&inst.id, kind.folder(), names);
    let names: Vec<String> = shown.iter().map(|(n, _, _)| n.clone()).collect();
    let mut idx = load_index(&inst.id).await;

    // Identify files we didn't install ourselves (dropped in by hand) via their hash.
    let unknown: Vec<&String> = names.iter().filter(|n| !idx.contains_key(&index_key(kind, n))).collect();
    if identify && !unknown.is_empty() {
        // Offline or Modrinth unavailable: show the bare file names.
        let _ = identify_by_hash(&inst, kind, &folder, &unknown, &mut idx).await;
    }

    let mut items = Vec::new();
    for (n, file, held) in &shown {
        let e = idx.get(&index_key(kind, n));
        let size = tokio::fs::metadata(folder.join(file)).await.map(|m| m.len()).unwrap_or(0);
        items.push(ContentItem {
            filename: n.clone(),
            enabled: !n.ends_with(".disabled"),
            size,
            kind,
            title: e.map(|e| e.title.clone()),
            project_id: e.map(|e| e.project_id.clone()),
            version_id: e.map(|e| e.version_id.clone()),
            version_number: e.map(|e| e.version_number.clone()),
            icon_url: e.and_then(|e| e.icon_url.clone()),
            update: None,
            native: false,
            held: *held,
        });
    }
    items.sort_by(|a, b| display_cmp(a.title.as_deref().unwrap_or(&a.filename), b.title.as_deref().unwrap_or(&b.filename)));
    Ok(items)
}

async fn identify_by_hash(inst: &Instance, kind: ContentKind, folder: &Path, unknown: &[&String], idx: &mut ContentIndex) -> Result<()> {
    let mut hashes: HashMap<String, String> = HashMap::new();
    for n in unknown {
        // Remembered from the download check or an earlier look, unless the file changed since.
        hashes.insert(file_hash(&folder.join(n), HashAlgo::Sha1).await?, (*n).clone());
    }
    save_verified().await;
    let keys: Vec<String> = hashes.keys().cloned().collect();
    let found = versions_by_sha1(&keys).await?;
    let ids: Vec<String> = found.values().map(|v| v.project_id.clone()).collect::<HashSet<_>>().into_iter().collect();
    let projects: Vec<MrProject> =
        if ids.is_empty() { vec![] } else { fetch_json(&format!("{API}/projects?ids={}", enc(&serde_json::to_string(&ids)?))).await? };
    for (hash, v) in found {
        let (Some(p), Some(name)) = (projects.iter().find(|x| x.id == v.project_id), hashes.get(&hash)) else { continue };
        idx.insert(
            index_key(kind, name),
            IndexEntry {
                project_id: p.id.clone(),
                version_id: v.id,
                version_number: v.version_number,
                title: p.title.clone(),
                icon_url: p.icon_url.clone(),
                sha1: hash,
            },
        );
    }
    save_index(&inst.id, idx).await
}

pub async fn toggle_content(instance_id: &str, kind: ContentKind, filename: &str) -> Result<()> {
    let inst = instances::get(instance_id).await?;
    if inst.loader == LoaderType::Horizon && kind == ContentKind::Mod {
        return super::horizon::toggle_mod(&inst, filename).await;
    }
    let folder = folder_of(&inst, kind);
    let to_name = match filename.strip_suffix(".disabled") {
        Some(base) => base.to_string(),
        None => format!("{filename}.disabled"),
    };
    // Already held (the game has the file open): change what's held.
    if super::held::is_held_name(&inst.id, kind.folder(), filename) {
        safe_join(&folder, &to_name)?;
        super::held::hold(&inst.id, kind.folder(), filename, Some(&to_name));
        return Ok(());
    }
    let from = safe_join(&folder, filename)?;
    let to = safe_join(&folder, &to_name)?;
    match tokio::fs::rename(&from, &to).await {
        Ok(()) => Ok(()),
        // The running game has it open (Windows): done when the game closes.
        Err(e) if super::held::locked(&e) && game_running(&inst.id) => {
            super::held::hold(&inst.id, kind.folder(), filename, Some(&to_name));
            Ok(())
        }
        Err(e) => Err(e.into()),
    }
}

fn game_running(instance_id: &str) -> bool {
    crate::game::launch::running_instances().iter().any(|id| id == instance_id)
}

/// Moves a file to the Recycle Bin (not a permanent delete) so mistakes are recoverable.
pub async fn remove_content(instance_id: &str, kind: ContentKind, filename: &str) -> Result<()> {
    let inst = instances::get(instance_id).await?;
    if inst.loader == LoaderType::Horizon && kind == ContentKind::Mod {
        return super::horizon::remove_mod(&inst, filename).await;
    }
    let path = safe_join(&folder_of(&inst, kind), filename)?;
    if super::held::is_held_name(&inst.id, kind.folder(), filename) {
        super::held::hold(&inst.id, kind.folder(), filename, None);
    } else if game_running(&inst.id) && super::held::in_use(&path) {
        // The running game has it open (Windows): it goes to the Recycle Bin when the game closes.
        super::held::hold(&inst.id, kind.folder(), filename, None);
    } else {
        crate::core::shell::trash(&path).await?;
    }
    let mut idx = load_index(&inst.id).await;
    idx.remove(&index_key(kind, filename));
    save_index(&inst.id, &idx).await
}

// ---------- Updates ----------

pub async fn check_updates(instance_id: &str) -> Result<Vec<ContentItem>> {
    let inst = instances::get(instance_id).await?;
    let mut mods = list_content(instance_id, ContentKind::Mod).await?;
    let idx = load_index(&inst.id).await;
    // CurseForge-tracked files are checked by curseforge.rs; asking Modrinth about them would mix up version ids.
    let mut by_hash: HashMap<String, usize> = HashMap::new();
    for (i, m) in mods.iter().enumerate() {
        if let Some(e) = idx.get(&index_key(ContentKind::Mod, &m.filename)) {
            if source_of(&e.project_id) == ContentSource::Modrinth {
                by_hash.insert(e.sha1.clone(), i);
            }
        }
    }
    if by_hash.is_empty() || inst.loader == LoaderType::Vanilla {
        return Ok(mods);
    }
    let latest: HashMap<String, MrVersion> = post_json(
        &format!("{API}/version_files/update"),
        &json!({
            "hashes": by_hash.keys().collect::<Vec<_>>(),
            "algorithm": "sha1",
            "loaders": loaders_for(&inst),
            "game_versions": [inst.mc_version],
        }),
    )
    .await?;
    for (hash, v) in latest {
        if let Some(&i) = by_hash.get(&hash) {
            if mods[i].version_id.as_deref() != Some(v.id.as_str()) {
                mods[i].update = Some(UpdateRef { version_id: v.id, version_number: v.version_number });
            }
        }
    }
    Ok(mods)
}

// ---------- Modpacks (.mrpack) ----------

const PACK_HOSTS: [&str; 4] = ["cdn.modrinth.com", "github.com", "raw.githubusercontent.com", "gitlab.com"];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PackFile {
    path: String,
    hashes: PackHashes,
    #[serde(default)]
    env: Option<PackEnv>,
    #[serde(default)]
    downloads: Vec<String>,
    #[serde(default)]
    file_size: Option<u64>,
}

#[derive(Deserialize)]
struct PackHashes {
    sha1: String,
}

#[derive(Deserialize)]
struct PackEnv {
    #[serde(default)]
    client: Option<String>,
    #[serde(default)]
    server: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PackIndex {
    name: String,
    #[serde(default)]
    version_id: Option<String>,
    #[serde(default)]
    files: Vec<PackFile>,
    #[serde(default)]
    dependencies: HashMap<String, String>,
}

/// Extra details about where a pack came from, stored on the new instance.
#[derive(Default, Clone)]
pub struct PackMeta {
    pub icon_url: Option<String>,
    pub project_id: Option<String>,
    pub version_id: Option<String>,
}

/// The Minecraft version, loader and loader version a pack needs.
fn pack_needs(pack: &PackIndex) -> Result<(String, LoaderType, Option<String>)> {
    let deps = &pack.dependencies;
    let (loader, loader_version) = if let Some(v) = deps.get("fabric-loader") {
        (LoaderType::Fabric, Some(v.clone()))
    } else if let Some(v) = deps.get("quilt-loader") {
        (LoaderType::Quilt, Some(v.clone()))
    } else if let Some(v) = deps.get("neoforge") {
        (LoaderType::Neoforge, Some(v.clone()))
    } else if let Some(v) = deps.get("forge") {
        (LoaderType::Forge, Some(v.clone()))
    } else {
        (LoaderType::Vanilla, None)
    };
    let mc = deps.get("minecraft").cloned().ok_or_else(|| err_tr!("modrinth.noMcVersion", "The modpack does not say which Minecraft version it needs"))?;
    Ok((mc, loader, loader_version))
}

/// The pack's download address for a file, from a host ResinCraft trusts.
fn pack_url(f: &PackFile) -> Result<&str> {
    f.downloads
        .iter()
        .find(|u| reqwest::Url::parse(u).ok().and_then(|x| x.host_str().map(|h| PACK_HOSTS.contains(&h))).unwrap_or(false))
        .map(String::as_str)
        .ok_or_else(|| err_tr!("modrinth.untrustedHost", "Modpack file {path} comes from an untrusted host", path = f.path.clone()))
}

pub async fn install_mrpack(file: &Path, meta: PackMeta) -> Result<Instance> {
    let f = file.to_path_buf();
    let raw = tokio::task::spawn_blocking(move || -> Result<Option<String>> {
        let mut zip = open_zip(&f).map_err(|_| err_tr!("modrinth.notModpack", "This file isn't a Modrinth modpack (.mrpack)"))?;
        read_zip_text(&mut zip, "modrinth.index.json")
    })
    .await??;
    let raw = raw.filter(|r| !r.is_empty()).ok_or_else(|| err_tr!("modrinth.notModpack", "This file isn't a Modrinth modpack (.mrpack)"))?;
    let pack: PackIndex = serde_json::from_str(&raw)?;
    let (mc, loader, loader_version) = pack_needs(&pack)?;

    let file = file.to_path_buf();
    Task::run(tr!("modpack.installing", "Installing {name}", name = pack.name), None, move |task| async move {
        let modpack = ModpackRef { name: pack.name.clone(), project_id: meta.project_id.clone(), version_id: meta.version_id.clone().or(pack.version_id.clone()) };
        let icon = meta.icon_url.clone();
        // Without a pinned loader version, `create` picks the latest one.
        let new = NewInstance { name: pack.name.clone(), mc_version: mc, loader, loader_version, color: None, group: None, library: None };
        let inst = instances::create(new, move |i| {
            i.icon_url = icon;
            i.modpack = Some(modpack);
        })
        .await?;
        let guard = InstanceGuard::new(&inst.id);
        // On the Library at once, with this task's progress on its card.
        task.set_instance(&inst.id);
        crate::core::events::list_changed("instances");
        // Minecraft and the loader come while the pack's files do.
        crate::game::launch::get_ready_early(&inst.id);
        let filled = fill_pack(&inst, &pack, &file, &task).await;
        guard.keep();
        match filled {
            Ok(()) => {
                super::packswitch::record_install(&inst).await;
                Ok(inst)
            }
            Err(e) => {
                // Don't leave a half-installed instance behind.
                discard_instance(&inst.id).await;
                Err(e)
            }
        }
    })
    .await
}

async fn fill_pack(inst: &Instance, pack: &PackIndex, file: &Path, task: &Arc<Task>) -> Result<()> {
    let dir = paths::game_dir(&inst.id);
    // The overrides are unpacked while the files download; a file an override replaces isn't downloaded at all.
    let f2 = file.to_path_buf();
    let overrides = tokio::task::spawn_blocking(move || super::index::override_entries(&f2, &["overrides/".into(), "client-overrides/".into()])).await??;
    let replaced: std::collections::HashSet<String> = overrides.iter().map(|(_, rel)| super::index::path_key(rel)).collect();
    let mut items = Vec::new();
    let mut listed = Vec::new();
    for f in pack.files.iter().filter(|f| f.env.as_ref().and_then(|e| e.client.as_deref()) != Some("unsupported")) {
        listed.extend(f.path.strip_prefix("mods/").filter(|n| !n.contains('/')).map(str::to_string));
        if replaced.contains(&super::index::path_key(&f.path)) {
            continue;
        }
        let url = pack_url(f)?;
        items.push(DownloadItem::new(url, safe_join(&dir, &f.path)?).hash(Some(Hash::sha1(&f.hashes.sha1))).size(f.file_size));
    }
    let (file, dir2) = (file.to_path_buf(), dir.clone());
    let unpacking = tokio::task::spawn_blocking(move || super::index::extract_entries(&file, &dir2, &overrides));
    let downloaded = download_all(items, crate::core::settings::parallel_downloads().await, task.counter(tr!("modpack.downloadingFiles", "Downloading modpack files"))).await;
    task.update(tr!("modpack.applyingSettings", "Applying modpack settings…"), None);
    let unpacked = unpacking.await;
    downloaded?;
    unpacked??;
    // The overrides may hold another copy of a listed mod.
    dedupe_pack(inst, task, &listed).await;
    Ok(())
}

pub async fn install_modpack(project_id: &str, version_id: Option<String>) -> Result<Instance> {
    let p = project(project_id).await?;
    let v = match &version_id {
        Some(v) => Some(version(v).await?),
        None => fetch_json::<Vec<MrVersion>>(&format!("{API}/project/{}/version", enc(project_id)))
            .await?
            .into_iter()
            .find(|v| v.loaders.iter().any(|l| ["fabric", "quilt", "forge", "neoforge", "minecraft"].contains(&l.as_str()))),
    };
    let no_version = || err_tr!("modrinth.noInstallableVersion", "{name} has no version ResinCraft can install", name = p.title);
    let v = v.ok_or_else(no_version)?;
    let file = v.files.iter().find(|f| f.primary).or_else(|| v.files.first()).ok_or_else(no_version)?;
    let dest = safe_join(&paths::cache().join("modpacks"), safe_name(&file.filename)?)?;
    let item = DownloadItem::new(&file.url, &dest).hash(Some(Hash::sha1(&file.hashes.sha1))).size(Some(file.size));
    Task::run(tr!("modpack.downloading", "Downloading {name}", name = p.title), None, |_| async move { download_file(&item).await }).await?;
    let res = install_mrpack(&dest, PackMeta { icon_url: p.icon_url.clone(), project_id: Some(p.id.clone()), version_id: Some(v.id.clone()) }).await;
    let _ = tokio::fs::remove_file(&dest).await;
    res
}

/// Version `version_id` of a Modrinth pack, for switching an instance to it (see packswitch.rs). Downloads the .mrpack
/// into `work`.
pub(crate) async fn pack_target(version_id: &str, work: &Path, task: &Arc<Task>, side: Side) -> Result<PackTarget> {
    let v = version(version_id).await?;
    let no_version = || err_tr!("modrinth.noInstallableVersion", "{name} has no version ResinCraft can install", name = v.name.clone());
    let file = v.files.iter().find(|f| f.primary).or_else(|| v.files.first()).ok_or_else(no_version)?;
    let dest = safe_join(work, safe_name(&file.filename)?)?;
    task.update(tr!("modpack.downloading", "Downloading {name}", name = v.version_number.clone()), None);
    download_file(&DownloadItem::new(&file.url, &dest).hash(Some(Hash::sha1(&file.hashes.sha1))).size(Some(file.size))).await?;
    let d = dest.clone();
    let raw = tokio::task::spawn_blocking(move || -> Result<Option<String>> { read_zip_text(&mut open_zip(&d)?, "modrinth.index.json") }).await??;
    let raw = raw.filter(|r| !r.is_empty()).ok_or_else(|| err_tr!("modrinth.notModpack", "This file isn't a Modrinth modpack (.mrpack)"))?;
    let pack: PackIndex = serde_json::from_str(&raw)?;
    let (mc_version, loader, loader_version) = pack_needs(&pack)?;
    let mut files = Vec::new();
    let runs = |f: &&PackFile| {
        let env = f.env.as_ref();
        let on = if side == Side::Server { env.and_then(|e| e.server.as_deref()) } else { env.and_then(|e| e.client.as_deref()) };
        on != Some("unsupported")
    };
    for f in pack.files.iter().filter(runs) {
        files.push(TargetFile { path: f.path.clone(), url: pack_url(f)?.to_string(), hash: Some(Hash::sha1(&f.hashes.sha1)), size: f.file_size });
    }
    Ok(PackTarget {
        version_id: v.id.clone(),
        version_name: v.version_number.clone(),
        mc_version,
        loader,
        loader_version,
        files,
        layers: vec![Layer::new(dest.clone(), "overrides/"), Layer::new(dest, if side == Side::Server { "server-overrides/" } else { "client-overrides/" })],
        pending: vec![],
        index: vec![],
        server_pack: false,
        memory_mb: None,
    })
}

/// Download info for a file Modrinth knows.
#[derive(Debug, Clone)]
pub struct HashHit {
    pub url: String,
    pub sha512: String,
    pub size: u64,
}

/// Finds Modrinth download info for local files by SHA-1 (used by modpack export). Missing hashes aren't on Modrinth.
pub async fn lookup_hashes(sha1s: &[String]) -> Result<HashMap<String, HashHit>> {
    let mut out = HashMap::new();
    if sha1s.is_empty() {
        return Ok(out);
    }
    for (sha1, v) in versions_by_sha1(sha1s).await? {
        if let Some(f) = v.files.iter().find(|x| x.hashes.sha1 == sha1) {
            out.insert(sha1.clone(), HashHit { url: f.url.clone(), sha512: f.hashes.sha512.clone(), size: f.size });
        }
    }
    Ok(out)
}

/// A file Modrinth hosts, found by its SHA-1: the project and version it belongs to and its CDN link.
#[derive(Debug, Clone)]
pub struct MrFileRef {
    pub project_id: String,
    pub version_id: String,
    pub version_number: String,
    pub url: String,
    pub size: u64,
}

/// Which Modrinth project and version each of these files (by SHA-1) belongs to (friends/joinmods.rs). Unknown hashes
/// are left out.
pub(crate) async fn files_by_sha1(sha1s: &[String]) -> Result<HashMap<String, MrFileRef>> {
    let mut out = HashMap::new();
    if sha1s.is_empty() {
        return Ok(out);
    }
    for (sha1, v) in versions_by_sha1(sha1s).await? {
        if let Some(f) = v.files.iter().find(|x| x.hashes.sha1 == sha1) {
            out.insert(sha1.clone(), MrFileRef { project_id: v.project_id.clone(), version_id: v.id.clone(), version_number: v.version_number.clone(), url: f.url.clone(), size: f.size });
        }
    }
    Ok(out)
}

/// Which Modrinth project publishes each of these files (by SHA-1). Unknown hashes are left out.
pub(crate) async fn projects_by_sha1(sha1s: &[String]) -> Result<HashMap<String, String>> {
    Ok(versions_by_sha1(sha1s).await?.into_iter().map(|(h, v)| (h, v.project_id)).collect())
}

/// How long Modrinth's answer about a file is reused. Asking which version a file belongs to takes Modrinth
/// anything from a third of a second to ten, and one modpack install, version switch or duplicate check asks about
/// the same files two to four times.
const HASH_ANSWER_KEPT: Duration = Duration::from_secs(600);

/// What Modrinth said about a SHA-1 lately: the version the file belongs to, or None for a file it doesn't know.
static HASH_ANSWERS: Mutex<Option<HashMap<String, (Instant, Option<MrVersion>)>>> = Mutex::new(None);

/// The Modrinth version each of these files (by SHA-1) belongs to; files Modrinth doesn't know are left out.
/// Hashes it was asked about in the last ten minutes aren't asked about again.
async fn versions_by_sha1(sha1s: &[String]) -> Result<HashMap<String, MrVersion>> {
    let mut out: HashMap<String, MrVersion> = HashMap::new();
    let mut ask: Vec<String> = Vec::new();
    {
        let mut answers = HASH_ANSWERS.lock().unwrap();
        let answers = answers.get_or_insert_with(HashMap::new);
        answers.retain(|_, (at, _)| at.elapsed() < HASH_ANSWER_KEPT);
        let mut asking: HashSet<&String> = HashSet::new();
        for h in sha1s {
            match answers.get(h) {
                Some((_, Some(v))) => {
                    out.insert(h.clone(), v.clone());
                }
                Some((_, None)) => {}
                None => {
                    if asking.insert(h) {
                        ask.push(h.clone());
                    }
                }
            }
        }
    }
    for chunk in ask.chunks(500) {
        let mut found: HashMap<String, MrVersion> = post_json(&format!("{API}/version_files"), &json!({ "hashes": chunk, "algorithm": "sha1" })).await?;
        // Nobody who asks which version a file belongs to reads its changelog, the biggest part of each answer.
        for v in found.values_mut() {
            v.changelog = None;
        }
        // Answers come back under the hashes as they were sent; anything else isn't kept, only passed on.
        if found.keys().all(|k| chunk.contains(k)) {
            let now = Instant::now();
            let mut answers = HASH_ANSWERS.lock().unwrap();
            let answers = answers.get_or_insert_with(HashMap::new);
            for h in chunk {
                answers.insert(h.clone(), (now, found.get(h).cloned()));
            }
        }
        out.extend(found);
    }
    Ok(out)
}

/// The file installing `project_id` into `inst` would download (`version_id`, else the newest compatible version).
pub(crate) async fn planned_file(inst: &Instance, project_id: &str, kind: ContentKind, version_id: Option<&str>) -> Result<Option<RemoteFile>> {
    let v = match version_id {
        Some(v) => Some(version(v).await?),
        None => project_versions(project_id, Some(inst), Some(kind)).await?.into_iter().next(),
    };
    Ok(v.and_then(|v| v.files.iter().find(|f| f.primary).or(v.files.first()).map(|f| RemoteFile { url: f.url.clone(), size: Some(f.size) })))
}

/// Names, slugs, links and team members of Modrinth projects, for spotting the same mod on CurseForge.
pub(crate) async fn facts(ids: &[String]) -> Result<Vec<ModFacts>> {
    #[derive(Deserialize)]
    struct User {
        username: String,
    }
    #[derive(Deserialize)]
    struct Member {
        team_id: String,
        user: User,
    }
    let mut out = Vec::new();
    for chunk in ids.chunks(100) {
        let projects: Vec<MrProject> = fetch_json(&format!("{API}/projects?ids={}", enc(&serde_json::to_string(chunk)?))).await?;
        let teams: Vec<&String> = projects.iter().map(|p| &p.team).filter(|t| !t.is_empty()).collect::<HashSet<_>>().into_iter().collect();
        // Authors are a nice-to-have: without them, matching falls back to links, slugs and files.
        let members: Vec<Vec<Member>> = if teams.is_empty() {
            vec![]
        } else {
            fetch_json(&format!("{API}/teams?ids={}", enc(&serde_json::to_string(&teams)?))).await.unwrap_or_default()
        };
        for p in projects {
            let authors = members.iter().flatten().filter(|m| m.team_id == p.team).map(|m| m.user.username.clone()).collect();
            out.push(dep_facts(p.id.clone(), &p.title, &p.slug, authors, p.links(), vec![]));
        }
    }
    Ok(out)
}

/// The mods a modpack version lists in its modrinth.index.json, named from Modrinth where the file is hosted there.
pub async fn pack_mods(version_id: &str) -> Result<Vec<crate::core::types::PackMod>> {
    use crate::core::types::PackMod;
    #[derive(Deserialize)]
    struct File {
        url: String,
        #[serde(default)]
        size: u64,
        #[serde(default)]
        primary: bool,
    }
    #[derive(Deserialize)]
    struct Version {
        files: Vec<File>,
    }
    #[derive(Deserialize)]
    struct IndexFile {
        path: String,
        #[serde(default)]
        downloads: Vec<String>,
    }
    #[derive(Deserialize)]
    struct Index {
        #[serde(default)]
        files: Vec<IndexFile>,
    }
    #[derive(Deserialize)]
    struct Brief {
        id: String,
        title: String,
        #[serde(default)]
        icon_url: Option<String>,
    }
    let v: Version = fetch_json(&format!("{API}/version/{}", enc(version_id))).await?;
    let Some(f) = v.files.iter().find(|f| f.primary && f.url.ends_with(".mrpack")).or(v.files.iter().find(|f| f.url.ends_with(".mrpack"))) else {
        return Ok(Vec::new());
    };
    let texts = super::jarmeta::remote_zip_texts(&f.url, f.size, &["modrinth.index.json"]).await;
    let Some(index) = texts.and_then(|t| t.get("modrinth.index.json").cloned()) else { return Ok(Vec::new()) };
    let index: Index = serde_json::from_str(&index)?;
    let re = regex::Regex::new(r"cdn\.modrinth\.com/data/([A-Za-z0-9]+)/").unwrap();
    let mods: Vec<(String, Option<String>)> = index
        .files
        .iter()
        .filter(|f| super::details::is_mod_path(&f.path))
        .map(|f| (f.path.clone(), f.downloads.iter().find_map(|u| re.captures(u).map(|c| c[1].to_string()))))
        .collect();
    let ids: Vec<String> = {
        let mut ids: Vec<String> = mods.iter().filter_map(|(_, id)| id.clone()).collect();
        ids.sort();
        ids.dedup();
        ids
    };
    let mut named: HashMap<String, Brief> = HashMap::new();
    for chunk in ids.chunks(100) {
        let q = serde_json::to_string(chunk)?;
        if let Ok(list) = fetch_json::<Vec<Brief>>(&format!("{API}/projects?ids={}", enc(&q))).await {
            named.extend(list.into_iter().map(|b| (b.id.clone(), b)));
        }
    }
    Ok(mods
        .into_iter()
        .map(|(path, id)| {
            let (title, file) = super::details::title_of_file(&path);
            let brief = id.as_ref().and_then(|i| named.get(i));
            PackMod {
                title: brief.map(|b| b.title.clone()).unwrap_or(title),
                id: brief.map(|b| b.id.clone()),
                source: brief.map(|_| ContentSource::Modrinth),
                icon_url: brief.and_then(|b| b.icon_url.clone()),
                file: Some(file),
            }
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discover_opens_with_what_the_relay_preloads() {
        let q = |kind: &str, offset: u32| -> SearchQuery {
            serde_json::from_value(serde_json::json!({ "query": "", "kind": kind, "sort": "relevance", "categories": [], "offset": offset, "limit": 20 })).unwrap()
        };
        assert_eq!(search_url(&q("mod", 0)).unwrap(), "https://api.modrinth.com/v2/search?query=&facets=%5B%5B%22project_type%3Amod%22%5D%5D&index=relevance&offset=0&limit=20");
        assert_eq!(
            search_url(&q("modpack", 20)).unwrap(),
            "https://api.modrinth.com/v2/search?query=&facets=%5B%5B%22project_type%3Amodpack%22%5D%2C%5B%22categories%3Afabric%22%2C%22categories%3Aquilt%22%2C%22categories%3Aforge%22%2C%22categories%3Aneoforge%22%5D%5D&index=relevance&offset=20&limit=20"
        );
        assert_eq!(search_url(&q("resourcepack", 0)).unwrap(), "https://api.modrinth.com/v2/search?query=&facets=%5B%5B%22project_type%3Aresourcepack%22%5D%5D&index=relevance&offset=0&limit=20");
        assert_eq!(search_url(&q("shader", 0)).unwrap(), "https://api.modrinth.com/v2/search?query=&facets=%5B%5B%22project_type%3Ashader%22%5D%5D&index=relevance&offset=0&limit=20");
    }

    fn query(kind: ContentKind) -> SearchQuery {
        SearchQuery { query: String::new(), kind, source: None, game_version: None, loader: None, sort: None, offset: None, limit: None, categories: Vec::new(), environment: None, open_source: false }
    }

    #[test]
    fn environment_and_open_source_facets() {
        let mut q = query(ContentKind::Mod);
        q.categories = vec!["magic".into(), "storage".into()];
        q.environment = Some("server".into());
        q.open_source = true;
        let f = facets(&q);
        assert_eq!(f[0], vec!["project_type:mod"]);
        assert!(f.contains(&vec!["categories:magic".to_string()]) && f.contains(&vec!["categories:storage".to_string()]));
        assert!(f.contains(&vec!["server_side:required".to_string(), "server_side:optional".to_string()]));
        assert!(f.contains(&vec!["open_source:true".to_string()]));
        // Anything else as the environment is no filter at all.
        q.environment = Some("both\"]".into());
        q.open_source = false;
        assert_eq!(facets(&q).len(), 3);
    }
}
