//! Mods that refuse each other. A mod's fabric.mod.json `breaks` (and `conflicts`) names other mods and the versions
//! of them it can't run with ("iris": "<=1.12.0"); Fabric won't start a game with such a pair. Content installs check
//! the jars they added against the rest (both ways) and take them back out rather than leave a game that won't start.

use std::collections::BTreeSet;
use std::path::Path;

use super::index::{open_zip, read_zip_text};
use super::jarmeta::{parse_fabric, read_jar};
use crate::core::types::LoaderType;
use super::multicore::{in_any_range, rules_of};

/// A pair that can't run together: `who` (`version`) refuses `other` (`other_version`).
#[derive(Debug, Clone, PartialEq)]
pub struct Clash {
    pub who: String,
    pub version: String,
    pub other: String,
    pub other_version: String,
}

/// What one jar says about itself and the mods it refuses.
struct Jar {
    ids: Vec<String>,
    name: String,
    version: String,
    breaks: Vec<(String, Vec<String>)>,
}

/// The jars that are on in a mods folder (file names).
pub fn jar_names(dir: &Path) -> BTreeSet<String> {
    std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.file_name().to_str().map(str::to_string))
        .filter(|n| n.to_lowercase().ends_with(".jar"))
        .collect()
}

fn read(path: &Path) -> Option<Jar> {
    let text = read_zip_text(&mut open_zip(path).ok()?, "fabric.mod.json").ok()??;
    let (id, name, version) = parse_fabric(&text);
    let id = id?.to_lowercase();
    let json: serde_json::Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).unwrap_or_default();
    let mut ids = vec![id.clone()];
    for p in json.get("provides").and_then(|p| p.as_array()).into_iter().flatten() {
        if let Some(p) = p.as_str() {
            ids.push(p.to_lowercase());
        }
    }
    Some(Jar { ids, name: name.unwrap_or(id), version: version.unwrap_or_default(), breaks: rules_of(&text).breaks })
}

/// Whether `a` refuses `b` at `b`'s version. A range that can't be read doesn't count: a guess shouldn't block.
fn refuses(a: &Jar, b: &Jar) -> bool {
    a.breaks.iter().any(|(id, ranges)| b.ids.contains(id) && in_any_range(&b.version, ranges, false))
}

/// The first clash between the jars `added` (file names in `dir`) and any other jar that's on there.
pub fn find(dir: &Path, added: &[String]) -> Option<Clash> {
    let all = jar_names(dir);
    let new: Vec<Jar> = added.iter().filter_map(|f| read(&dir.join(f))).collect();
    if new.is_empty() {
        return None;
    }
    let rest: Vec<Jar> = all.iter().filter(|f| !added.contains(f)).filter_map(|f| read(&dir.join(f))).collect();
    let clash = |a: &Jar, b: &Jar| Clash { who: a.name.clone(), version: a.version.clone(), other: b.name.clone(), other_version: b.version.clone() };
    for (i, n) in new.iter().enumerate() {
        for o in rest.iter().chain(new.iter().skip(i + 1)) {
            if refuses(n, o) {
                return Some(clash(n, o));
            }
            if refuses(o, n) {
                return Some(clash(o, n));
            }
        }
    }
    None
}

/// A jar made for another mod loader than the instance's: `name`, and the loader it's `made_for`.
#[derive(Debug, Clone, PartialEq)]
pub struct WrongLoader {
    pub name: String,
    pub made_for: &'static str,
}

/// A loader's name as players know it.
pub fn loader_name(loader: LoaderType) -> &'static str {
    match loader {
        LoaderType::Vanilla => "Vanilla",
        LoaderType::Fabric => "Fabric",
        LoaderType::Quilt => "Quilt",
        LoaderType::Forge => "Forge",
        LoaderType::Neoforge => "NeoForge",
        LoaderType::Liteloader => "LiteLoader",
        LoaderType::Horizon => "Horizon",
        LoaderType::Legacyfabric => "Legacy Fabric",
        LoaderType::Ornithe => "Ornithe",
    }
}

/// The loaders a jar has a metadata file for.
pub(crate) fn made_for(path: &Path) -> Vec<LoaderType> {
    let Ok(mut zip) = open_zip(path) else { return Vec::new() };
    let mut has = |name: &str| zip.by_name(name).is_ok();
    let mut out = Vec::new();
    if has("fabric.mod.json") {
        out.push(LoaderType::Fabric);
    }
    if has("quilt.mod.json") {
        out.push(LoaderType::Quilt);
    }
    if has("META-INF/neoforge.mods.toml") {
        out.push(LoaderType::Neoforge);
    }
    if has("META-INF/mods.toml") || has("mcmod.info") {
        out.push(LoaderType::Forge);
    }
    out
}

/// Whether a `loader` game loads jars made for `jar`'s loader. NeoForge began as Forge and still reads its mods.toml
/// on 1.20.1, so that pair is left to the game.
fn loads(loader: LoaderType, jar: LoaderType) -> bool {
    match loader {
        // Legacy Fabric and Ornithe read fabric.mod.json too (whether it's for their versions is the jar's own business).
        LoaderType::Fabric | LoaderType::Legacyfabric | LoaderType::Ornithe => jar == LoaderType::Fabric,
        LoaderType::Quilt => matches!(jar, LoaderType::Fabric | LoaderType::Quilt),
        LoaderType::Forge => jar == LoaderType::Forge,
        LoaderType::Neoforge => matches!(jar, LoaderType::Neoforge | LoaderType::Forge),
        _ => true,
    }
}

/// The first of the jars `added` (file names in `dir`) that says which loaders it's for and names none a `loader`
/// game loads (a NeoForge build in a Fabric instance: the game starts and the mod just isn't there). A jar that says
/// nothing is left alone, and so is everything when Sinytra Connector (which runs Fabric mods on NeoForge) is there.
pub fn wrong_loader(dir: &Path, added: &[String], loader: LoaderType) -> Option<WrongLoader> {
    if !(loader.fabric_based() || matches!(loader, LoaderType::Forge | LoaderType::Neoforge)) {
        return None;
    }
    let wrong = added.iter().find_map(|f| {
        let path = dir.join(f);
        let fors = made_for(&path);
        let first = *fors.first()?;
        if fors.iter().any(|j| loads(loader, *j)) {
            return None;
        }
        Some(WrongLoader { name: read_jar(&path).name.unwrap_or_else(|| f.clone()), made_for: loader_name(first) })
    })?;
    let connector = jar_names(dir).iter().any(|f| read_jar(&dir.join(f)).ids.iter().any(|i| i == "connector"));
    (!connector).then_some(wrong)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn jar(dir: &Path, file: &str, json: &str) {
        let mut z = zip::ZipWriter::new(std::fs::File::create(dir.join(file)).unwrap());
        z.start_file("fabric.mod.json", zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(json.as_bytes()).unwrap();
        z.finish().unwrap();
    }

    #[test]
    fn a_pair_that_refuses_each_other_is_found_both_ways() {
        let dir = std::env::temp_dir().join(format!("rc-clash-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let sodium = r#"{"id":"sodium","name":"Sodium","version":"0.9.4-beta.2+mc26.3","breaks":{"iris":"<=1.12.0","embeddium":"*"}}"#;
        jar(&dir, "iris.jar", r#"{"id":"iris","name":"Iris","version":"1.11.7+mc26.3"}"#);
        jar(&dir, "sodium.jar", sodium);
        let want = Clash { who: "Sodium".into(), version: "0.9.4-beta.2+mc26.3".into(), other: "Iris".into(), other_version: "1.11.7+mc26.3".into() };
        // Sodium added beside Iris, and Iris added beside Sodium: the same pair.
        assert_eq!(find(&dir, &["sodium.jar".into()]), Some(want.clone()));
        assert_eq!(find(&dir, &["iris.jar".into()]), Some(want));

        // A newer Iris is fine; a mod that provides a refused id isn't; a jar turned off doesn't count.
        jar(&dir, "iris.jar", r#"{"id":"iris","name":"Iris","version":"1.12.1+mc26.3"}"#);
        assert_eq!(find(&dir, &["sodium.jar".into()]), None);
        jar(&dir, "rubidium.jar", r#"{"id":"rubidium","name":"Rubidium","version":"1","provides":["embeddium"]}"#);
        assert_eq!(find(&dir, &["sodium.jar".into()]).map(|c| c.other), Some("Rubidium".into()));
        std::fs::rename(dir.join("rubidium.jar"), dir.join("rubidium.jar.disabled")).unwrap();
        assert_eq!(find(&dir, &["sodium.jar".into()]), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_jar_for_another_loader_is_found() {
        let dir = std::env::temp_dir().join(format!("rc-wrongloader-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let put = |file: &str, entries: &[(&str, &str)]| {
            let mut z = zip::ZipWriter::new(std::fs::File::create(dir.join(file)).unwrap());
            for (name, text) in entries {
                z.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
                z.write_all(text.as_bytes()).unwrap();
            }
            z.finish().unwrap();
        };
        let neo = "[[mods]]\nmodId=\"ae2\"\ndisplayName=\"Applied Energistics 2\"\nversion=\"19.2.20\"\n";
        put("ae2.jar", &[("META-INF/neoforge.mods.toml", neo)]);
        put("jei.jar", &[("fabric.mod.json", r#"{"id":"jei","name":"Just Enough Items","version":"31"}"#)]);
        put("both.jar", &[("fabric.mod.json", r#"{"id":"both"}"#), ("META-INF/neoforge.mods.toml", "[[mods]]\nmodId=\"both\"\n")]);
        put("lib.jar", &[("some/Class.class", "")]);
        let all: Vec<String> = ["ae2.jar", "jei.jar", "both.jar", "lib.jar"].iter().map(|s| s.to_string()).collect();

        let ae2 = WrongLoader { name: "Applied Energistics 2".into(), made_for: "NeoForge" };
        assert_eq!(wrong_loader(&dir, &all, LoaderType::Fabric), Some(ae2.clone()));
        assert_eq!(wrong_loader(&dir, &all, LoaderType::Quilt), Some(ae2));
        assert_eq!(wrong_loader(&dir, &all, LoaderType::Neoforge).map(|w| (w.name, w.made_for)), Some(("Just Enough Items".into(), "Fabric")));
        // A jar for both loaders, and one that says nothing, are fine anywhere; Vanilla isn't judged.
        let fine: Vec<String> = vec!["both.jar".into(), "lib.jar".into()];
        assert_eq!(wrong_loader(&dir, &fine, LoaderType::Fabric), None);
        assert_eq!(wrong_loader(&dir, &fine, LoaderType::Neoforge), None);
        assert_eq!(wrong_loader(&dir, &all, LoaderType::Vanilla), None);
        // With Sinytra Connector there, Fabric mods run on NeoForge.
        put("connector.jar", &[("META-INF/neoforge.mods.toml", "[[mods]]\nmodId=\"connector\"\n")]);
        assert_eq!(wrong_loader(&dir, &all, LoaderType::Neoforge), None);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
