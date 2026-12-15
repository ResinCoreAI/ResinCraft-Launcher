//! Locked files of a shared instance: the owner (or someone whose role may change that kind of file and who gets it)
//! marks mods, packs, shaders or config files as only for some roles or players. The relay (instshare/locks.rs) leaves
//! them out of everyone else's manifest and refuses them their downloads, so on other PCs they simply aren't part of
//! the share; this copy's manifest marks each locked file it does get with `only` (who gets it, by name).
//!
//! A change of who gets what (a lock, a role) is a revision of its own, so the usual update lands it: a file this copy
//! lost access to goes like a file removed from the share (a changed copy of it goes to `shared-conflicts/`), one it
//! gained comes like a file added (see model.rs `merge` and the tests below).

use anyhow::{bail, Result};
use serde_json::{json, Value};

use super::model;
use crate::bail_tr;
use crate::core::router::json;
use crate::core::Args;

/// `shareLocks:list`: this copy's shared files (from its newest revision) with their locks, and the share's roles and
/// members to pick from.
pub async fn list(id: &str) -> Result<Value> {
    let link = super::need_link(id).await?;
    let share = super::relay("GET", &format!("/api/chat/shares/get?id={}", super::q(&link.share)), None).await?;
    let files: Vec<Value> = link
        .base
        .files
        .iter()
        .filter(|(_, e)| !e.world)
        .map(|(p, e)| json!({ "path": p, "title": e.title, "category": model::category(p), "perm": model::perm_of_path(p), "only": e.only }))
        .collect();
    Ok(json!({ "files": files, "role": share["role"], "perms": share["perms"], "roles": share["roles"], "members": share["members"], "me": link.account }))
}

/// `shareLocks:set`: who gets `path` (both lists empty: everyone again); the update that follows lands it here.
pub async fn set(id: &str, path: &str, roles: Vec<String>, members: Vec<String>) -> Result<Value> {
    let link = super::need_link(id).await?;
    if !link.base.files.contains_key(path) {
        bail_tr!("shareLocks.notShared", "{path} isn't part of the shared instance.", path = path);
    }
    let v = super::relay("POST", "/api/chat/shares/lock", Some(json!({ "id": link.share, "path": path, "roles": roles, "members": members }))).await?;
    // The lock is a revision: this copy takes it now (or after the game closes).
    let _ = super::pull(id).await;
    crate::core::events::emit("sharedInst:changed", json!({ "instanceId": id }));
    Ok(v)
}

/// The paths a push left out because this copy doesn't get them (another member's locked file at the same path):
/// they stay here as this copy's own, and live sync stops sending them.
pub fn note_locked_out(link: &mut super::Link, answer: &Value, next: &mut model::Manifest) {
    for p in answer["lockedOut"].as_array().into_iter().flatten().filter_map(Value::as_str) {
        next.files.remove(p);
        if !link.locked_out.iter().any(|x| x == p) {
            link.locked_out.push(p.to_string());
        }
    }
}

pub async fn handle(channel: &str, args: Args) -> Result<Value> {
    match channel {
        "shareLocks:list" => list(&args.get::<String>(0)?).await,
        "shareLocks:set" => json(set(&args.get::<String>(0)?, &args.get::<String>(1)?, args.get::<Option<Vec<String>>>(2)?.unwrap_or_default(), args.get::<Option<Vec<String>>>(3)?.unwrap_or_default()).await?),
        _ => bail!("Unknown channel {channel}"),
    }
}

#[cfg(test)]
mod tests {
    use super::model::{merge, FileEntry, Manifest};

    fn h(c: char) -> String {
        c.to_string().repeat(40)
    }

    fn m(files: &[(&str, char)]) -> Manifest {
        Manifest { format: 1, mc: "1.21.1".into(), loader: "fabric".into(), loader_version: None, files: files.iter().map(|(p, c)| (p.to_string(), FileEntry { sha1: h(*c), size: 1, ..Default::default() })).collect() }
    }

    #[test]
    fn losing_access_removes_the_file_and_gaining_it_adds_it() {
        // This copy had the admins' tool; a role change took it away and gave the testers' mod.
        let base = m(&[("mods/sodium.jar", 'a'), ("mods/admin.jar", 'b')]);
        let local = base.clone();
        let remote = m(&[("mods/sodium.jar", 'a'), ("mods/tester.jar", 'c')]);
        let p = merge(&base, &local, &remote);
        assert_eq!(p.apply.get("mods/admin.jar"), Some(&None), "lost: removed here");
        assert_eq!(p.apply.get("mods/tester.jar").and_then(|e| e.as_ref()).map(|e| e.sha1.clone()), Some(h('c')), "gained: downloaded");
        assert!(p.conflicts.is_empty() && p.local_only.is_empty());
    }

    #[test]
    fn a_locked_file_changed_here_goes_aside_when_access_is_lost() {
        let base = m(&[("config/admin.toml", 'b')]);
        let local = m(&[("config/admin.toml", 'x')]);
        let remote = m(&[]);
        let p = merge(&base, &local, &remote);
        assert_eq!(p.conflicts, vec!["config/admin.toml".to_string()], "kept aside in shared-conflicts, not left in the game");
        assert_eq!(p.apply.get("config/admin.toml"), Some(&None));
    }

    #[test]
    fn gaining_a_file_this_copy_already_has_its_own_of() {
        // A mod generated its own config at the path a newly visible locked config has: the shared one wins.
        let base = m(&[]);
        let local = m(&[("config/tool.toml", 'g')]);
        let remote = m(&[("config/tool.toml", 't')]);
        let p = merge(&base, &local, &remote);
        assert_eq!(p.conflicts, vec!["config/tool.toml".to_string()]);
        // The same file already here: nothing to do.
        let same = m(&[("config/tool.toml", 't')]);
        assert_eq!(merge(&base, &same, &remote), Default::default());
    }

    #[test]
    fn locked_out_paths_leave_the_published_state() {
        let mut link = super::super::Link::default();
        let mut next = m(&[("mods/a.jar", 'a'), ("mods/tester.jar", 'x')]);
        super::note_locked_out(&mut link, &serde_json::json!({ "rev": 3, "lockedOut": ["mods/tester.jar"] }), &mut next);
        assert!(!next.files.contains_key("mods/tester.jar"), "the relay didn't take it: not in this copy's shared state");
        assert_eq!(link.locked_out, vec!["mods/tester.jar".to_string()]);
        super::note_locked_out(&mut link, &serde_json::json!({ "rev": 4, "lockedOut": ["mods/tester.jar"] }), &mut next);
        assert_eq!(link.locked_out.len(), 1);
    }
}
