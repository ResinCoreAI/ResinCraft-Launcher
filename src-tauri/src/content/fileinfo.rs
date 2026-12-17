//! What a file a player posts to ResinCraft Relay (Discover → My projects) says about itself, so the form can fill
//! in the version, Minecraft versions and loaders the way Modrinth does: a mod's fabric.mod.json, quilt.mod.json,
//! META-INF/neoforge.mods.toml, META-INF/mods.toml or mcmod.info, a modpack's modrinth.index.json, and the file name
//! as a fallback (`MyMod-1.2.0-fabric-1.21.6-1.21.7.jar`).
//!
//! Version ranges (`>=1.21 <1.21.2`, `~1.21`, `1.21.x`, `[1.21,1.21.2)`) are turned into the list of Minecraft
//! releases they cover, newest first.

use std::path::Path;

use serde::Serialize;
use serde_json::Value;

use super::index::{open_zip, read_zip_text};
use super::jarmeta::{parse_fabric, parse_mcmod, parse_mods_toml, parse_quilt};

/// The most Minecraft versions one file can list on the relay.
pub const MAX_MC: usize = 40;

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    /// The mod's own name, if it says.
    pub name: Option<String>,
    /// Its version ("1.2.0"), from the metadata or the file name.
    pub version: Option<String>,
    /// The Minecraft releases it's for, newest first; empty when it doesn't say.
    pub mc: Vec<String>,
    /// Loaders by the launcher's names (fabric, quilt, forge, neoforge, legacyfabric, ornithe, iris, optifine).
    pub loaders: Vec<String>,
    /// Something the player should know: "plugin" (a server plugin, not a mod), "noInfo" (nothing found),
    /// "anyVersion" (it says it runs on any Minecraft version) or "trimmed" (more than [`MAX_MC`] versions).
    pub note: Option<&'static str>,
}

// ---------- Versions ----------

/// The numbers of a version ("1.21.4" → [1, 21, 4]), ignoring a pre-release or build suffix; None if it doesn't
/// start with a number.
fn nums(v: &str) -> Option<Vec<u32>> {
    let core = v.trim().trim_start_matches(['v', 'V']).split(['-', '+', ' ']).next()?;
    let out: Vec<u32> = core.split('.').map_while(|p| p.parse().ok()).collect();
    (!out.is_empty()).then_some(out)
}

fn cmp(a: &[u32], b: &[u32]) -> std::cmp::Ordering {
    for i in 0..a.len().max(b.len()) {
        let o = a.get(i).unwrap_or(&0).cmp(b.get(i).unwrap_or(&0));
        if o.is_ne() {
            return o;
        }
    }
    std::cmp::Ordering::Equal
}

/// One condition on a version.
#[derive(Debug, Clone)]
enum Pred {
    Any,
    Ge(Vec<u32>),
    Gt(Vec<u32>),
    Le(Vec<u32>),
    Lt(Vec<u32>),
    Eq(Vec<u32>),
    /// Starts with these numbers ("1.21.x").
    Prefix(Vec<u32>),
}

impl Pred {
    fn ok(&self, v: &[u32]) -> bool {
        use std::cmp::Ordering::*;
        match self {
            Pred::Any => true,
            Pred::Ge(x) => cmp(v, x) != Less,
            Pred::Gt(x) => cmp(v, x) == Greater,
            Pred::Le(x) => cmp(v, x) != Greater,
            Pred::Lt(x) => cmp(v, x) == Less,
            Pred::Eq(x) => cmp(v, x) == Equal,
            Pred::Prefix(x) => v.len() >= x.len() && v[..x.len()] == x[..],
        }
    }
}

/// A range: any of these groups, each needing all its conditions.
type Range = Vec<Vec<Pred>>;

fn any(r: &Range) -> bool {
    r.iter().any(|g| g.iter().all(|p| matches!(p, Pred::Any)))
}

/// One Fabric/Quilt-style condition: `>=1.21`, `<1.21.2`, `~1.21.1`, `^1.20`, `1.21.x`, `1.21.*`, `=1.21`, `1.21`, `*`.
fn fabric_pred(s: &str) -> Vec<Pred> {
    let s = s.trim();
    if s.is_empty() || s == "*" || s.eq_ignore_ascii_case("x") {
        return vec![Pred::Any];
    }
    for (op, make) in [(">=", Pred::Ge as fn(Vec<u32>) -> Pred), ("<=", Pred::Le), (">", Pred::Gt), ("<", Pred::Lt), ("=", Pred::Eq)] {
        if let Some(rest) = s.strip_prefix(op) {
            return nums(rest).map(|n| vec![make(n)]).unwrap_or_default();
        }
    }
    if let Some(rest) = s.strip_prefix('~') {
        // ~1.21.1: this minor line from that patch on; ~1.21 the same.
        let Some(n) = nums(rest) else { return vec![] };
        let line = n[..n.len().min(2)].to_vec();
        return vec![Pred::Ge(n), Pred::Prefix(line)];
    }
    if let Some(rest) = s.strip_prefix('^') {
        let Some(n) = nums(rest) else { return vec![] };
        return vec![Pred::Ge(n.clone()), Pred::Prefix(vec![n[0]])];
    }
    if let Some(stem) = s.strip_suffix(".x").or_else(|| s.strip_suffix(".X")).or_else(|| s.strip_suffix(".*")) {
        return nums(stem).map(|n| vec![Pred::Prefix(n)]).unwrap_or_default();
    }
    nums(s).map(|n| vec![Pred::Eq(n)]).unwrap_or_default()
}

/// A Fabric/Quilt version string: conditions separated by spaces all apply; `||` separates alternatives.
fn fabric_range(s: &str) -> Range {
    s.split("||")
        .map(|alt| {
            // ">= 1.21" is written with a space sometimes: glue an operator to the number after it.
            let mut parts: Vec<String> = Vec::new();
            for tok in alt.split_whitespace() {
                match parts.last_mut() {
                    Some(last) if matches!(last.as_str(), ">=" | "<=" | ">" | "<" | "=" | "~" | "^") => last.push_str(tok),
                    _ => parts.push(tok.to_string()),
                }
            }
            parts.iter().flat_map(|p| fabric_pred(p)).collect::<Vec<_>>()
        })
        .filter(|g: &Vec<Pred>| !g.is_empty())
        .collect()
}

/// A value of fabric.mod.json `depends.minecraft` or Quilt's `versions`: a string, a list (any of them), or Quilt's
/// `{"any": [...]}` / `{"all": [...]}`.
fn json_range(v: &Value) -> Range {
    match v {
        Value::String(s) => fabric_range(s),
        Value::Array(list) => list.iter().flat_map(json_range).collect(),
        Value::Object(o) => {
            if let Some(a) = o.get("any") {
                json_range(a)
            } else if let Some(Value::Array(all)) = o.get("all") {
                vec![all.iter().flat_map(|x| json_range(x).into_iter().next().unwrap_or_default()).collect()]
            } else {
                vec![]
            }
        }
        _ => vec![],
    }
}

/// A Maven range as mods.toml writes it: `[1.21,1.21.2)`, `[1.20.1]`, `[1.21,)`, `(,1.21]`, several joined by
/// commas, or a bare version (taken as exactly that).
fn maven_range(s: &str) -> Range {
    let s = s.trim();
    if s.is_empty() || s == "*" {
        return vec![vec![Pred::Any]];
    }
    if !s.starts_with(['[', '(']) {
        return nums(s).map(|n| vec![vec![Pred::Eq(n)]]).unwrap_or_default();
    }
    let mut out = Vec::new();
    let mut rest = s;
    while let Some(start) = rest.find(['[', '(']) {
        let Some(len) = rest[start..].find([']', ')']) else { break };
        let part = &rest[start..start + len + 1];
        rest = &rest[start + len + 1..];
        let (open, close) = (part.starts_with('['), part.ends_with(']'));
        let inner = &part[1..part.len() - 1];
        let group = match inner.split_once(',') {
            None => nums(inner).map(|n| vec![Pred::Eq(n)]).unwrap_or_default(),
            Some((lo, hi)) => {
                let mut g = Vec::new();
                if let Some(n) = nums(lo) {
                    g.push(if open { Pred::Ge(n) } else { Pred::Gt(n) });
                }
                if let Some(n) = nums(hi) {
                    g.push(if close { Pred::Le(n) } else { Pred::Lt(n) });
                }
                if g.is_empty() {
                    g.push(Pred::Any);
                }
                g
            }
        };
        if !group.is_empty() {
            out.push(group);
        }
    }
    out
}

/// The releases (newest first) a range covers.
fn covered(range: &Range, releases: &[String]) -> Vec<String> {
    releases
        .iter()
        .filter(|r| nums(r).is_some_and(|n| range.iter().any(|g| g.iter().all(|p| p.ok(&n)))))
        .cloned()
        .collect()
}

// ---------- Metadata files ----------

/// mods.toml: the `versionRange` of the `minecraft` dependency, and which loader it depends on (`neoforge` or
/// `forge`), from the `[[dependencies.*]]` tables.
fn toml_deps(text: &str) -> (Option<String>, Option<&'static str>) {
    let (mut mc, mut loader) = (None, None);
    let (mut in_dep, mut id, mut range): (bool, Option<String>, Option<String>) = (false, None, None);
    fn finish(id: &mut Option<String>, range: &mut Option<String>, mc: &mut Option<String>, loader: &mut Option<&'static str>) {
        match id.take().as_deref() {
            Some("minecraft") => *mc = range.take().or(mc.take()),
            Some("neoforge") => *loader = Some("neoforge"),
            Some("forge") if loader.is_none() => *loader = Some("forge"),
            _ => {}
        }
        *range = None;
    }
    for raw in text.lines() {
        let line = raw.split('#').next().unwrap_or_default().trim();
        if line.starts_with('[') {
            if in_dep {
                finish(&mut id, &mut range, &mut mc, &mut loader);
            }
            in_dep = line.replace(' ', "").starts_with("[[dependencies");
            continue;
        }
        if !in_dep {
            continue;
        }
        let Some((k, v)) = line.split_once('=') else { continue };
        let v = v.trim().trim_matches(['"', '\'']).to_string();
        match k.trim() {
            "modId" => id = Some(v.to_lowercase()),
            "versionRange" => range = Some(v),
            _ => {}
        }
    }
    if in_dep {
        finish(&mut id, &mut range, &mut mc, &mut loader);
    }
    (mc, loader)
}

/// Whether a version string is a build placeholder (`${minecraft_version}`).
fn placeholder(s: &str) -> bool {
    s.contains("${")
}

/// The loader words, Minecraft versions and a version number a file's name gives
/// (`ResinHUD-0.2.0-fabric-1.21.6-1.21.7-1.21.8.jar`, `sodium-fabric-0.6.0+mc1.21.1.jar`).
fn from_name(name: &str, releases: &[String]) -> (Vec<String>, Vec<String>, Option<String>) {
    let stem = name.rsplit_once('.').map(|(s, _)| s).unwrap_or(name).to_lowercase();
    let (mut loaders, mut mc, mut version) = (Vec::new(), Vec::new(), None);
    for raw in stem.split(['-', '_', '+', ' ']) {
        let tok = raw.trim_start_matches("mc");
        let word = match raw {
            "fabric" => Some("fabric"),
            "quilt" => Some("quilt"),
            "forge" | "lexforge" => Some("forge"),
            "neoforge" => Some("neoforge"),
            "legacyfabric" => Some("legacyfabric"),
            "ornithe" => Some("ornithe"),
            _ => None,
        };
        if let Some(w) = word {
            if !loaders.iter().any(|l| l == w) {
                loaders.push(w.to_string());
            }
        } else if releases.iter().any(|r| r == tok) {
            if !mc.iter().any(|m| m == tok) {
                mc.push(tok.to_string());
            }
        } else if version.is_none() && nums(raw).is_some() && raw.starts_with(|c: char| c.is_ascii_digit() || c == 'v') {
            version = Some(raw.trim_start_matches('v').to_string());
        }
    }
    (loaders, mc, version)
}

fn push(list: &mut Vec<String>, v: &str) {
    if !list.iter().any(|x| x == v) {
        list.push(v.to_string());
    }
}

/// Reads what a file says about itself, from the text of its entries (looked up by name) and its file name.
/// `releases` are Minecraft's releases, newest first.
pub fn info_from(kind: &str, file_name: &str, mut text: impl FnMut(&str) -> Option<String>, has_dir: impl Fn(&str) -> bool, releases: &[String]) -> FileInfo {
    let mut info = FileInfo::default();
    let mut ranges: Vec<Range> = Vec::new();
    let mut said_any = false;
    let mut found = false;

    if kind == "modpack" {
        if let Some(v) = text("modrinth.index.json").and_then(|t| serde_json::from_str::<Value>(&t).ok()) {
            found = true;
            info.name = v.get("name").and_then(Value::as_str).map(str::to_string);
            info.version = v.get("versionId").and_then(Value::as_str).map(str::to_string);
            if let Some(d) = v.get("dependencies").and_then(Value::as_object) {
                if let Some(m) = d.get("minecraft").and_then(Value::as_str) {
                    ranges.push(vec![vec![Pred::Eq(nums(m).unwrap_or_default())]]);
                }
                for (k, l) in [("fabric-loader", "fabric"), ("quilt-loader", "quilt"), ("forge", "forge"), ("neoforge", "neoforge")] {
                    if d.contains_key(k) {
                        push(&mut info.loaders, l);
                    }
                }
            }
        }
    } else if kind == "plugin" {
        // A server plugin says what it is in plugin.yml (Bukkit, Spigot, Paper and their forks), paper-plugin.yml
        // (Paper only), bungee.yml (BungeeCord, Waterfall) or velocity-plugin.json. Its api-version ("1.21") is the
        // oldest Minecraft it runs on, which the relay matches as every 1.21.x.
        let bukkit = text("plugin.yml");
        let paper = text("paper-plugin.yml");
        for t in [&paper, &bukkit].into_iter().flatten() {
            found = true;
            info.name = info.name.or_else(|| yaml_top(t, "name"));
            info.version = info.version.or_else(|| yaml_top(t, "version"));
            if let Some(api) = yaml_top(t, "api-version").filter(|a| nums(a).is_some()) {
                push(&mut info.mc, &api);
            }
        }
        if bukkit.is_some() {
            for l in ["paper", "spigot", "bukkit", "purpur"] {
                push(&mut info.loaders, l);
            }
        } else if paper.is_some() {
            push(&mut info.loaders, "paper");
            push(&mut info.loaders, "purpur");
        }
        if [&paper, &bukkit].into_iter().flatten().any(|t| yaml_top(t, "folia-supported").is_some_and(|v| v == "true")) {
            push(&mut info.loaders, "folia");
        }
        if let Some(t) = text("bungee.yml") {
            found = true;
            info.name = info.name.or_else(|| yaml_top(&t, "name"));
            info.version = info.version.or_else(|| yaml_top(&t, "version"));
            push(&mut info.loaders, "bungeecord");
            push(&mut info.loaders, "waterfall");
        }
        if let Some(v) = text("velocity-plugin.json").and_then(|t| serde_json::from_str::<Value>(t.trim_start_matches('\u{feff}')).ok()) {
            found = true;
            info.name = info.name.or_else(|| v.get("name").or_else(|| v.get("id")).and_then(Value::as_str).map(str::to_string));
            info.version = info.version.or_else(|| v.get("version").and_then(Value::as_str).map(str::to_string));
            push(&mut info.loaders, "velocity");
        }
    } else if kind == "shader" {
        if has_dir("shaders/") {
            found = true;
            push(&mut info.loaders, "iris");
            push(&mut info.loaders, "optifine");
        }
    } else if kind == "mod" {
        if let Some(t) = text("fabric.mod.json") {
            found = true;
            let (_, name, version) = parse_fabric(&t);
            info.name = info.name.or(name);
            info.version = info.version.or(version);
            let json: Option<Value> = serde_json::from_str(t.trim_start_matches('\u{feff}')).ok();
            let deps = json.as_ref().and_then(|j| j.get("depends")).and_then(Value::as_object);
            let ornithe = deps.is_some_and(|d| d.keys().any(|k| k.starts_with("osl") || k.starts_with("ornithe")));
            let legacy = deps.is_some_and(|d| d.keys().any(|k| k.starts_with("legacy-fabric") || k.starts_with("legacyfabric")));
            if let Some(m) = deps.and_then(|d| d.get("minecraft")) {
                let r = json_range(m);
                said_any |= any(&r);
                ranges.push(r);
            }
            push(&mut info.loaders, if ornithe { "ornithe" } else if legacy { "legacyfabric" } else { "fabric" });
        }
        if let Some(t) = text("quilt.mod.json") {
            found = true;
            let (_, name, version) = parse_quilt(&t);
            info.name = info.name.or(name);
            info.version = info.version.or(version);
            let json: Option<Value> = serde_json::from_str(t.trim_start_matches('\u{feff}')).ok();
            let deps = json.as_ref().and_then(|j| j.pointer("/quilt_loader/depends")).and_then(Value::as_array);
            for d in deps.into_iter().flatten() {
                if d.get("id").and_then(Value::as_str) == Some("minecraft") {
                    if let Some(v) = d.get("versions") {
                        let r = json_range(v);
                        said_any |= any(&r);
                        ranges.push(r);
                    }
                }
            }
            push(&mut info.loaders, "quilt");
        }
        for (file, default) in [("META-INF/neoforge.mods.toml", "neoforge"), ("META-INF/mods.toml", "forge")] {
            if let Some(t) = text(file) {
                found = true;
                let (_, name, version) = parse_mods_toml(&t);
                info.name = info.name.or(name);
                info.version = info.version.or(version);
                let (mc, loader) = toml_deps(&t);
                if let Some(m) = mc.filter(|m| !placeholder(m)) {
                    let r = maven_range(&m);
                    said_any |= any(&r);
                    ranges.push(r);
                }
                push(&mut info.loaders, if default == "neoforge" { "neoforge" } else { loader.unwrap_or("forge") });
            }
        }
        if let Some(t) = text("mcmod.info") {
            found = true;
            let (_, name, version) = parse_mcmod(&t);
            info.name = info.name.or(name);
            info.version = info.version.or(version);
            let mcv = serde_json::from_str::<Value>(&t).ok().and_then(|v| {
                let first = v.as_array().and_then(|l| l.first().cloned()).or_else(|| v.pointer("/modList/0").cloned())?;
                first.get("mcversion").and_then(Value::as_str).map(str::to_string)
            });
            if let Some(m) = mcv.filter(|m| !placeholder(m)) {
                ranges.push(vec![vec![Pred::Eq(nums(&m).unwrap_or_default())]]);
            }
            push(&mut info.loaders, "forge");
        }
        if !found && ["plugin.yml", "paper-plugin.yml", "bungee.yml", "velocity-plugin.json"].iter().any(|f| text(f).is_some()) {
            info.note = Some("plugin");
        }
    }

    // A Fabric mod that only runs before 1.14 is a Legacy Fabric one; Fabric mods also load on Quilt.
    let mut mc: Vec<String> = Vec::new();
    for r in ranges.iter().filter(|r| !any(r)) {
        for v in covered(r, releases) {
            push(&mut mc, &v);
        }
    }
    // A plugin's api-version is kept as it says ("1.21": every 1.21.x), not spread over releases.
    if kind == "plugin" {
        mc = std::mem::take(&mut info.mc);
    }
    let (name_loaders, name_mc, name_version) = from_name(file_name, releases);
    if mc.is_empty() && !said_any && kind != "plugin" {
        mc = name_mc;
    }
    if info.loaders.is_empty() && kind != "plugin" {
        info.loaders = name_loaders;
    }
    if info.version.as_deref().is_none_or(placeholder) {
        info.version = name_version;
    }
    if !mc.is_empty() && mc.iter().all(|v| nums(v).is_some_and(|n| cmp(&n, &[1, 14]).is_lt())) {
        if let Some(f) = info.loaders.iter_mut().find(|l| *l == "fabric") {
            *f = "legacyfabric".into();
        }
    }
    if info.loaders.iter().any(|l| l == "fabric") {
        push(&mut info.loaders, "quilt");
    }
    // Newest first, as the releases list goes.
    mc.sort_by_key(|v| releases.iter().position(|r| r == v).unwrap_or(usize::MAX));
    if mc.len() > MAX_MC {
        mc.truncate(MAX_MC);
        info.note = info.note.or(Some("trimmed"));
    }
    info.mc = mc;
    if info.note.is_none() {
        if said_any && info.mc.is_empty() {
            info.note = Some("anyVersion");
        } else if !found && info.mc.is_empty() && info.loaders.is_empty() {
            info.note = Some("noInfo");
        }
    }
    info
}

/// A top-level `key: value` from a plugin's YAML, without quotes.
fn yaml_top(text: &str, key: &str) -> Option<String> {
    text.lines().find_map(|l| {
        let rest = l.strip_prefix(key)?.trim_start().strip_prefix(':')?;
        let v = rest.split(" #").next()?.trim().trim_matches(['"', '\'']).trim();
        (!v.is_empty()).then(|| v.to_string())
    })
}

/// Reads a file on this PC (blocking: call from spawn_blocking).
pub fn read(path: &Path, kind: &str, releases: &[String]) -> FileInfo {
    let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    match open_zip(path) {
        Ok(mut zip) => {
            let dirs: Vec<String> = zip.file_names().filter(|n| n.starts_with("shaders/")).take(1).map(str::to_string).collect();
            info_from(kind, &name, |n| read_zip_text(&mut zip, n).ok().flatten(), |d| dirs.iter().any(|x| x.starts_with(d)), releases)
        }
        Err(_) => info_from(kind, &name, |_| None, |_| false, releases),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    fn releases() -> Vec<String> {
        [
            "26.4", "26.3", "26.2", "26.1.2", "26.1.1", "26.1", "1.21.11", "1.21.10", "1.21.9", "1.21.8", "1.21.7", "1.21.6", "1.21.5", "1.21.4", "1.21.3", "1.21.2", "1.21.1", "1.21",
            "1.20.6", "1.20.5", "1.20.4", "1.20.1", "1.20", "1.19.2", "1.18.2", "1.16.5", "1.12.2", "1.8.9", "1.8",
        ]
        .map(String::from)
        .to_vec()
    }

    fn info(kind: &str, file: &str, entries: &[(&str, &str)]) -> FileInfo {
        let map: BTreeMap<String, String> = entries.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        info_from(kind, file, |n| map.get(n).cloned(), |d| map.keys().any(|k| k.starts_with(d)), &releases())
    }

    #[test]
    fn fabric_ranges_become_releases() {
        let i = info("mod", "x.jar", &[("fabric.mod.json", r#"{"id":"x","version":"1.2.0","depends":{"minecraft":">=1.21.6 <1.21.9"}}"#)]);
        assert_eq!(i.version.as_deref(), Some("1.2.0"));
        assert_eq!(i.mc, ["1.21.8", "1.21.7", "1.21.6"]);
        assert_eq!(i.loaders, ["fabric", "quilt"]);
        let i = info("mod", "x.jar", &[("fabric.mod.json", r#"{"id":"x","version":"1","depends":{"minecraft":["1.21.x","~26.1"]}}"#)]);
        assert_eq!(i.mc, ["26.1.2", "26.1.1", "26.1", "1.21.11", "1.21.10", "1.21.9", "1.21.8", "1.21.7", "1.21.6", "1.21.5", "1.21.4", "1.21.3", "1.21.2", "1.21.1", "1.21"]);
        let i = info("mod", "x.jar", &[("fabric.mod.json", r#"{"id":"x","version":"1","depends":{"minecraft":">= 1.21.2- <=1.21.3"}}"#)]);
        assert_eq!(i.mc, ["1.21.3", "1.21.2"]);
    }

    #[test]
    fn mods_toml_ranges_and_loader() {
        let neo = "[[mods]]\nmodId=\"x\"\nversion=\"2.0\"\n[[dependencies.x]]\nmodId=\"neoforge\"\nversionRange=\"[21,)\"\n[[dependencies.x]]\n  modId = \"minecraft\"\n  versionRange = \"[1.21,1.21.2)\"\n";
        let i = info("mod", "x.jar", &[("META-INF/mods.toml", neo)]);
        assert_eq!(i.loaders, ["neoforge"]);
        assert_eq!(i.mc, ["1.21.1", "1.21"]);
        assert_eq!(i.version.as_deref(), Some("2.0"));
        let forge = "[[mods]]\nmodId=\"x\"\nversion=\"${file.jarVersion}\"\n[[dependencies.x]]\nmodId=\"minecraft\"\nversionRange=\"[1.20.1]\"\n";
        let i = info("mod", "X-3.1.4.jar", &[("META-INF/mods.toml", forge)]);
        assert_eq!(i.loaders, ["forge"]);
        assert_eq!(i.mc, ["1.20.1"]);
        assert_eq!(i.version.as_deref(), Some("3.1.4"));
    }

    #[test]
    fn several_loaders_in_one_jar() {
        let i = info(
            "mod",
            "x.jar",
            &[
                ("fabric.mod.json", r#"{"id":"x","version":"1","depends":{"minecraft":"~1.21.4"}}"#),
                ("META-INF/neoforge.mods.toml", "[[mods]]\nmodId=\"x\"\n[[dependencies.x]]\nmodId=\"minecraft\"\nversionRange=\"[1.21.4]\"\n"),
            ],
        );
        assert_eq!(i.loaders, ["fabric", "neoforge", "quilt"]);
        assert_eq!(i.mc.first().map(String::as_str), Some("1.21.11"));
    }

    #[test]
    fn old_versions() {
        let i = info("mod", "x.jar", &[("mcmod.info", r#"[{"modid":"x","version":"4.0","mcversion":"1.12.2"}]"#)]);
        assert_eq!((i.loaders.as_slice(), i.mc.as_slice()), (["forge".to_string()].as_slice(), ["1.12.2".to_string()].as_slice()));
        let i = info("mod", "x.jar", &[("fabric.mod.json", r#"{"id":"x","version":"1","depends":{"minecraft":"1.8.9"}}"#)]);
        assert_eq!(i.loaders, ["legacyfabric"]);
        let i = info("mod", "x.jar", &[("fabric.mod.json", r#"{"id":"x","version":"1","depends":{"minecraft":"1.8.9","osl":"*"}}"#)]);
        assert_eq!(i.loaders, ["ornithe"]);
    }

    #[test]
    fn file_name_fills_gaps() {
        let i = info("mod", "ResinHUD-0.2.0-neoforge-1.21.6-1.21.7-1.21.8.jar", &[]);
        assert_eq!(i.version.as_deref(), Some("0.2.0"));
        assert_eq!(i.loaders, ["neoforge"]);
        assert_eq!(i.mc, ["1.21.8", "1.21.7", "1.21.6"]);
        assert_eq!(i.note, None);
        let i = info("mod", "sodium-fabric-0.6.0+mc1.21.1.jar", &[]);
        assert_eq!(i.mc, ["1.21.1"]);
        assert_eq!(i.version.as_deref(), Some("0.6.0"));
    }

    #[test]
    fn plugin_files_say_their_platforms() {
        let i = info("plugin", "CMI-9.8.10.4.jar", &[("plugin.yml", "name: CMI\nversion: '9.8.10.4'\napi-version: \"1.21\"\nfolia-supported: true\ncommands:\n  name: x\n")]);
        assert_eq!((i.name.as_deref(), i.version.as_deref(), i.note), (Some("CMI"), Some("9.8.10.4"), None));
        assert_eq!(i.mc, ["1.21"]);
        assert_eq!(i.loaders, ["paper", "spigot", "bukkit", "purpur", "folia"]);
        let i = info("plugin", "Proxy-2.0.jar", &[("velocity-plugin.json", r#"{"id":"proxy","name":"Proxy","version":"2.0"}"#), ("bungee.yml", "name: Proxy\nversion: 2.0\n")]);
        assert_eq!(i.loaders, ["bungeecord", "waterfall", "velocity"]);
        assert!(i.mc.is_empty() && i.note.is_none());
        let i = info("plugin", "Nothing-fabric-1.21.jar", &[]);
        assert!(i.loaders.is_empty(), "a plugin never takes mod loaders from its name");
    }

    #[test]
    fn plugins_and_nothing() {
        let i = info("mod", "CMI-9.8.10.4.jar", &[("plugin.yml", "name: CMI\nversion: 9.8.10.4\n")]);
        assert_eq!(i.note, Some("plugin"));
        assert!(i.loaders.is_empty());
        let i = info("mod", "thing.jar", &[]);
        assert_eq!(i.note, Some("noInfo"));
        let i = info("mod", "x.jar", &[("fabric.mod.json", r#"{"id":"x","version":"1","depends":{"minecraft":"*"}}"#)]);
        assert_eq!(i.note, Some("anyVersion"));
        assert!(i.mc.is_empty());
    }

    #[test]
    fn modpacks_and_shaders() {
        let i = info("modpack", "p.mrpack", &[("modrinth.index.json", r#"{"name":"P","versionId":"1.4","dependencies":{"minecraft":"1.21.1","neoforge":"21.1.1"}}"#)]);
        assert_eq!((i.version.as_deref(), i.mc.as_slice(), i.loaders.as_slice()), (Some("1.4"), ["1.21.1".to_string()].as_slice(), ["neoforge".to_string()].as_slice()));
        let i = info("shader", "s.zip", &[("shaders/final.fsh", "")]);
        assert_eq!(i.loaders, ["iris", "optifine"]);
    }

    #[test]
    fn many_versions_are_trimmed() {
        let mut many: Vec<String> = (0..60).map(|i| format!("1.{}", 100 - i)).collect();
        many.push("1.8.9".into());
        let i = info_from("mod", "x.jar", |n| (n == "fabric.mod.json").then(|| r#"{"id":"x","version":"1","depends":{"minecraft":">=1.8"}}"#.to_string()), |_| false, &many);
        assert_eq!(i.mc.len(), MAX_MC);
        assert_eq!(i.note, Some("trimmed"));
    }
}
