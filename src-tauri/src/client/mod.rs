//! ResinCraft Client (the Client page, src/renderer/src/pages/Client.tsx): our own client mods, Resin HUD
//! (`gh:ResinCoreAI/ResinHUD`) and Resin Tweaks (`gh:ResinCoreAI/ResinTweaks`), set up once for every game.
//!
//! - The client is off until the player turns it on (the Client page's switch). While it's on, every Fabric, Quilt,
//!   Forge and NeoForge instance gets both mods before its game starts (where they have a file for its Minecraft and
//!   loader, from GitHub releases or the account's Dev build, as content/cosmetics.rs does), unless the instance's
//!   switch (`resinClient`) is off. Mods the client added are taken out again when it's turned off; ones the player
//!   added themselves stay.
//! - One profile for all games (client.json in the data folder): values by dotted path, as the mods' own config files
//!   name them (`elements.fps.x`, `zoom.level`). At launch, and at once for games already running (the mods read their
//!   file again within a second), the profile is written into `config/resinhud.json` and `config/resintweaks.json` in
//!   place, so the mods' comments and anything the profile doesn't set stay.
//! - What the player changes in game (Right Shift in Resin HUD, or the files) is read back when the game closes.

pub mod jsonc;

use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use anyhow::Result;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::content::index::{load_index, remove_project_files, save_index};
use crate::core::events::Task;
use crate::core::fsutil::{read_json, write_json};
use crate::core::router::Args;
use crate::core::types::{ContentKind, Instance, LoaderType};
use crate::core::{instances, paths};
use crate::tr;

pub const HUD: &str = "gh:ResinCoreAI/ResinHUD";
pub const TWEAKS: &str = "gh:ResinCoreAI/ResinTweaks";
const PROFILE_FILE: &str = "client.json";
/// Each mod: its project, its config file in the game folder, and the profile's part for it.
const MODS: [(&str, &str, Part); 2] = [(HUD, "config/resinhud.json", Part::Hud), (TWEAKS, "config/resintweaks.json", Part::Tweaks)];
/// How long a Minecraft version and loader without a file waits before GitHub is asked again.
const RETRY_AFTER: Duration = Duration::from_secs(6 * 3600);

#[derive(Clone, Copy, PartialEq, Eq)]
enum Part {
    Hud,
    Tweaks,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    /// The Client page's switch. Off until the player turns it on (a profile without it, or no profile, is off).
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub hud: BTreeMap<String, Value>,
    #[serde(default)]
    pub tweaks: BTreeMap<String, Value>,
    /// The mods the client added, by instance id (taken out again when the client or the instance's switch is off).
    #[serde(default)]
    pub added: BTreeMap<String, Vec<String>>,
}

impl Default for Profile {
    fn default() -> Self {
        Profile { enabled: false, hud: BTreeMap::new(), tweaks: BTreeMap::new(), added: BTreeMap::new() }
    }
}

impl Profile {
    fn part(&self, p: Part) -> &BTreeMap<String, Value> {
        match p {
            Part::Hud => &self.hud,
            Part::Tweaks => &self.tweaks,
        }
    }
    fn part_mut(&mut self, p: Part) -> &mut BTreeMap<String, Value> {
        match p {
            Part::Hud => &mut self.hud,
            Part::Tweaks => &mut self.tweaks,
        }
    }
}

fn lock() -> &'static tokio::sync::Mutex<()> {
    static L: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();
    L.get_or_init(Default::default)
}

pub async fn profile() -> Profile {
    read_json(&paths::root().join(PROFILE_FILE)).await.unwrap_or_default()
}

async fn save(p: &Profile) -> Result<()> {
    write_json(&paths::root().join(PROFILE_FILE), p).await
}

/// The loaders the mods are made for.
pub fn supported(inst: &Instance) -> bool {
    matches!(inst.loader, LoaderType::Fabric | LoaderType::Quilt | LoaderType::Forge | LoaderType::Neoforge)
}

/// Whether this instance gets the client: the client is on, and the instance's switch isn't off. The instance's switch
/// (None until set) only matters once the client is on, so nothing is added while the Client page's switch is off.
pub fn wanted(inst: &Instance, p: &Profile) -> bool {
    p.enabled && inst.resin_client.unwrap_or(true) && supported(inst)
}

fn is(project_id: &str, ours: &str) -> bool {
    project_id.eq_ignore_ascii_case(ours)
}

fn misses() -> &'static Mutex<HashMap<String, Instant>> {
    static M: OnceLock<Mutex<HashMap<String, Instant>>> = OnceLock::new();
    M.get_or_init(Mutex::default)
}

/// Writes the profile's values into a game folder's config files (only the parts that have values).
async fn write_configs(game_dir: &Path, p: &Profile) -> Result<()> {
    for (_, file, part) in MODS {
        let values: Vec<(String, Value)> = p.part(part).iter().map(|(k, v)| (k.clone(), v.clone())).collect();
        if values.is_empty() {
            continue;
        }
        let path = game_dir.join(file);
        let text = tokio::fs::read_to_string(&path).await.unwrap_or_default();
        let new = jsonc::set_paths(&text, &values)?;
        if new != text {
            if let Some(dir) = path.parent() {
                tokio::fs::create_dir_all(dir).await?;
            }
            tokio::fs::write(&path, new).await?;
        }
    }
    Ok(())
}

/// Before a game starts: adds the mods (or takes out the ones the client added, when it's off for this game) and
/// writes the settings. Lines for the game's log (text, whether it's a warning).
pub async fn before_launch(inst: &Instance) -> Vec<(String, bool)> {
    let _g = lock().lock().await;
    let mut p = profile().await;
    let mut lines = Vec::new();
    let mut idx = load_index(&inst.id).await;
    if !wanted(inst, &p) {
        let Some(added) = p.added.remove(&inst.id) else { return lines };
        for project in &added {
            let found = idx.values().find(|e| is(&e.project_id, project)).map(|e| e.project_id.clone());
            if let Some(id) = found {
                if let Err(e) = remove_project_files(inst, ContentKind::Mod, &id, &mut idx).await {
                    lines.push((format!("ResinCraft Client: {project} couldn't be taken out ({e})"), true));
                }
            }
        }
        let _ = save_index(&inst.id, &idx).await;
        let _ = save(&p).await;
        lines.push(("ResinCraft Client is off for this game, so its mods were taken out".into(), false));
        return lines;
    }
    let mut changed = false;
    for (project, _, _) in MODS {
        if idx.values().any(|e| is(&e.project_id, project)) {
            continue;
        }
        let key = format!("{project}|{}|{}", inst.loader.as_str(), inst.mc_version);
        if misses().lock().unwrap().get(&key).is_some_and(|at| at.elapsed() < RETRY_AFTER) {
            continue;
        }
        if !crate::content::github::has_mod_file(inst, project).await {
            misses().lock().unwrap().insert(key, Instant::now());
            continue;
        }
        let task = Task::new(tr!("github.installing", "Installing from GitHub"), Some(inst.id.clone()));
        match crate::content::github::install_into(inst, &task, &mut idx, project, ContentKind::Mod, None).await {
            Ok(()) => {
                task.done();
                let list = p.added.entry(inst.id.clone()).or_default();
                if !list.iter().any(|x| is(x, project)) {
                    list.push(project.to_string());
                }
                changed = true;
                lines.push((format!("ResinCraft Client: {} added", project.trim_start_matches("gh:ResinCoreAI/")), false));
            }
            Err(e) => {
                // Not the player's doing, and the game is fine without it: a line in the log, no error in the dock.
                task.cancelled();
                misses().lock().unwrap().insert(key, Instant::now());
                lines.push((format!("ResinCraft Client: {project} couldn't be added this time ({e}); the game starts without it"), true));
            }
        }
    }
    if changed {
        let _ = save_index(&inst.id, &idx).await;
        let _ = save(&p).await;
    }
    if let Err(e) = write_configs(&paths::game_dir(&inst.id), &p).await {
        lines.push((format!("ResinCraft Client: its settings couldn't be written ({e})"), true));
    }
    lines
}

/// After a game closed: what was changed in game goes back into the profile, so every game gets it.
pub async fn after_exit(instance_id: &str) {
    let Ok(inst) = instances::get(instance_id).await else { return };
    let _g = lock().lock().await;
    let mut p = profile().await;
    if !wanted(&inst, &p) {
        return;
    }
    let dir = paths::game_dir(&inst.id);
    let mut changed = false;
    for (_, file, part) in MODS {
        let Ok(text) = tokio::fs::read_to_string(dir.join(file)).await else { continue };
        let read = jsonc::read_paths(&text);
        let mine = p.part_mut(part);
        for (k, v) in read {
            if k == "format" {
                continue;
            }
            if mine.get(&k) != Some(&v) {
                mine.insert(k, v);
                changed = true;
            }
        }
    }
    if changed {
        let _ = save(&p).await;
        crate::core::events::list_changed("client");
    }
}

/// The profile for the page (without the bookkeeping of which instances got the mods).
fn view(p: &Profile) -> Value {
    json!({ "enabled": p.enabled, "hud": p.hud, "tweaks": p.tweaks })
}

/// A change from the page: `enabled`, and values for `hud`/`tweaks` (null takes a value out of the profile, so the
/// mod's own default applies to new games). Games running now get it at once.
async fn set(patch: Value) -> Result<Profile> {
    let p = {
        let _g = lock().lock().await;
        let mut p = profile().await;
        if let Some(on) = patch.get("enabled").and_then(Value::as_bool) {
            p.enabled = on;
        }
        for (name, part) in [("hud", Part::Hud), ("tweaks", Part::Tweaks)] {
            if let Some(Value::Object(m)) = patch.get(name) {
                let mine = p.part_mut(part);
                for (k, v) in m {
                    if v.is_null() {
                        mine.remove(k);
                    } else {
                        mine.insert(k.clone(), v.clone());
                    }
                }
            }
        }
        save(&p).await?;
        p
    };
    for id in crate::game::running_ids() {
        if let Ok(inst) = instances::get(&id).await {
            if wanted(&inst, &p) {
                let _ = write_configs(&paths::game_dir(&inst.id), &p).await;
            }
        }
    }
    Ok(p)
}

pub async fn handle(channel: &str, args: Args) -> Result<Value> {
    match channel {
        "client:get" => Ok(view(&profile().await)),
        "client:set" => {
            let patch: Value = args.get(0)?;
            Ok(view(&set(patch).await?))
        }
        _ => anyhow::bail!("Unknown request: {channel}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn inst(loader: LoaderType, switch: Option<bool>) -> Instance {
        let mut i: Instance = serde_json::from_value(json!({ "id": "t", "name": "T", "mcVersion": "1.21.1", "loader": "fabric", "color": "#fff", "createdAt": 0 })).unwrap();
        i.loader = loader;
        i.resin_client = switch;
        i
    }

    #[test]
    fn off_until_turned_on() {
        let p = Profile::default();
        assert!(!p.enabled);
        for switch in [None, Some(true), Some(false)] {
            assert!(!wanted(&inst(LoaderType::Fabric, switch), &p), "nothing is added while the client is off");
        }
    }

    #[test]
    fn on_for_modded_games_unless_switched_off() {
        let p = Profile { enabled: true, ..Profile::default() };
        assert!(wanted(&inst(LoaderType::Fabric, None), &p));
        assert!(wanted(&inst(LoaderType::Neoforge, Some(true)), &p));
        assert!(!wanted(&inst(LoaderType::Fabric, Some(false)), &p), "the instance's switch");
        assert!(!wanted(&inst(LoaderType::Vanilla, None), &p));
    }

    #[test]
    fn a_profile_without_a_choice_reads_as_off() {
        let p: Profile = serde_json::from_value(json!({})).unwrap();
        assert!(!p.enabled && p.hud.is_empty());
        let p: Profile = serde_json::from_value(json!({ "hud": { "elements.fps.x": 4 } })).unwrap();
        assert!(!p.enabled);
        assert_eq!(p.hud["elements.fps.x"], json!(4));
        // A player who turned it on keeps it on.
        let p: Profile = serde_json::from_value(json!({ "enabled": true })).unwrap();
        assert!(p.enabled);
        let back: Profile = serde_json::from_value(serde_json::to_value(&p).unwrap()).unwrap();
        assert!(back.enabled);
    }

    #[tokio::test]
    async fn writes_the_profile_into_the_mods_files() {
        let dir = std::env::temp_dir().join(format!("resincraft-client-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("config")).unwrap();
        std::fs::write(dir.join("config/resintweaks.json"), "{\n  // zoom\n  \"zoom\": {\n    \"level\": 4.0\n  }\n}\n").unwrap();
        let mut p = Profile::default();
        p.tweaks.insert("zoom.level".into(), json!(8.0));
        p.hud.insert("elements.fps.anchor".into(), json!("bottom_left"));
        write_configs(&dir, &p).await.unwrap();
        let tweaks = std::fs::read_to_string(dir.join("config/resintweaks.json")).unwrap();
        assert!(tweaks.contains("// zoom") && tweaks.contains("\"level\": 8.0"));
        let hud = std::fs::read_to_string(dir.join("config/resinhud.json")).unwrap();
        assert_eq!(jsonc::read_paths(&hud)["elements.fps.anchor"], json!("bottom_left"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
