//! Files whose authors only allow downloads from their own website (`Instance.pending_downloads`).
//! - Many authors put the very same file on Modrinth too, which lets launchers download it: ResinCraft looks each
//!   file's SHA-1 up there and gets the identical file by itself.
//! - The rest the player downloads from the author's page: in a ResinCraft window (Get file), where the player presses
//!   Download and the launcher catches the file, or in their own browser, where it's found in Downloads.
//! Either way ResinCraft checks it's the right file and puts it where it belongs. A copy is kept, so another instance
//! or modpack that needs the same file gets it without another download. ResinCraft never downloads from CurseForge
//! for the player: the click on the author's page is always theirs.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use anyhow::{anyhow, Result};
use serde::Serialize;
use serde_json::json;

use super::index::{index_key, load_index, safe_name, save_index, IndexEntry};
use crate::core::fsutil::safe_join;
use crate::core::net::{download_file, hash_file, DownloadItem, Hash, HashAlgo};
use crate::core::types::{ContentKind, PendingDownload};
use crate::core::{instances, paths, settings, shell};

/// What one look found.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Collected {
    /// File names put into the instance just now.
    pub found: Vec<String>,
    /// Still missing.
    pub remaining: Vec<PendingDownload>,
}

/// Where ResinCraft keeps the files players downloaded by hand.
fn kept_dir() -> PathBuf {
    paths::cache().join("manual-downloads")
}

/// `wanted` itself, or the name a browser gives a second copy: "name (1).jar".
fn same_file_name(found: &str, wanted: &str) -> bool {
    if found == wanted {
        return true;
    }
    let (stem, ext) = match wanted.rsplit_once('.') {
        Some((s, e)) => (s, format!(".{e}")),
        None => (wanted, String::new()),
    };
    let Some(rest) = found.strip_prefix(stem).and_then(|r| r.strip_suffix(ext.as_str())) else { return false };
    rest.strip_prefix(" (").and_then(|r| r.strip_suffix(')')).is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
}

/// Size and SHA-1 match when the source told us them (a half-written download never does).
async fn is_the_file(path: &Path, p: &PendingDownload) -> bool {
    let Ok(meta) = tokio::fs::metadata(path).await else { return false };
    if !meta.is_file() || meta.len() == 0 || p.size.is_some_and(|s| s != meta.len()) {
        return false;
    }
    match &p.sha1 {
        Some(want) => hash_file(path, HashAlgo::Sha1).await.is_ok_and(|got| got.eq_ignore_ascii_case(want)),
        None => true,
    }
}

async fn file_names(dir: &Path) -> Vec<String> {
    let mut out = Vec::new();
    if let Ok(mut rd) = tokio::fs::read_dir(dir).await {
        while let Ok(Some(e)) = rd.next_entry().await {
            if let Some(name) = e.file_name().to_str() {
                out.push(name.to_string());
            }
        }
    }
    out
}

fn kind_of_folder(folder: &str) -> ContentKind {
    match folder {
        "resourcepacks" => ContentKind::Resourcepack,
        "shaderpacks" => ContentKind::Shader,
        _ => ContentKind::Mod,
    }
}

/// Asks for a folder to watch too (besides Downloads) and saves it. The updated list; None if cancelled.
pub async fn add_watch_folder() -> Result<Option<Vec<String>>> {
    let title = crate::tr!("manual.watchFolder", "Choose a folder where your browser saves downloads").to_string();
    let Some(dir) = shell::pick_folder(&title).await? else { return Ok(None) };
    let dir = dir.to_string_lossy().to_string();
    let mut list = settings::get().await.watch_folders;
    if !list.iter().any(|d| d.eq_ignore_ascii_case(&dir)) {
        list.push(dir);
    }
    settings::set(json!({ "watchFolders": list.clone() })).await?;
    Ok(Some(list))
}

/// SHA-1s Modrinth doesn't have (this run of the launcher), so the look every few seconds doesn't ask again.
static NOT_ON_MODRINTH: Mutex<Option<HashSet<String>>> = Mutex::new(None);

/// Gets the pending files Modrinth has (the identical file, by SHA-1) into the kept copies, where `place` finds
/// them. Files without a SHA-1, or that Modrinth doesn't have, are left for the player. Network trouble: next look.
async fn from_modrinth(pending: &[PendingDownload]) {
    let kept = kept_dir();
    let wanted: Vec<(&PendingDownload, String)> = {
        let mut not = NOT_ON_MODRINTH.lock().unwrap();
        let not = not.get_or_insert_with(HashSet::new);
        pending
            .iter()
            .filter_map(|p| p.sha1.as_ref().map(|h| (p, h.to_ascii_lowercase())))
            .filter(|(p, h)| h.len() == 40 && !not.contains(h) && safe_name(&p.file_name).is_ok_and(|n| !kept.join(n).is_file()))
            .collect()
    };
    if wanted.is_empty() {
        return;
    }
    let hashes: Vec<String> = wanted.iter().map(|(_, h)| h.clone()).collect();
    let Ok(hits) = super::modrinth::lookup_hashes(&hashes).await else { return };
    for (p, h) in wanted {
        let Some(hit) = hits.get(&h) else {
            NOT_ON_MODRINTH.lock().unwrap().get_or_insert_with(HashSet::new).insert(h);
            continue;
        };
        let Ok(name) = safe_name(&p.file_name) else { continue };
        let _ = tokio::fs::create_dir_all(&kept).await;
        let item = DownloadItem::new(hit.url.clone(), kept.join(name)).hash(Some(Hash::sha1(h.clone()))).size(Some(hit.size).filter(|n| *n > 0));
        // A failed download stays on the list: the player can still get it from the author's page.
        let _ = download_file(&item).await;
    }
}

const WINDOW: &str = "manual-download";

fn close_window() {
    use tauri::Manager;
    if let Some(w) = crate::core::ctx::app().and_then(|a| a.get_webview_window(WINDOW)) {
        let _ = w.close();
    }
}

/// Opens the author's download page (`url`, https) in a ResinCraft window for the player to press Download there;
/// the file goes to the kept copies, where the next look finds it and puts it in place. True once a download
/// finished; false when the window was closed first.
/// A CurseForge file's page (`…/files/<id>`) as its download page (`…/download/<id>`), where CurseForge itself starts
/// the download after its countdown, so nobody has to press anything. The page is still CurseForge's own, shown in a
/// window, as its authors want. Other pages stay as they are. Returns the page and whether it downloads by itself.
fn download_page(url: &str) -> (String, bool) {
    let Ok(mut u) = tauri::Url::parse(url) else { return (url.to_string(), false) };
    let cf = u.host_str().is_some_and(|h| h == "www.curseforge.com" || h == "curseforge.com");
    let segs: Vec<String> = u.path_segments().map(|s| s.map(str::to_string).collect()).unwrap_or_default();
    match segs.iter().position(|s| s == "files") {
        Some(i) if cf && i + 2 == segs.len() && segs[i + 1].chars().all(|c| c.is_ascii_digit()) && !segs[i + 1].is_empty() => {
            let mut path = segs.clone();
            path[i] = "download".into();
            u.set_path(&path.join("/"));
            (u.to_string(), true)
        }
        _ => (url.to_string(), cf && segs.iter().any(|s| s == "download")),
    }
}

pub async fn get_in_window(url: &str, title: &str, file_name: Option<&str>) -> Result<bool> {
    use tauri::webview::DownloadEvent;
    use tauri::{WebviewUrl, WebviewWindowBuilder, WindowEvent};
    let (url, auto) = download_page(url);
    let page: tauri::Url = url.parse().map_err(|_| anyhow!("Not a web address: {url}"))?;
    if page.scheme() != "https" {
        crate::bail_tr!("siteDownload.https", "Only https:// pages can be opened for a download.");
    }
    let kept = kept_dir();
    tokio::fs::create_dir_all(&kept).await?;
    close_window();
    let app = crate::core::ctx::app().ok_or_else(|| anyhow!("Not available without the app window"))?;
    let (tx, rx) = tokio::sync::oneshot::channel::<bool>();
    let tx = Arc::new(Mutex::new(Some(tx)));
    let (dl_tx, close_tx, seen_tx) = (tx.clone(), tx.clone(), tx.clone());
    let dir = kept.clone();
    let builder = WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::External(page));
    #[cfg(windows)]
    let builder = builder.additional_browser_args(crate::webview::BROWSER_ARGS);
    // A phone's window has no title or size of its own.
    #[cfg(desktop)]
    let builder = builder
        .title(if auto {
            crate::tr!("manual.windowAuto", "{name}: the download starts by itself", name = title).to_string()
        } else {
            crate::tr!("manual.window", "{name}: press Download on the page", name = title).to_string()
        })
        .inner_size(1100.0, 800.0)
        .center();
    #[cfg(mobile)]
    let _ = (&title, auto);
    let window = builder
        // The same profile as the plugin-site window: a site check passed once stays passed.
        .data_directory(paths::root().join("site-browser"))
        .on_download(move |_, event| {
            match event {
                DownloadEvent::Requested { url, destination } => {
                    let name = destination
                        .file_name()
                        .map(|n| n.to_string_lossy().to_string())
                        .or_else(|| url.path_segments().and_then(|s| s.last().map(str::to_string)))
                        .filter(|n| !n.is_empty())
                        .unwrap_or_else(|| "download.jar".into());
                    *destination = match safe_name(&name) {
                        Ok(n) => dir.join(n),
                        Err(_) => dir.join(format!("download-{}.jar", &uuid::Uuid::new_v4().simple().to_string()[..8])),
                    };
                }
                DownloadEvent::Finished { success, .. } => {
                    if success {
                        if let Some(tx) = dl_tx.lock().unwrap().take() {
                            let _ = tx.send(true);
                        }
                    }
                }
                _ => {}
            }
            true
        })
        .build()?;
    window.on_window_event(move |e| {
        if matches!(e, WindowEvent::Destroyed) {
            if let Some(tx) = close_tx.lock().unwrap().take() {
                let _ = tx.send(false);
            }
        }
    });
    // WebView2 doesn't always say a download finished (a page can start it in a pop-up of its own, which saves to
    // Downloads), so the file turning up in one of the folders `place` looks in also counts as done.
    if let Some(wanted) = file_name.map(str::to_string).filter(|n| !n.is_empty()) {
        let since = std::time::SystemTime::now() - std::time::Duration::from_secs(2);
        tokio::spawn(async move {
            let mut dirs = vec![kept_dir(), shell::downloads_dir()];
            dirs.extend(settings::get().await.watch_folders.iter().map(PathBuf::from).filter(|d| !d.as_os_str().is_empty()));
            loop {
                tokio::time::sleep(std::time::Duration::from_secs(1)).await;
                if seen_tx.lock().unwrap().is_none() {
                    return;
                }
                if downloaded_since(&dirs, &wanted, since).await {
                    if let Some(tx) = seen_tx.lock().unwrap().take() {
                        let _ = tx.send(true);
                    }
                    return;
                }
            }
        });
    }
    let got = rx.await.unwrap_or(false);
    close_window();
    Ok(got)
}

/// Whether `wanted` (or a browser's "name (1).jar" copy of it) was saved in one of `dirs` since `since`. Browsers
/// write to a ".crdownload"/".part" name and rename the file when it's done, so the name only shows up finished.
async fn downloaded_since(dirs: &[PathBuf], wanted: &str, since: std::time::SystemTime) -> bool {
    for dir in dirs {
        for name in file_names(dir).await.iter().filter(|n| same_file_name(n, wanted)) {
            let Ok(meta) = tokio::fs::metadata(dir.join(name)).await else { continue };
            if meta.is_file() && meta.len() > 0 && meta.modified().is_ok_and(|m| m >= since) {
                return true;
            }
        }
    }
    false
}

/// Puts the pending files found in the kept copies, `extra` folders, Downloads or the watch folders into `root`
/// (each under its own folder). Returns them with where each went, and the ones still missing.
async fn place(pending: Vec<PendingDownload>, root: &Path, extra: Vec<PathBuf>) -> Result<(Vec<(PendingDownload, PathBuf)>, Vec<PendingDownload>)> {
    // The ones Modrinth has come first, into the kept copies.
    from_modrinth(&pending).await;
    let kept = kept_dir();
    // Kept copies first, then the caller's folders, Downloads and the player's own watch folders.
    let mut dirs = vec![kept.clone()];
    dirs.extend(extra);
    dirs.push(shell::downloads_dir());
    dirs.extend(settings::get().await.watch_folders.iter().map(PathBuf::from).filter(|d| !d.as_os_str().is_empty()));
    let mut listed: Vec<(PathBuf, Vec<String>)> = Vec::new();
    for d in dirs {
        let names = file_names(&d).await;
        listed.push((d, names));
    }

    let (mut placed, mut remaining) = (Vec::new(), Vec::new());
    for p in pending {
        let mut source = None;
        'search: for (dir, names) in &listed {
            for name in names.iter().filter(|n| same_file_name(n, &p.file_name)) {
                let path = dir.join(name);
                if is_the_file(&path, &p).await {
                    source = Some(path);
                    break 'search;
                }
            }
        }
        let Some(source) = source else {
            remaining.push(p);
            continue;
        };
        let name = safe_name(&p.file_name)?;
        let dest = safe_join(&safe_join(root, &p.folder)?, name)?;
        if let Some(parent) = dest.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }
        tokio::fs::copy(&source, &dest).await?;
        // Keep a copy for next time (the one in Downloads stays where the browser put it).
        if !source.starts_with(&kept) {
            let _ = tokio::fs::create_dir_all(&kept).await;
            let _ = tokio::fs::copy(&source, kept.join(name)).await;
        }
        placed.push((p, dest));
    }
    Ok((placed, remaining))
}

/// Looks for the instance's missing files (kept copies first, then Downloads) and puts the ones it finds in place.
pub async fn collect(instance_id: &str) -> Result<Collected> {
    let inst = instances::get(instance_id).await?;
    let pending = inst.pending_downloads.clone().unwrap_or_default();
    if pending.is_empty() {
        return Ok(Collected::default());
    }
    let (placed, remaining) = place(pending, &paths::game_dir(instance_id), Vec::new()).await?;
    let mut out = Collected { found: Vec::new(), remaining };
    let mut idx = None;
    for (p, dest) in placed {
        // Tracked like any CurseForge file, so update checks and the content list know it.
        if let (Some(project_id), Some(version_id)) = (&p.project_id, &p.version_id) {
            let idx = match idx.as_mut() {
                Some(i) => i,
                None => idx.insert(load_index(instance_id).await),
            };
            let sha1 = match &p.sha1 {
                Some(s) => s.clone(),
                None => hash_file(&dest, HashAlgo::Sha1).await.unwrap_or_default(),
            };
            idx.insert(
                index_key(kind_of_folder(&p.folder), &p.file_name),
                IndexEntry {
                    project_id: project_id.clone(),
                    version_id: version_id.clone(),
                    version_number: p.file_name.clone(),
                    title: p.title.clone(),
                    icon_url: None,
                    sha1,
                },
            );
        }
        out.found.push(p.file_name);
    }
    if !out.found.is_empty() {
        if let Some(idx) = &idx {
            save_index(instance_id, idx).await?;
        }
        instances::update(instance_id, json!({ "pendingDownloads": out.remaining })).await?;
    }
    Ok(out)
}

/// The same for a server (in `dir`): also looks in the game folders of instances of the same modpack, where the
/// player may have downloaded these files already. Files already in place count as found.
pub async fn collect_for_server(dir: &Path, pending: Vec<PendingDownload>, pack: Option<&str>) -> Result<Collected> {
    let mut out = Collected::default();
    let mut missing = Vec::new();
    for p in pending {
        let here = safe_join(&safe_join(dir, &p.folder)?, safe_name(&p.file_name)?)?;
        if here.is_file() || here.with_file_name(format!("{}.disabled", p.file_name)).is_file() {
            out.found.push(p.file_name);
        } else {
            missing.push(p);
        }
    }
    if missing.is_empty() {
        return Ok(out);
    }
    let mut extra = Vec::new();
    if let Some(pack) = pack.filter(|p| !p.is_empty()) {
        for inst in instances::list().await.unwrap_or_default() {
            if inst.modpack.as_ref().and_then(|m| m.project_id.as_deref()) == Some(pack) {
                let game = paths::game_dir(&inst.id);
                for folder in missing.iter().map(|p| p.folder.clone()).collect::<std::collections::BTreeSet<_>>() {
                    extra.push(game.join(folder));
                }
            }
        }
    }
    let (placed, remaining) = place(missing, dir, extra).await?;
    out.found.extend(placed.into_iter().map(|(p, _)| p.file_name));
    out.remaining = remaining;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn curseforge_file_pages_become_their_download_pages() {
        assert_eq!(
            download_page("https://www.curseforge.com/minecraft/mc-mods/realistic-terrain-generation/files/3195563"),
            ("https://www.curseforge.com/minecraft/mc-mods/realistic-terrain-generation/download/3195563".to_string(), true)
        );
        assert_eq!(download_page("https://www.curseforge.com/minecraft/mc-mods/jei").1, false);
        assert_eq!(download_page("https://www.feed-the-beast.com/x/files/12").1, false);
        assert_eq!(download_page("https://www.curseforge.com/minecraft/mc-mods/x/files/all").1, false);
    }

    #[test]
    fn matches_browser_copies_only() {
        let want = "species-3.5.jar";
        assert!(same_file_name("species-3.5.jar", want));
        assert!(same_file_name("species-3.5 (1).jar", want));
        assert!(same_file_name("species-3.5 (12).jar", want));
        for bad in ["species-3.5.jar.crdownload", "species-3.5.jar.part", "species-3.6.jar", "species-3.5 (a).jar", "species-3.5 ().jar", "xspecies-3.5.jar"] {
            assert!(!same_file_name(bad, want), "{bad}");
        }
        assert!(same_file_name("TFC_Ambiental_Refreshed_1.18-1.21.1 (2).zip", "TFC_Ambiental_Refreshed_1.18-1.21.1.zip"));
    }

    #[tokio::test]
    async fn server_files_already_in_place_count_as_found() {
        let dir = std::env::temp_dir().join(format!("resincraft-manual-srv-{}", std::process::id()));
        tokio::fs::create_dir_all(dir.join("mods")).await.unwrap();
        tokio::fs::write(dir.join("mods/species-3.5.jar"), b"x").await.unwrap();
        tokio::fs::write(dir.join("mods/off.jar.disabled"), b"x").await.unwrap();
        let p = |f: &str| PendingDownload { title: f.into(), file_name: f.into(), folder: "mods".into(), ..Default::default() };
        let got = collect_for_server(&dir, vec![p("species-3.5.jar"), p("off.jar")], None).await.unwrap();
        assert_eq!(got.found, ["species-3.5.jar", "off.jar"]);
        assert!(got.remaining.is_empty());
        let _ = tokio::fs::remove_dir_all(&dir).await;
    }

    #[tokio::test]
    async fn checks_size_and_sha1() {
        let dir = std::env::temp_dir().join(format!("resincraft-manual-{}", std::process::id()));
        tokio::fs::create_dir_all(&dir).await.unwrap();
        let f = dir.join("a.jar");
        tokio::fs::write(&f, b"hello").await.unwrap();
        let p = |size, sha1: Option<&str>| PendingDownload {
            title: "A".into(),
            file_name: "a.jar".into(),
            url: String::new(),
            folder: "mods".into(),
            size,
            sha1: sha1.map(str::to_string),
            ..Default::default()
        };
        assert!(is_the_file(&f, &p(None, None)).await);
        assert!(is_the_file(&f, &p(Some(5), Some("aaf4c61ddcc5e8a2dabede0f3b482cd9aea9434d"))).await);
        assert!(!is_the_file(&f, &p(Some(6), None)).await);
        assert!(!is_the_file(&f, &p(Some(5), Some("0000000000000000000000000000000000000000"))).await);
        let _ = tokio::fs::remove_dir_all(&dir).await;
    }

    #[tokio::test]
    async fn a_finished_download_closes_the_window_but_not_a_half_or_an_old_one() {
        let dir = std::env::temp_dir().join(format!("resincraft-manual-seen-{}", std::process::id()));
        tokio::fs::create_dir_all(&dir).await.unwrap();
        let dirs = [dir.clone()];
        let since = std::time::SystemTime::now() - std::time::Duration::from_secs(2);
        tokio::fs::write(dir.join("species-3.5.jar.crdownload"), b"half").await.unwrap();
        tokio::fs::write(dir.join("species-3.5 (1).jar"), b"").await.unwrap();
        assert!(!downloaded_since(&dirs, "species-3.5.jar", since).await);
        // Already there before the window opened: not this download.
        tokio::fs::write(dir.join("species-3.5 (1).jar"), b"old").await.unwrap();
        assert!(!downloaded_since(&dirs, "species-3.5.jar", std::time::SystemTime::now() + std::time::Duration::from_secs(60)).await);
        assert!(downloaded_since(&dirs, "species-3.5.jar", since).await);
        assert!(!downloaded_since(&dirs, "other.jar", since).await);
        let _ = tokio::fs::remove_dir_all(&dir).await;
    }
}
