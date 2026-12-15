//! Versions that fit. A mod's jar says which loader versions and which versions of other mods it runs with
//! (fabric.mod.json and quilt.mod.json `depends`, mods.toml `versionRange`), and the loader refuses to start when one
//! isn't met. Installs from Discover, Install many, Resin Boost, the missing-mod check and Update read that from the
//! file they're about to download (a few small ranged requests, see jarmeta.rs) and:
//! - take the newest file whose needs the instance meets, walking back through older files of the same Minecraft
//!   version and loader when the newest doesn't fit (at most [`WALK`] of them);
//! - choose a version inside every range the installed mods ask of the new mod;
//! - update an installed mod the new one needs newer, when a version of it fits every mod, and say so;
//! - hold the install back when only a newer loader would do, so the player can update the loader first.
//!
//! Modpack installs keep the pack's own files and never come here.

use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};

use anyhow::Result;
use serde::Serialize;
use serde_json::Value;

use super::dupes::{Guard, ModPick};
use super::index::{folder_of, index_key, load_index, natural_cmp, open_zip, read_zip_text, ContentIndex};
use super::moddeps::builtin;
use super::{autodeps, curseforge, modrinth};
use crate::core::events::Task;
use crate::core::instances;
use crate::core::types::{source_of, ContentKind, ContentSource, Instance, LoaderType, PendingDownload};
use crate::{bail_tr, err_tr, tr};

/// The most files of one mod looked at when the newest doesn't fit.
pub const WALK: usize = 15;
/// Files read side by side while walking back.
const BATCH: usize = 4;

// ---------- Versions ----------

fn starts_digit(s: &str) -> bool {
    s.starts_with(|c: char| c.is_ascii_digit())
}

/// A version as it's compared: lower case, without its "+build" part, a leading "v", or the Minecraft version and
/// loader name mods put around it ("mc1.21.1-0.6.0-fabric" → "0.6.0", "1.21.1-2.3" → "2.3" for Minecraft 1.21.1).
pub fn clean(v: &str, mc: &str) -> String {
    let mut s = v.trim().to_lowercase();
    if let Some(i) = s.find('+') {
        s.truncate(i);
    }
    let mc = mc.trim().to_lowercase();
    loop {
        let len = s.len();
        if let Some(r) = s.strip_prefix('v').filter(|r| starts_digit(r)) {
            s = r.to_string();
        }
        // "mc1.21-…" whatever the Minecraft version.
        if let Some(r) = s.strip_prefix("mc") {
            let end = r.find(|c: char| !(c.is_ascii_digit() || c == '.')).unwrap_or(r.len());
            if end > 0 && r[end..].starts_with(['-', '_']) && starts_digit(&r[end + 1..]) {
                s = r[end + 1..].to_string();
            }
        }
        if !mc.is_empty() {
            for p in [format!("{mc}-"), format!("{mc}_")] {
                if let Some(r) = s.strip_prefix(&p).filter(|r| starts_digit(r)) {
                    s = r.to_string();
                }
            }
            for x in [format!("-mc{mc}"), format!("_mc{mc}"), format!("-{mc}"), format!("_{mc}")] {
                if let Some(r) = s.strip_suffix(&x).filter(|r| starts_digit(r)) {
                    s = r.to_string();
                }
            }
        }
        for w in ["neoforge", "forge", "fabric", "quilt"] {
            if let Some(r) = s.strip_prefix(&format!("{w}-")).filter(|r| starts_digit(r)) {
                s = r.to_string();
            }
            if let Some(r) = s.strip_suffix(&format!("-{w}")).filter(|r| starts_digit(r)) {
                s = r.to_string();
            }
        }
        if s.len() == len {
            return s;
        }
    }
}

/// Whether a version can be compared at all (not empty, not a "${version}" left in by a build).
fn usable(clean: &str) -> bool {
    starts_digit(clean) && !clean.contains("${")
}

/// One dotted part: numbers as numbers, then what follows them ("2a").
fn cmp_part(x: &str, y: &str) -> Ordering {
    let split = |s: &str| {
        let end = s.find(|c: char| !c.is_ascii_digit()).unwrap_or(s.len());
        (s[..end].parse::<u64>().ok(), s[end..].to_string())
    };
    match (split(x), split(y)) {
        ((Some(a), ra), (Some(b), rb)) => a.cmp(&b).then_with(|| natural_cmp(&ra, &rb)),
        _ => natural_cmp(x, y),
    }
}

/// A pre-release part: numbers below words, numbers by value ("beta.2" < "beta.10" < "rc.1").
fn cmp_ident(x: &str, y: &str) -> Ordering {
    match (x.parse::<u64>(), y.parse::<u64>()) {
        (Ok(a), Ok(b)) => a.cmp(&b),
        (Ok(_), Err(_)) => Ordering::Less,
        (Err(_), Ok(_)) => Ordering::Greater,
        _ => natural_cmp(x, y),
    }
}

/// Compares two cleaned versions leniently: missing parts count as 0 ("0.6" = "0.6.0"), and a pre-release sorts
/// below its release ("1.0.0-beta.2" < "1.0.0").
pub fn cmp(a: &str, b: &str) -> Ordering {
    let split = |v: &str| match v.split_once('-') {
        Some((c, p)) => (c.to_string(), Some(p.to_string())),
        None => (v.to_string(), None),
    };
    let ((ca, pa), (cb, pb)) = (split(a), split(b));
    let (xa, xb): (Vec<&str>, Vec<&str>) = (ca.split('.').collect(), cb.split('.').collect());
    for i in 0..xa.len().max(xb.len()) {
        let o = cmp_part(xa.get(i).copied().unwrap_or("0"), xb.get(i).copied().unwrap_or("0"));
        if o != Ordering::Equal {
            return o;
        }
    }
    match (pa, pb) {
        (None, None) => Ordering::Equal,
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(p), Some(q)) => {
            let (p, q): (Vec<&str>, Vec<&str>) = (p.split(['.', '-']).collect(), q.split(['.', '-']).collect());
            for (x, y) in p.iter().zip(q.iter()) {
                let o = cmp_ident(x, y);
                if o != Ordering::Equal {
                    return o;
                }
            }
            p.len().cmp(&q.len())
        }
    }
}

/// "0.6.0+mc1.21.1" → "0.6.0", for messages.
pub fn short(v: &str) -> String {
    v.trim().split('+').next().unwrap_or(v).to_string()
}

// ---------- Ranges ----------

#[derive(Debug, Clone, PartialEq)]
enum Pred {
    Ge(String),
    Gt(String),
    Le(String),
    Lt(String),
    Eq(String),
}

impl Pred {
    fn ok(&self, v: &str, mc: &str) -> bool {
        let o = |w: &str| cmp(v, &clean(w, mc));
        match self {
            Pred::Ge(w) => o(w) != Ordering::Less,
            Pred::Gt(w) => o(w) == Ordering::Greater,
            Pred::Le(w) => o(w) != Ordering::Greater,
            Pred::Lt(w) => o(w) == Ordering::Less,
            Pred::Eq(w) => o(w) == Ordering::Equal,
        }
    }
}

/// The version after `v` at dotted part `at` ("1.2.3", 1 → "1.3"; "0.18", 0 → "1").
fn bump(v: &str, at: usize) -> String {
    let core = v.split(['-', '+']).next().unwrap_or(v);
    let mut nums: Vec<u64> = core.split('.').map(|p| p.chars().take_while(char::is_ascii_digit).collect::<String>().parse().unwrap_or(0)).collect();
    while nums.len() <= at {
        nums.push(0);
    }
    nums[at] += 1;
    nums.truncate(at + 1);
    nums.iter().map(u64::to_string).collect::<Vec<_>>().join(".")
}

/// One Fabric predicate word: ">=1.0", "<2", "=1.2.3", "~1.2", "^1", "1.2.x", "*". None when it can't be read.
fn fabric_word(w: &str) -> Option<Vec<Pred>> {
    let (op, v) = [">=", "<=", ">", "<", "=", "~", "^"].iter().find_map(|op| w.strip_prefix(op).map(|r| (*op, r.trim()))).unwrap_or(("", w.trim()));
    if v.is_empty() {
        return None;
    }
    if op.is_empty() || op == "=" {
        if v == "*" || v.eq_ignore_ascii_case("x") {
            return Some(vec![]);
        }
        let parts: Vec<&str> = v.split('.').collect();
        if let Some(i) = parts.iter().position(|p| matches!(*p, "x" | "X" | "*")) {
            let base = parts[..i].join(".");
            return starts_digit(&base).then(|| vec![Pred::Ge(base.clone()), Pred::Lt(bump(&base, i - 1))]);
        }
    }
    if !starts_digit(v) {
        return None;
    }
    let v = v.to_string();
    Some(match op {
        ">=" => vec![Pred::Ge(v)],
        "<=" => vec![Pred::Le(v)],
        ">" => vec![Pred::Gt(v)],
        "<" => vec![Pred::Lt(v)],
        "~" => vec![Pred::Ge(v.clone()), Pred::Lt(bump(&v, 1))],
        "^" => vec![Pred::Ge(v.clone()), Pred::Lt(bump(&v, 0))],
        _ => vec![Pred::Eq(v)],
    })
}

/// A Fabric range string: words that must all hold (">=0.5 <0.6"). An operator on its own joins the next word.
fn fabric_and(s: &str) -> Option<Vec<Pred>> {
    let mut words: Vec<String> = Vec::new();
    let mut pending = String::new();
    for w in s.split_whitespace() {
        if w.chars().all(|c| matches!(c, '>' | '<' | '=' | '~' | '^')) {
            pending.push_str(w);
            continue;
        }
        words.push(format!("{pending}{w}"));
        pending.clear();
    }
    if !pending.is_empty() {
        return None;
    }
    let mut out = Vec::new();
    for w in words {
        out.extend(fabric_word(&w)?);
    }
    Some(out)
}

/// What a mod asks of another mod (or of the loader, or Java): alternatives, any of which will do, each a list of
/// conditions that must all hold. A range that can't be read allows everything: a guess shouldn't block an install.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Req {
    /// As the mod wrote it, for messages.
    pub text: String,
    /// What it was read from, to read it again later (a Fabric list, or one Maven range).
    pub raw: Vec<String>,
    alts: Option<Vec<Vec<Pred>>>,
}

impl Req {
    /// Any version.
    pub fn any() -> Req {
        Req { text: "*".into(), raw: vec!["*".into()], alts: Some(vec![vec![]]) }
    }

    /// Fabric's and Quilt's ranges: each string one alternative (a JSON array means any of them).
    pub fn fabric(list: &[String]) -> Req {
        let alts: Option<Vec<Vec<Pred>>> = if list.is_empty() { Some(vec![vec![]]) } else { list.iter().map(|s| fabric_and(s)).collect() };
        Req { text: list.join(" || "), raw: list.to_vec(), alts }
    }

    /// Forge's and NeoForge's Maven ranges: "[1.0,)", "[4.4,5)", "(,2.0]", "[1.2]", several joined by commas (any
    /// of them), or a bare version meaning that one or newer.
    pub fn maven(s: &str) -> Req {
        let t = s.trim();
        let alts = if t.is_empty() || t == "*" {
            Some(vec![vec![]])
        } else if !t.starts_with(['[', '(']) {
            starts_digit(t).then(|| vec![vec![Pred::Ge(t.to_string())]])
        } else {
            maven_sets(t)
        };
        Req { text: t.to_string(), raw: vec![t.to_string()], alts }
    }

    /// A range written for `loader` (Maven for Forge and NeoForge, Fabric's otherwise), from `raw`.
    pub fn for_loader(loader: LoaderType, raw: &[String]) -> Req {
        match loader {
            LoaderType::Forge | LoaderType::Neoforge => Req::maven(raw.first().map(String::as_str).unwrap_or("")),
            _ => Req::fabric(raw),
        }
    }

    /// Whether `version` is inside: None when the range or the version can't be read.
    pub fn check(&self, version: &str, mc: &str) -> Option<bool> {
        let alts = self.alts.as_ref()?;
        if alts.iter().any(Vec::is_empty) {
            return Some(true);
        }
        let v = clean(version, mc);
        if !usable(&v) {
            return None;
        }
        Some(alts.iter().any(|all| all.iter().all(|p| p.ok(&v, mc))))
    }

    /// Whether `version` may be used: inside, or not readable either way.
    pub fn allows(&self, version: &str, mc: &str) -> bool {
        self.check(version, mc).unwrap_or(true)
    }

    /// Whether this asks for nothing in particular.
    pub fn is_any(&self) -> bool {
        self.alts.as_ref().is_some_and(|a| a.iter().any(Vec::is_empty))
    }
}

fn maven_sets(t: &str) -> Option<Vec<Vec<Pred>>> {
    let mut out = Vec::new();
    let mut rest = t;
    while !rest.trim().is_empty() {
        rest = rest.trim_start().trim_start_matches(',').trim_start();
        let open = rest.chars().next()?;
        if open != '[' && open != '(' {
            return None;
        }
        let len = rest.find([']', ')'])?;
        let (inner, close) = (&rest[1..len], &rest[len..len + 1]);
        rest = &rest[len + 1..];
        let set = match inner.split_once(',') {
            None => {
                let v = inner.trim();
                if !starts_digit(v) {
                    return None;
                }
                vec![Pred::Eq(v.to_string())]
            }
            Some((lo, hi)) => {
                let (lo, hi) = (lo.trim(), hi.trim());
                let mut set = Vec::new();
                if !lo.is_empty() {
                    if !starts_digit(lo) {
                        return None;
                    }
                    set.push(if open == '[' { Pred::Ge(lo.into()) } else { Pred::Gt(lo.into()) });
                }
                if !hi.is_empty() {
                    if !starts_digit(hi) {
                        return None;
                    }
                    set.push(if close == "]" { Pred::Le(hi.into()) } else { Pred::Lt(hi.into()) });
                }
                set
            }
        };
        out.push(set);
    }
    (!out.is_empty()).then_some(out)
}

fn strings(v: &Value) -> Option<Vec<String>> {
    match v {
        Value::String(s) => Some(vec![s.clone()]),
        Value::Array(a) => a.iter().map(|x| x.as_str().map(str::to_string)).collect(),
        _ => None,
    }
}

/// A fabric.mod.json `depends` value: a string, or an array of strings (any of them).
fn fabric_req(v: &Value) -> Req {
    match strings(v) {
        Some(list) => Req::fabric(&list),
        None => Req { text: v.to_string(), raw: vec![], alts: None },
    }
}

/// A quilt.mod.json `versions` value: a string, an array (any), or `{"any": […]}` / `{"all": […]}`.
fn quilt_req(v: &Value) -> Req {
    if let Some(list) = strings(v) {
        return Req::fabric(&list);
    }
    if let Some(any) = v.get("any") {
        return quilt_req(any);
    }
    if let Some(list) = v.get("all").and_then(strings) {
        let joined = list.join(" ");
        return Req::fabric(&[joined]);
    }
    Req { text: v.to_string(), raw: vec![], alts: None }
}

// ---------- What a jar asks ----------

const FABRIC: &str = "fabric.mod.json";
const QUILT: &str = "quilt.mod.json";
const MODS_TOML: &str = "META-INF/mods.toml";
const NEO_TOML: &str = "META-INF/neoforge.mods.toml";
const JARJAR: &str = "META-INF/jarjar/metadata.json";
/// The files read from a jar on a download site.
const META: [&str; 5] = [FABRIC, QUILT, MODS_TOML, NEO_TOML, JARJAR];

/// What one mod jar is and asks for, as the instance's loader reads it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Wants {
    /// Its mod ids, with what it `provides` (lower case).
    pub ids: Vec<String>,
    /// Mod ids of the jars bundled inside it (their versions aren't known).
    pub bundled: Vec<String>,
    pub name: Option<String>,
    pub version: Option<String>,
    /// What it asks of the instance's own loader.
    pub loader: Option<Req>,
    pub java: Option<Req>,
    /// The other mods it can't run without, and their versions.
    pub deps: Vec<(String, Req)>,
}

impl Wants {
    fn label(&self, fallback: &str) -> String {
        self.name.clone().or_else(|| self.ids.first().cloned()).unwrap_or_else(|| fallback.to_string())
    }

    fn add_dep(&mut self, id: &str, req: Req, loader_ids: &[&str]) {
        let id = id.trim().to_lowercase();
        if loader_ids.contains(&id.as_str()) {
            self.loader = Some(req);
        } else if id == "java" {
            self.java = Some(req);
        } else if !builtin(&id) && !id.is_empty() {
            self.deps.push((id, req));
        }
    }
}

fn json(text: &str) -> Option<Value> {
    serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()
}

fn usable_text(v: Option<&str>) -> Option<String> {
    v.map(str::trim).filter(|s| !s.is_empty() && !s.contains("${")).map(str::to_string)
}

/// fabric.mod.json. `fabricloader` counts as the loader only on Fabric itself (Quilt has its own versions).
fn fabric_wants(text: &str, loader_counts: bool) -> Option<Wants> {
    let v = json(text)?;
    let mut w = Wants::default();
    w.ids.extend(v.get("id").and_then(Value::as_str).map(|s| s.trim().to_lowercase()));
    for p in v.get("provides").and_then(Value::as_array).into_iter().flatten() {
        w.ids.extend(p.as_str().map(|s| s.trim().to_lowercase()));
    }
    w.version = usable_text(v.get("version").and_then(Value::as_str));
    w.name = usable_text(v.get("name").and_then(Value::as_str));
    let loader_ids: &[&str] = if loader_counts { &["fabricloader", "fabric-loader"] } else { &[] };
    for (k, r) in v.get("depends").and_then(Value::as_object).into_iter().flatten() {
        if !loader_counts && matches!(k.as_str(), "fabricloader" | "fabric-loader") {
            continue;
        }
        w.add_dep(k, fabric_req(r), loader_ids);
    }
    Some(w)
}

/// quilt.mod.json: `quilt_loader.id`, `provides`, `version` and `depends` (strings or objects; optional ones skipped).
fn quilt_wants(text: &str) -> Option<Wants> {
    let v = json(text)?;
    let q = v.get("quilt_loader")?;
    let mut w = Wants::default();
    let id_of = |e: &Value| match e {
        Value::String(s) => Some(s.trim().to_lowercase()),
        Value::Object(o) => o.get("id").and_then(Value::as_str).map(|s| s.trim().to_lowercase()),
        _ => None,
    };
    w.ids.extend(q.get("id").and_then(Value::as_str).map(|s| s.trim().to_lowercase()));
    for p in q.get("provides").and_then(Value::as_array).into_iter().flatten() {
        w.ids.extend(id_of(p));
    }
    w.version = usable_text(q.get("version").and_then(Value::as_str));
    w.name = usable_text(q.pointer("/metadata/name").and_then(Value::as_str));
    for d in q.get("depends").and_then(Value::as_array).into_iter().flatten() {
        if d.get("optional").and_then(Value::as_bool) == Some(true) {
            continue;
        }
        let Some(id) = id_of(d) else { continue };
        // Quilt modules carry the group too ("org.quiltmc:quilt_loader").
        let id = id.rsplit(':').next().unwrap_or(&id).to_string();
        let req = d.get("versions").or_else(|| d.get("version")).map(quilt_req).unwrap_or_else(Req::any);
        w.add_dep(&id, req, &["quilt_loader"]);
    }
    Some(w)
}

/// mods.toml / neoforge.mods.toml: the `[[mods]]` ids (version and name of the first) and each required
/// `[[dependencies.x]]` table's `modId` and `versionRange`, unless only a server needs it.
fn toml_wants(text: &str, loader_ids: &[&str]) -> Option<Wants> {
    #[derive(Default)]
    struct Dep {
        id: Option<String>,
        range: String,
        required: bool,
        server_only: bool,
    }
    let value = |v: &str| v.split('#').next().unwrap_or_default().trim().trim_matches(['"', '\'']).to_string();
    let mut w = Wants::default();
    let (mut table, mut dep, mut first) = (String::new(), Dep::default(), true);
    let finish = |table: &str, dep: &mut Dep, w: &mut Wants| {
        if table.starts_with("[[dependencies") && dep.required && !dep.server_only {
            if let Some(id) = dep.id.take() {
                w.add_dep(&id, Req::maven(&dep.range), loader_ids);
            }
        }
        *dep = Dep::default();
    };
    for raw in text.trim_start_matches('\u{feff}').lines() {
        let line = raw.trim();
        if line.starts_with('[') {
            finish(&table, &mut dep, &mut w);
            if table == "[[mods]]" {
                first = false;
            }
            table = line.split('#').next().unwrap_or_default().chars().filter(|c| !c.is_whitespace()).collect();
            continue;
        }
        let Some((key, v)) = line.split_once('=') else { continue };
        let (key, v) = (key.trim().trim_matches('"'), value(v));
        let dep_table = table.starts_with("[[dependencies");
        match key {
            "modId" if table == "[[mods]]" => w.ids.push(v.to_lowercase()),
            "version" if table == "[[mods]]" && first => w.version = usable_text(Some(v.as_str())),
            "displayName" if table == "[[mods]]" && first => w.name = usable_text(Some(v.as_str())),
            "modId" if dep_table => dep.id = Some(v),
            "versionRange" if dep_table => dep.range = v,
            "mandatory" if dep_table => dep.required = v == "true",
            "type" if dep_table => dep.required = v.eq_ignore_ascii_case("required"),
            "side" if dep_table => dep.server_only = v.eq_ignore_ascii_case("server"),
            _ => {}
        }
    }
    finish(&table, &mut dep, &mut w);
    (!w.ids.is_empty()).then_some(w)
}

/// What a jar asks where `loader` plays it, from its metadata files (looked up by name) and the mod ids of the jars
/// bundled in it. None when it has no file that loader reads.
pub fn wants_of(files: &BTreeMap<&str, String>, nested: &[String], loader: LoaderType, mc: &str) -> Option<Wants> {
    let f = |name: &str| files.get(name).map(String::as_str);
    let mut w = match loader {
        LoaderType::Fabric | LoaderType::Legacyfabric | LoaderType::Ornithe => fabric_wants(f(FABRIC)?, true)?,
        LoaderType::Quilt => f(QUILT).and_then(quilt_wants).or_else(|| f(FABRIC).and_then(|t| fabric_wants(t, false)))?,
        // NeoForge for 1.20.1 is a Forge fork: its mods ask for "forge" in mods.toml.
        LoaderType::Neoforge => match f(NEO_TOML) {
            Some(t) => toml_wants(t, &["neoforge"])?,
            None => {
                let ids: &[&str] = if mc == "1.20.1" { &["neoforge", "forge"] } else { &["neoforge"] };
                toml_wants(f(MODS_TOML)?, ids)?
            }
        },
        LoaderType::Forge => toml_wants(f(MODS_TOML)?, &["forge"])?,
        _ => return None,
    };
    w.bundled = nested.iter().filter(|n| !w.ids.contains(n)).cloned().collect();
    Some(w)
}

/// A jar's metadata texts and bundled mod ids.
#[derive(Debug, Default)]
pub struct JarTexts {
    files: BTreeMap<&'static str, String>,
    nested: Vec<String>,
}

type Stamp = (u64, Option<SystemTime>);

/// A local jar's texts (blocking), kept while the file stays the same.
fn local_texts(path: &Path) -> Arc<JarTexts> {
    static CACHE: OnceLock<Mutex<HashMap<PathBuf, (Stamp, Arc<JarTexts>)>>> = OnceLock::new();
    let cache = CACHE.get_or_init(Default::default);
    let stamp: Stamp = std::fs::metadata(path).map(|m| (m.len(), m.modified().ok())).unwrap_or_default();
    if let Some((s, t)) = cache.lock().unwrap().get(path) {
        if *s == stamp {
            return t.clone();
        }
    }
    let mut out = JarTexts::default();
    if let Ok(mut zip) = open_zip(path) {
        for name in [FABRIC, QUILT, MODS_TOML, NEO_TOML] {
            if let Ok(Some(t)) = read_zip_text(&mut zip, name) {
                out.files.insert(name, t);
            }
        }
        out.nested = zip
            .file_names()
            .filter(|n| (n.starts_with("META-INF/jars/") || n.starts_with("META-INF/jarjar/")) && n.ends_with(".jar"))
            .filter_map(autodeps::nested_id)
            .collect();
    }
    let out = Arc::new(out);
    cache.lock().unwrap().insert(path.to_path_buf(), (stamp, out.clone()));
    out
}

/// Remote reads kept for this session (by URL): a file doesn't change once it's on a site.
static REMOTE: Mutex<Option<HashMap<String, Option<Arc<JarTexts>>>>> = Mutex::new(None);

async fn remote_texts(url: &str, size: u64) -> Option<Arc<JarTexts>> {
    if let Some(hit) = REMOTE.lock().unwrap().get_or_insert_with(HashMap::new).get(url) {
        return hit.clone();
    }
    let got = super::jarmeta::remote_zip_texts(url, size, &META).await.filter(|t| !t.is_empty()).map(|files| {
        let nested = autodeps::provided(&files).into_iter().collect();
        Arc::new(JarTexts { files, nested })
    });
    REMOTE.lock().unwrap().get_or_insert_with(HashMap::new).insert(url.to_string(), got.clone());
    got
}

// ---------- The instance ----------

/// A mod file that's on.
#[derive(Debug, Clone, Default)]
pub struct Have {
    pub file: String,
    pub project_id: Option<String>,
    pub wants: Wants,
}

impl Have {
    pub fn name(&self) -> String {
        self.wants.label(&self.file)
    }
}

/// The instance as fitting sees it.
#[derive(Debug, Clone)]
pub struct World {
    pub mc: String,
    pub loader: LoaderType,
    pub loader_version: Option<String>,
    pub java: Option<u32>,
    pub jars: Vec<Have>,
}

/// Loaders whose mods say what they need.
fn fits_loader(l: LoaderType) -> bool {
    l.fabric_based() || matches!(l, LoaderType::Forge | LoaderType::Neoforge)
}

/// The mods that are on in `inst` (blocking), named by the content index where it knows them.
pub fn read_world(inst: &Instance, idx: &ContentIndex) -> World {
    let dir = folder_of(inst, ContentKind::Mod);
    let files: Vec<String> = super::clash::jar_names(&dir).into_iter().collect();
    let texts = crate::core::fsutil::in_parallel(&files, |f| local_texts(&dir.join(f)));
    let jars = files
        .into_iter()
        .zip(texts)
        .filter_map(|(file, t)| {
            let wants = wants_of(&t.files, &t.nested, inst.loader, &inst.mc_version)?;
            let project_id = idx.get(&index_key(ContentKind::Mod, &file)).map(|e| e.project_id.clone()).filter(|p| !p.is_empty());
            Some(Have { file, project_id, wants })
        })
        .collect();
    World { mc: inst.mc_version.clone(), loader: inst.loader, loader_version: inst.loader_version.clone(), java: None, jars }
}

/// Whether installed `h` is a copy of the mod being judged (it goes when that one comes in).
fn same_mod(h: &Have, w: &Wants, project: Option<&str>) -> bool {
    project.is_some_and(|p| h.project_id.as_deref() == Some(p)) || h.wants.ids.iter().any(|i| w.ids.contains(i))
}

/// A mod's need that an installed mod doesn't meet: `jar` (in the world) provides `id`, outside `req`.
#[derive(Debug, Clone, PartialEq)]
pub struct Unmet {
    pub id: String,
    pub req: Req,
    pub jar: usize,
}

/// How a file would fit the instance.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Verdict {
    /// The loader version it needs, when the instance's doesn't do.
    pub loader: Option<String>,
    pub java: Option<String>,
    /// Installed mods that need it in another version: (who, range).
    pub refused: Vec<(String, String)>,
    /// What it needs of installed mods that they don't meet.
    pub unmet: Vec<Unmet>,
}

impl Verdict {
    pub fn fits(&self) -> bool {
        self.loader.is_none() && self.java.is_none() && self.refused.is_empty() && self.unmet.is_empty()
    }
}

/// How mod `w` (of `project`) would fit `world`: its loader and Java, what installed mods ask of it, and what it asks
/// of them. Copies of the same mod don't count: they're replaced.
pub fn judge(w: &Wants, world: &World, project: Option<&str>) -> Verdict {
    let mc = world.mc.as_str();
    let mut v = Verdict::default();
    if let (Some(r), Some(have)) = (&w.loader, &world.loader_version) {
        if r.check(have, "") == Some(false) {
            v.loader = Some(r.text.clone());
        }
    }
    if let (Some(r), Some(j)) = (&w.java, world.java) {
        if r.check(&j.to_string(), "") == Some(false) {
            v.java = Some(r.text.clone());
        }
    }
    for (i, h) in world.jars.iter().enumerate() {
        if same_mod(h, w, project) {
            continue;
        }
        if let Some(ver) = &w.version {
            for (id, r) in &h.wants.deps {
                if w.ids.contains(id) && r.check(ver, mc) == Some(false) {
                    v.refused.push((h.name(), r.text.clone()));
                }
            }
        }
        if let Some(hv) = &h.wants.version {
            for (id, r) in &w.deps {
                if h.wants.ids.contains(id) && r.check(hv, mc) == Some(false) {
                    v.unmet.push(Unmet { id: id.clone(), req: r.clone(), jar: i });
                }
            }
        }
    }
    v
}

/// Installed mods another installed mod needs in another version: (jar, [(who, range)]).
pub fn out_of_range(world: &World) -> Vec<(usize, Vec<(String, Req)>)> {
    let mut out: Vec<(usize, Vec<(String, Req)>)> = Vec::new();
    for (i, h) in world.jars.iter().enumerate() {
        let Some(hv) = &h.wants.version else { continue };
        let mut needs = Vec::new();
        for (k, j) in world.jars.iter().enumerate() {
            if k == i || j.wants.ids.iter().any(|x| h.wants.ids.contains(x)) {
                continue;
            }
            for (id, r) in &j.wants.deps {
                if h.wants.ids.contains(id) && r.check(hv, &world.mc) == Some(false) {
                    needs.push((j.name(), r.clone()));
                }
            }
        }
        if !needs.is_empty() {
            out.push((i, needs));
        }
    }
    out
}

// ---------- Files on the sites ----------

/// A file a site offers for the instance (newest first in a list).
#[derive(Debug, Clone, Default)]
pub struct Cand {
    pub version_id: String,
    /// The site's version name, for messages when the jar doesn't say.
    pub number: String,
    pub url: Option<String>,
    pub size: Option<u64>,
}

/// What a file asks, read from its site in small parts. None when it can't be read.
pub async fn cand_wants(c: &Cand, loader: LoaderType, mc: &str) -> Option<Wants> {
    let (url, size) = (c.url.as_deref()?, c.size.filter(|s| *s > 0)?);
    let t = remote_texts(url, size).await?;
    wants_of(&t.files, &t.nested, loader, mc)
}

/// A project's files for the instance, newest first (Modrinth or CurseForge).
pub async fn candidates(inst: &Instance, project_id: &str) -> Result<Vec<Cand>> {
    match source_of(project_id) {
        ContentSource::Curseforge => curseforge::candidates(inst, project_id).await,
        ContentSource::Modrinth => modrinth::candidates(inst, project_id).await,
        _ => Ok(Vec::new()),
    }
}

/// `list[from..to]`'s wants, read side by side.
async fn read_batch(list: &[Cand], loader: LoaderType, mc: &str) -> Vec<Option<Wants>> {
    futures::future::join_all(list.iter().map(|c| cand_wants(c, loader, mc))).await
}

// ---------- What the UI is told ----------

/// An installed mod updated so another one runs: "Also updated {name} {from} → {to} because {who} needs {range}".
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AlsoUpdated {
    pub name: String,
    pub from: String,
    pub to: String,
    pub who: String,
    pub range: String,
}

/// An install held back because the mod needs a newer loader than the instance's.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LoaderNeed {
    /// The mod.
    pub name: String,
    /// The loader as players know it ("Fabric Loader").
    pub loader: String,
    /// The range the mod wrote.
    pub want: String,
    /// The instance's loader version.
    pub have: String,
    /// The range again, as `content:fitLoader` takes it back.
    pub range: Vec<String>,
    /// What to install once the loader is updated.
    pub pick: Option<ModPick>,
}

/// The loader's name in messages.
pub fn loader_title(l: LoaderType) -> &'static str {
    match l {
        LoaderType::Fabric => "Fabric Loader",
        LoaderType::Quilt => "Quilt Loader",
        LoaderType::Legacyfabric => "Legacy Fabric Loader",
        LoaderType::Ornithe => "Ornithe Loader",
        other => super::clash::loader_name(other),
    }
}

// ---------- Choosing ----------

/// An installed mod to switch to another version once the current install is in.
#[derive(Debug, Clone)]
pub struct Update {
    pub project_id: String,
    pub version_id: String,
    pub note: AlsoUpdated,
}

/// The version of installed `world.jars[jar]` (newest first, at most [`WALK`]) that's inside every one of `needs`
/// and fits the rest of `world`.
async fn find_update(inst: &Instance, world: &World, jar: usize, needs: &[(String, Req)]) -> Option<Update> {
    let h = &world.jars[jar];
    let project = match &h.project_id {
        Some(p) => p.clone(),
        None => autodeps::find(inst, h.wants.ids.first()?).await?,
    };
    let cands = candidates(inst, &project).await.ok()?;
    let cands = &cands[..cands.len().min(WALK)];
    for chunk in cands.chunks(BATCH) {
        let wants = read_batch(chunk, inst.loader, &inst.mc_version).await;
        if let Some(u) = pick_update(world, jar, needs, &project, chunk, &wants) {
            return Some(u);
        }
    }
    None
}

/// The first of `cands` (with their `wants`, newest first) that [`find_update`] would take.
fn pick_update(world: &World, jar: usize, needs: &[(String, Req)], project: &str, cands: &[Cand], wants: &[Option<Wants>]) -> Option<Update> {
    let h = &world.jars[jar];
    let have = h.wants.version.as_deref().map(|v| clean(v, &world.mc));
    for (c, w) in cands.iter().zip(wants) {
        let Some(w) = w else { continue };
        let Some(ver) = w.version.clone() else { continue };
        if have.as_deref() == Some(clean(&ver, &world.mc).as_str()) || !needs.iter().all(|(_, r)| r.check(&ver, &world.mc) == Some(true)) {
            continue;
        }
        if judge(w, world, Some(project)).fits() {
            let (who, range) = needs.first().map(|(w, r)| (w.clone(), r.text.clone())).unwrap_or_default();
            let note = AlsoUpdated { name: h.name(), from: short(h.wants.version.as_deref().unwrap_or("?")), to: short(&ver), who, range };
            return Some(Update { project_id: project.to_string(), version_id: c.version_id.clone(), note });
        }
    }
    None
}

/// Updates of installed mods that make room for `new` (of `project`): one per mod whose version it doesn't take.
/// None when one of them has no version that fits everyone.
async fn plan_updates(inst: &Instance, world: &World, new: &Wants, project: &str, unmet: &[Unmet]) -> Option<Vec<Update>> {
    let mut with_new = world.clone();
    with_new.jars.retain(|h| !same_mod(h, new, Some(project)));
    with_new.jars.push(Have { file: String::new(), project_id: Some(project.to_string()), wants: new.clone() });
    let who = new.label(project);
    let mut by_jar: BTreeMap<usize, Vec<(String, Req)>> = BTreeMap::new();
    for u in unmet {
        by_jar.entry(u.jar).or_default().push((who.clone(), u.req.clone()));
    }
    let mut out = Vec::new();
    for (jar, needs) in by_jar {
        // The same jar in the world with the new mod (it was left in: it's another mod).
        let file = &world.jars[jar].file;
        let at = with_new.jars.iter().position(|h| &h.file == file)?;
        out.push(find_update(inst, &with_new, at, &needs).await?);
    }
    Some(out)
}

/// What [`decide`] found.
enum Decision {
    Take(usize, Option<Wants>, Vec<Update>),
    Loader(LoaderNeed, anyhow::Error),
    Fail(anyhow::Error),
}

/// Picks the file of `project` to install from `cands` (newest first): see the top of this file.
async fn decide(inst: &Instance, world: &World, project: &str, title: &str, cands: &[Cand], first: Option<Wants>, pinned: bool) -> Decision {
    let limit = if pinned { 1 } else { WALK.min(cands.len()) };
    let mut read: Vec<Option<Option<Wants>>> = vec![None; limit];
    read[0] = Some(first);
    let mut loader_miss: Option<(String, Req)> = None;
    let mut java_miss: Option<String> = None;
    let mut refusal: Option<(String, String)> = None;
    let mut wanting: Option<(Wants, Vec<Unmet>)> = None;
    let mut i = 0;
    while i < limit {
        if read[i].is_none() {
            let end = (i + BATCH).min(limit);
            for (k, w) in read_batch(&cands[i..end], inst.loader, &inst.mc_version).await.into_iter().enumerate() {
                read[i + k] = Some(w);
            }
        }
        let Some(w) = read[i].take().flatten() else {
            // The newest can't be read: install it as before. An older one that can't be read is passed over.
            if i == 0 {
                return Decision::Take(0, None, Vec::new());
            }
            i += 1;
            continue;
        };
        let v = judge(&w, world, Some(project));
        if v.loader.is_some() || v.java.is_some() {
            if v.refused.is_empty() {
                if let (Some(want), None) = (&v.loader, &loader_miss) {
                    loader_miss = Some((want.clone(), w.loader.clone().unwrap_or_default()));
                }
                if v.loader.is_none() && java_miss.is_none() {
                    java_miss = v.java.clone();
                }
            }
        } else if let Some(r) = v.refused.first() {
            refusal.get_or_insert_with(|| r.clone());
        } else if v.unmet.is_empty() {
            return Decision::Take(i, Some(w), Vec::new());
        } else if wanting.is_none() {
            // The newest that fits otherwise: update what it needs newer, else look for an older one that doesn't.
            if let Some(ups) = plan_updates(inst, world, &w, project, &v.unmet).await {
                return Decision::Take(i, Some(w), ups);
            }
            wanting = Some((w, v.unmet));
        }
        i += 1;
    }
    let name = title.to_string();
    if let Some((w, unmet)) = wanting {
        let u = &unmet[0];
        let h = &world.jars[u.jar];
        return Decision::Fail(err_tr!(
            "fit.conflict",
            "Not added: {name} needs {dep} {range}, this instance has {dep} {have}, and no version of {dep} fits every mod",
            name = w.label(&name),
            dep = h.name(),
            range = u.req.text,
            have = short(h.wants.version.as_deref().unwrap_or("?"))
        ));
    }
    if let Some((want, req)) = loader_miss {
        let loader = loader_title(inst.loader).to_string();
        let have = world.loader_version.clone().unwrap_or_default();
        let e = err_tr!("fit.needsLoader", "{name} needs {loader} {want}; this instance has {have}", name = name, loader = loader, want = want, have = have);
        return Decision::Loader(LoaderNeed { name, loader, want, have, range: req.raw, pick: None }, e);
    }
    if let Some(want) = java_miss {
        return Decision::Fail(err_tr!(
            "fit.needsJava",
            "{name} needs Java {want}; Minecraft {mc} runs on Java {have}",
            name = name,
            want = want,
            mc = inst.mc_version,
            have = world.java.map(|j| j.to_string()).unwrap_or_default()
        ));
    }
    if let Some((who, range)) = refusal {
        return Decision::Fail(err_tr!(
            "fit.refused",
            "Not added: {who} needs {name} {range}, and no version of {name} for this Minecraft version and loader is inside it",
            who = who,
            name = name,
            range = range
        ));
    }
    Decision::Take(0, None, Vec::new())
}

/// One install's fitting: the instance as it is (read once, then kept up to date with what comes in), and what
/// to tell the player afterwards. `Fit::off()` installs exactly what's asked (a modpack's or a server's files).
#[derive(Debug, Default)]
pub struct Fit {
    on: bool,
    world: Option<World>,
    /// What the file just chosen asks (added to the world once it's in).
    last: Option<Wants>,
    pending: Vec<Update>,
    /// Installed mods updated so the new ones run.
    pub updated: Vec<AlsoUpdated>,
    /// Installs held back for a newer loader.
    pub needs: Vec<LoaderNeed>,
    /// What's being installed, to install again after a loader update.
    pub pick: Option<ModPick>,
}

impl Fit {
    pub fn on() -> Fit {
        Fit { on: true, ..Default::default() }
    }

    pub fn off() -> Fit {
        Fit::default()
    }

    pub fn is_on(&self) -> bool {
        self.on
    }

    async fn load_world(&mut self, inst: &Instance) {
        if self.world.is_some() {
            return;
        }
        let idx = load_index(&inst.id).await;
        let i = inst.clone();
        let read = tokio::task::spawn_blocking(move || read_world(&i, &idx));
        let java = tokio::time::timeout(Duration::from_secs(5), crate::server::installers::required_java(&inst.mc_version));
        let (world, java) = tokio::join!(read, java);
        let mut world = world.unwrap_or_else(|_| World { mc: inst.mc_version.clone(), loader: inst.loader, loader_version: inst.loader_version.clone(), java: None, jars: Vec::new() });
        world.java = java.ok().and_then(Result::ok);
        self.world = Some(world);
    }

    /// The file of `project` to install, as an index into `cands` (newest first). `pinned`: the player picked this
    /// file, so it's checked but never swapped for another. An error says why nothing fits; a loader that's too old
    /// is also added to `needs`.
    pub async fn choose(&mut self, inst: &Instance, project: &str, title: &str, cands: &[Cand], pinned: bool) -> Result<usize> {
        self.last = None;
        if !self.on || cands.is_empty() || !fits_loader(inst.loader) {
            return Ok(0);
        }
        let started = Instant::now();
        let (first, ()) = tokio::join!(cand_wants(&cands[0], inst.loader, &inst.mc_version), self.load_world(inst));
        let world = self.world.take().expect("loaded");
        let d = decide(inst, &world, project, title, cands, first, pinned).await;
        self.world = Some(world);
        if started.elapsed() > Duration::from_secs(2) {
            eprintln!("[fit] {title}: {} ms", started.elapsed().as_millis());
        }
        match d {
            Decision::Take(at, wants, ups) => {
                self.last = wants;
                self.pending.extend(ups);
                Ok(at)
            }
            Decision::Loader(mut need, e) => {
                need.pick = self.pick.clone();
                if !self.needs.iter().any(|n| n.name == need.name && n.pick.as_ref().map(|p| &p.id) == need.pick.as_ref().map(|p| &p.id)) {
                    self.needs.push(need);
                }
                Err(e)
            }
            Decision::Fail(e) => Err(e),
        }
    }

    /// The file chosen last is in as `file` (of `project`): the mods it replaced go from the world.
    pub fn installed(&mut self, project: &str, file: &str) {
        let (Some(world), Some(w)) = (self.world.as_mut(), self.last.take()) else { return };
        world.jars.retain(|h| !same_mod(h, &w, Some(project)) && h.file != file);
        world.jars.push(Have { file: file.to_string(), project_id: Some(project.to_string()), wants: w });
    }

    /// Whether installing `version_id` of `project` would put back the very file that's there.
    pub fn already_there(&self, inst: &Instance, idx: &ContentIndex, project: &str, version_id: &str) -> bool {
        self.on
            && idx.iter().any(|(k, e)| {
                e.project_id == project && e.version_id == version_id && k.strip_prefix("mod/").is_some_and(|f| folder_of(inst, ContentKind::Mod).join(f).exists())
            })
    }

    /// Whether anything is worth telling the player.
    pub fn has_news(&self) -> bool {
        !self.updated.is_empty() || !self.needs.is_empty()
    }

    /// Tells the UI what this install updated and held back (the `modDeps` event).
    pub fn report(&self, instance_id: &str) {
        if self.has_news() {
            let out = autodeps::Outcome { instance_id: instance_id.to_string(), updated: self.updated.clone(), needs_loader: self.needs.clone(), ..Default::default() };
            crate::core::events::emit("modDeps", out);
        }
    }
}

/// Puts in the updates of installed mods the last installs planned (exactly those versions).
pub async fn apply(inst: &Instance, task: &Task, idx: &mut ContentIndex, guard: &mut Guard, blocked: &mut Vec<PendingDownload>, fit: &mut Fit) -> Result<()> {
    let ups = std::mem::take(&mut fit.pending);
    for u in ups {
        task.update(tr!("fit.updating", "Updating {name} to {version} for {who}", name = u.note.name, version = u.note.to, who = u.note.who), None);
        let mut off = Fit::off();
        let pid = u.project_id.clone();
        let vid = Some(u.version_id.clone());
        match source_of(&pid) {
            ContentSource::Curseforge => curseforge::install_into(inst, task, idx, guard, &pid, ContentKind::Mod, vid, blocked, &mut off).await?,
            _ => modrinth::install_into(inst, task, idx, guard, &pid, ContentKind::Mod, vid, &mut off).await?,
        }
        fit.updated.push(u.note);
        // Read again next time: the updated jar has a new name.
        fit.world = None;
    }
    Ok(())
}

/// Installs `project_id` (Modrinth or CurseForge) with fitting, then the installed mods it needs updated.
#[allow(clippy::too_many_arguments)]
pub async fn install_pick(
    inst: &Instance,
    task: &Task,
    idx: &mut ContentIndex,
    guard: &mut Guard,
    blocked: &mut Vec<PendingDownload>,
    project_id: &str,
    kind: ContentKind,
    version_id: Option<String>,
    fit: &mut Fit,
) -> Result<()> {
    match source_of(project_id) {
        ContentSource::Curseforge => curseforge::install_into(inst, task, idx, guard, project_id, kind, version_id, blocked, fit).await?,
        _ => modrinth::install_into(inst, task, idx, guard, project_id, kind, version_id, fit).await?,
    }
    apply(inst, task, idx, guard, blocked, fit).await
}

/// Installed mods another mod needs in another version: each switched to a version that fits every mod, where one
/// exists (the missing-mod check, after the player changed the mods). A modpack's own files stay as the pack has them.
pub async fn fix_ranges(inst: &Instance, task: &Task, idx: &mut ContentIndex, guard: &mut Guard, blocked: &mut Vec<PendingDownload>, fit: &mut Fit) -> Result<()> {
    if inst.modpack.is_some() || !fits_loader(inst.loader) {
        return Ok(());
    }
    fit.load_world(inst).await;
    let world = fit.world.clone().expect("loaded");
    for (jar, needs) in out_of_range(&world) {
        task.update(tr!("fit.checking", "Checking which version of {name} fits", name = world.jars[jar].name()), None);
        if let Some(u) = find_update(inst, &world, jar, &needs).await {
            fit.pending.push(u);
        }
    }
    apply(inst, task, idx, guard, blocked, fit).await
}

/// Whether instance `inst`'s mods (as [`read_world`] reads them) have one another mod needs in another version.
pub fn has_out_of_range(inst: &Instance, idx: &ContentIndex) -> bool {
    inst.modpack.is_none() && fits_loader(inst.loader) && !out_of_range(&read_world(inst, idx)).is_empty()
}

// ---------- Loader updates ----------

/// Sets instance `id`'s loader to its newest version for the instance's Minecraft version that `fits` (a stable
/// one when there is one). The crash fixer's "Update the loader" uses this too. Returns the version.
pub async fn set_newest_loader(id: &str, fits: impl Fn(&str) -> bool) -> Result<String> {
    let inst = instances::get(id).await?;
    let list = crate::game::loaders::loader_versions(inst.loader, &inst.mc_version).await?;
    let norm = |v: &str| crate::game::loaders::normalize_loader_version(inst.loader, &inst.mc_version, v);
    let ok: Vec<_> = list.iter().filter(|v| fits(&norm(&v.version))).collect();
    let Some(pick) = ok.iter().find(|v| v.stable).or(ok.first()) else {
        bail_tr!("fit.noLoader", "No {loader} version for Minecraft {mc} is new enough", loader = loader_title(inst.loader), mc = inst.mc_version);
    };
    let v = pick.version.clone();
    instances::set_version(id, &inst.mc_version, inst.loader, Some(v.clone())).await?;
    Ok(v)
}

/// What `content:fitLoader` did: the loader version now, and the install that followed.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoaderFixed {
    pub version: String,
    pub result: super::dupes::InstallManyResult,
}

/// `content:fitLoader` [instanceId, ranges, picks]: the loader to the newest version inside every range, then the
/// held-back picks installed.
pub async fn update_loader_and_install(id: &str, ranges: Vec<Vec<String>>, picks: Vec<ModPick>) -> Result<LoaderFixed> {
    let inst = instances::get(id).await?;
    let reqs: Vec<Req> = ranges.iter().map(|r| Req::for_loader(inst.loader, r)).collect();
    let version = set_newest_loader(id, |v| reqs.iter().all(|r| r.allows(v, ""))).await?;
    let result = if picks.is_empty() { Default::default() } else { super::dupes::install_many(id, picks, Vec::new()).await? };
    Ok(LoaderFixed { version, result })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ok(range: &str, v: &str) -> bool {
        Req::fabric(&[range.to_string()]).check(v, "1.21.1").unwrap_or_else(|| panic!("can't read {range} / {v}"))
    }
    fn mvn(range: &str, v: &str) -> bool {
        Req::maven(range).check(v, "1.21.1").unwrap_or_else(|| panic!("can't read {range} / {v}"))
    }

    #[test]
    fn versions_compare_leniently() {
        let c = |a: &str, b: &str| cmp(&clean(a, "1.21.1"), &clean(b, "1.21.1"));
        assert_eq!(c("0.6.0+mc1.21.1", "0.6.0"), Ordering::Equal);
        assert_eq!(c("1.21.1-0.6.0", "0.6"), Ordering::Equal);
        assert_eq!(c("mc1.21.1-0.6.0-fabric", "0.6.0"), Ordering::Equal);
        assert_eq!(c("0.6.0-beta.2", "0.6.0"), Ordering::Less);
        assert_eq!(c("0.6.0-beta.2", "0.6.0-beta.10"), Ordering::Less);
        assert_eq!(c("0.6.0-beta.2", "0.6.0-rc.1"), Ordering::Less);
        assert_eq!(c("0.16.10", "0.16.9"), Ordering::Greater);
        assert_eq!(c("v2.1", "2.0.9"), Ordering::Greater);
        assert_eq!(c("47.2.0", "47.10"), Ordering::Less);
        assert!(!usable(&clean("${version}", "")));
    }

    #[test]
    fn fabric_ranges() {
        assert!(ok(">=0.6", "0.6.0+mc1.21.1") && !ok(">=0.6", "0.5.11"));
        assert!(ok("<0.7", "0.6.13") && !ok("<0.7", "0.7.0"));
        assert!(ok(">=0.5 <0.6", "0.5.11") && !ok(">=0.5 <0.6", "0.6.0"));
        assert!(ok(">= 0.5", "0.5.1"));
        assert!(ok("~1.2", "1.2.9") && !ok("~1.2", "1.3.0") && !ok("~1.2.3", "1.2.2"));
        assert!(ok("^0.18", "0.18.4") && ok("^0.18", "0.19") && !ok("^0.18", "1.0") && !ok("^3", "4.0"));
        assert!(ok("1.2.x", "1.2.8") && !ok("1.2.x", "1.3.0") && ok("1.x", "1.9") && !ok("1.X", "2.0"));
        assert!(ok("*", "anything") && ok("x", "1"));
        assert!(ok("=1.2.3", "1.2.3+build.4") && ok("1.2.3", "1.2.3") && !ok("1.2.3", "1.2.4"));
        // An array is any of them.
        let r = Req::fabric(&["<0.5".into(), ">=0.6".into()]);
        assert_eq!(r.check("0.6.1", ""), Some(true));
        assert_eq!(r.check("0.5.5", ""), Some(false));
        // Unreadable: allowed, but known to be unreadable.
        assert_eq!(Req::fabric(&["whatever".into()]).check("1.0", ""), None);
        assert!(Req::fabric(&["whatever".into()]).allows("1.0", ""));
    }

    #[test]
    fn maven_ranges() {
        assert!(mvn("[1.0,)", "1.0") && !mvn("[1.0,)", "0.9"));
        assert!(mvn("[4.4,5)", "4.9.9") && !mvn("[4.4,5)", "5.0") && !mvn("[4.4,5)", "4.3"));
        assert!(mvn("(,2.0]", "2.0") && !mvn("(,2.0]", "2.0.1"));
        assert!(mvn("(1.0,2.0)", "1.5") && !mvn("(1.0,2.0)", "1.0"));
        assert!(mvn("[47.1.3]", "47.1.3") && !mvn("[47.1.3]", "47.1.4"));
        assert!(mvn("1.0", "1.2") && !mvn("1.0", "0.9"));
        assert!(mvn("[1.0,2.0),[3.0,)", "3.5") && !mvn("[1.0,2.0),[3.0,)", "2.5"));
        assert!(mvn("*", "1") && mvn("", "1"));
        assert!(mvn("[21.0.0-beta,)", "21.1.77"));
        assert_eq!(Req::maven("[abc,)").check("1", ""), None);
    }

    fn fabric_jar(id: &str, version: &str, depends: &str) -> Wants {
        let text = format!(r#"{{"id":"{id}","version":"{version}","name":"{id}","depends":{{{depends}}}}}"#);
        fabric_wants(&text, true).unwrap()
    }
    fn have(file: &str, project: &str, w: Wants) -> Have {
        Have { file: file.into(), project_id: Some(project.into()), wants: w }
    }
    fn world(loader_version: &str, jars: Vec<Have>) -> World {
        World { mc: "1.21.1".into(), loader: LoaderType::Fabric, loader_version: Some(loader_version.into()), java: Some(21), jars }
    }

    #[test]
    fn reads_what_each_loader_reads() {
        let w = fabric_jar("iris", "1.8.1+mc1.21.1", r#""fabricloader":">=0.16","java":">=21","minecraft":"~1.21","sodium":"0.6.x","fabric-api":"*""#);
        assert_eq!(w.loader.as_ref().unwrap().text, ">=0.16");
        assert_eq!(w.java.as_ref().unwrap().text, ">=21");
        let mut deps: Vec<&str> = w.deps.iter().map(|d| d.0.as_str()).collect();
        deps.sort();
        assert_eq!(deps, ["fabric-api", "sodium"]);

        let toml = "modLoader=\"javafml\"\n[[mods]]\nmodId=\"create\"\nversion=\"6.0.4\"\ndisplayName=\"Create\"\n[[dependencies.create]]\nmodId=\"neoforge\"\ntype=\"required\"\nversionRange=\"[21.1.77,)\"\n[[dependencies.create]]\nmodId=\"ponder\"\ntype=\"required\"\nversionRange=\"[1.0,2)\"\n[[dependencies.create]]\nmodId=\"jei\"\ntype=\"optional\"\nversionRange=\"[19,)\"\n[[dependencies.create]]\nmodId=\"minecraft\"\ntype=\"required\"\nversionRange=\"[1.21.1]\"\n";
        let mut files = BTreeMap::new();
        files.insert(NEO_TOML, toml.to_string());
        let w = wants_of(&files, &[], LoaderType::Neoforge, "1.21.1").unwrap();
        assert_eq!((w.ids.clone(), w.version.as_deref(), w.loader.as_ref().map(|r| r.text.as_str())), (vec!["create".to_string()], Some("6.0.4"), Some("[21.1.77,)")));
        assert_eq!(w.deps.len(), 1);
        assert!(wants_of(&files, &[], LoaderType::Fabric, "1.21.1").is_none());

        let q = r#"{"quilt_loader":{"id":"qmod","version":"2.0","depends":[{"id":"quilt_loader","versions":">=0.26"},"qsl",{"id":"opt","optional":true},{"id":"sodium","versions":{"any":["<0.5",">=0.6"]}}]}}"#;
        let mut files = BTreeMap::new();
        files.insert(QUILT, q.to_string());
        let w = wants_of(&files, &[], LoaderType::Quilt, "1.21.1").unwrap();
        assert_eq!(w.loader.unwrap().text, ">=0.26");
        assert_eq!(w.deps.len(), 2);
        // A Fabric mod on Quilt: Fabric Loader's version doesn't apply.
        let mut files = BTreeMap::new();
        files.insert(FABRIC, r#"{"id":"a","version":"1","depends":{"fabricloader":">=0.99"}}"#.to_string());
        assert!(wants_of(&files, &[], LoaderType::Quilt, "1.21.1").unwrap().loader.is_none());
    }

    #[test]
    fn the_loader_check() {
        let w = fabric_jar("c2me", "0.3", r#""fabricloader":">=0.17""#);
        assert_eq!(judge(&w, &world("0.16.10", vec![]), Some("C")).loader.as_deref(), Some(">=0.17"));
        assert!(judge(&w, &world("0.17.2", vec![]), Some("C")).fits());
        let java = fabric_jar("x", "1", r#""java":">=25""#);
        assert_eq!(judge(&java, &world("0.17.2", vec![]), None).java.as_deref(), Some(">=25"));
    }

    #[test]
    fn installed_mods_ranges_count_both_ways() {
        let sodium = have("sodium-0.5.jar", "S", fabric_jar("sodium", "0.5.11+mc1.21.1", ""));
        let iris = have("iris.jar", "I", fabric_jar("iris", "1.7", r#""sodium":">=0.5 <0.6""#));
        let w = world("0.17.2", vec![sodium.clone(), iris]);
        // A new Sodium Iris can't run with.
        let new_sodium = fabric_jar("sodium", "0.6.0+mc1.21.1", "");
        assert_eq!(judge(&new_sodium, &w, Some("S")).refused, [("iris".to_string(), ">=0.5 <0.6".to_string())]);
        assert!(judge(&fabric_jar("sodium", "0.5.13", ""), &w, Some("S")).fits());
        // A new mod that needs a newer Sodium than the one there.
        let extra = fabric_jar("sodium-extra", "0.6", r#""sodium":">=0.6""#);
        let v = judge(&extra, &w, Some("E"));
        assert_eq!((v.unmet.len(), v.unmet[0].jar, v.unmet[0].id.as_str()), (1, 0, "sodium"));
        // The copy being replaced doesn't count.
        let w2 = world("0.17.2", vec![sodium]);
        assert!(judge(&new_sodium, &w2, Some("S")).fits());
    }

    #[test]
    fn out_of_range_finds_what_needs_updating() {
        let sodium = have("sodium.jar", "S", fabric_jar("sodium", "0.5.11", ""));
        let extra = have("extra.jar", "E", fabric_jar("sodium-extra", "0.6", r#""sodium":">=0.6""#));
        let w = world("0.17.2", vec![sodium.clone(), extra]);
        let o = out_of_range(&w);
        assert_eq!(o.len(), 1);
        assert_eq!((o[0].0, o[0].1[0].0.as_str(), o[0].1[0].1.text.as_str()), (0, "sodium-extra", ">=0.6"));
        assert!(out_of_range(&world("0.17.2", vec![sodium])).is_empty());
    }

    /// Offline stand-ins for files on a site: their wants are already in the remote cache.
    fn cand(id: &str, w: &str) -> Cand {
        let url = format!("https://test.invalid/{id}.jar");
        let files: BTreeMap<&'static str, String> = [(FABRIC, w.to_string())].into_iter().collect();
        REMOTE.lock().unwrap().get_or_insert_with(HashMap::new).insert(url.clone(), Some(Arc::new(JarTexts { files, nested: vec![] })));
        Cand { version_id: id.into(), number: id.into(), url: Some(url), size: Some(100) }
    }
    fn inst() -> Instance {
        serde_json::from_value(serde_json::json!({
            "id": "fit-test", "name": "t", "mcVersion": "1.21.1", "loader": "fabric", "loaderVersion": "0.16.10", "color": "#fff", "createdAt": 0
        }))
        .unwrap()
    }
    fn run<T>(f: impl std::future::Future<Output = T>) -> T {
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(f)
    }
    fn taken(d: Decision) -> (usize, Vec<Update>) {
        match d {
            Decision::Take(i, _, u) => (i, u),
            Decision::Loader(n, _) => panic!("held for the loader: {n:?}"),
            Decision::Fail(e) => panic!("failed: {e}"),
        }
    }

    #[test]
    fn walks_back_to_the_newest_file_that_fits() {
        let cands = vec![
            cand("w3", r#"{"id":"walk","version":"3.0","depends":{"fabricloader":">=0.17"}}"#),
            cand("w2", r#"{"id":"walk","version":"2.5","depends":{"fabricloader":">=0.16.10"}}"#),
            cand("w1", r#"{"id":"walk","version":"2.0","depends":{"fabricloader":">=0.15"}}"#),
        ];
        let i = inst();
        let w = world("0.16.10", vec![]);
        let first = run(cand_wants(&cands[0], LoaderType::Fabric, "1.21.1"));
        assert_eq!(taken(run(decide(&i, &w, "W", "Walk", &cands, first.clone(), false))).0, 1);
        // Newest fits: no walking.
        let new = world("0.17.0", vec![]);
        assert_eq!(taken(run(decide(&i, &new, "W", "Walk", &cands, first.clone(), false))).0, 0);
        // Pinned: checked, never swapped.
        assert!(matches!(run(decide(&i, &w, "W", "Walk", &cands, first, true)), Decision::Loader(..)));
    }

    #[test]
    fn none_fits_the_loader_asks_for_a_newer_one() {
        let cands = vec![cand("l2", r#"{"id":"lm","version":"2","depends":{"fabricloader":">=0.18"}}"#), cand("l1", r#"{"id":"lm","version":"1","depends":{"fabricloader":">=0.17"}}"#)];
        let first = run(cand_wants(&cands[0], LoaderType::Fabric, "1.21.1"));
        match run(decide(&inst(), &world("0.16.10", vec![]), "L", "Loader Mod", &cands, first, false)) {
            Decision::Loader(n, e) => {
                assert_eq!((n.loader.as_str(), n.want.as_str(), n.have.as_str(), n.range.clone()), ("Fabric Loader", ">=0.18", "0.16.10", vec![">=0.18".to_string()]));
                assert_eq!(e.to_string(), "Loader Mod needs Fabric Loader >=0.18; this instance has 0.16.10");
            }
            _ => panic!("expected a loader need"),
        }
    }

    #[test]
    fn picks_a_version_inside_every_range_installed_mods_ask() {
        // Iris needs Sodium 0.5.x: the newest Sodium (0.6) is passed over for 0.5.13.
        let iris = have("iris.jar", "I", fabric_jar("iris", "1.7", r#""sodium":"0.5.x""#));
        let cands = vec![cand("s6", r#"{"id":"sodium","version":"0.6.0+mc1.21.1"}"#), cand("s5", r#"{"id":"sodium","version":"0.5.13+mc1.21.1"}"#)];
        let first = run(cand_wants(&cands[0], LoaderType::Fabric, "1.21.1"));
        assert_eq!(taken(run(decide(&inst(), &world("0.16.10", vec![iris.clone()]), "S", "Sodium", &cands, first, false))).0, 1);
        // Nothing inside: refused, naming who needs what.
        let only_new = vec![cand("s6", r#"{"id":"sodium","version":"0.6.0+mc1.21.1"}"#)];
        let first = run(cand_wants(&only_new[0], LoaderType::Fabric, "1.21.1"));
        match run(decide(&inst(), &world("0.16.10", vec![iris]), "S", "Sodium", &only_new, first, false)) {
            Decision::Fail(e) => assert!(e.to_string().contains("iris needs Sodium 0.5.x"), "{e}"),
            _ => panic!("expected a refusal"),
        }
    }

    #[test]
    fn an_installed_mod_without_a_fitting_update_means_an_older_new_mod_or_nothing() {
        // Sodium 0.5.11 is there, with no project to update it from (offline test: no site has it).
        let sodium = Have { file: "sodium.jar".into(), project_id: Some("ftb:offline".into()), wants: fabric_jar("sodium", "0.5.11", "") };
        let cands = vec![
            cand("e2", r#"{"id":"sodium-extra","version":"0.6","depends":{"sodium":">=0.6"}}"#),
            cand("e1", r#"{"id":"sodium-extra","version":"0.5.7","depends":{"sodium":">=0.5 <0.6"}}"#),
        ];
        let first = run(cand_wants(&cands[0], LoaderType::Fabric, "1.21.1"));
        let w = world("0.16.10", vec![sodium.clone()]);
        // FTB has no mods: no update is found, and the older Sodium Extra fits the Sodium there.
        assert_eq!(taken(run(decide(&inst(), &w, "E", "Sodium Extra", &cands, first.clone(), false))).0, 1);
        // Only the new one: nothing installed, and the message says why.
        match run(decide(&inst(), &w, "E", "Sodium Extra", &cands[..1], first, false)) {
            Decision::Fail(e) => assert_eq!(
                e.to_string(),
                "Not added: sodium-extra needs sodium >=0.6, this instance has sodium 0.5.11, and no version of sodium fits every mod"
            ),
            _ => panic!("expected a conflict"),
        }
    }

    #[test]
    fn find_update_takes_the_newest_version_everyone_accepts() {
        // Sodium from a "site" whose files are in the cache: 0.7 (Iris refuses it), 0.6.2 (fits), 0.6.0.
        let sodium = Have { file: "sodium.jar".into(), project_id: Some("test-sodium".into()), wants: fabric_jar("sodium", "0.5.11", "") };
        let iris = have("iris.jar", "I", fabric_jar("iris", "1.8", r#""sodium":"<0.7""#));
        let new = fabric_jar("sodium-extra", "0.6", r#""sodium":">=0.6""#);
        let w = world("0.16.10", vec![sodium, iris]);
        let cands = vec![
            cand("t7", r#"{"id":"sodium","version":"0.7.0"}"#),
            cand("t62", r#"{"id":"sodium","version":"0.6.2"}"#),
            cand("t60", r#"{"id":"sodium","version":"0.6.0"}"#),
        ];
        let mut with_new = w.clone();
        with_new.jars.push(Have { file: String::new(), project_id: Some("E".into()), wants: new });
        let needs = vec![("sodium-extra".to_string(), Req::fabric(&[">=0.6".into()]))];
        let picked = pick_update(&with_new, 0, &needs, "test-sodium", &cands, &cands.iter().map(|c| run(cand_wants(c, LoaderType::Fabric, "1.21.1"))).collect::<Vec<_>>());
        let u = picked.expect("an update");
        assert_eq!((u.version_id.as_str(), u.note.from.as_str(), u.note.to.as_str(), u.note.who.as_str(), u.note.range.as_str()), ("t62", "0.5.11", "0.6.2", "sodium-extra", ">=0.6"));
        // Nobody's fine with any of them.
        let strict = vec![("x".to_string(), Req::fabric(&[">=0.8".into()]))];
        assert!(pick_update(&with_new, 0, &strict, "test-sodium", &cands, &cands.iter().map(|c| run(cand_wants(c, LoaderType::Fabric, "1.21.1"))).collect::<Vec<_>>()).is_none());
    }

    #[test]
    fn missing_dependencies_get_the_newest_version_in_range() {
        // What autodeps installs for a missing id goes through the same choice: Iris needs Sodium <0.6.
        let iris = have("iris.jar", "I", fabric_jar("iris", "1.7", r#""sodium":"<0.6""#));
        let cands = vec![
            cand("d7", r#"{"id":"sodium","version":"0.7.0"}"#),
            cand("d6", r#"{"id":"sodium","version":"0.6.0"}"#),
            cand("d5", r#"{"id":"sodium","version":"0.5.13"}"#),
            cand("d4", r#"{"id":"sodium","version":"0.5.8"}"#),
        ];
        let first = run(cand_wants(&cands[0], LoaderType::Fabric, "1.21.1"));
        assert_eq!(taken(run(decide(&inst(), &world("0.16.10", vec![iris]), "S", "Sodium", &cands, first, false))).0, 2);
    }
}
