//! The crash fixer: when Minecraft exits with an error, reads the new crash report, logs/latest.log, Java's own crash
//! file (hs_err_pid*.log), the game's last console lines and its exit code, and says what went wrong in plain words:
//! which mod or setting, and what a fix would change. It knows the common causes (the wrong Java, a missing or
//! clashing mod, a mod for another loader or Minecraft version, duplicates, mixin failures, memory, LWJGL's start
//! crash, graphics drivers, broken config files, shaders and OptiFine, broken game files), and offers a fix for each.
//! Nothing changes until the player presses Fix, and every fix can be undone (undo.rs). When nothing explains a crash,
//! the bisect helper (bisect.rs) finds the mod behind it by halves.

pub mod bisect;
pub mod range;
pub mod scan;
pub mod undo;

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::SystemTime;

use anyhow::{bail, Result};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::json;

use self::scan::ModJar;
use self::undo::{Entry, Step};
use crate::core::events::Task;
use crate::core::text::Text;
use crate::core::types::{ContentKind, Instance, LoaderType};
use crate::core::{instances, paths, settings};
use crate::tr;

/// What a Fix button does.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Fix {
    /// Installs a mod (a Modrinth project id or slug) that another mod needs.
    #[serde(rename_all = "camelCase")]
    InstallMod { project_id: String, name: String },
    /// Turns off a mod in mods/ (renamed to .disabled; the Content tab turns it back on).
    #[serde(rename_all = "camelCase")]
    DisableMod { file: String },
    /// Lets ResinCraft pick the Java this Minecraft needs (instead of the one set for the instance).
    JavaAuto,
    /// Uses Java `major` for this instance: one installed, else downloaded.
    #[serde(rename_all = "camelCase")]
    Java { major: u32 },
    /// Gives the game more memory.
    #[serde(rename_all = "camelCase")]
    Memory { mb: u32 },
    /// Moves the instance to its mod loader's newest version (a mod needs a newer Fabric, Quilt, Forge or NeoForge).
    /// `loader` is the loader's name and `needs` the version the mod asked for, for the button's words.
    #[serde(rename_all = "camelCase")]
    UpdateLoader { loader: String, needs: String },
    /// Lighter game settings for a PC short of memory or graphics (core/automemory.rs `apply_low_end`).
    LowEnd,
    /// Puts a mod's earlier version (a Modrinth version) in place of the one in `file`: a new version that refuses
    /// another mod's version, which that mod has no newer one of yet. `name` and `version` are for the button's words.
    #[serde(rename_all = "camelCase")]
    ReplaceMod { file: String, project_id: String, version_id: String, name: String, version: String },
    /// Takes away the instance's own Java arguments, which this Java refuses.
    ClearJvmArgs,
    /// Moves a broken config or options file (`path`, in the game folder) aside; the game makes a fresh one.
    #[serde(rename_all = "camelCase")]
    ResetFile { path: String },
    /// Turns shaders off (Iris, Oculus, OptiFine).
    ShadersOff,
    /// Checks the game's own files (Minecraft, the loader, libraries, assets) and downloads broken ones again.
    Reverify,
    /// Unpacks Minecraft's native libraries (LWJGL) again, with ResinCraft's fix for their start crash.
    Natives,
}

/// One thing that went wrong.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Problem {
    pub title: Text,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<Text>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fix: Option<Fix>,
}

/// What the crash fixer found after a crash (the `gameCrash` event).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CrashReport {
    pub instance_id: String,
    pub run_id: String,
    pub problems: Vec<Problem>,
    /// The crash report file it read, if Minecraft wrote one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub crash_report: Option<String>,
    /// When no rule found the cause: what the exit code says, in plain words.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub explanation: Option<Text>,
    /// The instance has mods the bisect helper can test.
    pub can_bisect: bool,
    /// A bisect test running for this instance.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bisect: Option<bisect::View>,
}

struct Patterns {
    fabric_missing: Regex,
    fabric_wrong_version: Regex,
    fabric_incompatible: Regex,
    forge_missing: Regex,
    neo_missing: Regex,
    legacy_missing: Regex,
    forge_failed: Regex,
    mixin_mod: Regex,
    entrypoint: Regex,
    class_version: Regex,
    java_too_new: Regex,
    jvm_option: Regex,
    out_of_memory: Regex,
    heap_too_small: Regex,
    no_room: Regex,
    driver: Regex,
    intel_driver: Regex,
    lwjgl_frame: Regex,
    no_opengl: Regex,
    corrupt_zip: Regex,
    jar_path: Regex,
    corrupt_main: Regex,
    assets: Regex,
    forge_config: Regex,
    config_file: Regex,
    toml_broken: Regex,
    options_broken: Regex,
    shader: Regex,
    ticking: Regex,
    ticking_thing: Regex,
}

fn patterns() -> &'static Patterns {
    static P: OnceLock<Patterns> = OnceLock::new();
    P.get_or_init(|| Patterns {
        // Fabric: "Mod 'Sodium Extra' (sodium-extra) 0.5.1 requires any version of mod sodium, which is missing!",
        // "… requires version 0.15.x of 'Fabric API' (fabric-api), which is missing!" and (Fabric Loader 0.20) "… requires
        // any version of fabric-api, which is missing!".
        fabric_missing: Regex::new(
            r"Mod '(?P<who>[^']+)' \((?P<whoid>[\w\-.]+)\) \S+ requires (?:any version|version [^,!']+?) of (?:mod (?P<id1>[\w\-.]+)|'(?P<name>[^']+)' \((?P<id2>[\w\-.]+)\)|(?P<id3>[\w\-.]+)),? which is missing",
        )
        .unwrap(),
        // "Mod 'Controlify' (controlify) 3.0.1 requires version 0.18.0 or later of mod 'Fabric Loader' (fabricloader), but
        // only the wrong version is present: 0.16.5!" (a mod that's there, in a version too old or too new).
        fabric_wrong_version: Regex::new(
            r"Mod '(?P<who>[^']+)' \((?P<whoid>[\w\-.]+)\) \S+ requires (?:any version|version (?P<want>[^,!']+?)) of (?:mod )?'(?P<name>[^']+)' \((?P<id>[\w\-.]+)\), but only the wrong version is present: (?P<have>[^!\s]+)",
        )
        .unwrap(),
        // "Mod 'Iris' (iris) 1.6.4 is incompatible with any version of mod 'OptiFabric' (optifabric), but …"
        // A version range ("version 1.12.0 or earlier of mod 'Iris'") means only some versions of the other mod clash.
        fabric_incompatible: Regex::new(r"Mod '(?P<who>[^']+)' \((?P<whoid>[\w\-.]+)\) (?P<whover>\S+) is incompatible with (?:any version|version (?P<range>[^,!']+?)) of (?:mod )?'?(?P<other>[^',(]+?)'? ?\((?P<otherid>[\w\-.]+)\)").unwrap(),
        // Forge/NeoForge: "Mod ID: 'geckolib', Requested by: 'mowziesmobs', Expected range: '[4.4,)', Actual version:
        // '[MISSING]'" (a version there means the wrong one).
        forge_missing: Regex::new(r"Mod ID: '(?P<id>[\w\-.]+)', Requested by: '(?P<by>[\w\-.]+)'(?:, Expected range: '(?P<range>[^']*)')?(?:, Actual version: '(?P<have>[^']*)')?").unwrap(),
        // NeoForge 1.20.2+: "Mod Mowzie's Mobs requires geckolib 4.4 or above\nCurrently, geckolib is not installed".
        neo_missing: Regex::new(r"Mod (?P<by>[^\n]+?) requires (?P<id>[\w\-.]+) (?P<range>[^\n]*?)\s*\n\s*Currently, [\w\-.]+ is (?P<state>[^\n]+)").unwrap(),
        // Forge 1.12.2: "MissingModsException: Mod jei (Just Enough Items) requires [mezz@[1.0,)]".
        legacy_missing: Regex::new(r"MissingModsException: Mod (?P<by>[\w\-.]+) \([^)]*\) requires \[(?P<id>[\w\-.]+)").unwrap(),
        // "Failed to create mod instance. ModID: citresewn, class …"
        forge_failed: Regex::new(r"Failed to create mod instance\. ModID: (?P<id>[\w\-.]+)").unwrap(),
        // Fabric's "A mod crashed on startup!": "Could not execute entrypoint stage 'preLaunch' due to errors, provided by
        // 'sodium'" (also "Exception while loading entries for entrypoint 'main' provided by 'x'").
        entrypoint: Regex::new(r"(?:Could not execute entrypoint stage '\w+' due to errors, provided by|entrypoint '\w+' provided by) '(?P<id>[\w\-.]+)'").unwrap(),
        // "Mixin apply for mod sodium failed", "Mixin [sodium.mixins.json:core.MixinWindow] from mod sodium failed",
        // "… -> create.mixins.json:MixinX from mod create -> …" ("from mod (unknown)": found by its config file).
        mixin_mod: Regex::new(
            r"Mixin (?:apply|prepare|transformation) for mod (?P<a>[\w\-.]+) failed|Mixin \[(?P<cfg1>[\w\-.]+\.json):[^\]]*\] from mod (?P<b>[\w\-.()]+)|(?P<cfg2>[\w\-.]+\.json):[\w.$]+ from mod (?P<c>[\w\-.()]+)|MixinTransformerError.*?from mod (?P<d>[\w\-.()]+)",
        )
        .unwrap(),
        // "UnsupportedClassVersionError: … compiled by a more recent version of the Java Runtime (class file version 65.0)"
        class_version: Regex::new(r"UnsupportedClassVersionError.*class file version (?P<v>\d+)").unwrap(),
        // A Java newer than old Minecraft and its loader can run on: LaunchWrapper (1.12.2 and older) wants Java 8's class
        // loader, ASM in an old loader can't read newer class files, old Forge reaches into Java's own modules.
        java_too_new: Regex::new(r#"(?P<lw>AppClassLoader cannot be cast to (?:class )?java\.net\.URLClassLoader)|Unsupported class file major version (?P<v>\d+)|module java\.base does not "opens java\.|NoSuchFieldException: ucp\b"#).unwrap(),
        // Java refused its command line: an option it doesn't know, a heap size it can't read, or a stray word taken
        // for the class to run.
        jvm_option: Regex::new(r"Unrecognized VM option '(?P<opt>[^']+)'|Unrecognized option: (?P<opt2>\S+)|(?P<heap>Invalid (?:maximum|initial) heap size: \S+)|Could not find or load main class (?P<cls>\S+)").unwrap(),
        // "Java heap space", "GC overhead limit exceeded": the heap is too small for what's loaded.
        out_of_memory: Regex::new(r"java\.lang\.OutOfMemoryError").unwrap(),
        // A heap too small for Java to start at all (or for the GC flags: "SurvivorRatio (32) must be less than or equal
        // to ergonomic SurvivorRatio maximum (8)").
        heap_too_small: Regex::new(r"Too small (?:maximum|initial) heap|must be less than or equal to ergonomic \w+ maximum|Initial heap size set to a larger value than the maximum heap size|Incompatible minimum and maximum heap sizes").unwrap(),
        // Java couldn't get its heap from the PC at all: too big for what's free, or a 32-bit Java.
        no_room: Regex::new(r"Could not reserve enough space for (?:\d+KB )?object heap|There is insufficient memory for the Java Runtime Environment|Native memory allocation \(m(?:alloc|map)\) failed|The paging file is too small").unwrap(),
        // The JVM's own crash in a graphics driver.
        driver: Regex::new(r"(?i)Problematic frame:[^\n]*\n?[#\s]*C\s+\[(?:atio6axx|atig6pxx|atiumd\w*|amdxx\w*|amdvlk\w*|nvoglv\w*|nvwgf2um\w*|ig\w*icd\w*|igc\w*|libnvidia\w*|radeonsi\w*|iris_dri|i965_dri)").unwrap(),
        // Intel's OpenGL driver (ig9icd64.dll, ig75icd64.dll, igxelpicd64.dll…), a common crash on integrated graphics.
        intel_driver: Regex::new(r"(?i)\big(?:\d+|xelp|xe)icd(?:32|64)\.dll").unwrap(),
        // Java's crash file pointing at LWJGL's own DLLs.
        lwjgl_frame: Regex::new(r"(?i)Problematic frame:[^\n]*\n?[#\s]*C\s+\[(?:lwjgl|glfw|lwjgl_opengl)\w*\.dll").unwrap(),
        // No OpenGL the game can use: Windows' basic display driver, a driver too old for OpenGL 3.2, or a remote session.
        no_opengl: Regex::new(r"(?i)GLFW error (?:65542|65543)|WGL: The driver does not appear to support OpenGL|Pixel format not accelerated|No OpenGL context found|GLFW error 65545|Failed to create the OpenGL context").unwrap(),
        // A jar that isn't a whole zip: a download cut short, or a broken disk.
        corrupt_zip: Regex::new(r"(?i)zip END header not found|invalid LOC header|invalid CEN header|error in opening zip file|Invalid or corrupt jarfile|zip file is empty|Unexpected end of ZLIB input stream").unwrap(),
        jar_path: Regex::new(r#"(?P<p>(?:[A-Za-z]:)?[\\/][^\s:"'<>|*?]+?\.jar)"#).unwrap(),
        // The game's or loader's main class isn't in its jar.
        corrupt_main: Regex::new(r"(?:ClassNotFoundException|Could not find or load main class):? (?:net\.minecraft\.client\.main\.Main|net\.minecraft\.launchwrapper\.Launch|cpw\.mods\.bootstraplauncher\.BootstrapLauncher|net\.fabricmc\.loader\.impl\.launch\.knot\.KnotClient|org\.quiltmc\.loader\.impl\.launch\.knot\.KnotClient)").unwrap(),
        // The asset index or an asset file is missing or broken.
        assets: Regex::new(r"(?i)(?:assets[\\/]indexes[\\/][\w.\-]+\.json|asset index)[^\n]*(?:not found|FileNotFound|NoSuchFile|Malformed|JsonSyntax|EOF|corrupt)|(?:FileNotFoundException|NoSuchFileException)[^\n]*assets[\\/](?:objects|indexes)").unwrap(),
        // Forge/NeoForge: "Failed loading config file jei-client.toml of type CLIENT for modid jei".
        forge_config: Regex::new(r"Failed loading config file (?P<f>[^\s]+?\.toml) of type (?P<type>\w+) for modid (?P<id>[\w\-.]+)").unwrap(),
        // A config file named next to a parse error.
        config_file: Regex::new(
            r#"(?i)(?:ParsingException|JsonSyntaxException|MalformedJsonException|JsonParseException|ConfigLoadingException|Failed to (?:load|read|parse)(?: the)? config|Error (?:loading|reading|parsing) config|Could(?: not|n't) (?:load|read|parse) config)[^\n]{0,200}?(?P<f>(?:config|defaultconfigs|serverconfig)[\\/][^\s:"'<>|*?,)]+?\.(?:toml|json5?|cfg|properties|ya?ml|txt|snbt))"#,
        )
        .unwrap(),
        // NightConfig reading a broken TOML file (often all zero bytes after a power cut).
        toml_broken: Regex::new(r"ParsingException: (?:Not enough data available|Invalid TOML data|Invalid bare key|Invalid character)").unwrap(),
        options_broken: Regex::new(r"Failed to (?:load|parse|read) options|Failed to parse option").unwrap(),
        // A shader pack that doesn't compile on this driver, or shaders crashing.
        shader: Regex::new(r"(?i)ShaderCompileException|Failed to (?:compile|link) (?:shader )?program|(?:net\.irisshaders|net\.coderbot\.iris|net\.optifine\.shaders)[^\n]*(?:Exception|Error)|shader ?pack[^\n]*(?:failed to|error|crash)").unwrap(),
        // A crash while the world updates one entity or block.
        ticking: Regex::new(r"(?m)^-- (?:Entity being ticked|Block entity being ticked|Ticking entity|Ticking block entity) --|Ticking (?:block )?entity").unwrap(),
        ticking_thing: Regex::new(r"(?:Entity Type|Name|Block): (?:Block\{)?(?P<ns>[a-z0-9_\-.]+):(?P<what>[a-z0-9_/\-.]+)").unwrap(),
    })
}

/// A console line saying the loader gave up and is showing its own error window while the game process stays open
/// (Fabric's "A mod crashed on startup!", "Incompatible mods found!").
pub fn loader_gave_up(line: &str) -> bool {
    static R: OnceLock<Regex> = OnceLock::new();
    R.get_or_init(|| Regex::new(r"A mod crashed on startup|Could not execute entrypoint stage|Incompatible mods found|Mod resolution failed|incompatible mod set").unwrap()).is_match(line)
}

/// Minecraft's colour codes ("§e") out of a text, so messages read the same in every log.
fn plain_text(text: &str) -> String {
    static R: OnceLock<Regex> = OnceLock::new();
    R.get_or_init(|| Regex::new(r"§.").unwrap()).replace_all(text, "").replace("\r\n", "\n")
}

/// The newest file in `dir` whose name passes `want`, written since `since`.
fn newest(dir: &Path, since: SystemTime, want: impl Fn(&str) -> bool) -> Option<PathBuf> {
    let mut best: Option<(SystemTime, PathBuf)> = None;
    for e in std::fs::read_dir(dir).ok()?.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        let Ok(modified) = e.metadata().and_then(|m| m.modified()) else { continue };
        if want(&name) && modified >= since && best.as_ref().is_none_or(|(t, _)| modified > *t) {
            best = Some((modified, e.path()));
        }
    }
    best.map(|(_, p)| p)
}

/// The crash report Minecraft (or the loader) wrote during this run, if any.
fn newest_report(game: &Path, since: SystemTime) -> Option<(PathBuf, String)> {
    let path = newest(&game.join("crash-reports"), since, |n| n.ends_with(".txt"))?;
    let text = std::fs::read(&path).ok()?;
    Some((path, String::from_utf8_lossy(&text).into_owned()))
}

/// The start of the newest `hs_err_pid*.log` Java wrote into the game's folder since `since`.
fn java_error_file(game: &Path, since: SystemTime) -> Option<String> {
    let path = newest(game, since, |n| n.starts_with("hs_err_pid") && n.ends_with(".log"))?;
    let bytes = std::fs::read(path).ok()?;
    Some(String::from_utf8_lossy(&bytes[..bytes.len().min(64 * 1024)]).into_owned())
}

/// The end of logs/latest.log, when it was written during this run.
fn latest_log(game: &Path, since: SystemTime) -> String {
    let path = game.join("logs").join("latest.log");
    let fresh = std::fs::metadata(&path).and_then(|m| m.modified()).is_ok_and(|t| t >= since);
    if !fresh {
        return String::new();
    }
    let bytes = std::fs::read(&path).unwrap_or_default();
    // The last 400 KB holds the failure; a long session's start doesn't matter.
    let cut = bytes.len().saturating_sub(400 * 1024);
    String::from_utf8_lossy(&bytes[cut..]).into_owned()
}

/// The Java major version Minecraft `mc` asks for: its version file says, else what Mojang has used.
fn mc_java(mc: &str) -> u32 {
    let file = paths::versions().join(mc).join(format!("{mc}.json"));
    if let Some(v) = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok()) {
        if let Some(m) = v.pointer("/javaVersion/majorVersion").and_then(|m| m.as_u64()) {
            return m as u32;
        }
    }
    java_by_version(mc)
}

fn java_by_version(mc: &str) -> u32 {
    use std::cmp::Ordering::Less;
    let at_least = |v: &str| crate::game::loaders::compare_versions(mc, v) != Less;
    if mc.split('.').next().and_then(|m| m.parse::<u32>().ok()).is_some_and(|m| m >= 26) {
        25
    } else if at_least("1.20.5") {
        21
    } else if at_least("1.18") {
        17
    } else if at_least("1.17") {
        16
    } else {
        8
    }
}

/// What the rules need to know besides the game's output.
#[derive(Debug, Clone, Default)]
struct Env {
    /// The game's memory now, this PC's total and free memory (MB).
    now_mb: u32,
    total_mb: u32,
    free_mb: u32,
    /// A Java was chosen by hand (for the instance or in Settings) instead of ResinCraft's automatic one.
    own_java: bool,
    /// The Java major Minecraft itself needs.
    mc_java: u32,
    /// Shader settings that are on: (file in the game folder).
    shaders_on: Vec<String>,
    /// Config files that are only zero bytes (cut off by a power loss), in the game folder.
    zeroed: Vec<String>,
    /// The natives folder still holds an LWJGL DLL without ResinCraft's fix.
    natives_unfixed: bool,
}

/// The game's output and what is known about the instance, for the rules.
struct Facts<'a> {
    inst: &'a Instance,
    /// Everything read (log end, console, crash report, Java's crash file), colour codes out.
    text: &'a str,
    report: Option<&'a str>,
    hs_err: Option<&'a str>,
    exit: Option<i32>,
    jars: &'a [ModJar],
    game: &'a Path,
    env: Env,
}

impl Facts<'_> {
    /// The name players know mod `id` by.
    fn name_of(&self, id: &str) -> String {
        scan::by_id(self.jars, id).map(|j| j.shown()).unwrap_or_else(|| id.to_string())
    }
    fn file_of(&self, id: &str) -> Option<String> {
        scan::by_id(self.jars, id).map(|j| j.file.clone())
    }
}

/// Zero-byte config files and options files: the game crashes reading them, and a fresh one fixes it.
fn zeroed_files(game: &Path) -> Vec<String> {
    let mut out = Vec::new();
    let zero = |p: &Path| std::fs::read(p).is_ok_and(|b| !b.is_empty() && b.len() <= 4 << 20 && b.iter().take(4096).all(|c| *c == 0));
    for name in ["options.txt", "optionsof.txt", "optionsshaders.txt"] {
        if zero(&game.join(name)) {
            out.push(name.to_string());
        }
    }
    fn walk(dir: &Path, rel: &str, depth: u32, out: &mut Vec<String>, zero: &dyn Fn(&Path) -> bool) {
        let Ok(rd) = std::fs::read_dir(dir) else { return };
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let r = format!("{rel}/{name}");
            match e.file_type() {
                Ok(t) if t.is_dir() && depth > 0 => walk(&e.path(), &r, depth - 1, out, zero),
                Ok(t) if t.is_file() && zero(&e.path()) => out.push(r),
                _ => {}
            }
        }
    }
    walk(&game.join("config"), "config", 3, &mut out, &zero);
    out
}

/// Shader settings files that have shaders on.
fn shaders_on(game: &Path) -> Vec<String> {
    let mut out = Vec::new();
    for f in ["config/iris.properties", "config/oculus.properties"] {
        if std::fs::read_to_string(game.join(f)).is_ok_and(|t| t.lines().any(|l| l.replace(' ', "") == "enableShaders=true")) {
            out.push(f.to_string());
        }
    }
    if std::fs::read_to_string(game.join("optionsshaders.txt")).is_ok_and(|t| t.lines().any(|l| l.starts_with("shaderPack=") && l.trim() != "shaderPack=OFF" && l.trim() != "shaderPack=")) {
        out.push("optionsshaders.txt".into());
    }
    out
}

/// A config file named in an error (a path, or only its name) as a path in the game folder, if it is there.
fn find_config(game: &Path, named: &str) -> Option<String> {
    let named = named.replace('\\', "/");
    for root in ["config/", "defaultconfigs/"] {
        if let Some(at) = named.find(root) {
            let rel = &named[at..];
            if game.join(rel).is_file() {
                return Some(rel.to_string());
            }
        }
    }
    let name = named.rsplit('/').next()?;
    let mut dirs: Vec<(PathBuf, String)> = vec![(game.join("config"), "config".into()), (game.join("defaultconfigs"), "defaultconfigs".into())];
    for e in std::fs::read_dir(game.join("saves")).into_iter().flatten().flatten() {
        dirs.push((e.path().join("serverconfig"), format!("saves/{}/serverconfig", e.file_name().to_string_lossy())));
    }
    for (dir, rel) in dirs {
        if dir.join(name).is_file() {
            return Some(format!("{rel}/{name}"));
        }
        for sub in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
            if sub.path().join(name).is_file() {
                return Some(format!("{rel}/{}/{name}", sub.file_name().to_string_lossy()));
            }
        }
    }
    None
}

/// A file a fix may move aside: a config file, or one of the game's options files.
fn resettable(rel: &str) -> bool {
    let p = Path::new(rel);
    let parts: Vec<String> = p.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
    if p.is_absolute() || parts.iter().any(|c| c == ".." || c.contains(':')) {
        return false;
    }
    match parts.as_slice() {
        [one] => matches!(one.as_str(), "options.txt" | "optionsof.txt" | "optionsshaders.txt"),
        [first, ..] if first == "config" || first == "defaultconfigs" => true,
        [saves, _, sc, ..] if saves == "saves" && sc == "serverconfig" => true,
        _ => false,
    }
}

/// What went wrong in a run that crashed, as the `gameCrash` event. `console` is the game's last output lines (a wrong
/// Java fails before Minecraft writes any log), `exit` its exit code.
pub async fn report(inst: &Instance, run_id: &str, since: SystemTime, console: &[String], exit: Option<i32>) -> CrashReport {
    let game = paths::game_dir(&inst.id);
    let mods = game.join("mods");
    let found = newest_report(&game, since);
    let mut text = latest_log(&game, since);
    for l in console {
        text.push('\n');
        text.push_str(l);
    }
    if let Some((_, r)) = &found {
        text.push('\n');
        text.push_str(r);
    }
    // Java's own crash file (a driver or memory crash under Minecraft), in the game's folder.
    let hs_err = java_error_file(&game, since);
    if let Some(e) = &hs_err {
        text.push('\n');
        text.push_str(e);
    }
    let text = plain_text(&text);
    let s = settings::get().await;
    let modded = inst.loader != LoaderType::Vanilla;
    let (jars, zeroed, shaders, natives_unfixed) = {
        let (mods, game, natives) = (mods.clone(), game.clone(), paths::natives_dir(&inst.id));
        tokio::task::spawn_blocking(move || (scan::scan(&mods), zeroed_files(&game), shaders_on(&game), crate::game::lwjglfix::needs_fix(&natives)))
            .await
            .unwrap_or_default()
    };
    let env = Env {
        now_mb: crate::core::automemory::effective(inst, &s),
        total_mb: settings::total_memory_mb() as u32,
        free_mb: crate::core::automemory::available_memory_mb(),
        own_java: inst.java_path.as_deref().is_some_and(|j| !j.trim().is_empty()) || !s.java_path.trim().is_empty(),
        mc_java: mc_java(&inst.mc_version),
        shaders_on: shaders,
        zeroed,
        natives_unfixed,
    };
    let facts = Facts { inst, text: &text, report: found.as_ref().map(|(_, r)| r.as_str()), hs_err: hs_err.as_deref(), exit, jars: &jars, game: &game, env };
    let mut problems = problems(&facts).await;
    let explanation = problems.is_empty().then(|| explain_exit(exit, found.is_some())).flatten();

    // A bisect round that crashed because a mod it turned off is needed: that mod goes back on, and the round is played
    // again (it doesn't count).
    let idir = paths::instance_dir(&inst.id);
    let mut view = bisect::load(&idir).filter(|b| !b.done).map(|b| b.view(Vec::new()));
    if view.is_some() {
        let missing: Vec<String> = missing_ids(&text);
        if let Ok(back) = bisect::needs_back(&mods, &idir, &missing) {
            if !back.is_empty() {
                problems = vec![Problem {
                    title: tr!("crashfix.bisectBackOn", "{mods} is back on: a mod being tested needs it", mods = back.join(", ")),
                    detail: Some(tr!("crashfix.bisectBackOnHint", "This crash came from the test itself, so it doesn't count. Play again.")),
                    fix: None,
                }];
                view = bisect::load(&idir).map(|b| b.view(back));
            }
        }
    }
    CrashReport {
        instance_id: inst.id.clone(),
        run_id: run_id.to_string(),
        problems,
        crash_report: found.map(|(path, _)| path.to_string_lossy().into_owned()),
        explanation,
        can_bisect: modded && jars.len() >= 2,
        bisect: view,
    }
}

/// `instances:crashCheck`: the crash fixer on the instance's last run (its newest log, crash report and Java crash
/// file), for a crash the player saw earlier.
pub async fn check(id: &str) -> Result<CrashReport> {
    let inst = instances::get(id).await?;
    let game = paths::game_dir(id);
    let log = std::fs::metadata(game.join("logs").join("latest.log")).and_then(|m| m.modified()).ok();
    // The last run: from a while before its log was last written.
    let since = log.map(|t| t - std::time::Duration::from_secs(30 * 60)).unwrap_or(SystemTime::UNIX_EPOCH);
    Ok(report(&inst, "", since, &[], None).await)
}

/// The mod ids the loader said are missing.
fn missing_ids(text: &str) -> Vec<String> {
    let p = patterns();
    let mut out: Vec<String> = Vec::new();
    for c in p.fabric_missing.captures_iter(text) {
        out.extend(c.name("id1").or(c.name("id2")).or(c.name("id3")).map(|m| m.as_str().to_string()));
    }
    for c in p.forge_missing.captures_iter(text) {
        if c.name("have").is_none_or(|h| h.as_str() == "[MISSING]") {
            out.push(c["id"].to_string());
        }
    }
    for c in p.neo_missing.captures_iter(text) {
        if c["state"].trim_end_matches('.').trim() == "not installed" {
            out.push(c["id"].to_string());
        }
    }
    out.extend(p.legacy_missing.captures_iter(text).map(|c| c["id"].to_string()));
    out
}

/// What an exit code says when nothing else does.
fn explain_exit(exit: Option<i32>, wrote_report: bool) -> Option<Text> {
    let code = exit?;
    Some(match code as u32 {
        0xC000_0005 => tr!("crashfix.exitAccess", "Java crashed in native code (code 0xC0000005), outside Minecraft itself: usually the graphics driver, an overlay, or a mod's native library."),
        0xC000_0409 => tr!("crashfix.exitOverrun", "Java was stopped by Windows (code 0xC0000409). Overlays and screen recorders that hook into games often cause this."),
        0xC000_00FD => tr!("crashfix.exitStack", "The game ran out of stack space (code 0xC00000FD): usually two mods calling each other without end."),
        0xCFFF_FFFF => tr!("crashfix.exitHang", "Minecraft stopped responding and was closed (code -805306369)."),
        137 if !cfg!(windows) => tr!("crashfix.exitKilled", "The system stopped the game (code 137), usually because the PC ran out of memory. Close other programs or give the game less memory."),
        _ if !wrote_report => tr!("crashfix.exitCode", "The game closed with code {code} and wrote no crash report.", code = code),
        _ => return None,
    })
}

/// What went wrong, from game output `text` (no crash report), with `mods` as the mods folder: for checks and tools.
pub async fn diagnose_output(inst: &Instance, mods: &Path, text: &str) -> Vec<Problem> {
    let jars = scan::scan(mods);
    let game = mods.parent().unwrap_or(mods).to_path_buf();
    let text = plain_text(text);
    let facts = Facts { inst, text: &text, report: None, hs_err: None, exit: None, jars: &jars, game: &game, env: Env { mc_java: java_by_version(&inst.mc_version), ..Default::default() } };
    problems(&facts).await
}

/// What went wrong, from the facts. Each rule names the mod or setting and offers a fix when it has one.
async fn problems(f: &Facts<'_>) -> Vec<Problem> {
    let p = patterns();
    let text = f.text;
    let inst = f.inst;
    let mut out: Vec<Problem> = Vec::new();
    let mut seen: BTreeSet<String> = BTreeSet::new();
    let mut add = |key: String, problem: Problem| {
        if seen.insert(key) {
            out.push(problem);
        }
    };

    // ---- Java ----
    // A class built for a newer Java than the one running.
    if let Some(c) = p.class_version.captures(text) {
        let need = c["v"].parse::<u32>().unwrap_or(0).saturating_sub(44);
        let major = need.max(f.env.mc_java);
        add(
            "java".into(),
            Problem {
                title: tr!("crash.java", "This needs Java {version} or newer", version = need),
                detail: Some(if need > f.env.mc_java {
                    tr!("crash.javaHint", "A mod needs a newer Java than this Minecraft version uses.")
                } else {
                    tr!("crashfix.javaChosenHint", "The Java chosen for this instance is older than Minecraft {mc} needs.", mc = inst.mc_version.clone())
                }),
                fix: Some(Fix::Java { major }),
            },
        );
    }
    // A Java too new for this Minecraft and its loader.
    if let Some(c) = p.java_too_new.captures(text) {
        let major = if c.name("lw").is_some() { 8 } else { f.env.mc_java };
        add(
            "java".into(),
            Problem {
                title: tr!("crashfix.javaTooNew", "Minecraft {mc} can't run on this Java: it is too new", mc = inst.mc_version.clone()),
                detail: Some(if f.env.own_java {
                    tr!("crashfix.javaTooNewHint", "This Minecraft and its mod loader need Java {major}. The Java chosen for it is newer.", major = major)
                } else {
                    tr!("crashfix.javaTooNewAuto", "This Minecraft and its mod loader need Java {major}.", major = major)
                }),
                fix: Some(Fix::Java { major }),
            },
        );
    }
    // Java refused its command line.
    if let Some(c) = p.jvm_option.captures(text) {
        let args = inst.jvm_args.clone().unwrap_or_default();
        let word = c.name("opt").or(c.name("opt2")).or(c.name("cls")).map(|m| m.as_str().trim_start_matches('-').to_string());
        let in_args = match (&word, c.name("heap")) {
            (_, Some(_)) => args.contains("-Xm"),
            (Some(w), None) => !w.is_empty() && args.contains(w.as_str()),
            _ => false,
        };
        let main_class = c.name("cls").is_some_and(|m| p.corrupt_main.is_match(&format!("Could not find or load main class {}", m.as_str())));
        if in_args {
            add(
                "jvmArgs".into(),
                Problem {
                    title: tr!("crashfix.jvmArgs", "Java didn't accept this instance's Java arguments"),
                    detail: Some(tr!("crashfix.jvmArgsHint", "\"{arg}\" isn't something this Java understands. The arguments are: {args}", arg = word.clone().unwrap_or_default(), args = args.clone())),
                    fix: Some(Fix::ClearJvmArgs),
                },
            );
        } else if c.name("opt").or(c.name("opt2")).is_some() {
            // An option of newer Javas (--add-opens, ZGC…) that this one doesn't know: it is too old.
            add(
                "java".into(),
                Problem {
                    title: tr!("crashfix.javaTooOld", "This Java is too old for Minecraft {mc}", mc = inst.mc_version.clone()),
                    detail: Some(tr!("crashfix.javaTooOldHint", "It doesn't know the option \"{arg}\". Minecraft {mc} needs Java {major}.", arg = word.clone().unwrap_or_default(), mc = inst.mc_version.clone(), major = f.env.mc_java)),
                    fix: Some(Fix::Java { major: f.env.mc_java }),
                },
            );
        } else if main_class {
            add("files".into(), broken_files_problem());
        }
    }

    // ---- Memory ----
    // Out of memory: more if this PC can give it (never past what it safely can), else lighter settings.
    if p.out_of_memory.is_match(text) || p.heap_too_small.is_match(text) {
        let now = f.env.now_mb;
        let more = crate::core::automemory::more_after_oom(now, f.env.total_mb);
        add(
            "memory".into(),
            Problem {
                title: tr!("crash.memory", "Minecraft ran out of memory"),
                detail: Some(match more {
                    Some(_) => tr!("crash.memoryHint", "It has {now} MB; more lets bigger modpacks run.", now = now),
                    None => tr!("crash.memoryMost", "It has {now} MB, the most this PC can safely give. Close other programs, use lighter settings, or remove some mods.", now = now),
                }),
                fix: Some(more.map_or(Fix::LowEnd, |mb| Fix::Memory { mb })),
            },
        );
    }
    // Java couldn't even get its heap: more memory than the PC has free, or a 32-bit Java.
    if p.no_room.is_match(text) {
        let now = f.env.now_mb;
        let less = crate::core::automemory::less_after_no_room(now, f.env.total_mb, f.env.free_mb);
        add(
            "noRoom".into(),
            Problem {
                title: tr!("crash.noRoom", "Java couldn't get {now} MB of memory from this PC", now = now),
                detail: Some(if f.env.own_java {
                    tr!("crash.noRoomJava", "The chosen Java may be 32-bit, which can't use that much. Let ResinCraft pick Java, or give the game less memory.")
                } else {
                    tr!("crash.noRoomHint", "Close other programs, or give the game less memory.")
                }),
                fix: if f.env.own_java { Some(Fix::Java { major: f.env.mc_java }) } else { less.map(|mb| Fix::Memory { mb }) },
            },
        );
    }

    // ---- Mods the loader refused ----
    // A mod needs another that isn't installed (or isn't there in the version it needs).
    struct Need {
        id: String,
        name: String,
        who: String,
        whoid: Option<String>,
        want: String,
        have: Option<String>,
    }
    let mut needs: Vec<Need> = Vec::new();
    for c in p.fabric_missing.captures_iter(text) {
        let id = c.name("id1").or(c.name("id2")).or(c.name("id3")).map(|m| m.as_str().to_string()).unwrap_or_default();
        let name = c.name("name").map(|m| m.as_str().to_string()).unwrap_or_else(|| id.clone());
        needs.push(Need { id, name, who: c["who"].to_string(), whoid: Some(c["whoid"].to_string()), want: String::new(), have: None });
    }
    for c in p.fabric_wrong_version.captures_iter(text) {
        let want = c.name("want").map(|m| m.as_str().trim().to_string()).unwrap_or_default();
        needs.push(Need { id: c["id"].to_string(), name: c["name"].to_string(), who: c["who"].to_string(), whoid: Some(c["whoid"].to_string()), want, have: Some(c["have"].to_string()) });
    }
    for c in p.forge_missing.captures_iter(text) {
        let have = c.name("have").map(|m| m.as_str().to_string()).filter(|h| h != "[MISSING]");
        let want = c.name("range").map(|m| m.as_str().to_string()).unwrap_or_default();
        needs.push(Need { id: c["id"].to_string(), name: f.name_of(&c["id"]), who: f.name_of(&c["by"]), whoid: Some(c["by"].to_string()), want, have });
    }
    for c in p.neo_missing.captures_iter(text) {
        let state = c["state"].trim_end_matches('.').trim().to_string();
        let have = (state != "not installed").then(|| state.trim_start_matches("version ").to_string());
        let who = c["by"].trim().to_string();
        let whoid = f.jars.iter().find(|j| j.name.as_deref() == Some(who.as_str())).and_then(|j| j.ids.first().cloned());
        needs.push(Need { id: c["id"].to_string(), name: f.name_of(&c["id"]), who, whoid, want: c["range"].trim().to_string(), have });
    }
    for c in p.legacy_missing.captures_iter(text) {
        needs.push(Need { id: c["id"].to_string(), name: c["id"].to_string(), who: f.name_of(&c["by"]), whoid: Some(c["by"].to_string()), want: String::new(), have: None });
    }
    for n in needs {
        let who_file = n.whoid.as_deref().and_then(|w| f.file_of(w));
        match n.id.as_str() {
            // Made for another Minecraft version: it goes off.
            "minecraft" => add(
                format!("mc:{}", n.who),
                Problem {
                    title: tr!("crashfix.wrongMinecraft", "{who} is made for another Minecraft version", who = n.who.clone()),
                    detail: Some(tr!("crashfix.wrongMinecraftHint", "It needs Minecraft {want}; this instance is {mc}. Turn it off, or get its version for {mc} from Discover.", want = n.want.clone(), mc = inst.mc_version.clone())),
                    fix: who_file.map(|file| Fix::DisableMod { file }),
                },
            ),
            "java" => add(format!("needs:{}", n.id), Problem { title: tr!("crash.needsLoader", "{who} needs a different version of {what}", who = n.who, what = n.name), detail: None, fix: None }),
            // Needs a newer mod loader: the newest is a click away.
            "fabricloader" | "quilt_loader" | "forge" | "neoforge" => {
                let loader = match n.id.as_str() {
                    "fabricloader" => "Fabric Loader",
                    "quilt_loader" => "Quilt Loader",
                    "forge" => "Forge",
                    _ => "NeoForge",
                };
                let loader = if n.name.contains(' ') { n.name.clone() } else { loader.to_string() };
                let have = n.have.clone().or(inst.loader_version.clone()).unwrap_or_default();
                add(
                    format!("loader:{}", n.id),
                    Problem {
                        title: tr!("crash.loaderTooOld", "{who} needs {loader} {want}, and this instance has {have}", who = n.who, loader = loader.clone(), want = n.want.clone(), have = have),
                        detail: None,
                        fix: Some(Fix::UpdateLoader { loader, needs: n.want }),
                    },
                );
            }
            _ => match n.have {
                // There, but not in the version it needs: the version that fits goes in its place (newer or older),
                // when Modrinth has one for this game and loader; else updated from the Content tab.
                Some(have) => {
                    let fix = match f.file_of(&n.id) {
                        Some(file) => fitting_version(inst, &n.id, &n.name, &n.want, &have, &file).await,
                        None => None,
                    };
                    add(
                        format!("version:{}", n.id),
                        Problem {
                            title: tr!("crash.modTooOld", "{who} needs {dep} {want}, and this instance has {have}", who = n.who, dep = n.name.clone(), want = n.want, have = have),
                            detail: fix.is_none().then(|| tr!("crash.modTooOldHint", "Update {dep} in the Content tab.", dep = n.name)),
                            fix,
                        },
                    )
                }
                None => {
                    let project = modrinth_project(inst, &n.id).await;
                    add(
                        format!("missing:{}", n.id),
                        Problem {
                            title: tr!("crash.missingMod", "{who} needs {dep}, which isn't installed", who = n.who, dep = n.name.clone()),
                            detail: project.is_none().then(|| tr!("crash.missingModManual", "Find {dep} in Discover and install it.", dep = n.name.clone())),
                            fix: project.map(|project_id| Fix::InstallMod { project_id, name: n.name }),
                        },
                    );
                }
            },
        }
    }

    // Two mods that don't work together.
    for c in p.fabric_incompatible.captures_iter(text) {
        let file = f.file_of(&c["whoid"]);
        // Only some versions of the other mod clash (a new Sodium refusing an older Iris): turning either off would
        // break the other when one needs it, so the version before this one goes back in, when Modrinth has it.
        if let (Some(_), Some(file)) = (c.name("range"), file.clone()) {
            if let Some(fix) = earlier_version(inst, &c["whoid"], &c["who"], &c["whover"], &file).await {
                let version = match &fix {
                    Fix::ReplaceMod { version, .. } => version.clone(),
                    _ => String::new(),
                };
                add(
                    format!("incompatible:{}", &c["whoid"]),
                    Problem {
                        title: tr!("crash.tooNewFor", "{who} {version} doesn't work with this version of {other}", who = c["who"].to_string(), version = plain_version(&c["whover"]), other = c["other"].trim().to_string()),
                        detail: Some(tr!("crash.tooNewForHint", "Go back to {who} {older} until {other} has an update for it.", who = c["who"].to_string(), older = version, other = c["other"].trim().to_string())),
                        fix: Some(fix),
                    },
                );
                continue;
            }
        }
        add(
            format!("incompatible:{}", &c["whoid"]),
            Problem {
                title: tr!("crash.incompatible", "{who} doesn't work together with {other}", who = c["who"].to_string(), other = c["other"].trim().to_string()),
                detail: Some(tr!("crash.incompatibleHint", "Turn one of them off.")),
                fix: file.map(|file| Fix::DisableMod { file }),
            },
        );
    }

    // ---- Mods in the folder ----
    // The same mod twice.
    for (keep, extra) in scan::duplicates(f.jars) {
        for j in extra {
            add(
                format!("dup:{}", j.file),
                Problem {
                    title: tr!("crashfix.duplicate", "{name} is installed twice", name = keep.shown()),
                    detail: Some(tr!("crashfix.duplicateHint", "{keep} and {extra} are the same mod. The game won't start with both; the older one goes off.", keep = keep.file.clone(), extra = j.file.clone())),
                    fix: Some(Fix::DisableMod { file: j.file }),
                },
            );
        }
    }
    // A mod for another loader.
    for (j, made_for) in scan::wrong_loader(f.jars, inst.loader) {
        add(
            format!("loader-jar:{}", j.file),
            Problem {
                title: tr!("crashfix.wrongLoader", "{name} is a {kind} mod, and this instance uses {loader}", name = j.shown(), kind = crate::content::clash::loader_name(made_for), loader = crate::content::clash::loader_name(inst.loader)),
                detail: Some(tr!("crashfix.wrongLoaderHint", "It can't load here. Turn it off, or get its {loader} version from Discover.", loader = crate::content::clash::loader_name(inst.loader))),
                fix: Some(Fix::DisableMod { file: j.file }),
            },
        );
    }
    // OptiFine with Sodium, Iris, Embeddium, Oculus…
    if let Some((of, other)) = scan::optifine_clash(f.jars) {
        add(
            "optifine".into(),
            Problem {
                title: tr!("crashfix.optifine", "OptiFine doesn't work together with {other}", other = other.shown()),
                detail: Some(tr!("crashfix.optifineHint", "Both change how the game draws. {other} with Iris or Oculus does what OptiFine does, including shaders, so OptiFine goes off.", other = other.shown())),
                fix: Some(Fix::DisableMod { file: of.file }),
            },
        );
    }

    // ---- A mod that crashed: Forge's crash report sections, its console line, Fabric's entrypoints ----
    let mut crashed: Vec<String> = Vec::new();
    if let Some(r) = f.report {
        for part in r.split("-- MOD ").skip(1) {
            let id = part.split_whitespace().next().unwrap_or("").trim_end_matches('-').to_string();
            if part.contains("has failed to load correctly") && !id.is_empty() {
                crashed.push(id);
            }
        }
    }
    crashed.extend(p.forge_failed.captures_iter(text).map(|c| c["id"].to_string()));
    crashed.extend(p.entrypoint.captures_iter(text).map(|c| c["id"].to_string()));
    for id in crashed {
        let Some(file) = f.file_of(&id) else { continue };
        add(
            format!("crashed:{file}"),
            Problem {
                title: tr!("crash.modCrashed", "{who} crashed the game", who = f.name_of(&id)),
                detail: Some(tr!("crash.modCrashedHint", "Turning it off lets the game start; look for an update of it later.")),
                fix: Some(Fix::DisableMod { file }),
            },
        );
    }
    // A mixin (a mod's change to Minecraft's code) that failed to apply.
    for c in p.mixin_mod.captures_iter(text) {
        let id = c.name("a").or(c.name("b")).or(c.name("c")).or(c.name("d")).map(|m| m.as_str()).unwrap_or("");
        let cfg = c.name("cfg1").or(c.name("cfg2")).map(|m| m.as_str());
        let jar = scan::by_id(f.jars, id).or_else(|| cfg.and_then(|c| scan::by_mixin(f.jars, c)));
        let Some(jar) = jar else { continue };
        add(
            format!("crashed:{}", jar.file),
            Problem {
                title: tr!("crashfix.mixin", "{who} couldn't change Minecraft's code (a mixin failed)", who = jar.shown()),
                detail: Some(tr!("crashfix.mixinHint", "Usually {who} is made for another Minecraft version, or another mod changes the same code. Turning it off lets the game start; look for an update of it.", who = jar.shown())),
                fix: Some(Fix::DisableMod { file: jar.file.clone() }),
            },
        );
    }

    // ---- Files ----
    // A config or options file that can't be read: moved aside, the game makes a fresh one.
    let mut configs: Vec<(String, Option<String>)> = Vec::new();
    for c in p.forge_config.captures_iter(text) {
        configs.extend(find_config(f.game, &c["f"]).map(|rel| (rel, Some(c["id"].to_string()))));
    }
    for c in p.config_file.captures_iter(text) {
        configs.extend(find_config(f.game, &c["f"]).map(|rel| (rel, None)));
    }
    if p.toml_broken.is_match(text) || p.options_broken.is_match(text) || p.config_file.is_match(text) {
        configs.extend(f.env.zeroed.iter().map(|z| (z.clone(), None)));
    }
    for (rel, owner) in configs {
        let file = rel.rsplit('/').next().unwrap_or(&rel).to_string();
        add(
            format!("config:{rel}"),
            Problem {
                title: match owner {
                    Some(id) => tr!("crashfix.configOf", "{who}'s settings file {file} is broken", who = f.name_of(&id), file = file.clone()),
                    None => tr!("crashfix.config", "The settings file {file} is broken", file = file.clone()),
                },
                detail: Some(tr!("crashfix.configHint", "The game can't read it (often after a crash or power cut while it was being saved). Moving it aside lets the game make a fresh one with default settings.")),
                fix: Some(Fix::ResetFile { path: rel }),
            },
        );
    }
    // A jar that isn't whole: a mod (off, to download again) or the game's own files (checked and downloaded again).
    for m in p.corrupt_zip.find_iter(text) {
        let start = text[..m.start()].rmatch_indices('\n').nth(3).map_or(0, |(i, _)| i);
        let end = text[m.end()..].match_indices('\n').nth(3).map_or(text.len(), |(i, _)| m.end() + i);
        let near = &text[start..end];
        let jar = p.jar_path.captures_iter(near).map(|c| c["p"].replace('\\', "/")).next();
        match jar {
            Some(path) if path.contains("/mods/") => {
                let name = path.rsplit('/').next().unwrap_or(&path).to_string();
                add(
                    format!("brokenmod:{name}"),
                    Problem {
                        title: tr!("crashfix.brokenMod", "The mod file {file} is damaged", file = name.clone()),
                        detail: Some(tr!("crashfix.brokenModHint", "It wasn't downloaded whole. Turn it off, then install it again from Discover.")),
                        fix: Some(Fix::DisableMod { file: name }),
                    },
                );
            }
            _ => add("files".into(), broken_files_problem()),
        }
    }
    if p.corrupt_main.is_match(text) || p.assets.is_match(text) {
        add("files".into(), broken_files_problem());
    }

    // ---- Shaders ----
    if p.shader.is_match(text) && !f.env.shaders_on.is_empty() {
        add(
            "shaders".into(),
            Problem {
                title: tr!("crashfix.shaders", "The shader pack crashed the game"),
                detail: Some(tr!("crashfix.shadersHint", "This shader pack doesn't work with this graphics card or driver. Turning shaders off lets you play; try another pack, or update the graphics driver.")),
                fix: Some(Fix::ShadersOff),
            },
        );
    }

    // ---- In the world ----
    if let Some(r) = f.report.filter(|r| p.ticking.is_match(r)) {
        if let Some(c) = p.ticking_thing.captures(r) {
            let (ns, what) = (c["ns"].to_string(), c["what"].to_string());
            let thing = format!("{ns}:{what}");
            if ns != "minecraft" {
                add(
                    format!("ticking:{thing}"),
                    Problem {
                        title: tr!("crashfix.ticking", "{thing} in your world crashes the game", thing = thing.clone()),
                        detail: Some(tr!("crashfix.tickingHint", "It comes from {owner}. An update of {owner} usually fixes this. Turning {owner} off would take its blocks and creatures out of your worlds, so back up the world first.", owner = f.name_of(&ns))),
                        fix: None,
                    },
                );
            }
        }
    }

    // ---- Graphics, when nothing above explains the crash ----
    drop(add);
    if out.is_empty() && p.no_opengl.is_match(text) {
        out.push(Problem {
            title: tr!("crashfix.noOpenGl", "The graphics driver can't run Minecraft"),
            detail: Some(tr!(
                "crashfix.noOpenGlHint",
                "Minecraft needs OpenGL 3.2, and the driver in use doesn't offer it. Install the driver from your graphics card maker's website (Intel, AMD or NVIDIA). On a laptop with two graphics chips, set Java to use the faster one in Windows' graphics settings."
            )),
            fix: None,
        });
    }
    if out.is_empty() && (p.lwjgl_frame.is_match(text) || (f.hs_err.is_none() && f.report.is_none() && f.exit.is_some_and(|c| c as u32 == 0xC000_0005) && lwjgl_era(&inst.mc_version))) {
        out.push(Problem {
            title: tr!("crashfix.lwjgl", "Minecraft's graphics library (LWJGL) crashed while the game started"),
            detail: Some(if f.env.natives_unfixed {
                tr!("crashfix.lwjglHint", "LWJGL's lwjgl.dll can crash when Minecraft's loading threads finish at the wrong moment. ResinCraft has a fix for it, which a fresh unpack puts in place.")
            } else {
                tr!("crashfix.lwjglAgain", "This crash comes and goes while the game loads its graphics library. Unpacking it again replaces a damaged copy; if it keeps happening, update the graphics driver.")
            }),
            fix: Some(Fix::Natives),
        });
    }
    if out.is_empty() && f.hs_err.is_some_and(|h| p.driver.is_match(h)) || out.is_empty() && p.driver.is_match(text) {
        let intel = p.intel_driver.is_match(text);
        let fix = if !f.env.shaders_on.is_empty() { Some(Fix::ShadersOff) } else { Some(Fix::LowEnd) };
        out.push(if intel {
            Problem {
                title: tr!("crash.intelDriver", "The Intel graphics driver crashed"),
                detail: Some(tr!(
                    "crash.intelDriverHint",
                    "Update the Intel graphics driver from Intel's website (the one Windows Update installs is often old). Shaders and high settings crash it more often: turn shaders off or use lighter settings."
                )),
                fix,
            }
        } else {
            Problem { title: tr!("crash.driver", "The graphics driver crashed"), detail: Some(tr!("crash.driverHint", "Update your graphics driver. Shader mods (Iris, Oculus, OptiFine) can also cause this: try turning them off.")), fix }
        });
    }
    // The mods Minecraft's own crash report suspects.
    if out.is_empty() {
        if let Some(r) = f.report {
            for (id, name) in suspected(r) {
                if scan::is_platform(&id) {
                    continue;
                }
                if let Some(file) = f.file_of(&id) {
                    out.push(Problem {
                        title: tr!("crashfix.suspected", "{who} is the likely cause", who = name.clone()),
                        detail: Some(tr!("crashfix.suspectedHint", "Minecraft's crash report points at {who}. Turning it off shows whether it is; look for an update of it.", who = name)),
                        fix: Some(Fix::DisableMod { file }),
                    });
                    break;
                }
            }
        }
    }
    out
}

/// "Suspected Mods:" in a crash report (Forge, NeoForge and newer Fabric): (mod id, name).
fn suspected(report: &str) -> Vec<(String, String)> {
    static LINE: OnceLock<Regex> = OnceLock::new();
    let line = LINE.get_or_init(|| Regex::new(r"^\s+(?P<name>[^\n(]+?) \((?P<id>[\w\-.]+)\), Version:").unwrap());
    let mut out = Vec::new();
    let mut lines = report.lines();
    while let Some(l) = lines.next() {
        if l.trim_start().starts_with("Suspected Mod") {
            for m in lines.by_ref() {
                if m.trim().is_empty() || !m.starts_with([' ', '\t']) {
                    break;
                }
                if let Some(c) = line.captures(m) {
                    out.push((c["id"].to_string(), c["name"].trim().to_string()));
                }
            }
        }
    }
    out
}

/// Minecraft versions with the LWJGL whose start crash `lwjglfix.rs` fixes (3.2.2 to 3.3.3: 1.13 to 1.21.x).
fn lwjgl_era(mc: &str) -> bool {
    use crate::game::loaders::compare_versions;
    use std::cmp::Ordering::{Less, Greater};
    compare_versions(mc, "1.13") != Less && compare_versions(mc, "1.22") != Greater && mc.starts_with("1.")
}

fn broken_files_problem() -> Problem {
    Problem {
        title: tr!("crashfix.brokenFiles", "Some of Minecraft's own files are damaged"),
        detail: Some(tr!("crashfix.brokenFilesHint", "A game library or asset wasn't downloaded whole. Checking the files downloads the broken ones again; worlds, mods and settings stay.")),
        fix: Some(Fix::Reverify),
    }
}

/// The fix that puts back the version of mod `id` (installed: `have`, in `file`) before the one installed, from Modrinth,
/// for this instance's game and loader. None when it isn't on Modrinth or nothing older is.
async fn earlier_version(inst: &Instance, id: &str, name: &str, have: &str, file: &str) -> Option<Fix> {
    let project_id = modrinth_project(inst, id).await.filter(|p| !p.starts_with("cf:"))?;
    let list = modrinth_versions(inst, &project_id).await?;
    let v = before(&list, have)?;
    Some(Fix::ReplaceMod { file: file.to_string(), project_id, version_id: v.id.clone(), name: name.to_string(), version: plain_version(&v.version_number) })
}

/// The fix that puts the version of mod `id` (installed: `have`, in `file`) that another mod wants (`want`, as the
/// loader worded it) in its place: the newest release of it on Modrinth for this game and loader that fits.
async fn fitting_version(inst: &Instance, id: &str, name: &str, want: &str, have: &str, file: &str) -> Option<Fix> {
    let range = range::Range::parse(want)?;
    let project_id = modrinth_project(inst, id).await.filter(|p| !p.starts_with("cf:"))?;
    let list = modrinth_versions(inst, &project_id).await?;
    let v = fitting(&list, &range, have)?;
    Some(Fix::ReplaceMod { file: file.to_string(), project_id, version_id: v.id.clone(), name: name.to_string(), version: plain_version(&v.version_number) })
}

/// The newest release in `list` (newest first) whose version fits `range`, else the newest one that fits; not the
/// version already there (`have`).
fn fitting<'a>(list: &'a [crate::core::types::ProjectVersion], range: &range::Range, have: &str) -> Option<&'a crate::core::types::ProjectVersion> {
    let have = plain_version(have);
    let fits: Vec<&crate::core::types::ProjectVersion> = list.iter().filter(|v| range.allows(&plain_version(&v.version_number)) && plain_version(&v.version_number) != have).collect();
    fits.iter().find(|v| v.kind == "release").or(fits.first()).copied()
}

/// A mod version as people say it: Modrinth's and the mods' own wrappings of it ("mc26.3-0.9.3-fabric",
/// "0.9.4-beta.2+mc26.3", "1.11.7-mc26.3") come off, leaving "0.9.3", "0.9.4-beta.2", "1.11.7".
fn plain_version(v: &str) -> String {
    let mut v = v.split('+').next().unwrap_or(v);
    let is_mc = |part: &str| part.len() > 2 && part[..2].eq_ignore_ascii_case("mc") && part[2..].chars().all(|c| c.is_ascii_digit() || c == '.');
    if let Some((first, rest)) = v.split_once('-') {
        if is_mc(first) && !rest.is_empty() {
            v = rest;
        }
    }
    loop {
        let Some((rest, last)) = v.rsplit_once('-') else { break };
        if rest.is_empty() || !(is_mc(last) || ["fabric", "neoforge", "forge", "quilt"].iter().any(|l| last.eq_ignore_ascii_case(l))) {
            break;
        }
        v = rest;
    }
    v.to_string()
}

/// The newest release older than the installed version `have` in `list` (newest first, as Modrinth lists them), else
/// the newest older one. Modrinth's version numbers often wrap the mod's own ("mc26.3-0.9.4-beta.2-fabric" for
/// "0.9.4-beta.2+mc26.3"), so the installed one is found by the mod's version without its "+build" part.
fn before<'a>(list: &'a [crate::core::types::ProjectVersion], have: &str) -> Option<&'a crate::core::types::ProjectVersion> {
    let core = have.split('+').next().unwrap_or(have);
    let at = list.iter().position(|v| v.version_number == have || contains_version(&v.version_number, core))?;
    let older = &list[at + 1..];
    older.iter().find(|v| v.kind == "release").or(older.first())
}

/// Whether `text` holds `version` as a whole part (not "0.9.4" inside "0.9.41").
fn contains_version(text: &str, version: &str) -> bool {
    text.match_indices(version).any(|(i, _)| {
        let after = text[i + version.len()..].chars().next();
        let before = text[..i].chars().last();
        !after.is_some_and(|c| c.is_ascii_alphanumeric() || c == '.') && !before.is_some_and(|c| c.is_ascii_digit() || c == '.')
    })
}

/// The project with a version of mod `id` for this instance: Modrinth first (by known name, the id as a slug, then a
/// search), then CurseForge ("cf:<id>"); see content/autodeps.rs `find`.
#[cfg(not(test))]
async fn modrinth_project(inst: &Instance, id: &str) -> Option<String> {
    crate::content::autodeps::find(inst, id).await
}

/// A Modrinth project's versions for this instance's game and loader, newest first.
#[cfg(not(test))]
async fn modrinth_versions(inst: &Instance, project_id: &str) -> Option<Vec<crate::core::types::ProjectVersion>> {
    crate::content::modrinth::versions_for(project_id, Some(inst)).await.ok()
}

/// Tests don't go online.
#[cfg(test)]
async fn modrinth_versions(_inst: &Instance, _project_id: &str) -> Option<Vec<crate::core::types::ProjectVersion>> {
    None
}

/// Tests don't go online: every id is a project of the same name.
#[cfg(test)]
async fn modrinth_project(_inst: &Instance, id: &str) -> Option<String> {
    Some(format!("mr-{id}"))
}

// ---------- Fixes ----------

fn check_mod_file(file: &str) -> Result<()> {
    if file.contains(['/', '\\']) || !file.to_lowercase().ends_with(".jar") {
        bail!("Not a mod file: {file}");
    }
    Ok(())
}

/// Does what a Fix button says, for instance `id`. Returns the undo entry for it, when there is something to undo.
pub async fn apply(id: &str, fix: &Fix) -> Result<Option<u64>> {
    if crate::game::running_ids().iter().any(|r| r == id) {
        crate::bail_tr!("crashfix.closeGame", "Close the game first, then fix it.");
    }
    let inst = instances::get(id).await?;
    let (idir, game) = (paths::instance_dir(id), paths::game_dir(id));
    let mods = game.join("mods");
    let entry = undo::next_id(&idir);
    let setting = |key: &str, v: serde_json::Value| Step::Setting { key: key.into(), value: v };
    let steps: Vec<Step> = match fix {
        Fix::InstallMod { project_id, .. } => {
            let before = crate::content::clash::jar_names(&mods);
            crate::content::sources::install(id, project_id, ContentKind::Mod, None).await?;
            crate::content::clash::jar_names(&mods).difference(&before).map(|f| Step::Added { file: format!("mods/{f}") }).collect()
        }
        Fix::DisableMod { file } => {
            check_mod_file(file)?;
            crate::content::modrinth::toggle_content(id, ContentKind::Mod, file).await?;
            vec![Step::Renamed { from: format!("mods/{file}"), to: format!("mods/{file}.disabled") }]
        }
        Fix::JavaAuto => {
            instances::update(id, json!({ "javaPath": null })).await?;
            vec![setting("javaPath", json!(inst.java_path))]
        }
        Fix::Java { major } => {
            let cpu = crate::game::java::host_cpu();
            let found = match crate::game::java::exact_java_for(*major, cpu).await? {
                Some(j) => j,
                None => {
                    let title = tr!("crashfix.gettingJava", "Getting Java {major}", major = *major);
                    let major = *major;
                    Task::run(title, Some(id.to_string()), move |t| async move { crate::game::java::install_java_for(major, cpu, &t).await }).await?
                }
            };
            instances::update(id, json!({ "javaPath": found.path })).await?;
            vec![setting("javaPath", json!(inst.java_path))]
        }
        Fix::Memory { mb } => {
            instances::update(id, json!({ "memoryMb": mb })).await?;
            vec![setting("memoryMb", json!(inst.memory_mb))]
        }
        Fix::ClearJvmArgs => {
            instances::update(id, json!({ "jvmArgs": null })).await?;
            vec![setting("jvmArgs", json!(inst.jvm_args))]
        }
        Fix::LowEnd => {
            let step = undo::save_copy(&game, &idir, entry, "options.txt")?;
            crate::core::automemory::apply_low_end(id).await?;
            vec![step]
        }
        Fix::ShadersOff => {
            let mut steps = Vec::new();
            for rel in shaders_on(&game) {
                steps.push(undo::save_copy(&game, &idir, entry, &rel)?);
                let path = game.join(&rel);
                let text = std::fs::read_to_string(&path)?;
                let off: Vec<String> = text
                    .lines()
                    .map(|l| {
                        if l.replace(' ', "").starts_with("enableShaders=") {
                            "enableShaders=false".to_string()
                        } else if l.starts_with("shaderPack=") {
                            "shaderPack=OFF".to_string()
                        } else {
                            l.to_string()
                        }
                    })
                    .collect();
                std::fs::write(&path, off.join("\n") + "\n")?;
            }
            steps
        }
        Fix::ResetFile { path } => {
            if !resettable(path) || !game.join(path).is_file() {
                bail!("Not a settings file in this instance: {path}");
            }
            vec![undo::move_aside(&game, &idir, entry, path)?]
        }
        Fix::ReplaceMod { file, project_id, version_id, .. } => {
            check_mod_file(file)?;
            let before = crate::content::clash::jar_names(&mods);
            crate::content::sources::install(id, project_id, ContentKind::Mod, Some(version_id.clone())).await?;
            let mut steps: Vec<Step> = crate::content::clash::jar_names(&mods).difference(&before).map(|f| Step::Added { file: format!("mods/{f}") }).collect();
            // A jar the launcher didn't install itself is still there: it's turned off, not left beside the new one.
            if mods.join(file).exists() {
                crate::content::modrinth::toggle_content(id, ContentKind::Mod, file).await?;
                steps.push(Step::Renamed { from: format!("mods/{file}"), to: format!("mods/{file}.disabled") });
            }
            steps
        }
        // The newest version of the instance's own loader that the mod accepts (the newest of all when its words
        // can't be read), as installs do when a mod needs a newer loader (content/fit.rs).
        Fix::UpdateLoader { needs, .. } => {
            if !(inst.loader.fabric_based() || matches!(inst.loader, LoaderType::Forge | LoaderType::Neoforge)) {
                bail!("{} has no mod loader to update", inst.name);
            }
            let wanted = range::Range::parse(needs);
            crate::content::fit::set_newest_loader(id, |v| wanted.as_ref().is_none_or(|r| r.allows(v))).await?;
            vec![Step::Loader { version: inst.loader_version.clone() }]
        }
        // Only the game's own files are downloaded again: nothing of the player's changes, so nothing to undo.
        Fix::Reverify => {
            crate::game::launch::reinstall(id).await?;
            Vec::new()
        }
        Fix::Natives => {
            let natives = paths::natives_dir(id);
            if natives.exists() {
                let n = natives.clone();
                tokio::task::spawn_blocking(move || undo::to_bin(&n)).await??;
            }
            Vec::new()
        }
    };
    if steps.is_empty() {
        return Ok(None);
    }
    undo::record(&idir, Entry { id: entry, at: crate::core::fsutil::now_ms(), fix: fix.clone(), steps })?;
    Ok(Some(entry))
}

/// `instances:crashUndo`: takes back fix `entry` of instance `id`.
pub async fn undo_fix(id: &str, entry: u64) -> Result<()> {
    if crate::game::running_ids().iter().any(|r| r == id) {
        crate::bail_tr!("crashfix.closeGameUndo", "Close the game first, then undo the fix.");
    }
    let inst = instances::get(id).await?;
    let (idir, game) = (paths::instance_dir(id), paths::game_dir(id));
    let Some(e) = undo::read(&idir).into_iter().find(|e| e.id == entry) else { bail!("That fix can no longer be undone") };
    let rest = undo::undo_files(&game, &idir, &e)?;
    for step in rest {
        match step {
            Step::Setting { key, value } => {
                instances::update(id, serde_json::Value::Object([(key, value)].into_iter().collect())).await?;
            }
            Step::Loader { version } => {
                instances::set_version(id, &inst.mc_version, inst.loader, version).await?;
            }
            _ => {}
        }
    }
    undo::take(&idir, entry)?;
    Ok(())
}

/// `instances:bisect` [id, action]: start, crashed, worked, stop (everything back), finish (the mod found stays off),
/// state. Returns the test's state, or null when none is running.
pub async fn bisect(id: &str, action: &str) -> Result<Option<bisect::View>> {
    let inst = instances::get(id).await?;
    if inst.loader == LoaderType::Horizon {
        bail!("The mod test doesn't work with Horizon instances");
    }
    if action != "state" && crate::game::running_ids().iter().any(|r| r == id) {
        crate::bail_tr!("crashfix.closeGameBisect", "Close the game first.");
    }
    let (idir, mods) = (paths::instance_dir(id), paths::game_dir(id).join("mods"));
    let action = action.to_string();
    tokio::task::spawn_blocking(move || -> Result<Option<bisect::View>> {
        Ok(match action.as_str() {
            "start" => Some(bisect::start(&mods, &idir)?),
            "crashed" => Some(bisect::report(&mods, &idir, true)?),
            "worked" => Some(bisect::report(&mods, &idir, false)?),
            "stop" => {
                bisect::stop(&mods, &idir, false)?;
                None
            }
            "finish" => {
                bisect::stop(&mods, &idir, true)?;
                None
            }
            "state" => bisect::load(&idir).map(|b| b.view(Vec::new())),
            other => bail!("Unknown mod test action: {other}"),
        })
    })
    .await?
}

#[cfg(test)]
mod tests;
