//! The rules of shared instances, without any disk or network: roles and what they may do, which files are shared,
//! the manifest of a shared state, what changed between two of them, and how a new shared state lands on a copy that
//! has changes of its own. The relay (relay-server src/server/instshare.rs) checks the same rules.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

/// Every permission a role can have ("reports": reads the crash reports players send, ownerreports.rs; "page" and
/// "news": the server page and its news, page.rs).
pub const PERMS: [&str; 11] = ["mods", "packs", "configs", "version", "worlds", "invite", "kick", "roles", "reports", "page", "news"];
/// The content permissions (what live sync may send): the content and the version, not the members. An editor has
/// these and [`PAGE`].
pub const EDITOR: [&str; 5] = ["mods", "packs", "configs", "version", "worlds"];
/// The share's server page (`page`: its texts, pictures and buttons) and its news (page.rs). Not content: they
/// change nothing in the game folder, so they don't count for [`can_edit`] or live sync.
pub const PAGE: [&str; 2] = ["page", "news"];
/// What a moderator has: the members, not the content.
pub const MODERATOR: [&str; 2] = ["invite", "kick"];
/// An empty file's SHA-1: made on the spot, never uploaded.
pub const EMPTY_SHA1: &str = "da39a3ee5e6b4b0d3255bfef95601890afd80709";

/// The folders of the game folder that are shared, whole (their files, recursively). Everything else stays on each
/// player's PC: options.txt (keybinds, video settings), servers.dat, screenshots, logs, crash reports, saves (a
/// world only when it's shared on purpose) and the account.
pub const SHARED_TOP: [&str; 11] = ["mods", "resourcepacks", "shaderpacks", "config", "defaultconfigs", "kubejs", "scripts", "global_packs", "datapacks", "patchouli_books", "openloader"];
/// Never synced, by name, wherever they are.
const NEVER_EXT: [&str; 4] = ["log", "tmp", "lock", "part"];

// ---------- Roles ----------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomRole {
    /// `c-<something>`.
    pub id: String,
    pub name: String,
    pub perms: BTreeSet<String>,
}

/// A role's permissions; None: no such role.
pub fn perms_of(role: &str, custom: &[CustomRole]) -> Option<BTreeSet<String>> {
    match role {
        "owner" => Some(PERMS.iter().map(|p| p.to_string()).collect()),
        "editor" => Some(EDITOR.iter().chain(PAGE.iter()).map(|p| p.to_string()).collect()),
        "moderator" => Some(MODERATOR.iter().map(|p| p.to_string()).collect()),
        "viewer" => Some(BTreeSet::new()),
        id => custom.iter().find(|r| r.id == id).map(|r| r.perms.clone()),
    }
}

pub fn can(role: &str, perm: &str, custom: &[CustomRole]) -> bool {
    perms_of(role, custom).is_some_and(|p| p.contains(perm))
}

/// Whether the role may change anything in the shared copy (a viewer may not).
pub fn can_edit(role: &str, custom: &[CustomRole]) -> bool {
    EDITOR.iter().any(|p| can(role, p, custom))
}

/// Whether `actor` may hand out (or act on someone with) `role`: the owner any role but its own; anyone else only a
/// role without a permission they lack.
pub fn within(actor: &str, role: &str, custom: &[CustomRole]) -> bool {
    if role == "owner" {
        return false;
    }
    if actor == "owner" {
        return perms_of(role, custom).is_some();
    }
    match (perms_of(actor, custom), perms_of(role, custom)) {
        (Some(mine), Some(theirs)) => theirs.is_subset(&mine),
        _ => false,
    }
}

/// Why something isn't allowed, as a key for the UI (`sharedInst.denied.<key>`).
pub type Denied = &'static str;

pub fn may_invite(actor: &str, role: &str, custom: &[CustomRole]) -> Result<(), Denied> {
    if !can(actor, "invite", custom) {
        return Err("invite");
    }
    if !within(actor, role, custom) {
        return Err("moreThanYours");
    }
    Ok(())
}

pub fn may_kick(actor: &str, target: &str, custom: &[CustomRole]) -> Result<(), Denied> {
    if target == "owner" {
        return Err("owner");
    }
    if !can(actor, "kick", custom) {
        return Err("kick");
    }
    if !within(actor, target, custom) {
        return Err("moreThanYours");
    }
    Ok(())
}

pub fn may_set_role(actor: &str, target: &str, new: &str, custom: &[CustomRole]) -> Result<(), Denied> {
    if target == "owner" || new == "owner" {
        return Err("owner");
    }
    if !can(actor, "roles", custom) {
        return Err("roles");
    }
    if !within(actor, target, custom) || !within(actor, new, custom) {
        return Err("moreThanYours");
    }
    Ok(())
}

/// Changing the custom roles: someone other than the owner only touches roles within their own permissions.
pub fn may_edit_roles(actor: &str, old: &[CustomRole], new: &[CustomRole]) -> Result<(), Denied> {
    if !can(actor, "roles", old) {
        return Err("roles");
    }
    if actor == "owner" {
        return Ok(());
    }
    let mine = perms_of(actor, old).unwrap_or_default();
    let changed = |a: &[CustomRole], b: &[CustomRole]| a.iter().filter(|x| b.iter().find(|y| y.id == x.id) != Some(*x)).cloned().collect::<Vec<_>>();
    if changed(old, new).iter().chain(changed(new, old).iter()).any(|r| !r.perms.is_subset(&mine)) {
        return Err("moreThanYours");
    }
    Ok(())
}

// ---------- Manifests ----------

/// One shared file (or a whole shared world, zipped).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct FileEntry {
    pub sha1: String,
    pub size: u64,
    /// Modrinth's or CurseForge's address for this exact file (each player downloads it from there, checked by
    /// SHA-1); without it the file is a custom one and comes from the relay's storage.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// Where `url` is: "modrinth" or "curseforge" (with `project` and `version` its project and file ids).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    /// A world folder (`saves/<name>`), zipped; its sha1 covers the files inside.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub world: bool,
    /// Where it came from (the content index's entry), so everyone's Content tab names it and its version.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version_number: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon_url: Option<String>,
    /// Locked to some roles and players (locks.rs): who gets it besides the owner, as the relay says. Only on files
    /// this copy gets; the relay ignores it in what's sent back.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub only: Option<Only>,
}

/// Who gets a locked file besides the owner.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Only {
    pub roles: Vec<OnlyRole>,
    pub members: Vec<OnlyMember>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct OnlyRole {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct OnlyMember {
    pub uuid: String,
    pub name: String,
}

/// A shared instance's state: the game it runs and every shared file by path (forward slashes, from the game folder).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Manifest {
    pub format: u32,
    pub mc: String,
    pub loader: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub loader_version: Option<String>,
    pub files: BTreeMap<String, FileEntry>,
}

impl Manifest {
    pub fn base(&self) -> (&str, &str, Option<&str>) {
        (&self.mc, &self.loader, self.loader_version.as_deref())
    }
    /// The same game with no files (a new copy before its first update).
    pub fn header(&self) -> Manifest {
        Manifest { format: 1, mc: self.mc.clone(), loader: self.loader.clone(), loader_version: self.loader_version.clone(), files: BTreeMap::new() }
    }
}

/// Whether a path in the game folder is shared (not a world: those are shared one by one).
pub fn is_shared_path(path: &str) -> bool {
    let parts: Vec<&str> = path.split('/').collect();
    if parts.len() < 2 || parts.iter().any(|p| p.is_empty() || *p == "." || *p == ".." || p.contains(['\\', ':'])) {
        return false;
    }
    if !SHARED_TOP.contains(&parts[0]) {
        return false;
    }
    let name = parts[parts.len() - 1];
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    if NEVER_EXT.contains(&ext.as_str()) || parts.iter().any(|p| p.starts_with(".cache") || *p == ".git") {
        return false;
    }
    // A shader's own settings (shaderpacks/<pack>.txt) are each player's.
    !(parts[0] == "shaderpacks" && parts.len() == 2 && ext == "txt")
}

/// A shared world's path: `saves/<name>`.
pub fn is_world_path(path: &str) -> bool {
    matches!(path.split_once('/'), Some(("saves", name)) if !name.is_empty() && !name.contains(['/', '\\', ':']) && name != "." && name != "..")
}

/// What kind of thing a path is, for the UI and permissions.
pub fn category(path: &str) -> &'static str {
    match path.split('/').next().unwrap_or("") {
        "mods" => "mods",
        "resourcepacks" => "resourcepacks",
        "shaderpacks" => "shaders",
        "saves" => "worlds",
        _ => "configs",
    }
}

/// Which permission changing a path takes.
pub fn perm_of_path(path: &str) -> &'static str {
    match category(path) {
        "mods" => "mods",
        "resourcepacks" | "shaders" => "packs",
        "worlds" => "worlds",
        _ => "configs",
    }
}

/// The download addresses a manifest may name: Modrinth's and CurseForge's file servers (anything else comes
/// through the relay). The relay checks the same.
pub const URL_HOSTS: [&str; 3] = ["https://cdn.modrinth.com/data/", "https://edge.forgecdn.net/files/", "https://mediafilez.forgecdn.net/files/"];

pub fn url_ok(url: &str) -> bool {
    URL_HOSTS.iter().any(|h| url.starts_with(h)) && !url.contains("..") && !url.contains(['\\', ' ', '"'])
}

/// Which of this copy's own changes go to everyone on their own (live sync), for someone with `perms`: every changed
/// file their role may change, but a world only once it's picked to share (`worlds`: picked here, not published
/// yet), since worlds change all the time while played. The game version goes too when the role may change it.
/// Returns the paths and whether the version goes.
pub fn auto_pick(base: &Manifest, local: &Manifest, perms: &BTreeSet<String>, worlds: &[String]) -> (BTreeSet<String>, bool) {
    let d = diff(base, local);
    let picked = d
        .files
        .iter()
        .filter(|f| perms.contains(perm_of_path(&f.path)))
        .filter(|f| f.category != "worlds" || f.path.strip_prefix("saves/").is_some_and(|w| worlds.iter().any(|x| x == w)))
        .map(|f| f.path.clone())
        .collect();
    (picked, d.base.is_some() && perms.contains("version"))
}

// ---------- What changed ----------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ChangeKind {
    Added,
    Removed,
    Changed,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    pub path: String,
    pub kind: ChangeKind,
    pub category: &'static str,
    /// The project's name when known, else the file's.
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BaseChange {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Diff {
    pub files: Vec<FileChange>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base: Option<BaseChange>,
}

impl Diff {
    pub fn is_empty(&self) -> bool {
        self.files.is_empty() && self.base.is_none()
    }
}

/// "1.21.1 Fabric 0.16.5".
pub fn base_label(m: &Manifest) -> String {
    let mut s = format!("{} {}", m.mc, m.loader);
    if let Some(v) = m.loader_version.as_deref().filter(|v| !v.is_empty()) {
        s.push(' ');
        s.push_str(v);
    }
    s
}

fn file_name(path: &str) -> String {
    path.rsplit('/').next().unwrap_or(path).to_string()
}

/// A version to show: the project's version number, else a short hash.
fn shown_version(e: &FileEntry) -> String {
    e.version_number.clone().unwrap_or_else(|| e.sha1.chars().take(8).collect())
}

/// What changes from `a` to `b`, file by file, in path order.
pub fn diff(a: &Manifest, b: &Manifest) -> Diff {
    let mut files = Vec::new();
    let title = |p: &str, e: &FileEntry| e.title.clone().unwrap_or_else(|| file_name(p));
    for (path, new) in &b.files {
        match a.files.get(path) {
            None => files.push(FileChange { path: path.clone(), kind: ChangeKind::Added, category: category(path), title: title(path, new), from: None, to: Some(shown_version(new)) }),
            Some(old) if old.sha1 != new.sha1 => files.push(FileChange {
                path: path.clone(),
                kind: ChangeKind::Changed,
                category: category(path),
                // The new file may not know its project yet (a mod updated by hand): the old one's name then.
                title: new.title.clone().or_else(|| old.title.clone()).unwrap_or_else(|| file_name(path)),
                from: Some(shown_version(old)),
                to: Some(shown_version(new)),
            }),
            _ => {}
        }
    }
    for (path, old) in a.files.iter().filter(|(p, _)| !b.files.contains_key(*p)) {
        files.push(FileChange { path: path.clone(), kind: ChangeKind::Removed, category: category(path), title: title(path, old), from: Some(shown_version(old)), to: None });
    }
    files.sort_by(|x, y| x.path.cmp(&y.path));
    let base = (a.base() != b.base()).then(|| BaseChange { from: base_label(a), to: base_label(b) });
    Diff { files, base }
}

/// The permissions a change takes.
pub fn required_perms(d: &Diff) -> BTreeSet<&'static str> {
    let mut out: BTreeSet<&'static str> = d.files.iter().map(|f| perm_of_path(&f.path)).collect();
    if d.base.is_some() {
        out.insert("version");
    }
    out
}

// ---------- Landing a new shared state ----------

/// How a new shared state lands on a copy, file by file.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Plan {
    /// Files to write (Some) or delete (None).
    pub apply: BTreeMap<String, Option<FileEntry>>,
    /// Changed here and in the shared copy, differently: the shared one wins, this copy's is kept aside.
    pub conflicts: Vec<String>,
    /// Changed only here: left as they are (not shared until someone with permission publishes them).
    pub local_only: Vec<String>,
}

/// Three-way: `base` is the shared state this copy last had, `local` what it has now, `remote` the new shared state.
/// Compared by content (SHA-1) only.
pub fn merge(base: &Manifest, local: &Manifest, remote: &Manifest) -> Plan {
    let mut plan = Plan::default();
    let paths: BTreeSet<&String> = base.files.keys().chain(local.files.keys()).chain(remote.files.keys()).collect();
    let sha = |m: &Manifest, p: &str| m.files.get(p).map(|e| e.sha1.clone());
    for p in paths {
        let (b, l, r) = (sha(base, p), sha(local, p), sha(remote, p));
        if l == r {
            continue;
        }
        if l == b {
            // Untouched here: take the shared state.
            plan.apply.insert(p.clone(), remote.files.get(p).cloned());
        } else if r == b {
            plan.local_only.push(p.clone());
        } else {
            plan.conflicts.push(p.clone());
            plan.apply.insert(p.clone(), remote.files.get(p).cloned());
        }
    }
    plan
}

/// The new shared state a publish sends: the shared state with only the picked local changes (and the game version
/// when `with_base`); the rest of this copy's changes stay local.
pub fn publish_manifest(base: &Manifest, local: &Manifest, picked: &BTreeSet<String>, with_base: bool) -> Manifest {
    let mut out = base.clone();
    out.format = 1;
    if with_base {
        out.mc = local.mc.clone();
        out.loader = local.loader.clone();
        out.loader_version = local.loader_version.clone();
    }
    for p in picked {
        match local.files.get(p) {
            Some(e) => {
                out.files.insert(p.clone(), e.clone());
            }
            None => {
                out.files.remove(p);
            }
        }
    }
    out
}

/// Fills in what the shared state already knows about a file (its address, project) when the content is the same.
pub fn carry_meta(entry: &mut FileEntry, known: Option<&FileEntry>) {
    if let Some(k) = known.filter(|k| k.sha1 == entry.sha1) {
        if entry.url.is_none() {
            entry.url = k.url.clone();
            entry.source = k.source.clone();
        }
        for (mine, theirs) in [(&mut entry.project, &k.project), (&mut entry.version, &k.version), (&mut entry.version_number, &k.version_number), (&mut entry.title, &k.title), (&mut entry.icon_url, &k.icon_url)] {
            if mine.is_none() {
                *mine = theirs.clone();
            }
        }
    }
}

/// Checks a manifest from the relay before anything of it touches the disk: shared paths only, sane hashes, only
/// Modrinth's addresses.
pub fn check(m: &Manifest) -> Result<(), String> {
    for (p, e) in &m.files {
        let ok_path = if e.world { is_world_path(p) } else { is_shared_path(p) };
        if !ok_path {
            return Err(format!("not a shared path: {p}"));
        }
        if e.sha1.len() != 40 || !e.sha1.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(format!("{p}: bad sha1"));
        }
        if e.url.as_deref().is_some_and(|u| !url_ok(u)) {
            return Err(format!("{p}: not a Modrinth or CurseForge address"));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn h(c: char) -> String {
        c.to_string().repeat(40)
    }

    fn m(files: &[(&str, char)]) -> Manifest {
        Manifest {
            format: 1,
            mc: "1.21.1".into(),
            loader: "fabric".into(),
            loader_version: Some("0.16.5".into()),
            files: files.iter().map(|(p, c)| (p.to_string(), FileEntry { sha1: h(*c), size: 1, ..Default::default() })).collect(),
        }
    }

    fn custom() -> Vec<CustomRole> {
        vec![
            CustomRole { id: "c-1".into(), name: "Mod helper".into(), perms: ["mods".to_string()].into() },
            CustomRole { id: "c-2".into(), name: "Moderator".into(), perms: ["invite", "kick", "roles", "mods"].map(String::from).into() },
        ]
    }

    #[test]
    fn built_in_roles() {
        let c = custom();
        assert!(PERMS.iter().all(|p| can("owner", p, &c)));
        assert!(EDITOR.iter().chain(PAGE.iter()).all(|p| can("editor", p, &c)));
        assert!(!can("editor", "invite", &c) && !can("editor", "kick", &c) && !can("editor", "roles", &c));
        // The page and news aren't content: a role with only them changes nothing in the game folder.
        assert!(PAGE.iter().all(|p| PERMS.contains(p) && !EDITOR.contains(p) && !can("moderator", p, &c)));
        let pager = vec![CustomRole { id: "c-p".into(), name: "Page".into(), perms: PAGE.map(String::from).into() }];
        assert!(can("c-p", "news", &pager) && !can_edit("c-p", &pager));
        assert!(can("moderator", "invite", &c) && can("moderator", "kick", &c) && !can_edit("moderator", &c));
        assert_eq!(may_invite("moderator", "viewer", &c), Ok(()));
        assert_eq!(may_invite("moderator", "editor", &c), Err("moreThanYours"));
        assert!(PERMS.iter().all(|p| !can("viewer", p, &c)));
        assert!(!can_edit("viewer", &c) && can_edit("c-1", &c) && !can_edit("c-2x", &c));
    }

    #[test]
    fn custom_roles_have_only_their_permissions() {
        let c = custom();
        assert!(can("c-1", "mods", &c));
        assert!(!can("c-1", "configs", &c) && !can("c-1", "version", &c));
        assert!(can("c-2", "kick", &c) && !can("c-2", "packs", &c));
        assert_eq!(perms_of("c-404", &c), None);
    }

    #[test]
    fn nobody_gives_more_than_they_have() {
        let c = custom();
        assert_eq!(may_invite("owner", "editor", &c), Ok(()));
        assert_eq!(may_invite("owner", "owner", &c), Err("moreThanYours"));
        assert_eq!(may_invite("editor", "viewer", &c), Err("invite"));
        assert_eq!(may_invite("c-2", "c-1", &c), Ok(()));
        assert_eq!(may_invite("c-2", "editor", &c), Err("moreThanYours"));
        assert_eq!(may_kick("c-2", "owner", &c), Err("owner"));
        assert_eq!(may_kick("c-2", "viewer", &c), Ok(()));
        assert_eq!(may_kick("c-2", "editor", &c), Err("moreThanYours"));
        assert_eq!(may_kick("c-1", "viewer", &c), Err("kick"));
        assert_eq!(may_set_role("c-2", "viewer", "c-1", &c), Ok(()));
        assert_eq!(may_set_role("c-2", "viewer", "editor", &c), Err("moreThanYours"));
        assert_eq!(may_set_role("owner", "editor", "owner", &c), Err("owner"));
        assert_eq!(may_set_role("owner", "editor", "viewer", &c), Ok(()));
    }

    #[test]
    fn roles_are_edited_within_your_own() {
        let old = custom();
        let mut wider = old.clone();
        wider.push(CustomRole { id: "c-3".into(), name: "Builder".into(), perms: ["configs".to_string()].into() });
        assert_eq!(may_edit_roles("owner", &old, &wider), Ok(()));
        assert_eq!(may_edit_roles("c-2", &old, &wider), Err("moreThanYours"));
        let mut fine = old.clone();
        fine.push(CustomRole { id: "c-3".into(), name: "Helper".into(), perms: ["mods".to_string()].into() });
        assert_eq!(may_edit_roles("c-2", &old, &fine), Ok(()));
        assert_eq!(may_edit_roles("editor", &old, &fine), Err("roles"));
        // Deleting a role with more than yours isn't yours to do either.
        let mut with_big = old.clone();
        with_big.push(CustomRole { id: "c-9".into(), name: "Big".into(), perms: ["configs".to_string()].into() });
        assert_eq!(may_edit_roles("c-2", &with_big, &old), Err("moreThanYours"));
    }

    #[test]
    fn personal_files_are_never_shared() {
        for p in ["mods/sodium.jar", "config/sodium-options.json", "resourcepacks/Faithful.zip", "shaderpacks/BSL.zip", "kubejs/server_scripts/a.js", "resourcepacks/Folder Pack/pack.mcmeta"] {
            assert!(is_shared_path(p), "{p} should be shared");
        }
        for p in ["options.txt", "optionsof.txt", "servers.dat", "screenshots/a.png", "logs/latest.log", "crash-reports/x.txt", "saves/World/level.dat", "config/x.log", "shaderpacks/BSL.zip.txt", "mods/../options.txt", "mods/.cache/x", "mods"] {
            assert!(!is_shared_path(p), "{p} must stay local");
        }
        assert!(is_world_path("saves/Our Base") && !is_world_path("saves/a/b") && !is_world_path("saves/.."));
    }

    #[test]
    fn diff_names_each_change_and_the_version() {
        let mut a = m(&[("mods/a.jar", 'a'), ("mods/b.jar", 'b'), ("config/c.toml", 'c')]);
        a.files.get_mut("mods/a.jar").unwrap().version_number = Some("1.0".into());
        a.files.get_mut("mods/a.jar").unwrap().title = Some("Alpha".into());
        let mut b = m(&[("mods/a.jar", 'd'), ("config/c.toml", 'c'), ("shaderpacks/s.zip", 'e')]);
        b.files.get_mut("mods/a.jar").unwrap().version_number = Some("1.1".into());
        b.loader_version = Some("0.16.9".into());
        let d = diff(&a, &b);
        let kinds: Vec<(&str, ChangeKind)> = d.files.iter().map(|f| (f.path.as_str(), f.kind)).collect();
        assert_eq!(kinds, vec![("mods/a.jar", ChangeKind::Changed), ("mods/b.jar", ChangeKind::Removed), ("shaderpacks/s.zip", ChangeKind::Added)]);
        assert_eq!(d.files[0].title, "Alpha");
        assert_eq!((d.files[0].from.as_deref(), d.files[0].to.as_deref()), (Some("1.0"), Some("1.1")));
        assert_eq!(d.base, Some(BaseChange { from: "1.21.1 fabric 0.16.5".into(), to: "1.21.1 fabric 0.16.9".into() }));
        assert_eq!(required_perms(&d), ["mods", "packs", "version"].into());
        assert!(diff(&a, &a).is_empty());
    }

    #[test]
    fn merge_takes_theirs_keeps_mine_and_flags_both() {
        let base = m(&[("mods/a.jar", 'a'), ("mods/b.jar", 'b'), ("config/c.toml", 'c'), ("config/d.toml", 'd')]);
        // Here: changed c, added mine.jar, removed d.
        let local = m(&[("mods/a.jar", 'a'), ("mods/b.jar", 'b'), ("config/c.toml", 'x'), ("mods/mine.jar", 'm')]);
        // Shared: updated a, removed b, changed c too, d as it was.
        let remote = m(&[("mods/a.jar", 'z'), ("config/c.toml", 'y'), ("config/d.toml", 'd')]);
        let p = merge(&base, &local, &remote);
        assert_eq!(p.apply.get("mods/a.jar").and_then(|e| e.as_ref()).map(|e| e.sha1.clone()), Some(h('z')));
        assert_eq!(p.apply.get("mods/b.jar"), Some(&None), "removed in the shared copy: removed here");
        assert_eq!(p.conflicts, vec!["config/c.toml".to_string()]);
        assert_eq!(p.apply.get("config/c.toml").and_then(|e| e.as_ref()).map(|e| e.sha1.clone()), Some(h('y')), "the shared copy wins a conflict");
        assert_eq!(p.local_only, vec!["config/d.toml".to_string(), "mods/mine.jar".to_string()]);
        assert!(!p.apply.contains_key("mods/mine.jar"));
    }

    #[test]
    fn a_fresh_copy_takes_everything() {
        let remote = m(&[("mods/a.jar", 'a'), ("config/c.toml", 'c')]);
        let p = merge(&remote.header(), &remote.header(), &remote);
        assert_eq!(p.apply.len(), 2);
        assert!(p.conflicts.is_empty() && p.local_only.is_empty());
    }

    #[test]
    fn curseforge_and_modrinth_addresses_only() {
        assert!(url_ok("https://cdn.modrinth.com/data/AANobbMI/versions/abc/sodium.jar"));
        assert!(url_ok("https://edge.forgecdn.net/files/4589/123/jei-1.20.1.jar"));
        assert!(url_ok("https://mediafilez.forgecdn.net/files/4589/123/jei-1.20.1.jar"));
        assert!(!url_ok("https://example.com/files/x.jar"));
        assert!(!url_ok("https://edge.forgecdn.net/files/../x.jar"));
        assert!(!url_ok("http://edge.forgecdn.net/files/1/2/x.jar"));
    }

    #[test]
    fn live_sync_sends_what_the_role_may_change() {
        let base = m(&[("mods/a.jar", 'a'), ("config/c.toml", 'c')]);
        let mut local = m(&[("mods/a.jar", 'b'), ("config/c.toml", 'x'), ("resourcepacks/p.zip", 'p')]);
        local.files.insert("saves/Picked".into(), FileEntry { sha1: h('w'), world: true, ..Default::default() });
        local.files.insert("saves/Mine".into(), FileEntry { sha1: h('v'), world: true, ..Default::default() });
        local.loader_version = Some("0.17.0".into());
        let set = |p: &[&str]| p.iter().map(|x| x.to_string()).collect::<BTreeSet<String>>();
        // The owner: everything changed, the version, and only the world picked to share.
        let (all, version) = auto_pick(&base, &local, &set(&PERMS), &["Picked".to_string()]);
        assert_eq!(all, set(&["config/c.toml", "mods/a.jar", "resourcepacks/p.zip", "saves/Picked"]));
        assert!(version);
        // A custom role with mods only: the mod, nothing else, no version.
        let (mods, version) = auto_pick(&base, &local, &set(&["mods"]), &[]);
        assert_eq!(mods, set(&["mods/a.jar"]));
        assert!(!version);
        // A viewer sends nothing.
        assert_eq!(auto_pick(&base, &local, &BTreeSet::new(), &[]), (BTreeSet::new(), false));
    }

    #[test]
    fn relinking_a_copy_made_again_takes_the_share_and_keeps_its_own() {
        // The owner deleted their copy and set the pack up again by hand; relink starts from the share's header.
        let remote = m(&[("mods/a.jar", 'a'), ("mods/b.jar", 'b'), ("config/c.toml", 'c')]);
        let local = m(&[("mods/a.jar", 'a'), ("config/c.toml", 'x'), ("mods/mine.jar", 'm')]);
        let p = merge(&remote.header(), &local, &remote);
        assert!(!p.apply.contains_key("mods/a.jar"), "the same file is left alone");
        assert_eq!(p.apply.get("mods/b.jar").and_then(|e| e.as_ref()).map(|e| e.sha1.clone()), Some(h('b')), "missing here: downloaded");
        assert_eq!(p.conflicts, vec!["config/c.toml".to_string()], "different here: the shared one wins, this one goes aside");
        assert_eq!(p.local_only, vec!["mods/mine.jar".to_string()], "only here: stays, to publish or not");
    }

    #[test]
    fn same_change_on_both_sides_is_no_conflict() {
        let base = m(&[("mods/a.jar", 'a')]);
        let both = m(&[("mods/a.jar", 'b')]);
        assert_eq!(merge(&base, &both, &both), Plan::default());
    }

    #[test]
    fn publish_sends_only_what_was_picked() {
        let base = m(&[("mods/a.jar", 'a'), ("config/c.toml", 'c')]);
        let mut local = m(&[("mods/a.jar", 'b'), ("mods/new.jar", 'n')]);
        local.mc = "1.21.4".into();
        let picked: BTreeSet<String> = ["mods/a.jar".to_string(), "config/c.toml".to_string()].into();
        let out = publish_manifest(&base, &local, &picked, false);
        assert_eq!(out.files.get("mods/a.jar").map(|e| e.sha1.clone()), Some(h('b')));
        assert!(!out.files.contains_key("config/c.toml"), "a picked removal is sent");
        assert!(!out.files.contains_key("mods/new.jar"), "what wasn't picked stays local");
        assert_eq!(out.mc, "1.21.1");
        assert_eq!(publish_manifest(&base, &local, &BTreeSet::new(), true).mc, "1.21.4");
    }

    #[test]
    fn relay_manifests_are_checked() {
        let mut ok = m(&[("mods/a.jar", 'a')]);
        ok.files.get_mut("mods/a.jar").unwrap().url = Some("https://cdn.modrinth.com/data/AANobbMI/versions/x/a.jar".into());
        ok.files.insert("saves/Base".into(), FileEntry { sha1: h('b'), world: true, ..Default::default() });
        assert_eq!(check(&ok), Ok(()));
        let mut evil = ok.clone();
        evil.files.get_mut("mods/a.jar").unwrap().url = Some("https://evil.example/a.jar".into());
        assert!(check(&evil).is_err());
        for p in ["options.txt", "../x.jar", "saves/Base/level.dat"] {
            let bad = m(&[(p, 'a')]);
            assert!(check(&bad).is_err(), "{p}");
        }
    }

    #[test]
    fn known_files_keep_their_address() {
        let known = FileEntry { sha1: h('a'), url: Some("https://cdn.modrinth.com/data/x/versions/y/a.jar".into()), title: Some("A".into()), ..Default::default() };
        let mut same = FileEntry { sha1: h('a'), ..Default::default() };
        carry_meta(&mut same, Some(&known));
        assert_eq!(same.url, known.url);
        assert_eq!(same.title.as_deref(), Some("A"));
        let mut other = FileEntry { sha1: h('b'), ..Default::default() };
        carry_meta(&mut other, Some(&known));
        assert_eq!(other.url, None, "another file doesn't take the old one's address");
    }
}
