//! Undo for the crash fixer's fixes. Each fix that changes something writes down, before it changes it, how to put it
//! back: a renamed file goes back to its name, a file moved aside comes back, an instance setting gets its old
//! value, an installed mod goes to the Recycle Bin. Kept in `<instance>/crashfix/undo.json` with the copies in
//! `<instance>/crashfix/backup/<entry>/`; the oldest entries' copies go to the Recycle Bin, never deleted.

use std::path::{Path, PathBuf};

use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};

use super::Fix;

/// One change, and how to take it back.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Step {
    /// `from` was renamed to `to` (paths in the game folder): undo renames it back.
    Renamed { from: String, to: String },
    /// `file` (in the game folder) was added by the fix: undo moves it to the Recycle Bin.
    Added { file: String },
    /// `file` was moved to `backup` (in the entry's backup folder), or copied there before it changed: undo puts it
    /// back. With `copy` the file stayed and was changed; with no backup the file didn't exist (undo moves the new one
    /// to the Recycle Bin).
    #[serde(rename_all = "camelCase")]
    Saved { file: String, backup: Option<String>, copy: bool },
    /// An instance setting (camelCase key) and its value before; null was unset.
    Setting { key: String, value: serde_json::Value },
    /// The instance's mod loader version before.
    Loader { version: Option<String> },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Entry {
    pub id: u64,
    pub at: i64,
    pub fix: Fix,
    pub steps: Vec<Step>,
}

/// How many fixes stay undoable per instance.
const KEEP: usize = 30;

pub fn dir(instance_dir: &Path) -> PathBuf {
    instance_dir.join("crashfix")
}

fn journal(instance_dir: &Path) -> PathBuf {
    dir(instance_dir).join("undo.json")
}

pub fn backup_dir(instance_dir: &Path, entry: u64) -> PathBuf {
    dir(instance_dir).join("backup").join(entry.to_string())
}

pub fn read(instance_dir: &Path) -> Vec<Entry> {
    std::fs::read(journal(instance_dir)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn write(instance_dir: &Path, entries: &[Entry]) -> Result<()> {
    std::fs::create_dir_all(dir(instance_dir))?;
    std::fs::write(journal(instance_dir), serde_json::to_vec_pretty(entries)?)?;
    Ok(())
}

/// A new entry id (milliseconds, made unique).
pub fn next_id(instance_dir: &Path) -> u64 {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    let last = read(instance_dir).iter().map(|e| e.id).max().unwrap_or(0);
    now.max(last + 1)
}

/// Writes down a fix that was applied. The oldest entries past `KEEP` are dropped; their copies go to the Recycle Bin.
pub fn record(instance_dir: &Path, entry: Entry) -> Result<()> {
    let mut entries = read(instance_dir);
    entries.push(entry);
    while entries.len() > KEEP {
        let old = entries.remove(0);
        let b = backup_dir(instance_dir, old.id);
        if b.exists() {
            let _ = to_bin(&b);
        }
    }
    write(instance_dir, &entries)
}

/// Keeps a copy of `file` (in `game`) in the entry's backup folder before a fix changes it. The step says how to put
/// it back.
pub fn save_copy(game: &Path, instance_dir: &Path, entry: u64, rel: &str) -> Result<Step> {
    let src = game.join(rel);
    if !src.is_file() {
        return Ok(Step::Saved { file: rel.into(), backup: None, copy: true });
    }
    let name = backup_name(rel);
    let b = backup_dir(instance_dir, entry);
    std::fs::create_dir_all(&b)?;
    std::fs::copy(&src, b.join(&name))?;
    Ok(Step::Saved { file: rel.into(), backup: Some(name), copy: true })
}

/// Moves `rel` (in `game`) into the entry's backup folder (so the game makes a fresh one).
pub fn move_aside(game: &Path, instance_dir: &Path, entry: u64, rel: &str) -> Result<Step> {
    let src = game.join(rel);
    let name = backup_name(rel);
    let b = backup_dir(instance_dir, entry);
    std::fs::create_dir_all(&b)?;
    if std::fs::rename(&src, b.join(&name)).is_err() {
        // Another drive: copy, then the original to the Recycle Bin.
        std::fs::copy(&src, b.join(&name))?;
        to_bin(&src)?;
    }
    Ok(Step::Saved { file: rel.into(), backup: Some(name), copy: false })
}

/// Moves a file or folder to the Recycle Bin (never a permanent delete). Unit tests remove their own temp files.
pub fn to_bin(p: &Path) -> Result<()> {
    #[cfg(test)]
    {
        if p.is_dir() { std::fs::remove_dir_all(p)? } else { std::fs::remove_file(p)? }
        Ok(())
    }
    #[cfg(not(test))]
    trash::delete(p).map_err(|e| anyhow::anyhow!("Couldn't move {} to the Recycle Bin: {e}", p.display()))
}

fn backup_name(rel: &str) -> String {
    rel.replace(['/', '\\'], "__")
}

/// A path inside the game folder from a journal entry (never outside it).
fn inside(game: &Path, rel: &str) -> Result<PathBuf> {
    let p = Path::new(rel);
    if p.is_absolute() || p.components().any(|c| matches!(c, std::path::Component::ParentDir | std::path::Component::Prefix(_) | std::path::Component::RootDir)) {
        bail!("Not a path in the game folder: {rel}");
    }
    Ok(game.join(p))
}

/// Takes back the file changes of `entry` (`game` is the game folder); settings and loader steps are returned for
/// the caller, which owns the instance.
pub fn undo_files(game: &Path, instance_dir: &Path, entry: &Entry) -> Result<Vec<Step>> {
    let mut rest = Vec::new();
    for step in entry.steps.iter().rev() {
        match step {
            Step::Renamed { from, to } => {
                let (from, to) = (inside(game, from)?, inside(game, to)?);
                if from.exists() {
                    bail!("{} is in the way", from.display());
                }
                if to.exists() {
                    std::fs::rename(&to, &from)?;
                }
            }
            Step::Added { file } => {
                let f = inside(game, file)?;
                if f.exists() {
                    to_bin(&f)?;
                }
            }
            Step::Saved { file, backup, .. } => {
                let f = inside(game, file)?;
                match backup {
                    Some(name) => {
                        let b = backup_dir(instance_dir, entry.id).join(name);
                        if f.exists() {
                            to_bin(&f)?;
                        }
                        if let Some(parent) = f.parent() {
                            std::fs::create_dir_all(parent)?;
                        }
                        std::fs::rename(&b, &f).or_else(|_| std::fs::copy(&b, &f).map(|_| ()))?;
                    }
                    None => {
                        if f.exists() {
                            to_bin(&f)?;
                        }
                    }
                }
            }
            other => rest.push(other.clone()),
        }
    }
    Ok(rest)
}

/// Takes entry `id` off the journal (after it was undone) and returns it.
pub fn take(instance_dir: &Path, id: u64) -> Result<Entry> {
    let mut entries = read(instance_dir);
    let Some(at) = entries.iter().position(|e| e.id == id) else { bail!("That fix can no longer be undone") };
    let e = entries.remove(at);
    write(instance_dir, &entries)?;
    let b = backup_dir(instance_dir, id);
    if b.exists() {
        let _ = std::fs::remove_dir(&b);
    }
    Ok(e)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renames_and_moved_files_come_back() {
        let root = std::env::temp_dir().join(format!("rc-crashundo-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let game = root.join("minecraft");
        std::fs::create_dir_all(game.join("mods")).unwrap();
        std::fs::create_dir_all(game.join("config")).unwrap();
        std::fs::write(game.join("mods/a.jar"), "a").unwrap();
        std::fs::write(game.join("config/jei.toml"), "\0\0\0").unwrap();
        std::fs::write(game.join("options.txt"), "renderDistance:12").unwrap();

        let id = next_id(&root);
        std::fs::rename(game.join("mods/a.jar"), game.join("mods/a.jar.disabled")).unwrap();
        let moved = move_aside(&game, &root, id, "config/jei.toml").unwrap();
        let copied = save_copy(&game, &root, id, "options.txt").unwrap();
        std::fs::write(game.join("options.txt"), "renderDistance:6").unwrap();
        assert!(!game.join("config/jei.toml").exists());
        let steps = vec![
            Step::Renamed { from: "mods/a.jar".into(), to: "mods/a.jar.disabled".into() },
            moved,
            copied,
            Step::Setting { key: "memoryMb".into(), value: serde_json::Value::Null },
        ];
        record(&root, Entry { id, at: 0, fix: Fix::LowEnd, steps }).unwrap();

        let entry = take(&root, id).unwrap();
        let rest = undo_files(&game, &root, &entry).unwrap();
        assert_eq!(rest, [Step::Setting { key: "memoryMb".into(), value: serde_json::Value::Null }]);
        assert!(game.join("mods/a.jar").is_file());
        assert_eq!(std::fs::read(game.join("config/jei.toml")).unwrap(), b"\0\0\0");
        assert_eq!(std::fs::read_to_string(game.join("options.txt")).unwrap(), "renderDistance:12");
        assert!(read(&root).is_empty());
        // A journal can't reach outside the game folder.
        assert!(inside(&game, "../x").is_err());
        let _ = std::fs::remove_dir_all(&root);
    }
}
