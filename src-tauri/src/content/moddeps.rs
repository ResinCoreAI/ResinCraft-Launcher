//! Which mods need which: read from the jars' own metadata (fabric.mod.json, quilt.mod.json, mods.toml and
//! neoforge.mods.toml). Turning a mod off also turns off the mods on that need it, and turning one on also turns on
//! the mods it needs that are off; otherwise the game wouldn't start (the loader refuses missing dependencies).

use std::collections::BTreeSet;
use std::io::{Cursor, Read, Seek};
use std::path::Path;

use anyhow::Result;
use serde_json::Value;

use super::index::{folder_of, open_zip, read_zip_text};
use crate::core::instances;
use crate::core::types::{ContentKind, LoaderType};

/// A jar's mod ids (with what it provides and the mods bundled inside it) and the mod ids it can't run without.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Links {
    pub ids: BTreeSet<String>,
    /// Everything any of its metadata files needs (all loaders together).
    pub needs: BTreeSet<String>,
    /// What each metadata file needs on its own. A jar made for several loaders carries one file per loader, and
    /// only the one the instance's loader reads counts (`needs_for`).
    pub by_meta: Vec<(Meta, BTreeSet<String>)>,
}

/// The metadata file a loader reads.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Meta {
    Fabric,
    Quilt,
    ModsToml,
    NeoToml,
}

impl Links {
    fn of(&self, meta: Meta) -> Option<&BTreeSet<String>> {
        self.by_meta.iter().find(|(m, _)| *m == meta).map(|(_, n)| n)
    }

    /// What the jar needs where `loader` plays it: from the metadata file that loader reads (Quilt falls back to
    /// fabric.mod.json, NeoForge to mods.toml). None when the jar has no file that loader reads. With `connector`
    /// (Sinytra Connector on Forge or NeoForge), a Fabric-only jar's fabric.mod.json counts too.
    pub fn needs_for(&self, loader: LoaderType, connector: bool) -> Option<&BTreeSet<String>> {
        if self.by_meta.is_empty() {
            return Some(&self.needs);
        }
        match loader {
            LoaderType::Fabric | LoaderType::Legacyfabric | LoaderType::Ornithe => self.of(Meta::Fabric),
            LoaderType::Quilt => self.of(Meta::Quilt).or_else(|| self.of(Meta::Fabric)),
            LoaderType::Neoforge => self.of(Meta::NeoToml).or_else(|| self.of(Meta::ModsToml)).or_else(|| connector.then(|| self.of(Meta::Fabric)).flatten()),
            LoaderType::Forge => self.of(Meta::ModsToml).or_else(|| connector.then(|| self.of(Meta::Fabric)).flatten()),
            _ => None,
        }
    }
}

/// Ids every game has, never a mod file of its own.
pub(crate) fn builtin(id: &str) -> bool {
    matches!(id, "minecraft" | "java" | "fabricloader" | "fabric-loader" | "quilt_loader" | "forge" | "neoforge" | "fml" | "javafml" | "lowcodefml" | "mixinextras")
}

fn json(text: &str) -> Option<Value> {
    serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()
}

fn lower(s: &str) -> String {
    s.trim().to_lowercase()
}

/// fabric.mod.json: `id`, `provides`, `depends` (keys).
pub(crate) fn fabric(text: &str, out: &mut Links) {
    let Some(v) = json(text) else { return };
    out.ids.extend(v.get("id").and_then(Value::as_str).map(lower));
    for p in v.get("provides").and_then(Value::as_array).into_iter().flatten() {
        out.ids.extend(p.as_str().map(lower));
    }
    for k in v.get("depends").and_then(Value::as_object).into_iter().flat_map(|o| o.keys()) {
        out.needs.insert(lower(k));
    }
}

/// quilt.mod.json: `quilt_loader.id`, `provides` and `depends` (strings, or objects that aren't `optional`).
pub(crate) fn quilt(text: &str, out: &mut Links) {
    let Some(v) = json(text) else { return };
    let Some(q) = v.get("quilt_loader") else { return };
    out.ids.extend(q.get("id").and_then(Value::as_str).map(lower));
    let id_of = |e: &Value| match e {
        Value::String(s) => Some(lower(s)),
        Value::Object(o) => o.get("id").and_then(Value::as_str).map(lower),
        _ => None,
    };
    for p in q.get("provides").and_then(Value::as_array).into_iter().flatten() {
        out.ids.extend(id_of(p));
    }
    for d in q.get("depends").and_then(Value::as_array).into_iter().flatten() {
        if d.get("optional").and_then(Value::as_bool) != Some(true) {
            out.needs.extend(id_of(d));
        }
    }
}

/// mods.toml / neoforge.mods.toml: every `[[mods]]` modId, and each `[[dependencies.x]]` table's modId when it is
/// `mandatory = true` (Forge) or `type = "required"` (NeoForge), unless it is only needed on a server
/// (`side = "SERVER"`).
pub(crate) fn mods_toml(text: &str, out: &mut Links) {
    #[derive(Default)]
    struct Dep {
        id: Option<String>,
        required: bool,
        server_only: bool,
    }
    let value = |v: &str| v.split('#').next().unwrap_or_default().trim().trim_matches(['"', '\'']).to_string();
    let (mut table, mut dep) = (String::new(), Dep::default());
    let finish = |table: &str, dep: &mut Dep, out: &mut Links| {
        if table.starts_with("[[dependencies") && dep.required && !dep.server_only {
            out.needs.extend(dep.id.take().map(|i| lower(&i)));
        }
        *dep = Dep::default();
    };
    for raw in text.trim_start_matches('\u{feff}').lines() {
        let line = raw.trim();
        if line.starts_with('[') {
            finish(&table, &mut dep, out);
            table = line.split('#').next().unwrap_or_default().chars().filter(|c| !c.is_whitespace()).collect();
            continue;
        }
        let Some((key, v)) = line.split_once('=') else { continue };
        let (key, v) = (key.trim().trim_matches('"'), value(v));
        match (table.as_str(), key) {
            ("[[mods]]", "modId") => {
                out.ids.insert(lower(&v));
            }
            (t, "modId") if t.starts_with("[[dependencies") => dep.id = Some(v),
            (t, "mandatory") if t.starts_with("[[dependencies") => dep.required = v == "true",
            (t, "type") if t.starts_with("[[dependencies") => dep.required = v.eq_ignore_ascii_case("required"),
            (t, "side") if t.starts_with("[[dependencies") => dep.server_only = v.eq_ignore_ascii_case("server"),
            _ => {}
        }
    }
    finish(&table, &mut dep, out);
}

/// A jar's links from an open zip; the jars bundled in it (Fabric's `jars`, META-INF/jars and jarjar) add their ids.
fn links_in<R: Read + Seek>(zip: &mut zip::ZipArchive<R>, depth: u8) -> Links {
    let mut out = Links::default();
    for (file, meta, read) in [
        ("fabric.mod.json", Meta::Fabric, fabric as fn(&str, &mut Links)),
        ("quilt.mod.json", Meta::Quilt, quilt),
        ("META-INF/mods.toml", Meta::ModsToml, mods_toml),
        ("META-INF/neoforge.mods.toml", Meta::NeoToml, mods_toml),
    ] {
        if let Ok(Some(text)) = read_zip_text(zip, file) {
            let mut one = Links::default();
            read(&text, &mut one);
            out.ids.extend(one.ids);
            out.needs.extend(one.needs.iter().cloned());
            out.by_meta.push((meta, one.needs));
        }
    }
    if depth == 0 {
        let nested: Vec<String> =
            zip.file_names().filter(|n| (n.starts_with("META-INF/jars/") || n.starts_with("META-INF/jarjar/")) && n.ends_with(".jar")).map(str::to_string).collect();
        for n in nested {
            let mut bytes = Vec::new();
            if zip.by_name(&n).ok().and_then(|mut e| e.read_to_end(&mut bytes).ok()).is_none() {
                continue;
            }
            if let Ok(mut inner) = zip::ZipArchive::new(Cursor::new(bytes)) {
                out.ids.extend(links_in(&mut inner, 1).ids);
            }
        }
    }
    // What it bundles doesn't count as needed.
    let ids = out.ids.clone();
    out.needs.retain(|n| !builtin(n) && !ids.contains(n));
    for (_, needs) in out.by_meta.iter_mut() {
        needs.retain(|n| !builtin(n) && !ids.contains(n));
    }
    out
}

/// A local jar's links (blocking). Empty when it can't be read.
pub fn links_of(path: &Path) -> Links {
    open_zip(path).map(|mut z| links_in(&mut z, 0)).unwrap_or_default()
}

/// A local jar's own links (blocking; empty when it can't be read). Quicker than [`links_of`]: the jars bundled
/// inside aren't opened.
pub fn own_links_of(path: &Path) -> Links {
    open_zip(path).map(|mut z| links_in(&mut z, 1)).unwrap_or_default()
}

/// Given every mod file's links and whether it is on, the files to change too when `picked` are turned `on`:
/// turning off takes the files on that need what goes off (and what needs those); turning on brings the files off
/// that provide what the picked ones need (and what those need), unless a file that's on already provides it.
pub fn related(all: &[(String, bool, Links)], picked: &[String], on: bool) -> Vec<String> {
    let mut chosen: Vec<String> = picked.to_vec();
    loop {
        let mut more = Vec::new();
        if on {
            let have: BTreeSet<&String> =
                all.iter().filter(|(n, enabled, _)| *enabled || chosen.contains(n)).flat_map(|(_, _, l)| l.ids.iter()).collect();
            let wanted: BTreeSet<&String> = all.iter().filter(|(n, _, _)| chosen.contains(n)).flat_map(|(_, _, l)| l.needs.iter()).collect();
            for id in wanted.into_iter().filter(|id| !have.contains(id)) {
                if let Some((n, _, _)) = all.iter().find(|(n, enabled, l)| !enabled && !chosen.contains(n) && !more.contains(n) && l.ids.contains(id)) {
                    more.push(n.clone());
                }
            }
        } else {
            let going: BTreeSet<&String> = all.iter().filter(|(n, _, _)| chosen.contains(n)).flat_map(|(_, _, l)| l.ids.iter()).collect();
            // An id another file that stays on still provides isn't going anywhere.
            let staying: BTreeSet<&String> =
                all.iter().filter(|(n, enabled, _)| *enabled && !chosen.contains(n)).flat_map(|(_, _, l)| l.ids.iter()).collect();
            for (n, enabled, l) in all {
                if *enabled && !chosen.contains(n) && l.needs.iter().any(|d| going.contains(d) && !staying.contains(d)) {
                    more.push(n.clone());
                }
            }
        }
        if more.is_empty() {
            break;
        }
        chosen.extend(more);
    }
    chosen.split_off(picked.len())
}

/// The mod files to turn on or off along with `filenames` in an instance (as the content list names them).
pub async fn related_files(instance_id: &str, filenames: Vec<String>, on: bool) -> Result<Vec<String>> {
    let inst = instances::get(instance_id).await?;
    let folder = folder_of(&inst, ContentKind::Mod);
    let names: Vec<String> = std::fs::read_dir(&folder)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| {
            let l = n.to_lowercase();
            l.ends_with(".jar") || l.ends_with(".jar.disabled")
        })
        .collect();
    let shown = super::held::shown(&inst.id, ContentKind::Mod.folder(), names);
    let all = tokio::task::spawn_blocking(move || {
        shown
            .into_iter()
            .map(|(name, file, _)| {
                let links = links_of(&folder.join(&file));
                let enabled = !name.ends_with(".disabled");
                (name, enabled, links)
            })
            .collect::<Vec<_>>()
    })
    .await?;
    Ok(related(&all, &filenames, on))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn links(ids: &[&str], needs: &[&str]) -> Links {
        Links { ids: ids.iter().map(|s| s.to_string()).collect(), needs: needs.iter().map(|s| s.to_string()).collect(), ..Default::default() }
    }

    #[test]
    fn metadata_is_read_for_each_loader() {
        let mut l = Links::default();
        fabric(r#"{"id":"Iris","provides":["oculus"],"depends":{"fabricloader":"*","sodium":"*"}}"#, &mut l);
        assert_eq!(l, links(&["iris", "oculus"], &["fabricloader", "sodium"]));

        let mut l = Links::default();
        quilt(r#"{"quilt_loader":{"id":"a","depends":["b",{"id":"c"},{"id":"d","optional":true}]}}"#, &mut l);
        assert_eq!(l, links(&["a"], &["b", "c"]));

        let mut l = Links::default();
        mods_toml(
            "[[mods]]\nmodId=\"create\"\n[[dependencies.create]]\nmodId=\"flywheel\"\nmandatory=true\n[[dependencies.create]]\nmodId=\"jei\" # optional\nmandatory=false\n[[dependencies.create]]\n    modId = 'ponder'\n    type = \"required\"\n",
            &mut l,
        );
        assert_eq!(l, links(&["create"], &["flywheel", "ponder"]));

        // A dependency only a server needs isn't needed in the game.
        let mut l = Links::default();
        mods_toml("[[mods]]
modId=\"a\"
[[dependencies.a]]
modId=\"srv\"
type=\"required\"
side=\"SERVER\"
[[dependencies.a]]
modId=\"b\"
mandatory=true
side=\"BOTH\"
", &mut l);
        assert_eq!(l, links(&["a"], &["b"]));
    }

    #[test]
    fn dependents_go_off_and_dependencies_come_on() {
        let all = vec![
            ("api.jar".to_string(), true, links(&["fabric-api", "fabric-events"], &[])),
            ("sodium.jar".to_string(), true, links(&["sodium"], &["fabric-events"])),
            ("iris.jar".to_string(), true, links(&["iris"], &["sodium"])),
            ("other.jar".to_string(), true, links(&["other"], &[])),
            ("lib.jar.disabled".to_string(), false, links(&["lib"], &[])),
            ("uses-lib.jar.disabled".to_string(), false, links(&["uses"], &["lib"])),
        ];
        // Off: what needs it, and what needs those.
        assert_eq!(related(&all, &["api.jar".into()], false), vec!["sodium.jar".to_string(), "iris.jar".to_string()]);
        assert!(related(&all, &["other.jar".into()], false).is_empty());
        // On: what it needs that is off.
        assert_eq!(related(&all, &["uses-lib.jar.disabled".into()], true), vec!["lib.jar.disabled".to_string()]);
        // Provided by a file that stays on: nothing else goes off.
        let mut two = all.clone();
        two.push(("sodium-copy.jar".to_string(), true, links(&["sodium"], &[])));
        assert!(!related(&two, &["sodium.jar".into()], false).contains(&"iris.jar".to_string()));
    }
}
