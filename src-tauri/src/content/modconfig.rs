//! Mod settings (`content:modConfigs`): which of an instance's config files belong to which mod, for the Mod settings
//! panel (src/renderer/src/components/ModSettings.tsx). A file matches a mod when its folder or file name under
//! `config/` starts with the mod's id or name: `config/sodium-options.json` is Sodium's, `config/jei/jei-client.ini`
//! is JEI's. The panel reads and writes the files itself (files:readText / files:writeText).

use std::collections::BTreeMap;
use std::path::Path;

use anyhow::Result;
use serde::Serialize;

use super::index::folder_of;
use super::jarmeta::{read_jar, JarMeta};
use crate::core::types::ContentKind;
use crate::core::{instances, paths};

/// Config files the panel can show: the formats its form editor reads (anything else is left to the File manager).
const EDITABLE: [&str; 9] = ["json", "json5", "toml", "properties", "cfg", "ini", "yaml", "yml", "txt"];
/// How deep under `config/` files are looked for, and how many at most.
const MAX_DEPTH: usize = 5;
const MAX_FILES: usize = 4000;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModConfig {
    /// The mod's main id (the first one its jar names).
    pub mod_id: String,
    /// Every id the jar names (a jar built for several loaders can name more than one).
    pub ids: Vec<String>,
    pub title: String,
    /// The jar in the mods folder.
    pub jar: String,
    pub enabled: bool,
    /// Its config files, relative to the instance's game folder (`config/…`).
    pub files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModConfigs {
    pub mods: Vec<ModConfig>,
    /// Config files no installed mod matched.
    pub other: Vec<String>,
}

/// Lowercase letters and digits only: "Xaero's_Minimap" → "xaerosminimap".
fn norm(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// The mod a folder or file name belongs to: the longest run of its leading words that is a mod's id or name.
/// "create-client" → create, "sodium-extra-options" → sodium-extra before sodium.
fn owner(name: &str, keys: &BTreeMap<String, usize>) -> Option<usize> {
    let words: Vec<String> = name.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).map(|w| w.to_lowercase()).collect();
    (1..=words.len()).rev().find_map(|n| {
        let key = words[..n].concat();
        // A short first word alone ("mc", "ui") says too little.
        if key.len() < 3 && n < words.len() {
            return None;
        }
        keys.get(&key).copied()
    })
}

/// Sorts config files (relative to `config/`) to the mods that own them. `mods` is each jar's file name, whether it
/// is on, and its metadata.
pub fn match_files(mods: &[(String, bool, JarMeta)], files: &[String]) -> ModConfigs {
    // Ids first, then names: an id names one mod, a name can be shared.
    let mut keys: BTreeMap<String, usize> = BTreeMap::new();
    for (i, (_, _, meta)) in mods.iter().enumerate() {
        for id in &meta.ids {
            let k = norm(id);
            if k.len() >= 2 && !super::moddeps::builtin(id) {
                keys.entry(k).or_insert(i);
            }
        }
    }
    for (i, (_, _, meta)) in mods.iter().enumerate() {
        if let Some(name) = &meta.name {
            let k = norm(name);
            if k.len() >= 3 {
                keys.entry(k).or_insert(i);
            }
        }
    }
    let mut owned: Vec<Vec<String>> = vec![Vec::new(); mods.len()];
    let mut other = Vec::new();
    for rel in files {
        let parts: Vec<&str> = rel.split('/').collect();
        let file = parts[parts.len() - 1];
        let stem = file.rsplit_once('.').map_or(file, |(s, _)| s);
        // Its folder right under config/ first ("config/jei/…"), then its own name.
        let hit = if parts.len() > 1 { owner(parts[0], &keys) } else { None }.or_else(|| owner(stem, &keys));
        let path = format!("config/{rel}");
        match hit {
            Some(i) => owned[i].push(path),
            None => other.push(path),
        }
    }
    let mut out: Vec<ModConfig> = mods
        .iter()
        .zip(owned)
        .filter(|(_, files)| !files.is_empty())
        .map(|((jar, enabled, meta), files)| ModConfig {
            mod_id: meta.ids.first().cloned().unwrap_or_default(),
            ids: meta.ids.clone(),
            title: meta.name.clone().unwrap_or_else(|| meta.ids.first().cloned().unwrap_or_else(|| jar.clone())),
            jar: jar.clone(),
            enabled: *enabled,
            files,
        })
        .collect();
    out.sort_by_key(|m| m.title.to_lowercase());
    ModConfigs { mods: out, other }
}

/// The config files under `dir`, relative to it with `/`, in name order.
fn config_files(dir: &Path) -> Vec<String> {
    fn walk(dir: &Path, prefix: &str, depth: usize, out: &mut Vec<String>) {
        let Ok(entries) = std::fs::read_dir(dir) else { return };
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());
        for e in entries {
            if out.len() >= MAX_FILES {
                return;
            }
            let name = e.file_name().to_string_lossy().into_owned();
            let rel = if prefix.is_empty() { name.clone() } else { format!("{prefix}/{name}") };
            let Ok(kind) = e.file_type() else { continue };
            if kind.is_dir() {
                if depth < MAX_DEPTH && !name.starts_with('.') {
                    walk(&e.path(), &rel, depth + 1, out);
                }
            } else if kind.is_file() {
                let ext = name.rsplit_once('.').map(|(_, x)| x.to_lowercase()).unwrap_or_default();
                if EDITABLE.contains(&ext.as_str()) {
                    out.push(rel);
                }
            }
        }
    }
    let mut out = Vec::new();
    walk(dir, "", 1, &mut out);
    out
}

/// An instance's mods with config files, and the config files no mod matched.
pub async fn mod_configs(instance_id: &str) -> Result<ModConfigs> {
    let inst = instances::get(instance_id).await?;
    let mods_dir = folder_of(&inst, ContentKind::Mod);
    let config = paths::game_dir(&inst.id).join("config");
    Ok(tokio::task::spawn_blocking(move || {
        let mut jars: Vec<(String, bool, JarMeta)> = std::fs::read_dir(&mods_dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let name = e.file_name().to_string_lossy().into_owned();
                let l = name.to_lowercase();
                let enabled = l.ends_with(".jar");
                (enabled || l.ends_with(".jar.disabled")).then(|| {
                    let meta = read_jar(&e.path());
                    (name, enabled, meta)
                })
            })
            .filter(|(_, _, m)| !m.ids.is_empty())
            .collect();
        // Mods that are on claim their files before a disabled copy does.
        jars.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        match_files(&jars, &config_files(&config))
    })
    .await?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn jar(file: &str, ids: &[&str], name: &str) -> (String, bool, JarMeta) {
        (file.to_string(), true, JarMeta { ids: ids.iter().map(|s| s.to_string()).collect(), name: Some(name.to_string()), version: None })
    }

    #[test]
    fn files_go_to_the_mod_whose_id_or_name_they_start_with() {
        let mods = vec![
            jar("sodium.jar", &["sodium"], "Sodium"),
            jar("sodium-extra.jar", &["sodium-extra"], "Sodium Extra"),
            jar("create.jar", &["create"], "Create"),
            jar("jei.jar", &["jei"], "Just Enough Items"),
            jar("xaero.jar", &["xaerominimap"], "Xaero's Minimap"),
            jar("hud.jar", &["resinhud"], "Resin HUD"),
            jar("api.jar", &["fabric-api"], "Fabric API"),
        ];
        let files: Vec<String> = [
            "sodium-options.json",
            "sodium-extra-options.json",
            "create-client.toml",
            "create-common.toml",
            "jei/jei-client.ini",
            "xaerominimap.txt",
            "ResinHUD.json",
            "fabric/indigo-renderer.properties",
            "mc-something.toml",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        let out = match_files(&mods, &files);
        let of = |id: &str| out.mods.iter().find(|m| m.mod_id == id).map(|m| m.files.clone()).unwrap_or_default();
        assert_eq!(of("sodium"), vec!["config/sodium-options.json"]);
        assert_eq!(of("sodium-extra"), vec!["config/sodium-extra-options.json"]);
        assert_eq!(of("create"), vec!["config/create-client.toml", "config/create-common.toml"]);
        assert_eq!(of("jei"), vec!["config/jei/jei-client.ini"]);
        assert_eq!(of("xaerominimap"), vec!["config/xaerominimap.txt"]);
        assert_eq!(of("resinhud"), vec!["config/ResinHUD.json"]);
        assert!(of("fabric-api").is_empty());
        assert_eq!(out.other, vec!["config/fabric/indigo-renderer.properties", "config/mc-something.toml"]);
        // Sorted by title; mods without files aren't listed.
        let titles: Vec<&str> = out.mods.iter().map(|m| m.title.as_str()).collect();
        assert_eq!(titles, vec!["Create", "Just Enough Items", "Resin HUD", "Sodium", "Sodium Extra", "Xaero's Minimap"]);
    }

    #[test]
    fn a_name_matches_when_the_id_does_not() {
        let mods = vec![jar("ss.jar", &["sereneseasons"], "Serene Seasons"), jar("xm.jar", &["xm"], "Xaero's World Map")];
        let out = match_files(&mods, &["serene-seasons/seasons.toml".into(), "xaerosworldmap.txt".into(), "xm.json".into()]);
        assert_eq!(out.mods[0].files, vec!["config/serene-seasons/seasons.toml"]);
        assert_eq!(out.mods[1].files, vec!["config/xaerosworldmap.txt", "config/xm.json"]);
        assert!(out.other.is_empty());
    }

    #[test]
    fn config_files_are_found_in_subfolders() {
        let dir = std::env::temp_dir().join(format!("rc-modconfig-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("jei")).unwrap();
        std::fs::write(dir.join("a.toml"), "x = 1").unwrap();
        std::fs::write(dir.join("jei/jei-client.ini"), "[a]\nb=1").unwrap();
        std::fs::write(dir.join("picture.png"), [0u8]).unwrap();
        assert_eq!(config_files(&dir), vec!["a.toml", "jei/jei-client.ini"]);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
