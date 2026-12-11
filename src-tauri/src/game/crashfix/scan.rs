//! What the crash fixer knows about the jars in a mods folder: each mod's ids, name, version, the loaders it is made
//! for, the mods it needs and its mixin configs. Read once per crash (a big pack has hundreds of jars) and used to
//! name the mod behind a mod id, to find duplicates, mods for another loader and OptiFine clashes, and to keep a
//! mod's dependencies on while the bisect helper tests it.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use crate::content::clash::made_for;
use crate::content::index::{open_zip, read_zip_text};
use crate::content::jarmeta::read_meta;
use crate::core::types::LoaderType;

/// One jar that is on in mods/.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ModJar {
    /// The file name in mods/.
    pub file: String,
    /// Mod ids it provides, lowercase.
    pub ids: Vec<String>,
    pub name: Option<String>,
    pub version: Option<String>,
    /// The loaders it has a metadata file for (none: a jar that says nothing, left alone).
    pub loaders: Vec<LoaderType>,
    /// Mod ids it needs (not Minecraft, Java or the loader itself).
    pub needs: Vec<String>,
    /// Its mixin config files ("sodium.mixins.json").
    pub mixins: Vec<String>,
    /// OptiFine (as a mod jar: OptiFine for Forge, or with OptiFabric).
    pub optifine: bool,
}

impl ModJar {
    /// The name players know it by.
    pub fn shown(&self) -> String {
        self.name.clone().or_else(|| self.ids.first().cloned()).unwrap_or_else(|| self.file.clone())
    }
}

/// Ids that are the game or a loader, never a mod to install or turn off.
pub fn is_platform(id: &str) -> bool {
    matches!(id, "minecraft" | "java" | "fabricloader" | "fabric-loader" | "quilt_loader" | "forge" | "neoforge" | "fml" | "javafml" | "mixinextras" | "lowcodefml")
}

/// The mod ids a fabric.mod.json or quilt.mod.json `depends` on.
fn fabric_needs(text: &str) -> Vec<String> {
    let json: serde_json::Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).unwrap_or_default();
    let mut out = Vec::new();
    if let Some(d) = json.get("depends").and_then(|d| d.as_object()) {
        out.extend(d.keys().map(|k| k.to_lowercase()));
    }
    // Quilt: "quilt_loader": { "depends": [ "id" | { "id": … } ] }.
    if let Some(d) = json.pointer("/quilt_loader/depends").and_then(|d| d.as_array()) {
        for v in d {
            if let Some(id) = v.as_str().or_else(|| v.get("id").and_then(|i| i.as_str())) {
                out.push(id.to_lowercase());
            }
        }
    }
    out
}

/// The mod ids a mods.toml / neoforge.mods.toml names as required (`mandatory=true` or `type="required"`).
pub fn toml_needs(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    for block in text.split("[[dependencies.").skip(1) {
        let block = block.split("[[mods]]").next().unwrap_or(block);
        let field = |key: &str| {
            block.lines().find_map(|l| {
                let (k, v) = l.split_once('=')?;
                (k.trim() == key).then(|| v.split('#').next().unwrap_or(v).trim().trim_matches(['"', '\'']).to_string())
            })
        };
        let required = field("mandatory").is_some_and(|v| v == "true") || field("type").is_some_and(|v| v.eq_ignore_ascii_case("required"));
        if let (true, Some(id)) = (required, field("modId")) {
            out.push(id.to_lowercase());
        }
    }
    out
}

/// What one jar says about itself (empty ids for a jar that isn't a mod).
pub fn read_jar(path: &Path) -> ModJar {
    let file = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let Ok(mut zip) = open_zip(path) else { return ModJar { file, ..Default::default() } };
    let meta = read_meta(&mut zip);
    let names: Vec<String> = zip.file_names().map(str::to_string).collect();
    let mut needs = Vec::new();
    for entry in ["fabric.mod.json", "quilt.mod.json"] {
        if let Ok(Some(t)) = read_zip_text(&mut zip, entry) {
            needs.extend(fabric_needs(&t));
        }
    }
    for entry in ["META-INF/neoforge.mods.toml", "META-INF/mods.toml"] {
        if let Ok(Some(t)) = read_zip_text(&mut zip, entry) {
            needs.extend(toml_needs(&t));
        }
    }
    needs.retain(|n| !is_platform(n) && !meta.ids.contains(n));
    needs.sort();
    needs.dedup();
    let mixins = names.iter().filter(|n| !n.contains('/') && n.ends_with(".json") && n.contains("mixin")).cloned().collect();
    let optifine = names.iter().any(|n| n.starts_with("net/optifine/") || n == "optifine/Differ.class") || meta.ids.iter().any(|i| i == "optifine");
    ModJar { file, ids: meta.ids, name: meta.name, version: meta.version, loaders: made_for(path), needs, mixins, optifine }
}

/// The jars that are on in `mods`, in name order.
pub fn scan(mods: &Path) -> Vec<ModJar> {
    let mut files: Vec<String> = std::fs::read_dir(mods)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.to_lowercase().ends_with(".jar"))
        .collect();
    files.sort_by_key(|f| f.to_lowercase());
    files.iter().map(|f| read_jar(&mods.join(f))).collect()
}

/// The jar that provides mod `id`.
pub fn by_id<'a>(jars: &'a [ModJar], id: &str) -> Option<&'a ModJar> {
    let id = id.to_lowercase();
    jars.iter().find(|j| j.ids.contains(&id)).or_else(|| jars.iter().find(|j| j.ids.contains(&id.replace('-', "_"))))
}

/// The jar that carries mixin config `config`.
pub fn by_mixin<'a>(jars: &'a [ModJar], config: &str) -> Option<&'a ModJar> {
    jars.iter().find(|j| j.mixins.iter().any(|m| m == config))
}

/// Mods in two or more jars: (the jar to keep, the ones to turn off). The newest version (else the newest file name)
/// is kept.
pub fn duplicates(jars: &[ModJar]) -> Vec<(ModJar, Vec<ModJar>)> {
    let mut by: BTreeMap<&str, Vec<&ModJar>> = BTreeMap::new();
    for j in jars {
        if let Some(id) = j.ids.first() {
            by.entry(id.as_str()).or_default().push(j);
        }
    }
    let mut out = Vec::new();
    for (_, mut group) in by {
        if group.len() < 2 {
            continue;
        }
        group.sort_by(|a, b| {
            let (va, vb) = (a.version.as_deref().unwrap_or(""), b.version.as_deref().unwrap_or(""));
            crate::game::loaders::compare_versions(vb, va).then_with(|| b.file.cmp(&a.file))
        });
        out.push((group[0].clone(), group[1..].iter().map(|j| (*j).clone()).collect()));
    }
    out
}

/// Whether a `loader` game loads a jar made for `jar`'s loader (as content/clash.rs).
fn loads(loader: LoaderType, jar: LoaderType) -> bool {
    match loader {
        LoaderType::Fabric | LoaderType::Legacyfabric | LoaderType::Ornithe => jar == LoaderType::Fabric,
        LoaderType::Quilt => matches!(jar, LoaderType::Fabric | LoaderType::Quilt),
        LoaderType::Forge => jar == LoaderType::Forge,
        LoaderType::Neoforge => matches!(jar, LoaderType::Neoforge | LoaderType::Forge),
        _ => true,
    }
}

/// Jars made only for another loader than `loader`: (jar, the loader it is for). None when Sinytra Connector (Fabric
/// mods on NeoForge/Forge) is there.
pub fn wrong_loader(jars: &[ModJar], loader: LoaderType) -> Vec<(ModJar, LoaderType)> {
    if !(loader.fabric_based() || matches!(loader, LoaderType::Forge | LoaderType::Neoforge)) || jars.iter().any(|j| j.ids.iter().any(|i| i == "connector")) {
        return Vec::new();
    }
    jars.iter()
        .filter(|j| !j.optifine)
        .filter_map(|j| {
            let first = *j.loaders.first()?;
            (!j.loaders.iter().any(|l| loads(loader, *l))).then(|| (j.clone(), first))
        })
        .collect()
}

/// Mods that replace the same parts of the game as OptiFine and can't run with it.
pub const OPTIFINE_CLASHES: [&str; 8] = ["sodium", "embeddium", "rubidium", "iris", "oculus", "indium", "magnesium", "canvas"];

/// OptiFine's jar and the first mod it can't run with.
pub fn optifine_clash(jars: &[ModJar]) -> Option<(ModJar, ModJar)> {
    let of = jars.iter().find(|j| j.optifine)?;
    let other = jars.iter().find(|j| j.ids.iter().any(|i| OPTIFINE_CLASHES.contains(&i.as_str())))?;
    Some((of.clone(), other.clone()))
}

/// Every jar in `on` that the jars in `wanted` need, directly or through others (by mod id).
pub fn needed_by(jars: &[ModJar], wanted: &BTreeSet<String>) -> BTreeSet<String> {
    let mut out: BTreeSet<String> = BTreeSet::new();
    let mut todo: Vec<String> = wanted.iter().cloned().collect();
    while let Some(file) = todo.pop() {
        let Some(j) = jars.iter().find(|j| j.file == file) else { continue };
        for id in &j.needs {
            if let Some(dep) = by_id(jars, id) {
                if !wanted.contains(&dep.file) && out.insert(dep.file.clone()) {
                    todo.push(dep.file.clone());
                }
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_required_dependencies_from_mods_toml() {
        let toml = r#"modLoader="javafml"
[[mods]]
modId="create"
[[dependencies.create]]
    modId="forge"
    mandatory=true
[[dependencies.create]]
    modId="flywheel"
    mandatory=true # needed
[[dependencies.create]]
    modId="jei"
    mandatory=false
[[dependencies.create]]
    modId = "ponder"
    type = "required"
"#;
        assert_eq!(toml_needs(toml), ["forge", "flywheel", "ponder"]);
        let mut f = fabric_needs(r#"{"depends":{"fabricloader":">=0.15","Sodium":"*"}}"#);
        f.sort();
        assert_eq!(f, ["fabricloader", "sodium"]);
    }
}
