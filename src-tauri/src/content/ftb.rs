//! Feed The Beast's public modpack API (the same one the FTB App uses). FTB only publishes modpacks.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use anyhow::Result;
use futures::stream::{self, StreamExt};
use serde::Deserialize;
use serde_json::json;

use super::details;
use super::dupes::dedupe_pack;
use super::index::{discard_instance, iso_from_secs, parse_loader, safe_name, InstanceGuard};
use super::packswitch::{PackTarget, Side, TargetFile};
use crate::core::events::Task;
use crate::core::fsutil::safe_join;
use crate::core::instances;
use crate::core::net::{download_all, fetch_json, DownloadItem, Hash};
use crate::core::paths;
use crate::core::types::{
    ContentKind, ContentSource, GalleryImage, Instance, LoaderType, ModpackRef, NewInstance, PendingDownload, ProjectDetails, ProjectHit, ProjectLink,
    ProjectVersion, SearchQuery, SearchResult, VersionInfo,
};
use crate::{err_tr, tr};

const API: &str = "https://api.feed-the-beast.com/v1/modpacks/public";
/// The most installed packs, what the FTB tab opens with. The relay loads it and its first 40 packs ahead (its
/// discover.rs `FTB_POPULAR`).
const POPULAR: &str = "https://api.feed-the-beast.com/v1/modpacks/public/modpack/popular/installs/100";

fn ftb_id(project_id: &str) -> u64 {
    project_id.strip_prefix("ftb:").unwrap_or(project_id).parse().unwrap_or(0)
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct FtbTarget {
    name: String,
    version: String,
    #[serde(rename = "type")]
    kind: String,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct FtbSpecs {
    recommended: u32,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct FtbVersionSummary {
    id: u64,
    name: String,
    #[serde(rename = "type")]
    kind: String,
    released: i64,
    targets: Vec<FtbTarget>,
    specs: Option<FtbSpecs>,
}

impl FtbVersionSummary {
    fn target(&self, kind: &str) -> Option<&FtbTarget> {
        self.targets.iter().find(|t| t.kind == kind)
    }
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct FtbArt {
    url: String,
    #[serde(rename = "type")]
    kind: String,
    title: String,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct FtbLink {
    name: String,
    link: String,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct FtbNamed {
    name: String,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct FtbPack {
    id: u64,
    name: String,
    slug: Option<String>,
    synopsis: String,
    /// Markdown.
    description: String,
    links: Vec<FtbLink>,
    installs: u64,
    plays: u64,
    updated: i64,
    art: Vec<FtbArt>,
    authors: Vec<FtbNamed>,
    tags: Vec<FtbNamed>,
    versions: Vec<FtbVersionSummary>,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct FtbCurse {
    // Older packs send it as a string ("227083").
    #[serde(deserialize_with = "super::index::lenient_u64_zero")]
    project: u64,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct FtbFile {
    path: String,
    name: String,
    url: String,
    sha1: String,
    size: Option<u64>,
    serveronly: bool,
    clientonly: bool,
    curseforge: Option<FtbCurse>,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct FtbVersion {
    #[serde(flatten)]
    summary: FtbVersionSummary,
    files: Vec<FtbFile>,
}

// Pack details rarely change; cache them for the session so paging through results is quick.
static PACKS: Mutex<Option<HashMap<u64, Arc<FtbPack>>>> = Mutex::new(None);

async fn pack(id: u64) -> Result<Arc<FtbPack>> {
    if let Some(p) = PACKS.lock().unwrap().as_ref().and_then(|m| m.get(&id).cloned()) {
        return Ok(p);
    }
    let url = format!("{API}/modpack/{id}");
    let p: Arc<FtbPack> = Arc::new(super::relaycache::json(&url, fetch_json(&url)).await?);
    PACKS.lock().unwrap().get_or_insert_with(HashMap::new).insert(id, p.clone());
    Ok(p)
}

fn icon_of(p: &FtbPack) -> Option<String> {
    p.art.iter().find(|a| a.kind == "square").or(p.art.first()).map(|a| a.url.clone()).filter(|u| !u.is_empty())
}

fn to_hit(p: &FtbPack) -> ProjectHit {
    ProjectHit {
        id: format!("ftb:{}", p.id),
        slug: p.slug.clone().unwrap_or_else(|| p.id.to_string()),
        title: p.name.clone(),
        description: p.synopsis.clone(),
        icon_url: icon_of(p),
        author: p.authors.first().map(|a| a.name.clone()).unwrap_or_else(|| "FTB Team".into()),
        downloads: p.installs,
        follows: 0,
        categories: p.tags.iter().map(|t| t.name.clone()).collect(),
        kind: ContentKind::Modpack,
        updated: iso_from_secs(p.updated),
        source: ContentSource::Ftb,
        url: format!("https://www.feed-the-beast.com/modpacks/{}{}", p.id, p.slug.as_ref().map(|s| format!("-{s}")).unwrap_or_default()),
        horizon: None,
    }
}

pub async fn search(q: &SearchQuery) -> Result<SearchResult> {
    if q.kind != ContentKind::Modpack {
        return Ok(SearchResult { hits: vec![], total: 0, offset: 0 });
    }
    #[derive(Deserialize, Default)]
    #[serde(default)]
    struct Ids {
        packs: Option<Vec<u64>>,
    }
    let term = q.query.trim();
    // FTB's search needs at least 3 characters; otherwise list the most installed packs.
    let url = if term.chars().count() >= 3 { format!("{API}/modpack/search/50?term={}", urlencoding::encode(term)) } else { POPULAR.to_string() };
    let ids: Ids = super::relaycache::json(&url, fetch_json(&url)).await?;
    let ids = ids.packs.unwrap_or_default();
    let offset = q.offset.unwrap_or(0) as usize;
    let limit = q.limit.unwrap_or(20) as usize;
    let gv = q.game_version.as_deref().filter(|v| !v.is_empty());
    let fits = |p: &FtbPack| !p.versions.is_empty() && gv.is_none_or(|gv| p.versions.iter().any(|v| v.target("game").map(|t| t.version.as_str()) == Some(gv)));
    let fetch = |ids: &[u64]| {
        let ids = ids.to_vec();
        async move {
            let packs: Vec<Option<Arc<FtbPack>>> = stream::iter(ids).map(|id| async move { pack(id).await.ok() }).buffered(16).collect().await;
            packs.into_iter().flatten().collect::<Vec<_>>()
        }
    };
    // In FTB's own order (no other sort), only the packs up to this page are needed: one page of 20 instead of all
    // 100 (each is its own request). The ones before this page were fetched for the page before (kept for the session).
    if matches!(q.sort.as_deref(), None | Some("relevance")) {
        let want = offset + limit;
        let (mut list, mut done) = (Vec::new(), 0);
        while list.len() < want && done < ids.len() {
            let next = (done + want - list.len()).min(ids.len());
            list.extend(fetch(&ids[done..next]).await.into_iter().filter(|p| fits(p)));
            done = next;
        }
        // Not all fetched yet: the ones left count as if they all fit (a page may come up a little short at the end).
        let total = list.len() + (ids.len() - done);
        return Ok(SearchResult { hits: list.iter().skip(offset).take(limit).map(|p| to_hit(p)).collect(), total: total as u64, offset: offset as u64 });
    }
    let mut list: Vec<Arc<FtbPack>> = fetch(&ids).await.into_iter().filter(|p| fits(p)).collect();
    match q.sort.as_deref() {
        Some("updated" | "newest") => list.sort_by_key(|p| std::cmp::Reverse(p.updated)),
        Some("downloads") => list.sort_by_key(|p| std::cmp::Reverse(p.installs)),
        Some("follows") => list.sort_by_key(|p| std::cmp::Reverse(p.plays)),
        _ => {}
    }
    Ok(SearchResult { hits: list.iter().skip(offset).take(limit).map(|p| to_hit(p)).collect(), total: list.len() as u64, offset: offset as u64 })
}

pub async fn versions(project_id: &str) -> Result<Vec<ProjectVersion>> {
    let p = pack(ftb_id(project_id)).await?;
    let mut vs = p.versions.clone();
    vs.sort_by_key(|v| std::cmp::Reverse(v.released));
    Ok(vs
        .iter()
        .map(|v| ProjectVersion {
            id: v.id.to_string(),
            name: v.name.clone(),
            version_number: v.name.clone(),
            game_versions: vec![v.target("game").map(|t| t.version.clone()).unwrap_or_else(|| "?".into())],
            loaders: vec![v.target("modloader").map(|t| t.name.clone()).unwrap_or_else(|| "minecraft".into())],
            kind: if v.kind == "beta" || v.kind == "alpha" { v.kind.clone() } else { "release".into() },
            published: iso_from_secs(v.released),
            downloads: 0,
        })
        .collect())
}

pub async fn details(project_id: &str) -> Result<ProjectDetails> {
    let p = pack(ftb_id(project_id)).await?;
    // FTB's own link names ("Wiki", "Issue Tracker", "Discord").
    let links = ProjectLink::list(p.links.iter().map(|l| {
        let name = l.name.to_lowercase();
        let kind = ["wiki", "issue", "discord", "source", "github"].into_iter().find(|k| name.contains(k)).unwrap_or("website");
        (if kind == "issue" { "issues" } else if kind == "github" { "source" } else { kind }, Some(l.link.clone()))
    }));
    Ok(ProjectDetails {
        body: details::markdown(&p.description, false),
        gallery: p
            .art
            .iter()
            .filter(|a| !a.url.is_empty() && a.kind != "square" && a.kind != "logo")
            .map(|a| GalleryImage { url: a.url.clone(), thumb: None, title: Some(a.title.clone()).filter(|t| !t.is_empty()), description: None })
            .collect(),
        links,
        license: None,
        changelogs: true,
        dependencies: false,
        hit: to_hit(&p),
    })
}

pub async fn version_info(project_id: &str, version_id: &str) -> Result<VersionInfo> {
    #[derive(Deserialize, Default)]
    #[serde(default)]
    struct Changelog {
        content: String,
    }
    let c: Changelog = fetch_json(&format!("{API}/modpack/{}/{}/changelog", ftb_id(project_id), enc_id(version_id))).await?;
    Ok(VersionInfo { changelog: Some(c.content).filter(|c| !c.trim().is_empty()).map(|c| details::markdown(&c, false)), dependencies: Vec::new() })
}

pub async fn install_modpack(project_id: &str, version_id: Option<String>) -> Result<Instance> {
    let p = pack(ftb_id(project_id)).await?;
    let summary = match &version_id {
        Some(vid) => p.versions.iter().find(|v| &v.id.to_string() == vid),
        None => p.versions.iter().filter(|v| v.kind == "release").max_by_key(|v| v.released).or(p.versions.last()),
    };
    let summary = summary.ok_or_else(|| err_tr!("ftb.noVersion", "{name} has no version to install", name = p.name))?;
    let version: FtbVersion = fetch_json(&format!("{API}/modpack/{}/{}", p.id, summary.id)).await?;

    let mc = version
        .summary
        .target("game")
        .map(|t| t.version.clone())
        .ok_or_else(|| err_tr!("modpack.noMcVersion", "{name} doesn't say which Minecraft version it needs", name = p.name))?;
    let ml = version.summary.target("modloader").cloned();
    let loader = match &ml {
        None => LoaderType::Vanilla,
        Some(t) => parse_loader(&t.name)
            .ok_or_else(|| err_tr!("modpack.needsUnsupportedLoader", "{name} needs {loader}, which ResinCraft doesn't support yet.", name = p.name, loader = t.name))?,
    };

    Task::run(tr!("modpack.installing", "Installing {name}", name = p.name), None, move |task| async move {
        let modpack = ModpackRef { name: p.name.clone(), project_id: Some(format!("ftb:{}", p.id)), version_id: Some(version.summary.id.to_string()) };
        let icon = icon_of(&p);
        // FTB tells us how much memory the pack wants; start there.
        let memory = version.summary.specs.as_ref().and_then(|s| crate::core::automemory::pack_mb(s.recommended as u64));
        let loader_version = ml.as_ref().map(|t| t.version.clone()).filter(|v| !v.is_empty());
        let new = NewInstance { name: p.name.clone(), mc_version: mc, loader, loader_version, color: None, group: None, library: None };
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
        let result: Result<Instance> = async {
            let dir = paths::game_dir(&inst.id);
            let mut items = Vec::new();
            let mut pending = Vec::new();
            for f in &version.files {
                if f.serveronly {
                    continue;
                }
                let folder = f.path.strip_prefix("./").or_else(|| f.path.strip_prefix('.')).unwrap_or(&f.path);
                let folder = folder.strip_suffix('/').unwrap_or(folder).to_string();
                if f.url.is_empty() {
                    // Rare: a CurseForge-only file the author won't let others mirror.
                    pending.push(PendingDownload {
                        title: f.name.clone(),
                        file_name: f.name.clone(),
                        url: f
                            .curseforge
                            .as_ref()
                            .map(|c| format!("https://www.curseforge.com/projects/{}", c.project))
                            .unwrap_or_else(|| "https://www.feed-the-beast.com/".into()),
                        folder,
                        ..Default::default()
                    });
                    continue;
                }
                let dest = safe_join(&dir, &format!("{folder}/{}", safe_name(&f.name)?))?;
                let hash = (!f.sha1.is_empty()).then(|| Hash::sha1(&f.sha1));
                items.push(DownloadItem::new(&f.url, dest).hash(hash).size(f.size));
            }
            download_all(items, crate::core::settings::parallel_downloads().await, task.counter(tr!("modpack.downloadingFiles", "Downloading modpack files"))).await?;
            let listed: Vec<String> = version.files.iter().filter(|f| !f.serveronly && !f.url.is_empty() && f.path.trim_matches(['.', '/']) == "mods").map(|f| f.name.clone()).collect();
            dedupe_pack(&inst, &task, &listed).await;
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

/// Version `version_id` of FTB pack `project_id`, for switching an instance to it (see packswitch.rs).
pub(crate) async fn pack_target(project_id: &str, version_id: &str, side: Side) -> Result<PackTarget> {
    let p = pack(ftb_id(project_id)).await?;
    let version: FtbVersion = fetch_json(&format!("{API}/modpack/{}/{}", p.id, enc_id(version_id))).await?;
    let mc_version = version
        .summary
        .target("game")
        .map(|t| t.version.clone())
        .ok_or_else(|| err_tr!("modpack.noMcVersion", "{name} doesn't say which Minecraft version it needs", name = p.name.clone()))?;
    let ml = version.summary.target("modloader").cloned();
    let loader = match &ml {
        None => LoaderType::Vanilla,
        Some(t) => parse_loader(&t.name).ok_or_else(|| {
            err_tr!("modpack.needsUnsupportedLoader", "{name} needs {loader}, which ResinCraft doesn't support yet.", name = p.name.clone(), loader = t.name.clone())
        })?,
    };
    let (mut files, mut pending) = (Vec::new(), Vec::new());
    for f in version.files.iter().filter(|f| if side == Side::Server { !f.clientonly } else { !f.serveronly }) {
        let folder = f.path.strip_prefix("./").or_else(|| f.path.strip_prefix('.')).unwrap_or(&f.path);
        let folder = folder.trim_matches('/').to_string();
        if f.url.is_empty() {
            pending.push(PendingDownload {
                title: f.name.clone(),
                file_name: f.name.clone(),
                url: f.curseforge.as_ref().map(|c| format!("https://www.curseforge.com/projects/{}", c.project)).unwrap_or_else(|| "https://www.feed-the-beast.com/".into()),
                folder,
                sha1: Some(f.sha1.clone()).filter(|s| !s.is_empty()),
                ..Default::default()
            });
            continue;
        }
        let path = if folder.is_empty() { safe_name(&f.name)?.to_string() } else { format!("{folder}/{}", safe_name(&f.name)?) };
        files.push(TargetFile { path, url: f.url.clone(), hash: (!f.sha1.is_empty()).then(|| Hash::sha1(&f.sha1)), size: f.size });
    }
    Ok(PackTarget {
        version_id: version.summary.id.to_string(),
        version_name: version.summary.name.clone(),
        mc_version,
        loader,
        loader_version: ml.map(|t| t.version).filter(|v| !v.is_empty()),
        files,
        layers: vec![],
        pending,
        index: vec![],
        server_pack: false,
        memory_mb: version.summary.specs.as_ref().and_then(|s| crate::core::automemory::pack_mb(s.recommended as u64)),
    })
}

fn enc_id(id: &str) -> String {
    urlencoding::encode(id).into_owned()
}

/// Drops a cached pack, so the update check sees versions published since it was fetched.
pub(crate) fn forget_cache(project_id: &str) {
    if let Some(m) = PACKS.lock().unwrap().as_mut() {
        m.remove(&ftb_id(project_id));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discover_opens_with_what_the_relay_preloads() {
        assert_eq!(POPULAR, "https://api.feed-the-beast.com/v1/modpacks/public/modpack/popular/installs/100");
        assert_eq!(format!("{API}/modpack/35"), "https://api.feed-the-beast.com/v1/modpacks/public/modpack/35");
    }

    #[test]
    fn reads_curseforge_ids_sent_as_text() {
        let v: FtbVersion = serde_json::from_str(
            r#"{"id":99,"name":"3.1.0","files":[{"path":"./mods/","name":"a.jar","url":"u","curseforge":{"project":"227083","file":"2224857"}},
                {"path":"./mods/","name":"b.jar","url":"u","curseforge":{"project":229323,"file":2242993}}]}"#,
        )
        .unwrap();
        let ids: Vec<u64> = v.files.iter().map(|f| f.curseforge.as_ref().unwrap().project).collect();
        assert_eq!(ids, [227083, 229323]);
    }
}

/// The mods in an FTB pack version, from the file list FTB publishes for it.
pub async fn pack_mods(project_id: &str, version_id: &str) -> Result<Vec<crate::core::types::PackMod>> {
    use crate::core::types::PackMod;
    let version: FtbVersion = fetch_json(&format!("{API}/modpack/{}/{}", ftb_id(project_id), enc_id(version_id))).await?;
    Ok(version
        .files
        .iter()
        .filter(|f| !f.serveronly && super::details::is_mod_path(&format!("{}/{}", f.path.trim_matches(['.', '/']), f.name)))
        .map(|f| {
            let (title, file) = super::details::title_of_file(&f.name);
            let cf = f.curseforge.as_ref().map(|c| format!("cf:{}", c.project));
            PackMod { title, source: cf.as_ref().map(|_| ContentSource::Curseforge), id: cf, icon_url: None, file: Some(file) }
        })
        .collect())
}
