//! Resin Cosmetics (`gh:ResinCoreAI/ResinCosmetics`): our own mod that shows ResinCraft players' custom capes in game
//! (they make them in Accounts → Manage → Cape; the mod asks ResinCraft Relay who wears which). Every modded instance
//! gets it before its game starts, unless the instance's switch (Instance → Settings, `resinCosmetics`) is off; turning
//! it off takes the mod out again at the next start.
//!
//! It comes from the repository's GitHub releases like our other mods (content/github.rs). Until there's a release with
//! a file for the instance's Minecraft and loader (or the repository doesn't exist yet), nothing happens and nothing is
//! shown: the launcher looks again a few hours later.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use super::index::{load_index, remove_project_files, save_index};
use crate::core::events::Task;
use crate::core::types::{ContentKind, Instance, LoaderType};
use crate::tr;

pub const GITHUB: &str = "gh:ResinCoreAI/ResinCosmetics";
/// How long a Minecraft version and loader without a file waits before GitHub is asked again.
const RETRY_AFTER: Duration = Duration::from_secs(6 * 3600);

/// The loaders the mod is made for.
pub fn supported(inst: &Instance) -> bool {
    matches!(inst.loader, LoaderType::Fabric | LoaderType::Quilt | LoaderType::Forge | LoaderType::Neoforge)
}

/// Whether this instance gets the mod: on unless its switch is off.
pub fn wanted(inst: &Instance) -> bool {
    inst.resin_cosmetics.unwrap_or(true) && supported(inst)
}

fn misses() -> &'static Mutex<HashMap<String, Instant>> {
    static M: OnceLock<Mutex<HashMap<String, Instant>>> = OnceLock::new();
    M.get_or_init(Mutex::default)
}

fn miss_key(inst: &Instance) -> String {
    format!("{}|{}", inst.loader.as_str(), inst.mc_version)
}

fn is_ours(project_id: &str) -> bool {
    project_id.eq_ignore_ascii_case(GITHUB)
}

/// Before a game starts: adds the mod (or takes it out when the switch is off). A line for the game's log when
/// something was done; nothing when there was nothing to do or no release to add.
pub async fn before_launch(inst: &Instance) -> Option<(String, bool)> {
    let mut idx = load_index(&inst.id).await;
    let have = idx.values().any(|e| is_ours(&e.project_id));
    if !wanted(inst) {
        if !have || inst.resin_cosmetics != Some(false) {
            return None;
        }
        let removed = remove_project_files(inst, ContentKind::Mod, &idx.values().find(|e| is_ours(&e.project_id)).map(|e| e.project_id.clone()).unwrap_or_default(), &mut idx).await;
        return Some(match removed.and(save_index(&inst.id, &idx).await) {
            Ok(()) => ("Resin Cosmetics: off for this instance, so it was taken out".into(), false),
            Err(e) => (format!("Resin Cosmetics: off for this instance, but it couldn't be taken out ({e})"), true),
        });
    }
    if have {
        return None;
    }
    let key = miss_key(inst);
    if misses().lock().unwrap().get(&key).is_some_and(|at| at.elapsed() < RETRY_AFTER) {
        return None;
    }
    if !super::github::has_mod_file(inst, GITHUB).await {
        misses().lock().unwrap().insert(key, Instant::now());
        return None;
    }
    let task = Task::new(tr!("github.installing", "Installing from GitHub"), Some(inst.id.clone()));
    let added = super::github::install_into(inst, &task, &mut idx, GITHUB, ContentKind::Mod, None).await;
    let added = match added {
        Ok(()) => save_index(&inst.id, &idx).await,
        Err(e) => Err(e),
    };
    match added {
        Ok(()) => {
            task.done();
            Some(("Resin Cosmetics added, so this game shows ResinCraft players' custom capes".into(), false))
        }
        Err(e) => {
            // Not the player's doing, and the game is fine without it: no error in the dock, a line in the log.
            task.cancelled();
            misses().lock().unwrap().insert(key, Instant::now());
            Some((format!("Resin Cosmetics couldn't be added this time ({e}); the game starts without it"), true))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn inst(loader: LoaderType, switch: Option<bool>) -> Instance {
        let mut i: Instance = serde_json::from_value(serde_json::json!({ "id": "t", "name": "T", "mcVersion": "1.21.1", "loader": "fabric", "color": "#fff", "createdAt": 0 })).unwrap();
        i.loader = loader;
        i.resin_cosmetics = switch;
        i
    }

    #[test]
    fn on_by_default_for_modded_instances_only() {
        assert!(wanted(&inst(LoaderType::Fabric, None)));
        assert!(wanted(&inst(LoaderType::Neoforge, Some(true))));
        assert!(wanted(&inst(LoaderType::Forge, None)) && wanted(&inst(LoaderType::Quilt, None)));
        assert!(!wanted(&inst(LoaderType::Fabric, Some(false))), "the switch turns it off");
        for l in [LoaderType::Vanilla, LoaderType::Horizon, LoaderType::Liteloader] {
            assert!(!wanted(&inst(l, None)));
        }
        assert!(is_ours("gh:resincoreai/resincosmetics") && !is_ours("gh:ResinCoreAI/ResinVR"));
    }

    #[test]
    fn the_switch_is_kept_with_the_instance() {
        let i = inst(LoaderType::Fabric, Some(false));
        let v = serde_json::to_value(&i).unwrap();
        assert_eq!(v["resinCosmetics"], false);
        let back: Instance = serde_json::from_value(v).unwrap();
        assert_eq!(back.resin_cosmetics, Some(false));
        assert!(serde_json::to_value(inst(LoaderType::Fabric, None)).unwrap().get("resinCosmetics").is_none(), "not written until it's chosen");
    }
}
