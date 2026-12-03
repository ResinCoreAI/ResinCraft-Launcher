//! Changes held until the game closes. On Windows a running game keeps its mods' (and packs') files open, and an
//! open file can't be renamed or deleted: turning a mod off, or removing it, would fail with "being used by another
//! process". Such a change is held instead, and done once the game has closed (`apply`, when it ends and before the
//! next start). Meanwhile the content list shows the files as they will be, marked as held, and the running game's
//! mods watcher (game/rejoin.rs) sees them the same way, so live mods can still turn a mod off in the game itself
//! and "Apply mods and rejoin" restarts with the change done.
//!
//! Held changes are kept in `held-files.json` in the instance's folder, so one held when the launcher closes is
//! still done at the next start.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::core::paths;

/// One held change: `from` (the file on disk, in `folder` of the game folder) becomes `to`, or goes to the Recycle Bin
/// when `to` is None.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Held {
    pub folder: String,
    pub from: String,
    pub to: Option<String>,
}

static HELD: Mutex<Option<HashMap<String, Vec<Held>>>> = Mutex::new(None);

fn file(instance_id: &str) -> PathBuf {
    paths::instance_dir(instance_id).join("held-files.json")
}

/// Runs `f` on an instance's held changes (read from its file the first time), saving them when `f` changed them.
fn with<R>(instance_id: &str, f: impl FnOnce(&mut Vec<Held>) -> R) -> R {
    let mut all = HELD.lock().unwrap();
    let list = all.get_or_insert_with(HashMap::new).entry(instance_id.to_string()).or_insert_with(|| {
        std::fs::read(file(instance_id)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    });
    let before = list.clone();
    let out = f(list);
    if *list != before && !cfg!(test) {
        let path = file(instance_id);
        let _ = if list.is_empty() {
            std::fs::remove_file(&path).or_else(|e| if e.kind() == std::io::ErrorKind::NotFound { Ok(()) } else { Err(e) })
        } else {
            serde_json::to_vec_pretty(&*list).map_err(std::io::Error::other).and_then(|b| std::fs::write(&path, b))
        };
    }
    out
}

/// Whether `e` says another program has the file open (Windows' sharing and lock violations).
pub fn locked(e: &std::io::Error) -> bool {
    cfg!(windows) && matches!(e.raw_os_error(), Some(32) | Some(33))
}

/// Whether a running program has `path` open so that it can't be renamed or deleted: tries renaming it aside and
/// back. Only asked while the instance's game runs.
pub fn in_use(path: &Path) -> bool {
    if !cfg!(windows) {
        return false;
    }
    let aside = PathBuf::from(format!("{}.resincraft-check", path.display()));
    match std::fs::rename(path, &aside) {
        Ok(()) => {
            let _ = std::fs::rename(&aside, path);
            false
        }
        Err(e) => locked(&e),
    }
}

/// Holds `from` → `to` (None: to the Recycle Bin) in `folder`. `from` may be a name the content list shows for a
/// change already held: the two become one (turning a held "off" back on cancels it).
pub fn hold(instance_id: &str, folder: &str, from: &str, to: Option<&str>) {
    with(instance_id, |list| {
        if let Some(i) = list.iter().position(|h| h.folder == folder && h.to.as_deref() == Some(from)) {
            list[i].to = to.map(str::to_string);
            if list[i].to.as_deref() == Some(list[i].from.as_str()) {
                list.remove(i);
            }
        } else {
            list.retain(|h| !(h.folder == folder && h.from == from));
            list.push(Held { folder: folder.to_string(), from: from.to_string(), to: to.map(str::to_string) });
        }
    });
}

/// Whether `name` in `folder` is a name the content list shows for a held change (not yet the file's name on disk).
pub fn is_held_name(instance_id: &str, folder: &str, name: &str) -> bool {
    with(instance_id, |list| list.iter().any(|h| h.folder == folder && h.to.as_deref() == Some(name)))
}

/// The file on disk behind `name` as the content list shows it.
pub fn on_disk(instance_id: &str, folder: &str, name: &str) -> String {
    with(instance_id, |list| list.iter().find(|h| h.folder == folder && h.to.as_deref() == Some(name)).map(|h| h.from.clone()))
        .unwrap_or_else(|| name.to_string())
}

/// `names` (files on disk in `folder`) as they will be once the held changes are done: (shown name, file on disk,
/// held). Files held for the Recycle Bin are left out.
pub fn shown(instance_id: &str, folder: &str, names: Vec<String>) -> Vec<(String, String, bool)> {
    let held: Vec<Held> = with(instance_id, |list| list.iter().filter(|h| h.folder == folder).cloned().collect());
    names
        .into_iter()
        .filter_map(|n| match held.iter().find(|h| h.from == n) {
            Some(Held { to: Some(to), .. }) => Some((to.clone(), n, true)),
            Some(Held { to: None, .. }) => None,
            None => Some((n.clone(), n, false)),
        })
        .collect()
}

/// Does the held changes that can be done now (the game closed). Kept: those whose file is still open; dropped: those
/// whose file is gone or whose new name is taken.
pub async fn apply(instance_id: &str) {
    let before: Vec<Held> = with(instance_id, |list| list.clone());
    if before.is_empty() {
        return;
    }
    let game = paths::game_dir(instance_id);
    let mut keep = Vec::new();
    for h in before.iter().cloned() {
        let dir = game.join(&h.folder);
        let from = dir.join(&h.from);
        if !from.exists() {
            continue;
        }
        let result = match &h.to {
            Some(to) => {
                let to = dir.join(to);
                if to.exists() {
                    continue;
                }
                tokio::fs::rename(&from, &to).await.map_err(|e| locked(&e))
            }
            None => {
                if in_use(&from) {
                    Err(true)
                } else {
                    crate::core::shell::trash(&from).await.map_err(|_| false)
                }
            }
        };
        match result {
            Ok(()) => {}
            Err(true) => keep.push(h),
            Err(false) => eprintln!("[held] {instance_id}: couldn't do {} → {:?}", h.from, h.to),
        }
    }
    with(instance_id, |now| {
        // Changes held while this ran stay too.
        let newer: Vec<Held> = now.iter().filter(|h| !before.contains(h)).cloned().collect();
        *now = keep.into_iter().chain(newer).collect();
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn holding_back_and_forth_cancels() {
        let id = "held-test-cancel";
        HELD.lock().unwrap().get_or_insert_with(HashMap::new).insert(id.into(), vec![]);
        hold(id, "mods", "a.jar", Some("a.jar.disabled"));
        assert!(is_held_name(id, "mods", "a.jar.disabled"));
        assert_eq!(on_disk(id, "mods", "a.jar.disabled"), "a.jar");
        let shown = shown(id, "mods", vec!["a.jar".into(), "b.jar".into()]);
        assert_eq!(shown, vec![("a.jar.disabled".into(), "a.jar".into(), true), ("b.jar".into(), "b.jar".into(), false)]);
        // Turned on again: nothing left to do.
        hold(id, "mods", "a.jar.disabled", Some("a.jar"));
        assert!(with(id, |l| l.is_empty()));
    }

    #[test]
    fn removing_a_held_file_holds_the_removal() {
        let id = "held-test-remove";
        HELD.lock().unwrap().get_or_insert_with(HashMap::new).insert(id.into(), vec![]);
        hold(id, "mods", "a.jar", Some("a.jar.disabled"));
        hold(id, "mods", "a.jar.disabled", None);
        assert_eq!(with(id, |l| l.clone()), vec![Held { folder: "mods".into(), from: "a.jar".into(), to: None }]);
        assert!(shown(id, "mods", vec!["a.jar".into()]).is_empty());
    }
}
