//! GitHub as a place to get mods and plugins. Projects are repositories found by topic (`minecraft-mod`,
//! `minecraft-plugin`), versions are releases, and the download is a release's .jar. Without an account GitHub
//! allows 10 searches a minute and 60 other requests an hour, so answers are kept for 10 minutes and hitting the
//! limit is reported plainly. Project ids are "gh:owner/repo". Hosted servers use it through server/plugins.rs;
//! instances (mods only) through the functions at the end.
//!
//! For instances, our own mods (`gh:ResinCoreAI/<repo>`) also have their Dev build from the relay (devmods.rs) when
//! the account has the Dev build: a pre-release tagged `dev-<version>` listed first, downloaded with the relay
//! session, and a stand-in repository when the mod isn't on GitHub yet.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use anyhow::{anyhow, bail, Result};
use base64::Engine;
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::Value;

use super::details;
use super::index::{folder_of, index_key, load_index, loaders_for, remove_project_files, safe_name, save_index, ContentIndex, IndexEntry};
use crate::core::ctx::http;
use crate::core::events::Task;
use crate::core::fsutil::safe_join;
use crate::core::instances;
use crate::core::net::{download_file, hash_file, DownloadItem, Hash, HashAlgo, HttpError};
use crate::core::types::{
    ContentItem, ContentKind, ContentSource, Instance, LoaderType, ProjectDetails, ProjectHit, ProjectLink, ProjectVersion, SearchQuery, SearchResult, UpdateRef,
    VersionInfo,
};
use crate::{bail_tr, err_tr, tr};

const API: &str = "https://api.github.com";
pub const PREFIX: &str = "gh:";
const KEEP: Duration = Duration::from_secs(600);

/// Cheat clients and their add-ons ("utility mods") have no place in a mod search. Matched by whole topic words,
/// so "hacktoberfest" doesn't count.
fn cheat_topic(topic: &str) -> bool {
    let words: Vec<&str> = topic.split('-').collect();
    words.iter().any(|w| matches!(*w, "hack" | "hacks" | "hacked" | "cheat" | "cheats" | "anarchy" | "killaura" | "bleachhack"))
        || topic.contains("utility-mod")
        || topic.contains("ghost-client")
        || topic.starts_with("meteor-client")
}

#[derive(Deserialize, Clone)]
struct Owner {
    login: String,
    #[serde(default)]
    avatar_url: Option<String>,
}

#[derive(Deserialize, Clone)]
pub struct Repo {
    pub full_name: String,
    pub name: String,
    #[serde(default)]
    description: Option<String>,
    owner: Owner,
    #[serde(default)]
    pub stargazers_count: u64,
    pub html_url: String,
    #[serde(default)]
    topics: Vec<String>,
    #[serde(default)]
    pushed_at: Option<String>,
    #[serde(default)]
    homepage: Option<String>,
    #[serde(default)]
    license: Option<License>,
    #[serde(default)]
    fork: bool,
    #[serde(default)]
    archived: bool,
}

#[derive(Deserialize, Clone)]
struct License {
    #[serde(default)]
    spdx_id: Option<String>,
}

impl Repo {
    pub fn id(&self) -> String {
        format!("{PREFIX}{}", self.full_name)
    }
    pub fn description(&self) -> String {
        self.description.clone().unwrap_or_default()
    }
    pub fn owner(&self) -> String {
        self.owner.login.clone()
    }
    pub fn avatar(&self) -> Option<String> {
        self.owner.avatar_url.clone()
    }
    /// One of ResinCore's own mods: a repository of ours about Minecraft that isn't the launcher, a fork or archived.
    fn own_mod(&self) -> bool {
        let about = self.description().to_lowercase();
        !self.fork
            && !self.archived
            && about.contains("minecraft")
            && !self.name.to_lowercase().contains("launcher")
            && !self.topics.iter().any(|t| t.contains("launcher"))
    }

    fn wanted(&self) -> bool {
        let about = self.description().to_lowercase();
        !self.topics.iter().any(|t| cheat_topic(t)) && !about.contains("hacked client") && !about.contains("utility mod")
    }
}

#[derive(Deserialize, Clone)]
pub struct Asset {
    pub name: String,
    #[serde(rename = "browser_download_url")]
    pub url: String,
    #[serde(default)]
    pub size: u64,
    #[serde(default)]
    pub download_count: u64,
    /// "sha256:<hex>" on assets uploaded since mid-2025.
    #[serde(default)]
    digest: Option<String>,
    /// A Dev mod's jar on the relay (downloaded with the relay session).
    #[serde(skip)]
    dev: bool,
}

impl Asset {
    pub fn sha256(&self) -> Option<String> {
        self.digest.as_deref().and_then(|d| d.strip_prefix("sha256:")).map(str::to_string)
    }
}

#[derive(Deserialize, Clone)]
pub struct Release {
    pub tag_name: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    pub published_at: Option<String>,
    #[serde(default)]
    pub prerelease: bool,
    #[serde(default)]
    draft: bool,
    pub html_url: String,
    #[serde(default)]
    pub assets: Vec<Asset>,
    /// Release notes (Markdown).
    #[serde(default)]
    body: Option<String>,
}

impl Release {
    pub fn title(&self) -> String {
        self.name.clone().filter(|n| !n.trim().is_empty()).unwrap_or_else(|| self.tag_name.clone())
    }
    pub fn downloads(&self) -> u64 {
        self.assets.iter().map(|a| a.download_count).sum()
    }
    /// The .jar files that are the mod or plugin itself (not sources, docs or API jars).
    /// The Minecraft versions and loaders its jars' names mention.
    fn targets(&self) -> (Vec<String>, Vec<String>) {
        let mut mc: Vec<String> = Vec::new();
        let mut loaders: Vec<String> = Vec::new();
        for p in self.jars().iter().flat_map(|a| parts(&a.name)) {
            if let Some(v) = mc_part(&p).map(str::to_string).filter(|v| !mc.contains(v)) {
                mc.push(v);
            } else if ["fabric", "quilt", "forge", "neoforge"].contains(&p.as_str()) && !loaders.contains(&p) {
                loaders.push(p);
            }
        }
        (mc, loaders)
    }
    pub fn jars(&self) -> Vec<&Asset> {
        self.assets
            .iter()
            .filter(|a| {
                let n = a.name.to_lowercase();
                // A Dev mod's jars are all the mod itself (its version may say "-dev").
                n.ends_with(".jar") && (a.dev || !["-sources", "-javadoc", "-api", "-dev", "-plain", "-slim"].iter().any(|x| n.contains(x)))
            })
            .collect()
    }
}

static CACHE: Mutex<Option<HashMap<String, (Instant, Value)>>> = Mutex::new(None);

/// GETs a GitHub API path, from the cache when it's fresh.
async fn get<T: DeserializeOwned>(path: &str) -> Result<T> {
    let url = format!("{API}{path}");
    let cached = CACHE.lock().unwrap().as_ref().and_then(|c| c.get(&url).filter(|(at, _)| at.elapsed() < KEEP).map(|(_, v)| v.clone()));
    let value = match cached {
        Some(v) => v,
        None => {
            let v: Value = super::relaycache::json(&url, fetch(&url)).await?;
            CACHE.lock().unwrap().get_or_insert_with(HashMap::new).insert(url, (Instant::now(), v.clone()));
            v
        }
    };
    Ok(serde_json::from_value(value)?)
}

/// One GitHub API answer from GitHub itself.
async fn fetch(url: &str) -> Result<Value> {
    let res = http().get(url).header("Accept", "application/vnd.github+json").header("X-GitHub-Api-Version", "2022-11-28").send().await?;
    let status = res.status().as_u16();
    let out_of_requests = res.headers().get("x-ratelimit-remaining").and_then(|v| v.to_str().ok()) == Some("0");
    if (status == 403 || status == 429) && out_of_requests {
        bail!("GitHub's limit for use without an account was reached. Try again in a few minutes.");
    }
    if !(200..300).contains(&status) {
        let body = res.text().await.unwrap_or_default();
        return Err(HttpError { status, url: url.to_string(), body }.into());
    }
    Ok(res.json().await?)
}

fn enc(s: &str) -> String {
    urlencoding::encode(s).into_owned()
}

/// `owner/repo` from a "gh:owner/repo" id (or a bare `owner/repo`), checked for shape.
pub fn repo_of(id: &str) -> Result<&str> {
    let full = id.strip_prefix(PREFIX).unwrap_or(id);
    let ok = full.split('/').count() == 2
        && full.split('/').all(|p| !p.is_empty() && p != "." && p != ".." && p.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)));
    if ok {
        Ok(full)
    } else {
        Err(anyhow!("Unknown GitHub project"))
    }
}

/// Repositories with `topic` matching `query` (the most starred first when there's no query). `offset` should
/// be a multiple of `limit`. Returns the page and the total GitHub reports (searches stop at 1000).
pub async fn search(query: &str, topic: &str, offset: usize, limit: usize) -> Result<(Vec<Repo>, u64)> {
    #[derive(Deserialize)]
    struct Found {
        total_count: u64,
        items: Vec<Repo>,
    }
    let found: Found = get(&search_path(query, topic, offset, limit)).await?;
    Ok((found.items.into_iter().filter(Repo::wanted).collect(), found.total_count.min(1000)))
}

/// The search's path. The relay loads Discover's first page of mods ahead by this very address (its discover.rs).
fn search_path(query: &str, topic: &str, offset: usize, limit: usize) -> String {
    let q = format!("{} topic:{topic} archived:false", query.trim());
    let page = offset / limit.max(1) + 1;
    format!("/search/repositories?q={}&sort=stars&order=desc&per_page={limit}&page={page}", enc(q.trim()))
}

pub async fn repo(id: &str) -> Result<Repo> {
    get(&format!("/repos/{}", repo_of(id)?)).await
}

/// Published releases that have a .jar to download, newest first.
pub async fn releases(id: &str) -> Result<Vec<Release>> {
    let list: Vec<Release> = get(&format!("/repos/{}/releases?per_page=30", repo_of(id)?)).await?;
    Ok(list.into_iter().filter(|r| !r.draft && !r.jars().is_empty()).collect())
}

/// The tag of a Dev mod's stand-in release.
const DEV_TAG: &str = "dev-";

/// A Dev mod as a pre-release of `full` ("ResinCoreAI/ResinHUD").
fn dev_release(full: &str, m: &super::devmods::DevMod) -> Release {
    Release {
        tag_name: format!("{DEV_TAG}{}", m.version),
        name: Some(format!("{} (Dev)", m.version)),
        published_at: chrono::DateTime::from_timestamp(m.uploaded_at as i64, 0).map(|d| d.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)),
        prerelease: true,
        draft: false,
        html_url: format!("https://github.com/{full}"),
        assets: m
            .files
            .iter()
            .map(|f| Asset { name: f.name.clone(), url: f.url.clone(), size: f.size, download_count: 0, digest: Some(format!("sha256:{}", f.sha256)).filter(|_| !f.sha256.is_empty()), dev: true })
            .collect(),
        body: Some(m.notes.clone()).filter(|n| !n.trim().is_empty()),
    }
}

/// A stand-in for one of our mods that has a Dev build but no GitHub repository yet.
fn dev_repo(full: &str, m: &super::devmods::DevMod) -> Repo {
    let name = full.split_once('/').map_or(m.id.as_str(), |(_, n)| n).to_string();
    Repo {
        full_name: format!("{OWN}/{name}"),
        name,
        description: Some(m.notes.lines().next().unwrap_or_default().to_string()).filter(|d| !d.trim().is_empty()),
        owner: Owner { login: OWN.to_string(), avatar_url: Some(format!("https://avatars.githubusercontent.com/{OWN}")) },
        stargazers_count: 0,
        html_url: format!("https://github.com/{OWN}/{}", m.id),
        topics: Vec::new(),
        pushed_at: chrono::DateTime::from_timestamp(m.uploaded_at as i64, 0).map(|d| d.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)),
        homepage: None,
        license: None,
        fork: false,
        archived: false,
    }
}

/// An instance's view of a project's releases: its Dev build first (for accounts with the Dev build), then GitHub's.
/// A mod with a Dev build and no GitHub releases (or no repository yet) has just the Dev build.
async fn mod_releases(id: &str) -> Result<Vec<Release>> {
    let full = repo_of(id)?;
    let (dev, github) = tokio::join!(super::devmods::find(full), releases(full));
    match (dev, github) {
        (Some(m), Ok(mut list)) => {
            list.insert(0, dev_release(full, &m));
            Ok(list)
        }
        (Some(m), Err(_)) => Ok(vec![dev_release(full, &m)]),
        (None, list) => list,
    }
}

/// The repository, or a stand-in for one of our mods with a Dev build that isn't on GitHub yet.
async fn mod_repo(id: &str) -> Result<Repo> {
    let full = repo_of(id)?;
    match repo(full).await {
        Ok(r) => Ok(r),
        Err(e) => super::devmods::find(full).await.map(|m| dev_repo(full, &m)).ok_or(e),
    }
}

/// A release by its tag, a Dev build's included (`dev-<version>`; whatever version the Dev build is now).
async fn mod_release(id: &str, tag: &str) -> Result<Release> {
    if tag.starts_with(DEV_TAG) {
        let full = repo_of(id)?;
        if let Some(m) = super::devmods::find(full).await {
            return Ok(dev_release(full, &m));
        }
    }
    release(id, tag).await
}

/// The published releases of a repository ("owner/name"), whatever they hold, newest first (server software).
pub async fn all_releases(repo: &str) -> Result<Vec<Release>> {
    let list: Vec<Release> = get(&format!("/repos/{repo}/releases?per_page=100")).await?;
    Ok(list.into_iter().filter(|r| !r.draft).collect())
}

/// A repository's ("owner/name") release by its tag.
pub async fn release_of(repo: &str, tag: &str) -> Result<Release> {
    get(&format!("/repos/{repo}/releases/tags/{}", enc(tag))).await
}

/// A release by its tag.
pub async fn release(id: &str, tag: &str) -> Result<Release> {
    get(&format!("/repos/{}/releases/tags/{}", repo_of(id)?, enc(tag))).await
}

/// A file name's parts: "sodium-fabric-0.6.0+mc1.21.1.jar" → sodium, fabric, 0.6.0, mc1.21.1.
fn parts(name: &str) -> Vec<String> {
    let n = name.to_lowercase();
    n.trim_end_matches(".jar").split(['-', '_', '+', ' ']).filter(|p| !p.is_empty()).map(str::to_string).collect()
}

/// The Minecraft version a file-name part names: "mc1.21.1", a version from 1.7 up ("1.21", "1.20.4") or a
/// year-based one ("26.3"). Lower "1.x" numbers and longer ones ("1.4.147") are usually the mod's own version.
fn mc_part(p: &str) -> Option<&str> {
    let v = p.strip_prefix("mc").unwrap_or(p);
    // Snapshots: "25w45a".
    let b = v.as_bytes();
    if b.len() == 6 && b[..2].iter().all(u8::is_ascii_digit) && b[2] == b'w' && b[3..5].iter().all(u8::is_ascii_digit) && b[5].is_ascii_lowercase() {
        return Some(v);
    }
    let nums: Vec<&str> = v.split('.').collect();
    if !(2..=3).contains(&nums.len()) || !nums.iter().all(|n| !n.is_empty() && n.len() <= 2 && n.chars().all(|c| c.is_ascii_digit())) {
        return None;
    }
    let (major, minor): (u32, u32) = (nums[0].parse().ok()?, nums[1].parse().ok()?);
    (p.starts_with("mc") || (major == 1 && (7..=29).contains(&minor)) || (26..=99).contains(&major)).then_some(v)
}

/// Whether a file name fits a Minecraft version and loaders. Names that don't say count as fitting: plenty of
/// plugins are called just "Name-1.2.jar".
pub fn fits(name: &str, mc: &str, loaders: &[&str]) -> bool {
    let parts = parts(name);
    let known = ["fabric", "quilt", "neoforge", "forge", "paper", "spigot", "bukkit", "folia", "velocity"];
    let named: Vec<&str> = known.iter().copied().filter(|l| parts.iter().any(|p| p == l)).collect();
    let loader_ok = named.is_empty() || named.iter().any(|l| loaders.contains(l));
    let versions: Vec<&str> = parts.iter().filter_map(|p| mc_part(p)).collect();
    // One version alone ("mod-1.21.jar") covers its whole line (1.21.x); a list ("mod-1.21-1.21.1.jar") names exactly
    // the versions the file runs on, so 1.21.6 doesn't get the 1.21.1 build.
    let line = versions.len() == 1;
    let mc_ok = versions.is_empty() || versions.iter().any(|v| *v == mc || (line && mc.starts_with(&format!("{v}."))));
    loader_ok && mc_ok
}

/// The jar of a release to install: one that fits (see `fits`), preferring names that say the loader or the
/// Minecraft version, then the shortest (the main file of releases that ship several modules).
pub fn pick<'a>(release: &'a Release, mc: &str, loaders: &[&str]) -> Option<&'a Asset> {
    release.jars().into_iter().filter(|a| fits(&a.name, mc, loaders)).min_by_key(|a| {
        let p = parts(&a.name);
        let says_loader = p.iter().any(|x| loaders.contains(&x.as_str()));
        let says_mc = p.iter().any(|x| x.trim_start_matches("mc") == mc);
        (!says_loader, !says_mc, a.name.len())
    })
}

// ---------- Instances (mods) ----------

/// Discover's GitHub results: mods only (the other kinds have no common topic there).
pub async fn search_hits(q: &SearchQuery) -> Result<SearchResult> {
    let offset = q.offset.unwrap_or(0) as usize;
    if q.kind != ContentKind::Mod {
        return Ok(SearchResult { hits: Vec::new(), total: 0, offset: offset as u64 });
    }
    let limit = q.limit.unwrap_or(20).clamp(1, 50) as usize;
    let (repos, total) = search(&q.query, "minecraft-mod", offset, limit).await?;
    Ok(SearchResult {
        hits: repos.into_iter().map(to_hit).collect(),
        total,
        offset: offset as u64,
    })
}

/// The GitHub account ResinCore's own mods live under (Resin VR, Resin Controller, Resin HUD...).
pub const OWN: &str = "ResinCoreAI";

/// The words a jar's name uses for a loader ("ResinHUD-0.1.0-legacyfabric-1.8.9.jar").
fn file_loaders(l: LoaderType) -> Vec<&'static str> {
    match l {
        LoaderType::Quilt => vec!["quilt", "fabric"],
        LoaderType::Legacyfabric => vec!["legacyfabric"],
        LoaderType::Ornithe => vec!["ornithe"],
        LoaderType::Fabric => vec!["fabric"],
        LoaderType::Forge => vec!["forge"],
        LoaderType::Neoforge => vec!["neoforge"],
        _ => Vec::new(),
    }
}

/// Whether one of a project's releases has a jar for the version and loader Discover is filtered to.
fn has_file_for(releases: &[Release], mc: Option<&str>, loader: Option<LoaderType>) -> bool {
    const ANY: [&str; 6] = ["fabric", "quilt", "forge", "neoforge", "legacyfabric", "ornithe"];
    let wanted = loader.filter(|l| *l != LoaderType::Vanilla).map(file_loaders).unwrap_or_default();
    let loaders: &[&str] = if wanted.is_empty() { &ANY } else { &wanted };
    releases.iter().flat_map(Release::jars).any(|a| match mc {
        Some(mc) => fits(&a.name, mc, loaders),
        None => wanted.is_empty() || parts(&a.name).iter().any(|p| loaders.contains(&p.as_str())),
    })
}

/// ResinCore's own mods that have released a jar, for Discover's ResinCraft tab: matching the search words and,
/// when Discover is filtered, with a file for that version and loader. Newest-pushed first.
pub async fn own_mods(q: &SearchQuery) -> Result<Vec<ProjectHit>> {
    let repos: Vec<Repo> = get(&format!("/users/{OWN}/repos?type=owner&sort=pushed&per_page=100")).await?;
    let words = q.query.trim().to_lowercase();
    let mc = q.game_version.as_deref().filter(|v| !v.is_empty());
    let said = |r: &Repo| words.is_empty() || format!("{} {}", r.name, r.description()).to_lowercase().contains(&words);
    // Dev players: our mods with a Dev build that aren't on GitHub yet too.
    let dev = super::devmods::list().await;
    let extra: Vec<Repo> = dev
        .iter()
        .filter(|m| !repos.iter().any(|r| r.name.eq_ignore_ascii_case(&m.id)))
        .map(|m| dev_repo(&format!("{OWN}/{}", m.id), m))
        .collect();
    let picked: Vec<Repo> = repos.into_iter().filter(|r| r.own_mod()).chain(extra).filter(|r| said(r)).collect();
    let found = futures::future::join_all(picked.iter().map(|r| mod_releases(&r.full_name))).await;
    Ok(picked
        .into_iter()
        .zip(found)
        .filter_map(|(r, rel)| {
            let rel = rel.ok().filter(|rel| !rel.is_empty())?;
            has_file_for(&rel, mc, q.loader).then(|| {
                let mut hit = to_hit(r);
                hit.downloads = rel.iter().map(Release::downloads).sum();
                hit
            })
        })
        .collect())
}

fn to_hit(r: Repo) -> ProjectHit {
    ProjectHit {
        id: r.id(),
        slug: r.name.clone(),
        description: r.description(),
        icon_url: r.avatar(),
        author: r.owner(),
        downloads: 0,
        follows: r.stargazers_count,
        categories: Vec::new(),
        kind: ContentKind::Mod,
        updated: r.pushed_at.clone().unwrap_or_default(),
        source: ContentSource::Github,
        url: r.html_url.clone(),
        title: r.name,
        horizon: None,
    }
}

/// The repository's README as the description; its releases' notes are the changelogs.
pub async fn details(project_id: &str) -> Result<ProjectDetails> {
    #[derive(Deserialize)]
    struct Readme {
        content: String,
        #[serde(default)]
        html_url: Option<String>,
        #[serde(default)]
        download_url: Option<String>,
    }
    let full = repo_of(project_id)?;
    let r = mod_repo(project_id).await?;
    // Not every repository has a README.
    let readme: Option<Readme> = get(&format!("/repos/{full}/readme")).await.ok();
    let dir = |u: String| u.rfind('/').map(|i| u[..=i].to_string());
    let body = readme
        .and_then(|rd| {
            let text: String = rd.content.split_whitespace().collect();
            let text = String::from_utf8(base64::engine::general_purpose::STANDARD.decode(text).ok()?).ok()?;
            let page = rd.html_url.and_then(dir).unwrap_or_else(|| format!("{}/blob/HEAD/", r.html_url));
            let raw = rd.download_url.and_then(dir).unwrap_or_else(|| format!("https://raw.githubusercontent.com/{full}/HEAD/"));
            Some(details::absolutize(&details::markdown(&text, false), &page, &raw))
        })
        .unwrap_or_default();
    // A Dev mod that isn't on GitHub yet: its notes.
    let body = if body.is_empty() { super::devmods::find(full).await.map(|m| details::markdown(&m.notes, false)).unwrap_or_default() } else { body };
    // GitHub calls licenses it doesn't recognise "Other" (NOASSERTION), which tells nothing.
    let license = r.license.as_ref().and_then(|l| l.spdx_id.clone().filter(|id| id != "NOASSERTION")).filter(|l| !l.is_empty());
    Ok(ProjectDetails {
        body,
        gallery: Vec::new(),
        links: ProjectLink::list([("website", r.homepage.clone()), ("issues", Some(format!("{}/issues", r.html_url)))]),
        license,
        changelogs: true,
        dependencies: false,
        hit: to_hit(r),
    })
}

pub async fn version_info(project_id: &str, tag: &str) -> Result<VersionInfo> {
    let full = repo_of(project_id)?;
    let r = mod_release(project_id, tag).await?;
    let notes = r.body.filter(|b| !b.trim().is_empty()).map(|b| {
        details::absolutize(&details::markdown(&b, false), &format!("https://github.com/{full}/blob/HEAD/"), &format!("https://raw.githubusercontent.com/{full}/HEAD/"))
    });
    Ok(VersionInfo { changelog: notes, dependencies: Vec::new() })
}

fn loader_names(inst: &Instance) -> Vec<String> {
    let mut names = loaders_for(inst);
    // File names split on '-', so Legacy Fabric builds are named "legacyfabric" (ResinHUD-0.1.0-legacyfabric-1.8.9.jar).
    if inst.loader == LoaderType::Legacyfabric {
        names.insert(0, "legacyfabric".into());
    }
    names
}

/// A project's releases as versions. With an instance, the ones with a file that fits it say so (the version
/// picker marks the others).
pub async fn versions_for(project_id: &str, instance_id: Option<&str>) -> Result<Vec<ProjectVersion>> {
    let inst = match instance_id {
        Some(id) => Some(instances::get(id).await?),
        None => None,
    };
    let loaders = inst.as_ref().map(loader_names).unwrap_or_default();
    let loaders: Vec<&str> = loaders.iter().map(String::as_str).collect();
    Ok(mod_releases(project_id)
        .await?
        .into_iter()
        .map(|r| {
            let fit = inst.as_ref().and_then(|i| pick(&r, &i.mc_version, &loaders).map(|a| (i, a.name.clone())));
            // Without an instance, say what the files' names say.
            let (mc, named) = if inst.is_none() { r.targets() } else { Default::default() };
            ProjectVersion {
                id: r.tag_name.clone(),
                name: fit.as_ref().map(|(_, n)| n.clone()).unwrap_or_else(|| r.title()),
                version_number: r.title(),
                game_versions: fit.as_ref().map(|(i, _)| vec![i.mc_version.clone()]).unwrap_or(mc),
                loaders: fit.as_ref().map(|(i, _)| vec![i.loader.as_str().to_string()]).unwrap_or(named),
                kind: if r.tag_name.starts_with(DEV_TAG) {
                    "alpha".into()
                } else if r.prerelease {
                    "beta".into()
                } else {
                    "release".into()
                },
                published: r.published_at.clone().unwrap_or_default(),
                downloads: r.downloads(),
            }
        })
        .collect())
}

/// The release and file to install into an instance: `tag`, else the Dev build when the account has one with a file
/// that fits, else the newest full release with a file that fits (else the newest pre-release that has one).
async fn choose(inst: &Instance, project_id: &str, tag: Option<&str>) -> Result<(Repo, Release, Asset)> {
    let repo = mod_repo(project_id).await?;
    let loaders = loader_names(inst);
    let loaders: Vec<&str> = loaders.iter().map(String::as_str).collect();
    let target = format!("{} {}", inst.loader.label(), inst.mc_version);
    let found = match tag {
        Some(tag) => {
            let r = mod_release(project_id, tag).await?;
            let a = pick(&r, &inst.mc_version, &loaders).or_else(|| r.jars().into_iter().min_by_key(|a| a.name.len())).cloned();
            a.map(|a| (r, a))
        }
        None => {
            let list = mod_releases(project_id).await?;
            if list.is_empty() {
                bail_tr!("hostAddon.noReleases", "{name} doesn't publish its files as GitHub releases. Get it from its page: {link}", name = repo.name, link = repo.html_url);
            }
            let fits = |r: &Release| pick(r, &inst.mc_version, &loaders).map(|a| (r.clone(), a.clone()));
            let dev = list.iter().filter(|r| r.tag_name.starts_with(DEV_TAG)).find_map(fits);
            let fit = |pre: bool| list.iter().filter(|r| r.prerelease == pre && !r.tag_name.starts_with(DEV_TAG)).find_map(fits);
            dev.or_else(|| fit(false)).or_else(|| fit(true))
        }
    };
    let (release, asset) = found.ok_or_else(|| err_tr!("hostAddon.noVersion", "{name} has no version for {target}", name = repo.name, target = target))?;
    Ok((repo, release, asset))
}

/// Whether a GitHub mod has a file for this instance (a release, or the account's Dev build), asked without a task
/// in the dock: for mods the launcher adds by itself, which skip quietly when there's none (content/cosmetics.rs).
pub(crate) async fn has_mod_file(inst: &Instance, project_id: &str) -> bool {
    choose(inst, project_id, None).await.is_ok()
}

/// Installs a GitHub mod into an instance, recording it in `idx` (an older copy of it is replaced).
pub(crate) async fn install_into(inst: &Instance, task: &Task, idx: &mut ContentIndex, project_id: &str, kind: ContentKind, tag: Option<String>) -> Result<()> {
    if kind != ContentKind::Mod {
        bail_tr!("github.modsOnly", "GitHub only offers mods here");
    }
    let (repo, release, asset) = choose(inst, project_id, tag.as_deref()).await?;
    task.update(tr!("content.installingItem", "Installing {name}…", name = repo.name), None);
    let folder = folder_of(inst, kind);
    tokio::fs::create_dir_all(&folder).await?;
    remove_project_files(inst, kind, &repo.id(), idx).await?;
    let dest = safe_join(&folder, safe_name(&asset.name)?)?;
    let item = DownloadItem::new(&asset.url, &dest).hash(asset.sha256().map(Hash::sha256)).size(Some(asset.size).filter(|s| *s > 0));
    if asset.dev {
        // A Dev mod's jar comes with the relay session; when that ran out (401), it signs in again, once.
        let first = download_file(&item.clone().bearer(super::devmods::session().await)).await;
        if first.as_ref().is_err_and(|e| crate::core::net::status_of(e) == Some(401)) {
            super::devmods::forget().await;
            download_file(&item.bearer(super::devmods::session().await)).await?;
        } else {
            first?;
        }
    } else {
        download_file(&item).await?;
    }
    idx.insert(
        index_key(kind, &asset.name),
        IndexEntry {
            project_id: repo.id(),
            version_id: release.tag_name.clone(),
            version_number: release.title(),
            title: repo.name.clone(),
            icon_url: repo.avatar(),
            sha1: hash_file(&dest, HashAlgo::Sha1).await.unwrap_or_default(),
        },
    );
    Ok(())
}

pub async fn install(instance_id: &str, project_id: &str, kind: ContentKind, tag: Option<String>) -> Result<()> {
    let inst = instances::get(instance_id).await?;
    if kind == ContentKind::Mod && matches!(inst.loader, LoaderType::Vanilla | LoaderType::Horizon) {
        bail_tr!(
            "modrinth.vanillaInstance",
            "{name} is a vanilla instance. Mods need a mod loader such as Fabric or NeoForge; create a modded instance first.",
            name = inst.name
        );
    }
    let project_id = project_id.to_string();
    Task::run(tr!("github.installing", "Installing from GitHub"), Some(inst.id.clone()), move |task| async move {
        let mut idx = load_index(&inst.id).await;
        install_into(&inst, &task, &mut idx, &project_id, kind, tag).await?;
        save_index(&inst.id, &idx).await
    })
    .await
}

/// Marks GitHub mods that have a newer release with a file that fits the instance.
pub async fn check_updates(inst: &Instance, mods: &mut [ContentItem]) -> Result<()> {
    let tracked: Vec<usize> = (0..mods.len()).filter(|&i| mods[i].project_id.as_deref().is_some_and(|p| p.starts_with(PREFIX))).collect();
    for i in tracked {
        let pid = mods[i].project_id.clone().unwrap_or_default();
        match choose(inst, &pid, None).await {
            Ok((_, release, _)) if mods[i].version_id.as_deref() != Some(release.tag_name.as_str()) => {
                mods[i].update = Some(UpdateRef { version_id: release.tag_name.clone(), version_number: release.title() });
            }
            Ok(_) => {}
            Err(e) => eprintln!("[content] update check for {} failed: {e:#}", mods[i].filename),
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rel(names: &[&str]) -> Release {
        serde_json::from_value(serde_json::json!({
            "tag_name": "v1", "html_url": "",
            "assets": names.iter().map(|n| serde_json::json!({"name": n, "browser_download_url": ""})).collect::<Vec<_>>()
        }))
        .unwrap()
    }

    #[test]
    fn own_mods_show_only_with_a_file_for_the_filter() {
        let hud = [rel(&["ResinHUD-0.1.0-fabric-1.21-1.21.1.jar", "ResinHUD-0.1.0-legacyfabric-1.8.9.jar", "ResinHUD-0.1.0-ornithe-1.8.9.jar"])];
        assert!(has_file_for(&hud, None, None));
        assert!(has_file_for(&hud, Some("1.8.9"), Some(LoaderType::Legacyfabric)));
        assert!(has_file_for(&hud, Some("1.8.9"), Some(LoaderType::Ornithe)));
        assert!(has_file_for(&hud, Some("1.21.1"), Some(LoaderType::Fabric)));
        assert!(has_file_for(&hud, Some("1.21.1"), None));
        assert!(!has_file_for(&hud, Some("1.21.1"), Some(LoaderType::Neoforge)));
        assert!(!has_file_for(&hud, None, Some(LoaderType::Forge)));
        assert!(!has_file_for(&hud, Some("1.20.1"), None));
        assert!(!has_file_for(&[rel(&["notes.txt"])], None, None), "no jar, nothing to install");
    }

    #[test]
    fn own_mods_leave_out_the_launcher_and_forks() {
        let repo = |name: &str, about: &str, fork: bool| -> Repo {
            serde_json::from_value(serde_json::json!({
                "full_name": format!("ResinCoreAI/{name}"), "name": name, "description": about, "fork": fork,
                "owner": {"login": "ResinCoreAI"}, "html_url": ""
            }))
            .unwrap()
        };
        assert!(repo("ResinVR", "Play Minecraft Java Edition in VR", false).own_mod());
        assert!(!repo("ResinCraft-Launcher", "A modern, friendly Minecraft launcher", false).own_mod());
        assert!(!repo("ChatDock", "Windows app for chatting", false).own_mod());
        assert!(!repo("SomeMod", "A Minecraft mod", true).own_mod());
    }

    #[test]
    fn discover_opens_with_what_the_relay_preloads() {
        assert_eq!(
            format!("{API}{}", search_path("", "minecraft-mod", 0, 20)),
            "https://api.github.com/search/repositories?q=topic%3Aminecraft-mod%20archived%3Afalse&sort=stars&order=desc&per_page=20&page=1"
        );
    }

    #[test]
    fn file_names_fit_their_target() {
        assert!(fits("EssentialsX-2.22.0.jar", "1.21.1", &["paper", "spigot"]));
        assert!(fits("sodium-fabric-0.6.0+mc1.21.1.jar", "1.21.1", &["fabric"]));
        assert!(!fits("sodium-fabric-0.6.0+mc1.20.4.jar", "1.21.1", &["fabric"]));
        assert!(!fits("mod-neoforge-1.0.jar", "1.21.1", &["fabric"]));
        assert!(fits("mod-1.0.jar", "1.21.1", &["fabric"]));
        // Minecraft versions without "mc": 1.7 and up, and the year-based ones.
        assert!(!fits("fabric-carpet-26.3+v260915.jar", "1.21.1", &["fabric"]));
        assert!(fits("fabric-carpet-26.3+v260915.jar", "26.3", &["fabric"]));
        assert!(fits("fabric-carpet-1.21-1.4.147+v240613.jar", "1.21.1", &["fabric"]));
        assert!(!fits("fabric-carpet-1.21.2-pre3-1.4.157+v241014.jar", "1.21.1", &["fabric"]));
        assert!(fits("MyMod-1.2.0.jar", "1.21.1", &["fabric"]));
        assert!(fits("LuckPerms-Bukkit-5.5.71.jar", "1.21.8", &["paper", "spigot", "bukkit"]));
        assert!(!fits("fabric-carpet-25w45a-1.4.191+v251104.jar", "1.21.1", &["fabric"]));
    }

    /// Resin Controller's release (the controller switch installs it): each file names every version it runs on.
    #[test]
    fn resin_controller_files_are_picked_by_version() {
        let names = [
            "ResinController-1.0.0-fabric-1.20.1.jar",
            "ResinController-1.0.0-forge-1.20.1.jar",
            "ResinController-1.0.0-fabric-1.21-1.21.1.jar",
            "ResinController-1.0.0-neoforge-1.21-1.21.1.jar",
            "ResinController-1.0.0-fabric-1.21.2-1.21.3.jar",
            "ResinController-1.0.0-fabric-1.21.5.jar",
            "ResinController-1.0.0-fabric-1.21.6-1.21.7-1.21.8.jar",
            "ResinController-1.0.0-beta.1-fabric-26.1.jar",
            "ResinController-1.0.0-forge-1.12.2.jar",
            "ResinController-1.0.0-fabric-1.17-1.17.1.jar",
            "ResinController-1.0.0-fabric-1.19-1.19.1-1.19.2.jar",
            "ResinController-1.0.0-fabric-1.19.3.jar",
            "ResinController-1.0.0-fabric-1.19.4.jar",
            "ResinController-1.0.0-forge-1.19.4.jar",
            "ResinController-1.0.0-beta.1-neoforge-1.20.5-1.20.6.jar",
        ];
        let assets: Vec<Value> = names.iter().map(|n| serde_json::json!({ "name": n, "browser_download_url": format!("https://example.invalid/{n}") })).collect();
        let release: Release = serde_json::from_value(serde_json::json!({ "tag_name": "v1.0.0", "html_url": "https://example.invalid", "assets": assets })).unwrap();
        let picked = |mc: &str, loader: &str| pick(&release, mc, &[loader]).map(|a| a.name.as_str());
        assert_eq!(picked("1.21", "fabric"), Some("ResinController-1.0.0-fabric-1.21-1.21.1.jar"));
        assert_eq!(picked("1.21.1", "neoforge"), Some("ResinController-1.0.0-neoforge-1.21-1.21.1.jar"));
        assert_eq!(picked("1.21.7", "fabric"), Some("ResinController-1.0.0-fabric-1.21.6-1.21.7-1.21.8.jar"));
        // "1.21" in the 1.21.1 file's name also fits 1.21.5 by prefix; the file naming 1.21.5 exactly wins.
        assert_eq!(picked("1.21.5", "fabric"), Some("ResinController-1.0.0-fabric-1.21.5.jar"));
        assert_eq!(picked("26.1.2", "fabric"), Some("ResinController-1.0.0-beta.1-fabric-26.1.jar"));
        assert_eq!(picked("1.20.1", "forge"), Some("ResinController-1.0.0-forge-1.20.1.jar"));
        assert_eq!(picked("1.20.1", "neoforge"), None);
        assert_eq!(picked("1.18.2", "fabric"), None);
        assert_eq!(picked("1.12.2", "forge"), Some("ResinController-1.0.0-forge-1.12.2.jar"));
        assert_eq!(picked("1.17.1", "fabric"), Some("ResinController-1.0.0-fabric-1.17-1.17.1.jar"));
        // "1.19" in the 1.19.2 file's name fits 1.19.3 and 1.19.4 by prefix; their own files win.
        assert_eq!(picked("1.19.3", "fabric"), Some("ResinController-1.0.0-fabric-1.19.3.jar"));
        assert_eq!(picked("1.19.4", "fabric"), Some("ResinController-1.0.0-fabric-1.19.4.jar"));
        assert_eq!(picked("1.19.4", "forge"), Some("ResinController-1.0.0-forge-1.19.4.jar"));
        assert_eq!(picked("1.19.2", "forge"), None);
        assert_eq!(picked("1.20.5", "neoforge"), Some("ResinController-1.0.0-beta.1-neoforge-1.20.5-1.20.6.jar"));
        // Quilt instances take Fabric files.
        assert_eq!(pick(&release, "1.19.3", &["quilt", "fabric"]).map(|a| a.name.as_str()), Some("ResinController-1.0.0-fabric-1.19.3.jar"));
    }

    #[test]
    fn resin_vr_files_are_picked_by_version() {
        let names = [
            "ResinVR-1.0.0-fabric-1.18.2.jar",
            "ResinVR-1.0.0-forge-1.20-1.20.1.jar",
            "ResinVR-1.0.0-forge-1.20.6.jar",
            "ResinVR-1.0.0-neoforge-1.20.4.jar",
            "ResinVR-1.0.0-neoforge-1.21-1.21.1.jar",
            "ResinVR-1.0.0-neoforge-1.21.7-1.21.8.jar",
            "ResinVR-1.0.0-neoforge-1.21.10.jar",
            "ResinVR-1.0.0-fabric-1.21.6-1.21.7-1.21.8.jar",
            "ResinVR-1.0.0-fabric-26.1.jar",
            "ResinVR-1.0.0-neoforge-26.3.jar",
        ];
        let assets: Vec<Value> = names.iter().map(|n| serde_json::json!({ "name": n, "browser_download_url": format!("https://example.invalid/{n}") })).collect();
        let release: Release = serde_json::from_value(serde_json::json!({ "tag_name": "v1.0.0", "html_url": "https://example.invalid", "assets": assets })).unwrap();
        let picked = |mc: &str, loaders: &[&str]| pick(&release, mc, loaders).map(|a| a.name.as_str());
        assert_eq!(picked("1.18.2", &["quilt", "fabric"]), Some("ResinVR-1.0.0-fabric-1.18.2.jar"));
        assert_eq!(picked("1.20", &["forge"]), Some("ResinVR-1.0.0-forge-1.20-1.20.1.jar"));
        assert_eq!(picked("1.21.7", &["fabric"]), Some("ResinVR-1.0.0-fabric-1.21.6-1.21.7-1.21.8.jar"));
        assert_eq!(picked("26.1.2", &["fabric"]), Some("ResinVR-1.0.0-fabric-26.1.jar"));
        assert_eq!(picked("26.3", &["neoforge"]), Some("ResinVR-1.0.0-neoforge-26.3.jar"));
    }

    #[test]
    fn resin_vr_2_files_are_picked_by_version() {
        let names = [
            "ResinVR-2.0.0-fabric-1.21.1.jar",
            "ResinVR-2.0.0-fabric-1.21.6-1.21.7-1.21.8.jar",
            "ResinVR-2.0.0-fabric-26.1.jar",
            "ResinVR-2.0.0-neoforge-1.21.1.jar",
            "ResinVR-2.0.0-neoforge-1.21.11.jar",
        ];
        let assets: Vec<Value> = names.iter().map(|n| serde_json::json!({ "name": n, "browser_download_url": format!("https://example.invalid/{n}") })).collect();
        let release: Release = serde_json::from_value(serde_json::json!({ "tag_name": "v2.0.0", "html_url": "https://example.invalid", "assets": assets })).unwrap();
        let picked = |mc: &str, loaders: &[&str]| pick(&release, mc, loaders).map(|a| a.name.as_str());
        assert_eq!(picked("1.21.1", &["fabric"]), Some("ResinVR-2.0.0-fabric-1.21.1.jar"));
        assert_eq!(picked("1.21.7", &["quilt", "fabric"]), Some("ResinVR-2.0.0-fabric-1.21.6-1.21.7-1.21.8.jar"));
        assert_eq!(picked("26.1.2", &["fabric"]), Some("ResinVR-2.0.0-fabric-26.1.jar"));
        assert_eq!(picked("1.21.11", &["neoforge"]), Some("ResinVR-2.0.0-neoforge-1.21.11.jar"));
        // No build: the launcher falls back to Resin VR 1 (the Vivecraft fork), then Vivecraft.
        assert_eq!(picked("1.21.2", &["fabric"]), None);
        assert_eq!(picked("1.20.1", &["forge"]), None);
        // Versions a loader's build doesn't run on get nothing, not a neighbour's build listed in a range.
        assert_eq!(picked("1.21.6", &["neoforge"]), None);
        assert_eq!(picked("1.21.9", &["neoforge"]), None);
        assert_eq!(picked("1.20.5", &["forge"]), None);
        assert_eq!(picked("1.20.2", &["neoforge"]), None);
        assert_eq!(picked("1.17.1", &["fabric"]), None);
    }

    /// A Dev mod from the relay: a pre-release of its own, first, its jars all counted (even with "-dev" in the version).
    #[test]
    fn dev_mods_are_a_pre_release_of_their_own() {
        use crate::content::devmods::{DevMod, DevModFile};
        let file = |name: &str| DevModFile { name: name.into(), mc: Vec::new(), loaders: Vec::new(), size: 10, sha256: "ab".repeat(32), url: format!("https://relay.example/dev/mods/ResinHUD/{name}") };
        let m = DevMod {
            id: "ResinHUD".into(),
            version: "0.2.0-dev.3".into(),
            notes: "Armor widget\nMore".into(),
            uploaded_at: 1_795_361_400,
            files: vec![file("ResinHUD-0.2.0-dev.3-fabric-1.21.6-1.21.7-1.21.8.jar"), file("ResinHUD-0.2.0-dev.3-legacyfabric-1.8.9.jar")],
        };
        let r = dev_release("ResinCoreAI/ResinHUD", &m);
        assert_eq!((r.tag_name.as_str(), r.title(), r.prerelease), ("dev-0.2.0-dev.3", "0.2.0-dev.3 (Dev)".to_string(), true));
        assert_eq!(r.published_at.as_deref(), Some("2026-11-22T15:30:00Z"));
        assert_eq!(r.jars().len(), 2);
        let a = pick(&r, "1.21.7", &["fabric"]).unwrap();
        assert_eq!(a.name, "ResinHUD-0.2.0-dev.3-fabric-1.21.6-1.21.7-1.21.8.jar");
        assert!(a.dev);
        assert_eq!(a.sha256(), Some("ab".repeat(32)));
        assert_eq!(pick(&r, "1.8.9", &["legacyfabric", "fabric"]).map(|a| a.name.as_str()), Some("ResinHUD-0.2.0-dev.3-legacyfabric-1.8.9.jar"));
        assert!(pick(&r, "1.21.1", &["fabric"]).is_none());
        // Not on GitHub yet: a stand-in repository with the id Resin Boost uses.
        let repo = dev_repo("ResinCoreAI/ResinHUD", &m);
        assert_eq!((repo.id(), repo.owner(), repo.description()), ("gh:ResinCoreAI/ResinHUD".to_string(), OWN.to_string(), "Armor widget".to_string()));
        // GitHub's own "-dev" jars still aren't the mod.
        assert!(rel(&["Mod-1.0-dev.jar"]).jars().is_empty());
    }

    #[test]
    fn cheat_clients_are_left_out() {
        for t in ["hacked-client", "utility-mod", "meteor-client-addon", "anarchy", "minecraft-hack"] {
            assert!(cheat_topic(t), "{t}");
        }
        for t in ["hacktoberfest", "minecraft-mod", "fabricmc", "minecraft-utilities"] {
            assert!(!cheat_topic(t), "{t}");
        }
    }

    #[test]
    fn ids_are_checked() {
        assert_eq!(repo_of("gh:EssentialsX/Essentials").unwrap(), "EssentialsX/Essentials");
        assert!(repo_of("gh:../x").is_err());
        assert!(repo_of("gh:a/b/c").is_err());
    }
}
