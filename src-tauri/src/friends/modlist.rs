//! The mods of a friend's world and how a player's own differ from them: the pure rules behind "Prepare and join"
//! (friends/joinmods.rs does the files and the network).
//!
//! The host's launcher lists each gameplay mod with the file's SHA-1, its mod ids and, where it knows them, the
//! Modrinth and CurseForge ids. A friend's mod matches when the SHA-1 is the same; it's the wrong version when it's the
//! same project or mod id with another file. Client-only mods (HUD, minimap, shaders) are the player's own business on
//! both sides: the host's aren't needed, and the player's stay on.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

/// The host's world, as sent to friends.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WorldMods {
    pub format: u32,
    pub mc_version: String,
    /// "fabric", "forge", "neoforge", "quilt"… (server/clientplan.rs `loader_name`).
    pub loader: String,
    pub loader_version: Option<String>,
    pub mods: Vec<HostMod>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HostMod {
    pub file: String,
    /// Lowercase hex.
    pub sha1: String,
    pub size: u64,
    pub name: Option<String>,
    pub version: Option<String>,
    /// The mod ids inside the jar, lowercase.
    pub ids: Vec<String>,
    pub modrinth: Option<MrRef>,
    pub curseforge: Option<CfRef>,
    pub client_only: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MrRef {
    pub project: String,
    pub version: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CfRef {
    pub project: u64,
    pub file: u64,
}

/// One of the player's own mods (an enabled jar in mods/).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct LocalMod {
    pub file: String,
    pub sha1: String,
    pub name: Option<String>,
    pub version: Option<String>,
    pub ids: Vec<String>,
    /// From the content index: a bare Modrinth id or "cf:<id>".
    pub project: Option<String>,
    pub client_only: bool,
}

/// Where a mod the player needs comes from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Source {
    Modrinth,
    Curseforge,
    /// Neither site has it: only the host's PC, sent only if the player says yes.
    Host,
}

/// A mod to get from somewhere.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Need {
    pub sha1: String,
    pub file: String,
    pub name: String,
    pub version: Option<String>,
    pub size: u64,
    pub source: Source,
    /// The player's file it takes the place of (the wrong version).
    pub replaces: Option<String>,
    /// The version the player has now.
    pub have: Option<String>,
}

/// A gameplay mod only the player has: turned off in the copy that joins.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Extra {
    pub file: String,
    pub name: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModDiff {
    /// Mods the player already has in the host's version.
    pub same: usize,
    pub missing: Vec<Need>,
    pub wrong: Vec<Need>,
    pub extra: Vec<Extra>,
    /// The host's client-only mods, which the player doesn't need.
    pub client_skipped: usize,
}

impl ModDiff {
    /// Nothing to change: joining works as the player's mods are.
    pub fn ready(&self) -> bool {
        self.missing.is_empty() && self.wrong.is_empty() && self.extra.is_empty()
    }

    /// How many changes preparing makes (to rank instances by).
    pub fn changes(&self) -> usize {
        self.missing.len() + self.wrong.len() + self.extra.len()
    }

    /// Everything to download, wrong versions included.
    pub fn needs(&self) -> impl Iterator<Item = &Need> {
        self.missing.iter().chain(self.wrong.iter())
    }
}

impl HostMod {
    fn source(&self) -> Source {
        if self.modrinth.is_some() {
            Source::Modrinth
        } else if self.curseforge.is_some() {
            Source::Curseforge
        } else {
            Source::Host
        }
    }

    fn shown_name(&self) -> String {
        self.name.clone().or_else(|| self.ids.first().cloned()).unwrap_or_else(|| self.file.clone())
    }

    /// The same project or mod as `l` (possibly in another version).
    fn same_mod(&self, l: &LocalMod) -> bool {
        let project = match l.project.as_deref() {
            Some(p) => match p.strip_prefix("cf:") {
                Some(cf) => self.curseforge.as_ref().is_some_and(|c| cf.parse() == Ok(c.project)),
                None => self.modrinth.as_ref().is_some_and(|m| m.project == p),
            },
            None => false,
        };
        project || self.ids.iter().any(|id| l.ids.contains(id))
    }
}

impl LocalMod {
    fn shown_name(&self) -> String {
        self.name.clone().or_else(|| self.ids.first().cloned()).unwrap_or_else(|| self.file.clone())
    }
}

/// Whether a player's loader runs the host's mods for this: the same loader, or Quilt and Fabric (Quilt takes Fabric
/// mods, and either side may have it).
pub fn loader_fits(host: &str, mine: &str) -> bool {
    host == mine || matches!((host, mine), ("quilt", "fabric") | ("fabric", "quilt"))
}

/// What the player's `mine` lacks or has in another version, compared with `host`.
pub fn diff(host: &WorldMods, mine: &[LocalMod]) -> ModDiff {
    let mut out = ModDiff::default();
    let mut used: HashSet<usize> = HashSet::new();
    // Exact files first, so a mod in two jars (a library and its addon) can't take another's match.
    let mut rest: Vec<&HostMod> = Vec::new();
    for h in &host.mods {
        match mine.iter().enumerate().find(|(i, l)| !used.contains(i) && l.sha1.eq_ignore_ascii_case(&h.sha1)) {
            Some((i, _)) => {
                used.insert(i);
                if !h.client_only {
                    out.same += 1;
                }
            }
            None => rest.push(h),
        }
    }
    for h in rest {
        let other = mine.iter().enumerate().find(|(i, l)| !used.contains(i) && h.same_mod(l));
        if let Some((i, _)) = other {
            used.insert(i);
        }
        if h.client_only {
            // The player's own version of a client mod is theirs to keep, and without one it isn't needed.
            out.client_skipped += 1;
            continue;
        }
        let need = Need {
            sha1: h.sha1.to_lowercase(),
            file: h.file.clone(),
            name: h.shown_name(),
            version: h.version.clone(),
            size: h.size,
            source: h.source(),
            replaces: other.map(|(_, l)| l.file.clone()),
            have: other.and_then(|(_, l)| l.version.clone()),
        };
        if other.is_some() {
            out.wrong.push(need);
        } else {
            out.missing.push(need);
        }
    }
    for (i, l) in mine.iter().enumerate() {
        if !used.contains(&i) && !l.client_only {
            out.extra.push(Extra { file: l.file.clone(), name: l.shown_name() });
        }
    }
    out
}

/// A file name from the host that's safe to save in mods/: a plain `.jar` name, else one made from the hash.
pub fn safe_file_name(name: &str, sha1: &str) -> String {
    let plain = !name.is_empty()
        && name.len() <= 200
        && name.to_lowercase().ends_with(".jar")
        && !name.starts_with('.')
        && !name.chars().any(|c| matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control());
    if plain {
        name.to_string()
    } else {
        format!("{}.jar", sha1.chars().filter(|c| c.is_ascii_hexdigit()).take(40).collect::<String>())
    }
}

/// A SHA-1 as hex: what a request may name.
pub fn is_sha1(s: &str) -> bool {
    s.len() == 40 && s.chars().all(|c| c.is_ascii_hexdigit())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn host_mod(file: &str, sha1: &str, ids: &[&str]) -> HostMod {
        HostMod { file: file.into(), sha1: sha1.into(), size: 10, ids: ids.iter().map(|s| s.to_string()).collect(), ..Default::default() }
    }

    fn mine(file: &str, sha1: &str, ids: &[&str]) -> LocalMod {
        LocalMod { file: file.into(), sha1: sha1.into(), ids: ids.iter().map(|s| s.to_string()).collect(), ..Default::default() }
    }

    fn world(mods: Vec<HostMod>) -> WorldMods {
        WorldMods { format: 1, mc_version: "1.21.1".into(), loader: "fabric".into(), loader_version: None, mods }
    }

    #[test]
    fn the_same_files_are_ready() {
        let w = world(vec![host_mod("create.jar", "aa", &["create"]), host_mod("sodium.jar", "bb", &["sodium"])]);
        let d = diff(&w, &[mine("create.jar", "AA", &["create"]), mine("sodium-other-name.jar", "bb", &["sodium"])]);
        assert!(d.ready(), "{d:?}");
        assert_eq!(d.same, 2);
    }

    #[test]
    fn missing_mods_say_where_they_come_from() {
        let mut mr = host_mod("lithium.jar", "01", &["lithium"]);
        mr.modrinth = Some(MrRef { project: "gvQqBUqZ".into(), version: "v1".into() });
        let mut cf = host_mod("jei.jar", "02", &["jei"]);
        cf.curseforge = Some(CfRef { project: 238222, file: 5_000_000 });
        let mut both = host_mod("both.jar", "03", &["both"]);
        both.modrinth = Some(MrRef { project: "p".into(), version: "v".into() });
        both.curseforge = Some(CfRef { project: 1, file: 2 });
        let own = host_mod("my-tweaks.jar", "04", &["mytweaks"]);
        let d = diff(&world(vec![mr, cf, both, own]), &[]);
        let sources: Vec<(String, Source)> = d.missing.iter().map(|n| (n.file.clone(), n.source)).collect();
        assert_eq!(
            sources,
            vec![("lithium.jar".into(), Source::Modrinth), ("jei.jar".into(), Source::Curseforge), ("both.jar".into(), Source::Modrinth), ("my-tweaks.jar".into(), Source::Host)]
        );
        assert!(d.wrong.is_empty() && d.extra.is_empty());
    }

    #[test]
    fn another_file_of_the_same_mod_is_the_wrong_version() {
        let mut h = host_mod("create-6.0.jar", "new", &["create"]);
        h.version = Some("6.0".into());
        let mut l = mine("create-5.1.jar", "old", &["create"]);
        l.version = Some("5.1".into());
        let d = diff(&world(vec![h]), &[l]);
        assert_eq!(d.wrong.len(), 1);
        assert_eq!(d.wrong[0].replaces.as_deref(), Some("create-5.1.jar"));
        assert_eq!(d.wrong[0].have.as_deref(), Some("5.1"));
        assert!(d.missing.is_empty() && d.extra.is_empty(), "the old file is replaced, not an extra");
    }

    #[test]
    fn the_same_project_matches_without_mod_ids() {
        let mut h = host_mod("a.jar", "new", &[]);
        h.modrinth = Some(MrRef { project: "AANobbMI".into(), version: "x".into() });
        let mut l = mine("a-old.jar", "old", &[]);
        l.project = Some("AANobbMI".into());
        assert_eq!(diff(&world(vec![h]), &[l]).wrong.len(), 1);

        let mut h = host_mod("b.jar", "new", &[]);
        h.curseforge = Some(CfRef { project: 238222, file: 9 });
        let mut l = mine("b-old.jar", "old", &[]);
        l.project = Some("cf:238222".into());
        assert_eq!(diff(&world(vec![h]), &[l]).wrong.len(), 1);
    }

    #[test]
    fn client_only_mods_are_nobodys_business() {
        let mut minimap = host_mod("xaeros-minimap.jar", "m1", &["xaerominimap"]);
        minimap.client_only = true;
        let mut hud = host_mod("appleskin.jar", "h1", &["appleskin"]);
        hud.client_only = true;
        let gameplay = host_mod("create.jar", "c1", &["create"]);
        // The player has their own HUD in another version, a shader mod, and the gameplay mod.
        let mut my_hud = mine("appleskin-older.jar", "h0", &["appleskin"]);
        my_hud.version = Some("2.0".into());
        let mut iris = mine("iris.jar", "i1", &["iris"]);
        iris.client_only = true;
        let d = diff(&world(vec![minimap, hud, gameplay]), &[my_hud, iris, mine("create.jar", "c1", &["create"])]);
        assert!(d.ready(), "{d:?}");
        assert_eq!(d.client_skipped, 2);
        assert_eq!(d.same, 1);
    }

    #[test]
    fn a_gameplay_mod_only_the_player_has_is_an_extra() {
        let d = diff(&world(vec![host_mod("create.jar", "c1", &["create"])]), &[mine("create.jar", "c1", &["create"]), mine("mekanism.jar", "k1", &["mekanism"])]);
        assert_eq!(d.extra, vec![Extra { file: "mekanism.jar".into(), name: "mekanism".into() }]);
        assert!(!d.ready());
        assert_eq!(d.changes(), 1);
    }

    #[test]
    fn exact_files_win_over_a_shared_mod_id() {
        // Two jars of the host share an id (a mod and its bundled API); the player has both exactly.
        let w = world(vec![host_mod("fabric-api.jar", "f1", &["fabric-api"]), host_mod("fabric-api-extra.jar", "f2", &["fabric-api"])]);
        let d = diff(&w, &[mine("x.jar", "f2", &["fabric-api"]), mine("y.jar", "f1", &["fabric-api"])]);
        assert!(d.ready(), "{d:?}");
    }

    #[test]
    fn one_player_file_replaces_only_one_host_mod() {
        let w = world(vec![host_mod("a.jar", "a2", &["shared"]), host_mod("b.jar", "b2", &["shared"])]);
        let d = diff(&w, &[mine("old.jar", "a1", &["shared"])]);
        assert_eq!(d.wrong.len(), 1);
        assert_eq!(d.missing.len(), 1);
    }

    #[test]
    fn quilt_and_fabric_fit_each_other() {
        assert!(loader_fits("fabric", "fabric"));
        assert!(loader_fits("quilt", "fabric"));
        assert!(!loader_fits("forge", "neoforge"));
        assert!(!loader_fits("fabric", "forge"));
    }

    #[test]
    fn host_file_names_cant_leave_the_mods_folder() {
        let h = "0123456789abcdef0123456789abcdef01234567";
        assert_eq!(safe_file_name("create-6.0.jar", h), "create-6.0.jar");
        for bad in ["../../evil.jar", "..\\evil.jar", "C:evil.jar", "mods/x.jar", ".hidden.jar", "x.exe", ""] {
            assert_eq!(safe_file_name(bad, h), format!("{h}.jar"), "{bad}");
        }
        assert!(is_sha1(h));
        assert!(!is_sha1("../etc/passwd"));
    }

    #[test]
    fn the_list_reads_back_from_older_and_newer_launchers() {
        let w = world(vec![host_mod("a.jar", "aa", &["a"])]);
        let back: WorldMods = serde_json::from_str(&serde_json::to_string(&w).unwrap()).unwrap();
        assert_eq!(back, w);
        let newer: WorldMods = serde_json::from_str(r#"{"format":2,"mcVersion":"1.21.1","loader":"fabric","mods":[{"file":"a.jar","sha1":"aa","size":1,"later":true}],"more":1}"#).unwrap();
        assert_eq!(newer.mods[0].file, "a.jar");
    }
}
