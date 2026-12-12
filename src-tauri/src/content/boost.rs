//! Resin Boost: a one-click set of mods we picked ourselves (boost.json), in groups the player ticks
//! (speed, looks, handy, pvp, skyblock). A pick in two ticked groups is added once. Each pick is checked against the instance first: no build for its version and
//! loader, already there, or can't run next to a mod that's there means it's skipped, with the reason.
//! What Boost added is remembered (resin-boost.json in the instance folder) so it can be taken out again.

use std::collections::BTreeSet;
use std::path::Path;

use anyhow::Result;
use serde::{Deserialize, Serialize};

use super::dupes::{self, InstallManyResult, ModPick};
use super::index::{load_index, ContentIndex};
use super::moddeps::own_links_of;
use crate::core::types::{source_of, ContentKind, ContentSource, Instance, LoaderType};
use crate::core::{instances, paths};

const LIST: &str = include_str!("boost.json");

#[derive(Debug, Clone, Deserialize)]
struct List {
    groups: Vec<Group>,
}

#[derive(Debug, Clone, Deserialize)]
struct Group {
    key: String,
    items: Vec<Item>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Item {
    id: String,
    title: String,
    #[serde(default)]
    mod_ids: Vec<String>,
    #[serde(default)]
    conflicts: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BoostPick {
    pub id: String,
    pub title: String,
    pub group: String,
}

/// Why a pick is left out: `noBuild` (nothing for this version and loader, or not released yet), `have`
/// (already there), `clash` (can't run next to `with`), `noLoader` (vanilla or a loader with no mods).
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BoostSkip {
    pub id: String,
    pub title: String,
    pub group: String,
    pub reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub with: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BoostPlan {
    pub add: Vec<BoostPick>,
    pub skip: Vec<BoostSkip>,
    /// Project ids Boost added earlier and that are still there.
    pub installed: Vec<String>,
}

fn list() -> List {
    serde_json::from_str(LIST).expect("boost.json is valid")
}

/// The group keys, in order (for the UI).
pub fn groups() -> Vec<String> {
    list().groups.into_iter().map(|g| g.key).collect()
}

fn record_file(id: &str) -> std::path::PathBuf {
    paths::instance_dir(id).join("resin-boost.json")
}

async fn record(id: &str) -> BTreeSet<String> {
    let text = tokio::fs::read_to_string(record_file(id)).await.unwrap_or_default();
    serde_json::from_str(&text).unwrap_or_default()
}

async fn save_record(id: &str, ids: &BTreeSet<String>) -> Result<()> {
    if ids.is_empty() {
        let _ = tokio::fs::remove_file(record_file(id)).await;
        return Ok(());
    }
    tokio::fs::write(record_file(id), serde_json::to_vec_pretty(ids)?).await?;
    Ok(())
}

/// Mod ids of the jars that are on in a mods folder (lower case).
fn mod_ids_in(dir: &Path) -> BTreeSet<String> {
    super::clash::jar_names(dir).iter().flat_map(|f| own_links_of(&dir.join(f)).ids).map(|i| i.to_lowercase()).collect()
}

/// What decides a pick before asking the site: the loader, copies already there and conflicts. `None` = ask
/// the site whether it has a build.
fn pre_check(item: &Item, inst: &Instance, have_ids: &BTreeSet<String>, have_projects: &BTreeSet<String>) -> Option<(String, Option<String>)> {
    if matches!(inst.loader, LoaderType::Vanilla | LoaderType::Horizon) {
        return Some(("noLoader".into(), None));
    }
    if have_projects.contains(&item.id) || item.mod_ids.iter().any(|m| have_ids.contains(&m.to_lowercase())) {
        return Some(("have".into(), None));
    }
    if inst.optifine.is_some() && item.conflicts.iter().any(|c| c == "optifine") {
        return Some(("clash".into(), Some("OptiFine".into())));
    }
    item.conflicts.iter().find(|c| have_ids.contains(&c.to_lowercase())).map(|c| ("clash".into(), Some(c.clone())))
}

/// Whether the site has a build of `id` for this instance.
async fn has_build(id: &str, inst: &Instance) -> bool {
    match source_of(id) {
        ContentSource::Github => super::github::versions_for(id, Some(&inst.id)).await.map(|v| v.iter().any(|v| !v.loaders.is_empty())).unwrap_or(false),
        _ => super::modrinth::versions_for(id, Some(inst)).await.map(|v| !v.is_empty()).unwrap_or(false),
    }
}

fn projects_in(idx: &ContentIndex) -> BTreeSet<String> {
    idx.iter().filter(|(k, _)| k.starts_with("mod/")).map(|(_, e)| e.project_id.clone()).collect()
}

/// What Boost would add to the instance for the ticked `groups`, and what it leaves out and why.
pub async fn plan(instance_id: &str, groups: &[String]) -> Result<BoostPlan> {
    let inst = instances::get(instance_id).await?;
    let have_ids = mod_ids_in(&paths::game_dir(instance_id).join("mods"));
    let idx = load_index(instance_id).await;
    let have_projects = projects_in(&idx);
    let mut out = BoostPlan::default();
    let mut ask = Vec::new();
    let mut seen = BTreeSet::new();
    for g in list().groups.into_iter().filter(|g| groups.contains(&g.key)) {
        for item in g.items {
            if !seen.insert(item.id.clone()) {
                continue;
            }
            match pre_check(&item, &inst, &have_ids, &have_projects) {
                Some((reason, with)) => out.skip.push(BoostSkip { id: item.id, title: item.title, group: g.key.clone(), reason, with }),
                None => ask.push((g.key.clone(), item)),
            }
        }
    }
    let found = futures::future::join_all(ask.iter().map(|(_, item)| has_build(&item.id, &inst))).await;
    for ((group, item), ok) in ask.into_iter().zip(found) {
        if ok {
            out.add.push(BoostPick { id: item.id, title: item.title, group });
        } else {
            out.skip.push(BoostSkip { id: item.id, title: item.title, group, reason: "noBuild".into(), with: None });
        }
    }
    let rec = record(instance_id).await;
    out.installed = rec.into_iter().filter(|p| have_projects.contains(p)).collect();
    Ok(out)
}

/// Installs what `plan` would add, as one task, and remembers it.
pub async fn install(instance_id: &str, groups: &[String]) -> Result<InstallManyResult> {
    let p = plan(instance_id, groups).await?;
    let picks: Vec<ModPick> = p
        .add
        .iter()
        .map(|a| ModPick { id: a.id.clone(), kind: ContentKind::Mod, title: a.title.clone(), author: String::new(), slug: String::new(), version_id: None })
        .collect();
    if picks.is_empty() {
        return Ok(InstallManyResult::default());
    }
    let result = dupes::install_many(instance_id, picks, Vec::new()).await?;
    let mut rec = record(instance_id).await;
    rec.extend(result.installed.iter().cloned());
    save_record(instance_id, &rec).await?;
    Ok(result)
}

/// Takes out every mod Boost added that's still there (to the Recycle Bin, like removing it by hand).
pub async fn remove(instance_id: &str) -> Result<usize> {
    let rec = record(instance_id).await;
    let idx = load_index(instance_id).await;
    let mut n = 0;
    for (key, entry) in &idx {
        let Some(file) = key.strip_prefix("mod/") else { continue };
        if !rec.contains(&entry.project_id) {
            continue;
        }
        // The file may be off (.disabled); remove whichever is there.
        let mods = paths::game_dir(instance_id).join("mods");
        let name = if mods.join(file).exists() { file.to_string() } else { format!("{file}.disabled") };
        if super::modrinth::remove_content(instance_id, ContentKind::Mod, &name).await.is_ok() {
            n += 1;
        }
    }
    save_record(instance_id, &BTreeSet::new()).await?;
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn inst(loader: LoaderType, optifine: bool) -> Instance {
        let mut i: Instance = serde_json::from_value(serde_json::json!({
            "id": "t", "name": "t", "mcVersion": "1.21.1", "loader": loader.as_str(), "loaderVersion": "0.16.10", "color": "#fff", "createdAt": 0
        }))
        .unwrap();
        if optifine {
            i.optifine = Some(crate::core::types::OptifineRef { version: "HD_U_J1".into(), file: "OptiFine.jar".into() });
        }
        i
    }

    fn item(id: &str, mods: &[&str], conflicts: &[&str]) -> Item {
        Item { id: id.into(), title: id.into(), mod_ids: mods.iter().map(|s| s.to_string()).collect(), conflicts: conflicts.iter().map(|s| s.to_string()).collect() }
    }

    #[test]
    fn the_list_reads_and_has_its_groups() {
        assert_eq!(groups(), ["speed", "looks", "handy", "pvp", "skyblock"]);
        for g in list().groups {
            let ids: BTreeSet<_> = g.items.iter().map(|i| i.id.clone()).collect();
            assert_eq!(ids.len(), g.items.len(), "no pick listed twice in {}", g.key);
            assert!(g.items.iter().all(|i| !i.mod_ids.is_empty()), "every pick in {} says its mod ids", g.key);
        }
    }

    #[test]
    fn picks_are_skipped_for_the_right_reason() {
        let sodium = item("AANobbMI", &["sodium"], &["optifine", "embeddium"]);
        let none = BTreeSet::new();
        assert_eq!(pre_check(&sodium, &inst(LoaderType::Fabric, false), &none, &none), None);
        assert_eq!(pre_check(&sodium, &inst(LoaderType::Vanilla, false), &none, &none).unwrap().0, "noLoader");
        let have: BTreeSet<String> = ["sodium".to_string()].into();
        assert_eq!(pre_check(&sodium, &inst(LoaderType::Fabric, false), &have, &none).unwrap().0, "have");
        let projects: BTreeSet<String> = ["AANobbMI".to_string()].into();
        assert_eq!(pre_check(&sodium, &inst(LoaderType::Fabric, false), &none, &projects).unwrap().0, "have");
        assert_eq!(pre_check(&sodium, &inst(LoaderType::Fabric, true), &none, &none), Some(("clash".into(), Some("OptiFine".into()))));
        let emb: BTreeSet<String> = ["embeddium".to_string()].into();
        assert_eq!(pre_check(&sodium, &inst(LoaderType::Neoforge, false), &emb, &none), Some(("clash".into(), Some("embeddium".into()))));
    }
}
