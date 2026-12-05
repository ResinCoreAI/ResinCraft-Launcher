//! Sending chosen things from an instance to friends in chat, and taking them in.
//!
//! What can go on its own (an instance's Content and Worlds tabs), one chat file or link each:
//! - a mod with a Modrinth, CurseForge or GitHub project behind it: a share link to that exact version
//!   (`…/mod/<project>?v=<version>`), which the receiver installs from its source;
//! - any other mod: its own `.jar`;
//! - a resource pack: `<name>.resinrp`, a shader: `<name>.resinshader`, a world: `<name>.rcworld`. Each is PRAR
//!   (zip where this build has no PuirkleRAR) holding `resincraft-item.json` (what it is, its version and project,
//!   the Minecraft version and loader it was played with) and the item itself under `content/`. Saving one from
//!   the chat gives a plain `.zip` back (`save_zip`).
//!
//! A whole instance still goes as a `.resinpack` (core/backup.rs `share_instance`); its Advanced part picks what of
//! it goes, by category (mods, resource packs, shaders, worlds, configs and options) and item. By default everything
//! goes but worlds. The `.resinpack`'s manifest lists what's inside (`SendInfo`) for the receiver.
//!
//! Nothing is installed before the receiver looks it over: `inspect` says what each thing is (name, version, size)
//! and what doesn't fit the instance they chose (another Minecraft version or loader); `accept` puts what they kept
//! into that instance.

use std::collections::{BTreeMap, HashMap};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::index;
use crate::core::backup::{self, Entry};
use crate::core::events::Task;
use crate::core::router::json;
use crate::core::types::{source_of, ContentKind, ContentSource, Instance};
use crate::core::{backup_prar, fsutil, instances, paths, shell, storage, Args};
use crate::{bail_tr, err_tr, tr};

pub const RP_EXT: &str = "resinrp";
pub const SHADER_EXT: &str = "resinshader";
pub const WORLD_EXT: &str = "rcworld";
const ITEM_MANIFEST: &str = "resincraft-item.json";
const ITEM_FORMAT: &str = "resincraft-item";
const ITEM_VERSION: u32 = 1;
/// Where the item sits inside its file.
const CONTENT: &str = "content";

/// What of an instance's game folder can be sent, by kind.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Category {
    #[default]
    Mods,
    Resourcepacks,
    Shaders,
    Worlds,
    /// Config folders, scripts and the game's options files, at the top of the game folder.
    Config,
}

pub const CATEGORIES: [Category; 5] = [Category::Mods, Category::Resourcepacks, Category::Shaders, Category::Worlds, Category::Config];

/// The Config category's items, where they exist: what a modpack export suggests, and the options files.
pub const CONFIG_ITEMS: &[&str] = &["config", "defaultconfigs", "kubejs", "scripts", "global_packs", "datapacks", "patchouli_books", "openloader", "options.txt", "optionsof.txt", "optionsshaders.txt"];

/// Mod files (a `.disabled` one too).
const MOD_EXTS: &[&str] = &["jar", "litemod", "hmod", "hnmod", "hshader"];

impl Category {
    /// Its folder inside the game folder ("" for configs, which sit at the top).
    fn folder(self, mods_folder: &str) -> String {
        match self {
            Category::Mods => mods_folder.to_string(),
            Category::Resourcepacks => "resourcepacks".into(),
            Category::Shaders => "shaderpacks".into(),
            Category::Worlds => "saves".into(),
            Category::Config => String::new(),
        }
    }

    /// The file it goes as on its own; None: as it is (a mod's jar), or not on its own (configs).
    pub fn ext(self) -> Option<&'static str> {
        match self {
            Category::Resourcepacks => Some(RP_EXT),
            Category::Shaders => Some(SHADER_EXT),
            Category::Worlds => Some(WORLD_EXT),
            _ => None,
        }
    }

    pub fn of_ext(ext: &str) -> Option<Category> {
        match ext.to_ascii_lowercase().as_str() {
            RP_EXT => Some(Category::Resourcepacks),
            SHADER_EXT => Some(Category::Shaders),
            WORLD_EXT => Some(Category::Worlds),
            _ => None,
        }
    }
}

/// One thing in an instance that can be sent.
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SentItem {
    pub category: Category,
    /// Its file or folder name in its category's folder (configs: in the game folder). Its id in a selection.
    pub key: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    pub bytes: u64,
    /// Where it came from (Modrinth's bare id, "cf:<id>", "gh:owner/repo"), and which version.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version_id: Option<String>,
    /// A folder rather than a file (a world, an unzipped pack, a config folder).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub folder: bool,
}

/// What's chosen to go: each category's item keys. A category missing sends none of it.
pub type Selection = BTreeMap<Category, Vec<String>>;

/// An instance's sendable things, and what's ticked before the player changes anything.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceContents {
    pub mc: String,
    pub loader: String,
    /// The mods folder's name ("mods"; Horizon's content mods have their own).
    pub mods_folder: String,
    pub items: Vec<SentItem>,
    pub defaults: Selection,
}

/// In a `.resinpack`'s manifest: the instance's game and what of it came along.
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SendInfo {
    pub mc: String,
    pub loader: String,
    pub items: Vec<SentItem>,
}

// ----- The rules (tested below) -----

/// The default: everything but worlds (every category is there, so an empty one reads as "none").
pub fn default_selection(items: &[SentItem]) -> Selection {
    let mut sel: Selection = CATEGORIES.iter().map(|c| (*c, Vec::new())).collect();
    for i in items.iter().filter(|i| i.category != Category::Worlds) {
        sel.entry(i.category).or_default().push(i.key.clone());
    }
    sel
}

/// The items `sel` picks, in the instance's order (keys it doesn't have are ignored).
pub fn picked<'a>(items: &'a [SentItem], sel: &Selection) -> Vec<&'a SentItem> {
    items.iter().filter(|i| sel.get(&i.category).is_some_and(|keys| keys.contains(&i.key))).collect()
}

/// How one thing goes on its own.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Plan {
    /// A link to its project's exact version: the receiver installs it from there.
    Link { project_id: String, version_id: String },
    /// The file as it is (a mod's jar).
    AsIs,
    /// Packed into a file with this extension.
    Pack(&'static str),
    /// Not on its own (configs go only with a whole instance).
    No,
}

/// Mods with a Modrinth, CurseForge or GitHub version go as a link to it; other mods as their jar; packs, shaders
/// and worlds packed in their own file.
pub fn plan(item: &SentItem) -> Plan {
    match item.category {
        Category::Mods => {
            let linkable = |p: &str| matches!(source_of(p), ContentSource::Modrinth | ContentSource::Curseforge | ContentSource::Github);
            match (item.project_id.as_deref(), item.version_id.as_deref()) {
                (Some(p), Some(v)) if !p.is_empty() && !v.is_empty() && linkable(p) => Plan::Link { project_id: p.into(), version_id: v.into() },
                _ if item.folder => Plan::No,
                _ => Plan::AsIs,
            }
        }
        Category::Config => Plan::No,
        c => c.ext().map_or(Plan::No, Plan::Pack),
    }
}

/// Something that doesn't fit the instance it would go into.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Misfit {
    /// "mc": made for other Minecraft versions; "loader": for other mod loaders.
    pub what: &'static str,
    pub made_for: Vec<String>,
    pub instance: String,
}

/// What doesn't fit an instance on `mc` that loads mods for `loaders`: a mod for none of its versions or loaders,
/// a world last played on another version. Unknown lists (empty) aren't held against it.
pub fn misfits(category: Category, game_versions: &[String], loaders: &[String], mc: &str, inst_loader: &str, inst_loaders: &[String]) -> Vec<Misfit> {
    let mut out = Vec::new();
    if matches!(category, Category::Mods | Category::Worlds) && !game_versions.is_empty() && !game_versions.iter().any(|v| v == mc) {
        out.push(Misfit { what: "mc", made_for: game_versions.to_vec(), instance: mc.into() });
    }
    // Only real loaders count (Modrinth also tags "minecraft", "datapack"…).
    const LOADERS: &[&str] = &["fabric", "quilt", "forge", "neoforge", "liteloader", "horizon"];
    let real: Vec<String> = loaders.iter().map(|l| l.to_ascii_lowercase()).filter(|l| LOADERS.contains(&l.as_str())).collect();
    if category == Category::Mods && !real.is_empty() && !real.iter().any(|l| inst_loaders.iter().any(|i| i.eq_ignore_ascii_case(l))) {
        out.push(Misfit { what: "loader", made_for: real, instance: inst_loader.into() });
    }
    out
}

// ----- What an instance has -----

fn dir_size(p: &Path) -> u64 {
    let Ok(rd) = std::fs::read_dir(p) else { return 0 };
    rd.flatten()
        .map(|e| match e.file_type() {
            Ok(t) if t.is_dir() => dir_size(&e.path()),
            Ok(_) => e.metadata().map(|m| m.len()).unwrap_or(0),
            Err(_) => 0,
        })
        .sum()
}

fn is_mod_file(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    let n = n.strip_suffix(".disabled").unwrap_or(&n);
    n.rsplit_once('.').is_some_and(|(_, e)| MOD_EXTS.contains(&e))
}

/// A file's name without `.disabled` and its extension.
fn bare(name: &str) -> String {
    let n = name.strip_suffix(".disabled").unwrap_or(name);
    n.rsplit_once('.').map(|(s, _)| s).filter(|s| !s.is_empty()).unwrap_or(n).to_string()
}

/// Lists what's in an instance's game folder `game` (blocking). `worlds`: each world folder's name and size.
fn list_items(game: &Path, mods_folder: &str, idx: &index::ContentIndex, worlds: &HashMap<String, (String, u64)>) -> Vec<SentItem> {
    let mut out = Vec::new();
    let from_index = |item: &mut SentItem, kind: ContentKind| {
        if let Some(e) = idx.get(&index::index_key(kind, &item.key)) {
            if !e.title.is_empty() {
                item.name = e.title.clone();
            }
            item.version = Some(e.version_number.clone()).filter(|v| !v.is_empty());
            item.project_id = Some(e.project_id.clone()).filter(|v| !v.is_empty());
            item.version_id = Some(e.version_id.clone()).filter(|v| !v.is_empty());
        }
    };
    let entries = |dir: &Path| -> Vec<(String, bool, u64)> {
        let Ok(rd) = std::fs::read_dir(dir) else { return Vec::new() };
        rd.flatten()
            .filter_map(|e| {
                let name = e.file_name().to_string_lossy().to_string();
                let t = e.file_type().ok()?;
                (!name.starts_with('.')).then(|| (name, t.is_dir(), if t.is_dir() { 0 } else { e.metadata().map(|m| m.len()).unwrap_or(0) }))
            })
            .collect()
    };
    for (category, kind) in [(Category::Mods, ContentKind::Mod), (Category::Resourcepacks, ContentKind::Resourcepack), (Category::Shaders, ContentKind::Shader)] {
        let dir = game.join(category.folder(mods_folder));
        let mut list: Vec<SentItem> = entries(&dir)
            .into_iter()
            .filter(|(n, is_dir, _)| match category {
                Category::Mods => !is_dir && is_mod_file(n),
                // A pack is a zip or an unzipped folder (shaderpacks/ also holds each pack's settings .txt).
                _ => *is_dir || n.to_ascii_lowercase().ends_with(".zip"),
            })
            .map(|(n, is_dir, size)| {
                let mut item = SentItem { category, name: bare(&n), bytes: if is_dir { dir_size(&dir.join(&n)) } else { size }, folder: is_dir, key: n, ..Default::default() };
                if is_dir {
                    item.name = item.key.clone();
                }
                from_index(&mut item, kind);
                item
            })
            .collect();
        list.sort_by_key(|i| i.name.to_lowercase());
        out.extend(list);
    }
    let mut saves: Vec<SentItem> = entries(&game.join("saves"))
        .into_iter()
        .filter(|(n, is_dir, _)| *is_dir && game.join("saves").join(n).join("level.dat").is_file())
        .map(|(n, _, _)| {
            let (name, bytes) = worlds.get(&n).cloned().unwrap_or_else(|| (n.clone(), dir_size(&game.join("saves").join(&n))));
            SentItem { category: Category::Worlds, name, bytes, folder: true, key: n, ..Default::default() }
        })
        .collect();
    saves.sort_by_key(|i| i.name.to_lowercase());
    out.extend(saves);
    for c in CONFIG_ITEMS {
        let p = game.join(c);
        let Ok(md) = std::fs::metadata(&p) else { continue };
        out.push(SentItem { category: Category::Config, key: c.to_string(), name: c.to_string(), bytes: if md.is_dir() { dir_size(&p) } else { md.len() }, folder: md.is_dir(), ..Default::default() });
    }
    out
}

/// What instance `id` can send, and the default choice.
pub async fn instance_contents(id: &str) -> Result<InstanceContents> {
    let inst = instances::get(id).await?;
    let idx = index::load_index(id).await;
    let worlds: HashMap<String, (String, u64)> = crate::player::worlds::list_worlds(id).await.unwrap_or_default().into_iter().map(|w| (w.folder, (w.name, w.size))).collect();
    let mods_folder = index::folder_of(&inst, ContentKind::Mod).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "mods".into());
    let game = paths::game_dir(id);
    let mf = mods_folder.clone();
    let items = tokio::task::spawn_blocking(move || list_items(&game, &mf, &idx, &worlds)).await?;
    let defaults = default_selection(&items);
    Ok(InstanceContents { mc: inst.mc_version.clone(), loader: inst.loader.as_str().into(), mods_folder, items, defaults })
}

/// The archive entries for `item` of an instance whose game folder is `game`, under `prefix` (as in the game folder).
pub fn item_entries(game: &Path, contents: &InstanceContents, item: &SentItem, prefix: &str, out: &mut Vec<Entry>) {
    let folder = item.category.folder(&contents.mods_folder);
    let rel = if folder.is_empty() { item.key.clone() } else { format!("{folder}/{}", item.key) };
    let Ok(path) = fsutil::safe_join(game, &rel) else { return };
    if path.is_dir() {
        backup::walk(&path, &format!("{prefix}/{rel}"), &["session.lock"], out);
    } else if let Ok(md) = std::fs::metadata(&path) {
        out.push((path, format!("{prefix}/{rel}"), md.len()));
    }
    // A shader's settings live beside it.
    if item.category == Category::Shaders {
        let txt = format!("{rel}.txt");
        if let Ok(md) = std::fs::metadata(game.join(&txt)) {
            out.push((game.join(&txt), format!("{prefix}/{txt}"), md.len()));
        }
    }
}

// ----- Sending things on their own -----

/// One thing to send, as `pack_items` readied it: a link (`link`) or a file (`path`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outgoing {
    #[serde(flatten)]
    pub item: SentItem,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link: Option<LinkRef>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// Made for this send (in the share folder): remove it with `backup:dropShare` once it's sent.
    pub temp: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LinkRef {
    pub project_id: String,
    pub version_id: String,
}

/// One chosen thing: its category and key.
#[derive(Debug, Clone, Deserialize)]
pub struct Pick {
    pub category: Category,
    pub key: String,
}

/// `resincraft-item.json`.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ItemManifest {
    pub format: String,
    pub version: u32,
    pub app_version: String,
    pub created: i64,
    #[serde(flatten)]
    pub item: SentItem,
    /// The instance it was played in.
    pub mc: String,
    pub loader: String,
}

/// A file name for `name`: its own letters, minus what Windows doesn't allow, at most 80 before its extension
/// (which stays: a jar must still end in .jar).
fn clean_name(name: &str, fallback: &str) -> String {
    let safe = |s: &str, max: usize| -> String { s.chars().map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { '_' } else { c }).take(max).collect() };
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() && !e.is_empty() && e.len() <= 12 && !e.contains(' ') => (s, Some(e)),
        _ => (name, None),
    };
    let stem = safe(stem, 80);
    let stem = stem.trim().trim_end_matches('.').trim();
    match (stem.is_empty(), ext) {
        (true, _) => fallback.to_string(),
        (false, Some(e)) => format!("{stem}.{}", safe(e, 12)),
        (false, None) => stem.to_string(),
    }
}

/// Writes an item file as a zip (no PuirkleRAR in this build), through a `.part` file.
fn write_item_zip(dest: &Path, files: &[Entry], json: &str, stop: &AtomicBool, done: &AtomicU64) -> Result<()> {
    let tmp = dest.with_extension("part");
    let written = (|| {
        let mut zip = zip::ZipWriter::new(std::io::BufWriter::new(std::fs::File::create(&tmp)?));
        zip.start_file(ITEM_MANIFEST, zip::write::SimpleFileOptions::default())?;
        zip.write_all(json.as_bytes())?;
        for (path, name, size) in files {
            if stop.load(Ordering::Relaxed) {
                bail!(crate::core::events::cancelled_error());
            }
            let Ok(mut f) = std::fs::File::open(path) else { continue };
            zip.start_file(name.as_str(), backup::options_for(name, *size))?;
            let n = std::io::copy(&mut f, &mut zip)?;
            done.fetch_add(n, Ordering::Relaxed);
        }
        zip.finish()?.flush()?;
        let _ = std::fs::remove_file(dest);
        Ok(std::fs::rename(&tmp, dest)?)
    })();
    if written.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    written
}

/// Packs one item of instance `id` into its own file in the share folder.
async fn pack_one(id: &str, game: &Path, contents: &InstanceContents, item: &SentItem, ext: &'static str) -> Result<PathBuf> {
    let folder = backup::share_dir();
    tokio::fs::create_dir_all(&folder).await?;
    let mut files = Vec::new();
    // The item itself sits at content/<key> (a shader's settings beside it).
    let mut found = Vec::new();
    item_entries(game, contents, item, "", &mut found);
    let strip = item.category.folder(&contents.mods_folder);
    for (p, name, size) in found {
        let rel = name.trim_start_matches('/').strip_prefix(&format!("{strip}/")).unwrap_or(&name).to_string();
        files.push((p, format!("{CONTENT}/{rel}"), size));
    }
    if files.is_empty() {
        bail!("{} isn't there any more.", item.name);
    }
    let manifest = ItemManifest {
        format: ITEM_FORMAT.into(),
        version: ITEM_VERSION,
        app_version: env!("CARGO_PKG_VERSION").into(),
        created: fsutil::now_ms(),
        item: SentItem { bytes: files.iter().map(|f| f.2).sum(), ..item.clone() },
        mc: contents.mc.clone(),
        loader: contents.loader.clone(),
    };
    let json = serde_json::to_string(&manifest)?;
    let name = item.name.clone();
    let dest = {
        let f = folder.clone();
        let file = format!("{}.{ext}", clean_name(&item.name, &bare(&item.key)));
        tokio::task::spawn_blocking(move || {
            backup::clear_old_shares(&f);
            crate::content::export::free_path(&f, &file)
        })
        .await?
    };
    let total = manifest.item.bytes;
    let d2 = dest.clone();
    Task::run(tr!("backup.sharing", "Packing {name}", name = name.clone()), Some(id.to_string()), move |task| async move {
        let label = move || tr!("backup.sharing", "Packing {name}", name = name.clone());
        if backup_prar::available() {
            backup::run_blocking(&task, label, backup_prar::SCALE, move |stop, done| backup_prar::pack_with_manifest(&d2, files, ITEM_MANIFEST, &json, &stop, &done)).await?;
        } else {
            backup::run_blocking(&task, label, total, move |stop, done| write_item_zip(&d2, &files, &json, &stop, &done)).await?;
        }
        Ok(())
    })
    .await?;
    Ok(dest)
}

/// Readies the `picks` of instance `id` for sending: links for mods with a source, files for the rest (packed ones
/// are made in the share folder, `temp`).
pub async fn pack_items(id: String, picks: Vec<Pick>) -> Result<Vec<Outgoing>> {
    if let Some(why) = storage::blocker().await {
        bail!(why);
    }
    let contents = instance_contents(&id).await?;
    let game = paths::game_dir(&id);
    let mut out: Vec<Outgoing> = Vec::new();
    let made = |out: &Vec<Outgoing>| out.iter().filter(|o| o.temp).filter_map(|o| o.path.clone()).collect::<Vec<_>>();
    for pick in picks {
        let Some(item) = contents.items.iter().find(|i| i.category == pick.category && i.key == pick.key) else { continue };
        let ready = match plan(item) {
            Plan::Link { project_id, version_id } => Ok(Outgoing { item: item.clone(), link: Some(LinkRef { project_id, version_id }), path: None, temp: false }),
            Plan::AsIs => {
                let path = game.join(item.category.folder(&contents.mods_folder)).join(&item.key);
                match item.key.strip_suffix(".disabled") {
                    // A turned-off mod goes as the jar it is, without ".disabled".
                    Some(on) => {
                        let folder = backup::share_dir();
                        let dest = crate::content::export::free_path(&folder, on);
                        async {
                            tokio::fs::create_dir_all(&folder).await?;
                            tokio::fs::copy(&path, &dest).await?;
                            anyhow::Ok(Outgoing { item: item.clone(), link: None, path: Some(dest.to_string_lossy().into()), temp: true })
                        }
                        .await
                    }
                    None => Ok(Outgoing { item: item.clone(), link: None, path: Some(path.to_string_lossy().into()), temp: false }),
                }
            }
            Plan::Pack(ext) => pack_one(&id, &game, &contents, item, ext).await.map(|p| Outgoing { item: item.clone(), link: None, path: Some(p.to_string_lossy().into()), temp: true }),
            Plan::No => continue,
        };
        match ready {
            Ok(o) => out.push(o),
            Err(e) => {
                // What was made for this send goes again.
                for p in made(&out) {
                    let _ = backup::drop_share(&p).await;
                }
                return Err(e);
            }
        }
    }
    Ok(out)
}

// ----- Receiving -----

/// Reads an item file's manifest.
fn read_item_manifest(path: &Path) -> Result<ItemManifest> {
    let not_item = || err_tr!("send.notItem", "That isn't a ResinCraft pack, shader or world file.");
    let mut head = [0u8; 4];
    std::fs::File::open(path).and_then(|mut f| f.read_exact(&mut head)).map_err(|_| not_item())?;
    let fits = |t: &str| serde_json::from_str::<ItemManifest>(t).is_ok_and(|m| m.format == ITEM_FORMAT);
    let text = match &head {
        b"PRAR" if backup_prar::available() => backup_prar::manifest_named(path, ITEM_MANIFEST, fits).map_err(|_| not_item())?,
        b"PRAR" => bail_tr!("backup.noPrar", "This build of ResinCraft can't make or open PRAR backups. Use a zip backup instead."),
        b"PK\x03\x04" => {
            let mut zip = zip::ZipArchive::new(std::fs::File::open(path)?).map_err(|_| not_item())?;
            let mut text = String::new();
            zip.by_name(ITEM_MANIFEST).map_err(|_| not_item())?.read_to_string(&mut text)?;
            text
        }
        _ => return Err(not_item()),
    };
    let m: ItemManifest = serde_json::from_str(&text).map_err(|_| not_item())?;
    if m.format != ITEM_FORMAT || m.version > ITEM_VERSION || m.item.category.ext().is_none() {
        return Err(not_item());
    }
    Ok(m)
}

/// Unpacks an item file into `work` (blocking).
fn unpack_item(path: &Path, work: &Path) -> Result<()> {
    std::fs::create_dir_all(work)?;
    let mut head = [0u8; 4];
    std::fs::File::open(path)?.read_exact(&mut head)?;
    if &head == b"PRAR" {
        return backup_prar::unpack(path, work, &AtomicBool::new(false), &AtomicU64::new(0));
    }
    let mut zip = zip::ZipArchive::new(std::fs::File::open(path)?)?;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i)?;
        if entry.is_dir() {
            continue;
        }
        let dest = fsutil::safe_join(work, entry.name())?;
        if let Some(p) = dest.parent() {
            std::fs::create_dir_all(p)?;
        }
        std::io::copy(&mut entry, &mut std::fs::File::create(&dest)?)?;
    }
    Ok(())
}

/// Something received in chat, as the receiver's launcher has it.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Incoming {
    /// A mod's link to its exact version.
    Link {
        #[serde(rename = "projectId")]
        project_id: String,
        #[serde(rename = "versionId")]
        version_id: String,
    },
    /// A file downloaded from the chat (`name`: its name there).
    File { path: String, name: String },
}

/// What a received thing is, for the receiver to look over.
#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Received {
    pub category: Category,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    pub bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    pub game_versions: Vec<String>,
    pub loaders: Vec<String>,
    pub misfits: Vec<Misfit>,
    /// Why it can't be read (it won't be added).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn ext_of(name: &str) -> String {
    name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default()
}

async fn describe(incoming: &Incoming) -> Received {
    match incoming {
        Incoming::Link { project_id, version_id } => {
            let mut r = Received { category: Category::Mods, name: project_id.clone(), project_id: Some(project_id.clone()), ..Default::default() };
            match super::sources::versions(project_id, None).await {
                Ok(list) => match list.into_iter().find(|v| &v.id == version_id) {
                    Some(v) => {
                        r.version = Some(v.version_number);
                        r.game_versions = v.game_versions;
                        r.loaders = v.loaders;
                    }
                    None => r.error = Some(tr!("send.noVersion", "That version isn't there any more.").to_string()),
                },
                Err(e) => r.error = Some(format!("{e:#}")),
            }
            if let Ok(d) = super::details::details(project_id).await {
                r.name = d.hit.title;
            }
            r
        }
        Incoming::File { path, name } => {
            let p = PathBuf::from(path);
            let bytes = std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
            if ext_of(name) == "jar" {
                let read = tokio::task::spawn_blocking(move || (super::jarmeta::read_jar(&p), super::clash::made_for(&p))).await;
                let (meta, fors) = read.unwrap_or_default();
                return Received {
                    category: Category::Mods,
                    name: meta.name.unwrap_or_else(|| bare(name)),
                    version: meta.version,
                    bytes,
                    loaders: fors.into_iter().map(|l| l.as_str().to_string()).collect(),
                    ..Default::default()
                };
            }
            match tokio::task::spawn_blocking(move || read_item_manifest(&p)).await.map_err(anyhow::Error::from).and_then(|r| r) {
                Ok(m) => Received {
                    category: m.item.category,
                    name: m.item.name.clone(),
                    version: m.item.version.clone(),
                    bytes: m.item.bytes,
                    project_id: m.item.project_id.clone(),
                    game_versions: if m.mc.is_empty() { vec![] } else { vec![m.mc.clone()] },
                    ..Default::default()
                },
                Err(e) => Received { category: Category::of_ext(&ext_of(name)).unwrap_or(Category::Mods), name: name.clone(), bytes, error: Some(format!("{e:#}")), ..Default::default() },
            }
        }
    }
}

/// What each received thing is, and (with `instance_id`) what doesn't fit that instance.
pub async fn inspect(incoming: Vec<Incoming>, instance_id: Option<String>) -> Result<Vec<Received>> {
    let inst = match instance_id {
        Some(id) => Some(instances::get(&id).await?),
        None => None,
    };
    let mut out = Vec::new();
    for i in &incoming {
        let mut r = describe(i).await;
        if let Some(inst) = &inst {
            r.misfits = misfits(r.category, &r.game_versions, &r.loaders, &inst.mc_version, inst.loader.as_str(), &index::loaders_for(inst));
        }
        out.push(r);
    }
    Ok(out)
}

/// What `accept` did.
#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AcceptResult {
    pub added: Vec<String>,
    pub failed: Vec<Failed>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Failed {
    pub name: String,
    pub why: String,
}

/// Puts a received item file into instance `inst`'s game folder. Returns its name there.
fn place_item(inst: &Instance, path: &Path) -> Result<String> {
    let m = read_item_manifest(path)?;
    let game = paths::game_dir(&inst.id);
    let folder = game.join(m.item.category.folder("mods"));
    std::fs::create_dir_all(&folder)?;
    // Unpacked next to where it goes (same drive: moving it is a rename).
    let work = game.join(format!(".resincraft-receive-{}", fsutil::now_ms()));
    let placed = (|| {
        unpack_item(path, &work)?;
        let from = fsutil::safe_join(&work.join(CONTENT), &m.item.key)?;
        if !from.exists() {
            bail!("{} is empty.", m.item.name);
        }
        let key = clean_name(&m.item.key, &m.item.name);
        let dest = crate::content::export::free_path(&folder, &key);
        std::fs::rename(&from, &dest)?;
        // A shader's settings, under the name it has now.
        let txt = fsutil::safe_join(&work.join(CONTENT), &format!("{}.txt", m.item.key))?;
        if txt.is_file() {
            let _ = std::fs::rename(&txt, PathBuf::from(format!("{}.txt", dest.display())));
        }
        Ok(dest.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or(key))
    })();
    let _ = std::fs::remove_dir_all(&work);
    placed
}

/// Adds what the receiver kept to instance `id`: links installed from their source at that version, jars into its
/// mods, packs, shaders and worlds unpacked where they go (beside what's there, under a free name).
pub async fn accept(incoming: Vec<Incoming>, id: String) -> Result<AcceptResult> {
    if let Some(why) = storage::blocker().await {
        bail!(why);
    }
    let inst = instances::get(&id).await?;
    let mut result = AcceptResult::default();
    let mut any_mod = false;
    for i in incoming {
        let (name, done) = match &i {
            Incoming::Link { project_id, version_id } => {
                any_mod = true;
                let name = super::details::details(project_id).await.map(|d| d.hit.title).unwrap_or_else(|_| project_id.clone());
                (name, super::sources::install(&id, project_id, ContentKind::Mod, Some(version_id.clone())).await.map(|_| ()))
            }
            Incoming::File { path, name } if ext_of(name) == "jar" => {
                any_mod = true;
                let folder = index::folder_of(&inst, ContentKind::Mod);
                let (p, n) = (PathBuf::from(path), clean_name(name, "mod.jar"));
                let r = tokio::task::spawn_blocking(move || -> Result<()> {
                    std::fs::create_dir_all(&folder)?;
                    std::fs::copy(&p, crate::content::export::free_path(&folder, &n))?;
                    Ok(())
                })
                .await
                .map_err(anyhow::Error::from)
                .and_then(|r| r);
                (name.clone(), r)
            }
            Incoming::File { path, name } => {
                let (inst2, p) = (inst.clone(), PathBuf::from(path));
                let r = tokio::task::spawn_blocking(move || place_item(&inst2, &p)).await.map_err(anyhow::Error::from).and_then(|r| r);
                (name.clone(), r.map(|_| ()))
            }
        };
        match done {
            Ok(()) => result.added.push(name),
            Err(e) => result.failed.push(Failed { name, why: format!("{e:#}") }),
        }
    }
    if any_mod {
        super::scan::after_install(&id);
    }
    Ok(result)
}

/// Zips a folder's files with names under `prefix` ("" for the zip's top).
fn zip_dir<W: Write + std::io::Seek>(zip: &mut zip::ZipWriter<W>, dir: &Path, prefix: &str) -> Result<()> {
    let mut entries: Vec<_> = std::fs::read_dir(dir)?.flatten().collect();
    entries.sort_by_key(|e| e.file_name());
    for e in entries {
        let name = e.file_name().to_string_lossy().to_string();
        let path = if prefix.is_empty() { name } else { format!("{prefix}/{name}") };
        let t = e.file_type()?;
        if t.is_dir() {
            zip_dir(zip, &e.path(), &path)?;
        } else if t.is_file() {
            let size = e.metadata().map(|m| m.len()).unwrap_or(0);
            zip.start_file(path.as_str(), backup::options_for(&path, size))?;
            std::io::copy(&mut std::fs::File::open(e.path())?, zip)?;
        }
    }
    Ok(())
}

/// Turns an item file back into a plain zip at `dest` (blocking): a pack or shader that was a zip is that zip again;
/// a world is a zip with its folder inside, as worlds are shared; an unzipped pack, its files at the top.
fn item_to_zip(path: &Path, dest: &Path) -> Result<()> {
    let m = read_item_manifest(path)?;
    // Unpacked beside where the zip goes.
    let work = dest.parent().unwrap_or(Path::new(".")).join(format!(".resincraft-unzip-{}", fsutil::now_ms()));
    let made = (|| {
        unpack_item(path, &work)?;
        let from = fsutil::safe_join(&work.join(CONTENT), &m.item.key)?;
        let tmp = dest.with_extension("part");
        if from.is_file() {
            std::fs::copy(&from, &tmp)?;
        } else {
            let mut zip = zip::ZipWriter::new(std::io::BufWriter::new(std::fs::File::create(&tmp)?));
            let top = if m.item.category == Category::Worlds { clean_name(&m.item.key, "world") } else { String::new() };
            zip_dir(&mut zip, &from, &top)?;
            zip.finish()?.flush()?;
        }
        let _ = std::fs::remove_file(dest);
        std::fs::rename(&tmp, dest)?;
        Ok(())
    })();
    let _ = std::fs::remove_dir_all(&work);
    made
}

/// Saves a received pack, shader or world file as a plain zip, asking where (Downloads by default). None if
/// cancelled.
pub async fn save_zip(path: String, name: String) -> Result<Option<String>> {
    let stem = clean_name(name.rsplit_once('.').map(|(s, _)| s).unwrap_or(&name), "ResinCraft");
    let default = shell::downloads_dir().join(format!("{stem}.zip"));
    let title = tr!("send.saveZip", "Save as a zip").to_string();
    let Some(dest) = shell::save_file(&title, &default, &[("Zip", &["zip"])]).await? else { return Ok(None) };
    let (p, d) = (PathBuf::from(path), dest.clone());
    tokio::task::spawn_blocking(move || item_to_zip(&p, &d)).await??;
    let _ = shell::reveal(&dest);
    Ok(Some(dest.to_string_lossy().to_string()))
}

/// `share:*` requests.
pub async fn handle(channel: &str, args: Args) -> Result<Value> {
    match channel {
        "share:instanceContents" => json(instance_contents(&args.get::<String>(0)?).await?),
        "share:packItems" => json(pack_items(args.get::<String>(0)?, args.get(1)?).await?),
        "share:inspect" => json(inspect(args.get(0)?, args.get(1)?).await?),
        "share:accept" => json(accept(args.get(0)?, args.get::<String>(1)?).await?),
        "share:saveZip" => json(save_zip(args.get::<String>(0)?, args.get::<String>(1)?).await?),
        _ => bail!("Unknown request: {channel}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(category: Category, key: &str) -> SentItem {
        SentItem { category, key: key.into(), name: key.into(), ..Default::default() }
    }

    fn sample() -> Vec<SentItem> {
        vec![
            item(Category::Mods, "sodium.jar"),
            item(Category::Mods, "old.jar.disabled"),
            item(Category::Resourcepacks, "Faithful.zip"),
            item(Category::Shaders, "BSL.zip"),
            item(Category::Worlds, "Survival"),
            item(Category::Worlds, "Creative"),
            item(Category::Config, "config"),
            item(Category::Config, "options.txt"),
        ]
    }

    #[test]
    fn everything_but_worlds_goes_by_default() {
        let items = sample();
        let sel = default_selection(&items);
        let keys: Vec<&str> = picked(&items, &sel).iter().map(|i| i.key.as_str()).collect();
        assert_eq!(keys, ["sodium.jar", "old.jar.disabled", "Faithful.zip", "BSL.zip", "config", "options.txt"]);
        // Every category is in it, worlds empty: ticking one there is adding to a list that's already there.
        assert_eq!(sel.len(), CATEGORIES.len());
        assert!(sel[&Category::Worlds].is_empty());
    }

    #[test]
    fn a_selection_picks_only_what_it_names() {
        let items = sample();
        let mut sel = Selection::new();
        sel.insert(Category::Mods, vec!["sodium.jar".into(), "gone.jar".into()]);
        sel.insert(Category::Worlds, vec!["Creative".into()]);
        let keys: Vec<&str> = picked(&items, &sel).iter().map(|i| i.key.as_str()).collect();
        assert_eq!(keys, ["sodium.jar", "Creative"]);
        // A key in another category's list doesn't count.
        let mut wrong = Selection::new();
        wrong.insert(Category::Shaders, vec!["sodium.jar".into()]);
        assert!(picked(&items, &wrong).is_empty());
        assert!(picked(&items, &Selection::new()).is_empty());
    }

    #[test]
    fn mods_with_a_source_go_as_a_link_to_their_version() {
        let mut m = item(Category::Mods, "sodium.jar");
        assert_eq!(plan(&m), Plan::AsIs);
        m.project_id = Some("AANobbMI".into());
        assert_eq!(plan(&m), Plan::AsIs, "no version: the jar");
        m.version_id = Some("abc".into());
        assert_eq!(plan(&m), Plan::Link { project_id: "AANobbMI".into(), version_id: "abc".into() });
        m.project_id = Some("cf:394468".into());
        assert!(matches!(plan(&m), Plan::Link { .. }));
        m.project_id = Some("gh:owner/repo".into());
        assert!(matches!(plan(&m), Plan::Link { .. }));
        // Horizon's registry isn't a source a friend's launcher installs from here.
        m.project_id = Some("hz:thing".into());
        assert_eq!(plan(&m), Plan::AsIs);
    }

    #[test]
    fn packs_shaders_and_worlds_have_their_own_files() {
        assert_eq!(plan(&item(Category::Resourcepacks, "Faithful.zip")), Plan::Pack("resinrp"));
        assert_eq!(plan(&item(Category::Shaders, "BSL.zip")), Plan::Pack("resinshader"));
        assert_eq!(plan(&item(Category::Worlds, "Survival")), Plan::Pack("rcworld"));
        assert_eq!(plan(&item(Category::Config, "config")), Plan::No);
        // A resource pack from Modrinth still goes as its file.
        let mut rp = item(Category::Resourcepacks, "Faithful.zip");
        rp.project_id = Some("abc".into());
        rp.version_id = Some("def".into());
        assert_eq!(plan(&rp), Plan::Pack("resinrp"));
        for ext in ["resinrp", "resinshader", "rcworld"] {
            assert_eq!(Category::of_ext(ext).and_then(Category::ext), Some(ext));
        }
        assert_eq!(Category::of_ext("RESINRP"), Some(Category::Resourcepacks));
        assert_eq!(Category::of_ext("zip"), None);
    }

    #[test]
    fn long_names_keep_their_extension() {
        let long = format!("{}.jar", "a".repeat(120));
        let clean = clean_name(&long, "mod.jar");
        assert!(clean.ends_with(".jar") && clean.len() == 84, "{clean}");
        assert_eq!(clean_name("My: World?", "world"), "My_ World_");
        assert_eq!(clean_name("Faithful 32x - 1.20.1.zip", "x"), "Faithful 32x - 1.20.1.zip");
        assert_eq!(clean_name("...", "fallback"), "fallback");
    }

    #[test]
    fn misfits_name_the_version_and_loader() {
        let v = |s: &[&str]| s.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        let fabric = v(&["fabric"]);
        assert!(misfits(Category::Mods, &v(&["1.20.1"]), &v(&["fabric"]), "1.20.1", "fabric", &fabric).is_empty());
        let m = misfits(Category::Mods, &v(&["1.21"]), &v(&["forge", "minecraft"]), "1.20.1", "fabric", &fabric);
        assert_eq!(m.iter().map(|x| x.what).collect::<Vec<_>>(), ["mc", "loader"]);
        assert_eq!(m[1].made_for, ["forge"]);
        // Quilt loads Fabric mods.
        assert!(misfits(Category::Mods, &[], &v(&["fabric"]), "1.20.1", "quilt", &v(&["quilt", "fabric"])).is_empty());
        // Unknown lists aren't held against it; a world only by its version; packs never.
        assert!(misfits(Category::Mods, &[], &[], "1.20.1", "fabric", &fabric).is_empty());
        assert_eq!(misfits(Category::Worlds, &v(&["1.21"]), &[], "1.20.1", "fabric", &fabric)[0].what, "mc");
        assert!(misfits(Category::Resourcepacks, &v(&["1.21"]), &v(&["forge"]), "1.20.1", "fabric", &fabric).is_empty());
    }

    #[test]
    fn instance_listing_finds_each_category() {
        let dir = std::env::temp_dir().join(format!("rc-send-list-{}", fsutil::now_ms()));
        let w = |p: &str, b: &[u8]| {
            let f = dir.join(p);
            std::fs::create_dir_all(f.parent().unwrap()).unwrap();
            std::fs::write(f, b).unwrap();
        };
        w("mods/sodium.jar", b"jar");
        w("mods/off.jar.disabled", b"jar");
        w("mods/readme.txt", b"no");
        w("resourcepacks/Faithful.zip", b"zip");
        w("resourcepacks/Loose/pack.mcmeta", b"{}");
        w("shaderpacks/BSL.zip", b"zip");
        w("shaderpacks/BSL.zip.txt", b"settings");
        w("saves/Survival/level.dat", b"dat");
        w("saves/NotAWorld/x", b"x");
        w("config/a.toml", b"a=1");
        w("options.txt", b"fov:1");
        let mut idx = index::ContentIndex::new();
        idx.insert("mod/sodium.jar".into(), index::IndexEntry { project_id: "AANobbMI".into(), version_id: "v1".into(), version_number: "0.5.11".into(), title: "Sodium".into(), ..Default::default() });
        let items = list_items(&dir, "mods", &idx, &HashMap::new());
        let keys: Vec<(Category, &str)> = items.iter().map(|i| (i.category, i.key.as_str())).collect();
        assert_eq!(
            keys,
            [
                (Category::Mods, "off.jar.disabled"),
                (Category::Mods, "sodium.jar"),
                (Category::Resourcepacks, "Faithful.zip"),
                (Category::Resourcepacks, "Loose"),
                (Category::Shaders, "BSL.zip"),
                (Category::Worlds, "Survival"),
                (Category::Config, "config"),
                (Category::Config, "options.txt"),
            ]
        );
        let sodium = &items[1];
        assert_eq!((sodium.name.as_str(), sodium.version.as_deref()), ("Sodium", Some("0.5.11")));
        assert!(matches!(plan(sodium), Plan::Link { .. }));
        assert_eq!(plan(&items[0]), Plan::AsIs);
        // A shader's settings file goes along with it.
        let contents = InstanceContents { mc: "1.20.1".into(), loader: "fabric".into(), mods_folder: "mods".into(), defaults: default_selection(&items), items: items.clone() };
        let mut entries = Vec::new();
        item_entries(&dir, &contents, &items[4], "x", &mut entries);
        let names: Vec<&str> = entries.iter().map(|e| e.1.as_str()).collect();
        assert_eq!(names, ["x/shaderpacks/BSL.zip", "x/shaderpacks/BSL.zip.txt"]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_item_file_round_trips_and_unzips() {
        let dir = std::env::temp_dir().join(format!("rc-send-item-{}", fsutil::now_ms()));
        let world = dir.join("game/saves/My World");
        std::fs::create_dir_all(world.join("region")).unwrap();
        std::fs::write(world.join("level.dat"), b"dat").unwrap();
        std::fs::write(world.join("region/r.0.0.mca"), b"mca").unwrap();
        let item = SentItem { category: Category::Worlds, key: "My World".into(), name: "My World".into(), folder: true, ..Default::default() };
        let manifest = ItemManifest { format: ITEM_FORMAT.into(), version: ITEM_VERSION, item: item.clone(), mc: "1.20.1".into(), loader: "fabric".into(), ..Default::default() };
        let files: Vec<Entry> = vec![(world.join("level.dat"), "content/My World/level.dat".into(), 3), (world.join("region/r.0.0.mca"), "content/My World/region/r.0.0.mca".into(), 3)];
        // Zip here (the PRAR stand-in can't pack); the reader takes either.
        let file = dir.join("My World.rcworld");
        write_item_zip(&file, &files, &serde_json::to_string(&manifest).unwrap(), &AtomicBool::new(false), &AtomicU64::new(0)).unwrap();
        let read = read_item_manifest(&file).unwrap();
        assert_eq!(read.item, item);
        assert_eq!(read.mc, "1.20.1");
        let zip_path = dir.join("out.zip");
        item_to_zip(&file, &zip_path).unwrap();
        let zip = zip::ZipArchive::new(std::fs::File::open(&zip_path).unwrap()).unwrap();
        let mut names: Vec<&str> = zip.file_names().collect();
        names.sort();
        assert_eq!(names, ["My World/level.dat", "My World/region/r.0.0.mca"]);
        // Not an item file.
        assert!(read_item_manifest(&zip_path).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
