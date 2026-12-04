//! The crash fixer: when Minecraft exits with an error, reads the new crash report, logs/latest.log and the game's
//! last console lines, says what went wrong in plain words, and offers a fix for what it knows how to fix
//! (installing a missing mod, turning off a mod that crashed or won't load, Java back to automatic, more memory).
//! Nothing changes until the player presses Fix.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::SystemTime;

use anyhow::{bail, Result};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::content::jarmeta;
use crate::core::text::Text;
use crate::core::types::{ContentKind, Instance};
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
    /// Gives the game more memory.
    #[serde(rename_all = "camelCase")]
    Memory { mb: u32 },
    /// Moves the instance to its mod loader's newest version (a mod needs a newer Fabric or Quilt Loader). `loader` is
    /// the loader's name and `needs` the version the mod asked for, for the button's words.
    #[serde(rename_all = "camelCase")]
    UpdateLoader { loader: String, needs: String },
    /// Lighter game settings for a PC short of memory or graphics (core/automemory.rs `apply_low_end`).
    LowEnd,
    /// Puts a mod's earlier version (a Modrinth version) in place of the one in `file`: a new version that refuses
    /// another mod's version, which that mod has no newer one of yet. `name` and `version` are for the button's words.
    #[serde(rename_all = "camelCase")]
    ReplaceMod { file: String, project_id: String, version_id: String, name: String, version: String },
}

/// One thing that went wrong.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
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
}

struct Patterns {
    fabric_missing: Regex,
    fabric_wrong_version: Regex,
    fabric_incompatible: Regex,
    forge_missing: Regex,
    forge_failed: Regex,
    mixin_mod: Regex,
    entrypoint: Regex,
    class_version: Regex,
    out_of_memory: Regex,
    no_room: Regex,
    driver: Regex,
    intel_driver: Regex,
}

fn patterns() -> &'static Patterns {
    static P: OnceLock<Patterns> = OnceLock::new();
    P.get_or_init(|| Patterns {
        // Fabric: "Mod 'Sodium Extra' (sodium-extra) 0.5.1 requires any version of mod sodium, which is missing!" and
        // newer "… requires version 0.15.x of 'Fabric API' (fabric-api), which is missing!".
        fabric_missing: Regex::new(
            r"Mod '(?P<who>[^']+)' \([\w\-.]+\) \S+ requires (?:any version|version [^,!']+?) of (?:mod (?P<id1>[\w\-.]+)|'(?P<name>[^']+)' \((?P<id2>[\w\-.]+)\)),? which is missing",
        )
        .unwrap(),
        // "Mod 'Controlify' (controlify) 3.0.1 requires version 0.18.0 or later of mod 'Fabric Loader' (fabricloader), but
        // only the wrong version is present: 0.16.5!" (a mod that's there, in a version too old or too new).
        fabric_wrong_version: Regex::new(
            r"Mod '(?P<who>[^']+)' \([\w\-.]+\) \S+ requires (?:any version|version (?P<want>[^,!']+?)) of (?:mod )?'(?P<name>[^']+)' \((?P<id>[\w\-.]+)\), but only the wrong version is present: (?P<have>[^!\s]+)",
        )
        .unwrap(),
        // "Mod 'Iris' (iris) 1.6.4 is incompatible with any version of mod 'OptiFabric' (optifabric), but …"
        // A version range ("version 1.12.0 or earlier of mod 'Iris'") means only some versions of the other mod clash.
        fabric_incompatible: Regex::new(r"Mod '(?P<who>[^']+)' \((?P<whoid>[\w\-.]+)\) (?P<whover>\S+) is incompatible with (?:any version|version (?P<range>[^,!']+?)) of (?:mod )?'?(?P<other>[^',(]+?)'? ?\((?P<otherid>[\w\-.]+)\)").unwrap(),
        // Forge/NeoForge: "Mod ID: 'geckolib', Requested by: 'mowziesmobs', Expected range: '[4.4,)'"
        forge_missing: Regex::new(r"Mod ID: '(?P<id>[\w\-.]+)', Requested by: '(?P<by>[\w\-.]+)'").unwrap(),
        // "Failed to create mod instance. ModID: citresewn, class …"
        forge_failed: Regex::new(r"Failed to create mod instance\. ModID: (?P<id>[\w\-.]+)").unwrap(),
        // "Mixin apply for mod sodium failed" / "… from mod connectorextras …" in a mixin error.
        // Fabric's "A mod crashed on startup!": "Could not execute entrypoint stage 'preLaunch' due to errors, provided by
        // 'sodium'" (also "Exception while loading entries for entrypoint 'main' provided by 'x'").
        entrypoint: Regex::new(r"(?:Could not execute entrypoint stage '\w+' due to errors, provided by|entrypoint '\w+' provided by) '(?P<id>[\w\-.]+)'").unwrap(),
        mixin_mod: Regex::new(r"(?:Mixin apply for mod (?P<a>[\w\-.]+) failed|MixinApplyError.*?from mod (?P<b>[\w\-.]+)|MixinTransformerError.*?from mod (?P<c>[\w\-.]+))").unwrap(),
        // "UnsupportedClassVersionError: … compiled by a more recent version of the Java Runtime (class file version 65.0)"
        class_version: Regex::new(r"UnsupportedClassVersionError.*class file version (?P<v>\d+)").unwrap(),
        // "Java heap space", "GC overhead limit exceeded": the heap is too small for what's loaded.
        out_of_memory: Regex::new(r"java\.lang\.OutOfMemoryError").unwrap(),
        // Java couldn't get its heap from the PC at all: too big for what's free, or a 32-bit Java.
        no_room: Regex::new(r"Could not reserve enough space for (?:\d+KB )?object heap|There is insufficient memory for the Java Runtime Environment|Native memory allocation \(m(?:alloc|map)\) failed|The paging file is too small").unwrap(),
        // The JVM's own crash in a graphics driver.
        driver: Regex::new(r"(?i)EXCEPTION_ACCESS_VIOLATION|Problematic frame:.*(?:atio6axx|atig6pxx|nvoglv|ig\d+icd|amdvlk)").unwrap(),
        // Intel's OpenGL driver (ig9icd64.dll, ig75icd64.dll, igxelpicd64.dll…), a common crash on integrated graphics.
        intel_driver: Regex::new(r"(?i)\big(?:\d+|xelp|xe)icd(?:32|64)\.dll").unwrap(),
    })
}

/// A console line saying the loader gave up and is showing its own error window while the game process stays open
/// (Fabric's "A mod crashed on startup!", "Incompatible mods found!").
pub fn loader_gave_up(line: &str) -> bool {
    static R: OnceLock<Regex> = OnceLock::new();
    R.get_or_init(|| Regex::new(r"A mod crashed on startup|Could not execute entrypoint stage|Incompatible mods found|Mod resolution failed|incompatible mod set").unwrap()).is_match(line)
}

/// The crash report Minecraft (or the loader) wrote during this run, if any.
fn newest_report(game: &Path, since: SystemTime) -> Option<(PathBuf, String)> {
    let mut best: Option<(SystemTime, PathBuf)> = None;
    for e in std::fs::read_dir(game.join("crash-reports")).ok()?.flatten() {
        let Ok(modified) = e.metadata().and_then(|m| m.modified()) else { continue };
        if modified >= since && best.as_ref().is_none_or(|(t, _)| modified > *t) {
            best = Some((modified, e.path()));
        }
    }
    let path = best?.1;
    let text = std::fs::read_to_string(&path).ok()?;
    Some((path, text))
}

/// The end of logs/latest.log, when it was written during this run.
/// The start of the newest `hs_err_pid*.log` Java wrote into the game's folder since `since`.
fn java_error_file(game: &Path, since: SystemTime) -> Option<String> {
    let mut best: Option<(SystemTime, PathBuf)> = None;
    for e in std::fs::read_dir(game).ok()?.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        let Ok(modified) = e.metadata().and_then(|m| m.modified()) else { continue };
        if name.starts_with("hs_err_pid") && name.ends_with(".log") && modified >= since && best.as_ref().is_none_or(|(t, _)| modified > *t) {
            best = Some((modified, e.path()));
        }
    }
    let bytes = std::fs::read(best?.1).ok()?;
    Some(String::from_utf8_lossy(&bytes[..bytes.len().min(64 * 1024)]).into_owned())
}

fn latest_log(game: &Path, since: SystemTime) -> String {
    let path = game.join("logs").join("latest.log");
    let fresh = std::fs::metadata(&path).and_then(|m| m.modified()).is_ok_and(|t| t >= since);
    if !fresh {
        return String::new();
    }
    let text = std::fs::read_to_string(&path).unwrap_or_default();
    // The last 400 KB holds the failure; a long session's start doesn't matter.
    let cut = text.len().saturating_sub(400 * 1024);
    text[text.char_indices().map(|(i, _)| i).find(|i| *i >= cut).unwrap_or(0)..].to_string()
}

/// The jar in mods/ that holds mod `id` (by the ids in its metadata), as its file name.
fn jar_of(mods: &Path, id: &str) -> Option<String> {
    let id = id.to_lowercase();
    for e in std::fs::read_dir(mods).ok()?.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if name.to_lowercase().ends_with(".jar") && jarmeta::read_jar(&e.path()).ids.iter().any(|m| *m == id) {
            return Some(name);
        }
    }
    None
}

/// What went wrong in a run that crashed. `console` is the game's last output lines (a wrong Java fails before
/// Minecraft writes any log).
pub async fn diagnose(inst: &Instance, since: SystemTime, console: &[String]) -> (Vec<Problem>, Option<String>) {
    let game = paths::game_dir(&inst.id);
    let mods = game.join("mods");
    let report = newest_report(&game, since);
    let mut text = latest_log(&game, since);
    for l in console {
        text.push('\n');
        text.push_str(l);
    }
    if let Some((_, r)) = &report {
        text.push('\n');
        text.push_str(r);
    }
    // Java's own crash file (a driver or memory crash under Minecraft), in the game's folder.
    if let Some(e) = java_error_file(&game, since) {
        text.push('\n');
        text.push_str(&e);
    }
    let out = problems(inst, &mods, &text, report.as_ref().map(|(_, r)| r.as_str())).await;
    (out, report.map(|(path, _)| path.to_string_lossy().into_owned()))
}

/// What went wrong, from the game's output `text` (the log's end, its last console lines and the crash report) and
/// the crash `report` itself; `mods` is the instance's mods folder.
async fn problems(inst: &Instance, mods: &Path, text: &str, report: Option<&str>) -> Vec<Problem> {
    let p = patterns();
    let mut out: Vec<Problem> = Vec::new();
    let mut seen: BTreeSet<String> = BTreeSet::new();
    let mut add = |key: String, problem: Problem| {
        if seen.insert(key) {
            out.push(problem);
        }
    };

    // A mod needs another that isn't installed.
    let mut missing: Vec<(String, String, String)> = Vec::new();
    for c in p.fabric_missing.captures_iter(&text) {
        let id = c.name("id1").or(c.name("id2")).map(|m| m.as_str().to_string()).unwrap_or_default();
        let name = c.name("name").map(|m| m.as_str().to_string()).unwrap_or_else(|| id.clone());
        missing.push((id, name, c["who"].to_string()));
    }
    for c in p.forge_missing.captures_iter(&text) {
        missing.push((c["id"].to_string(), c["id"].to_string(), c["by"].to_string()));
    }
    for (id, name, who) in missing {
        if matches!(id.as_str(), "minecraft" | "java" | "fabricloader" | "forge" | "neoforge") {
            // Needs another game or loader version: nothing to install.
            add(format!("needs:{id}"), Problem { title: tr!("crash.needsLoader", "{who} needs a different version of {what}", who = who, what = name), detail: None, fix: None });
            continue;
        }
        let project = modrinth_project(&id).await;
        add(
            format!("missing:{id}"),
            Problem {
                title: tr!("crash.missingMod", "{who} needs {dep}, which isn't installed", who = who, dep = name.clone()),
                detail: project.is_none().then(|| tr!("crash.missingModManual", "Find {dep} in Discover and install it.", dep = name.clone())),
                fix: project.map(|project_id| Fix::InstallMod { project_id, name }),
            },
        );
    }

    // A mod needs another version of something that is there: the mod loader (a newer one is a click away), or
    // another mod (updated from the Content tab).
    for c in p.fabric_wrong_version.captures_iter(&text) {
        let (who, name, id, have) = (c["who"].to_string(), c["name"].to_string(), c["id"].to_string(), c["have"].to_string());
        let want = c.name("want").map(|m| m.as_str().trim().to_string()).unwrap_or_default();
        if matches!(id.as_str(), "fabricloader" | "quilt_loader") {
            add(
                format!("loader:{id}"),
                Problem {
                    title: tr!("crash.loaderTooOld", "{who} needs {loader} {want}, and this instance has {have}", who = who, loader = name.clone(), want = want.clone(), have = have),
                    detail: None,
                    fix: Some(Fix::UpdateLoader { loader: name, needs: want }),
                },
            );
        } else if matches!(id.as_str(), "minecraft" | "java") {
            add(format!("needs:{id}"), Problem { title: tr!("crash.needsLoader", "{who} needs a different version of {what}", who = who, what = name), detail: None, fix: None });
        } else {
            add(
                format!("version:{id}"),
                Problem {
                    title: tr!("crash.modTooOld", "{who} needs {dep} {want}, and this instance has {have}", who = who, dep = name.clone(), want = want, have = have),
                    detail: Some(tr!("crash.modTooOldHint", "Update {dep} in the Content tab.", dep = name)),
                    fix: None,
                },
            );
        }
    }

    // Two mods that don't work together.
    for c in p.fabric_incompatible.captures_iter(&text) {
        let file = jar_of(&mods, &c["whoid"]);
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

    // A mod that crashed while loading: Forge's crash report sections, its console line, and mixin failures.
    let mut crashed: Vec<String> = Vec::new();
    if let Some(r) = report {
        for part in r.split("-- MOD ").skip(1) {
            let id = part.split_whitespace().next().unwrap_or("").trim_end_matches('-').to_string();
            if part.contains("has failed to load correctly") && !id.is_empty() {
                crashed.push(id);
            }
        }
    }
    crashed.extend(p.forge_failed.captures_iter(&text).map(|c| c["id"].to_string()));
    crashed.extend(p.entrypoint.captures_iter(&text).map(|c| c["id"].to_string()));
    for c in p.mixin_mod.captures_iter(&text) {
        if let Some(m) = c.name("a").or(c.name("b")).or(c.name("c")) {
            crashed.push(m.as_str().to_string());
        }
    }
    for id in crashed {
        let Some(file) = jar_of(&mods, &id) else { continue };
        add(
            format!("crashed:{file}"),
            Problem {
                title: tr!("crash.modCrashed", "{who} crashed the game", who = id),
                detail: Some(tr!("crash.modCrashedHint", "Turning it off lets the game start; look for an update of it later.")),
                fix: Some(Fix::DisableMod { file }),
            },
        );
    }

    // The wrong Java.
    if let Some(c) = p.class_version.captures(&text) {
        let need = c["v"].parse::<u32>().unwrap_or(0).saturating_sub(44);
        add(
            "java".into(),
            Problem {
                title: tr!("crash.java", "This needs Java {version} or newer", version = need),
                detail: inst.java_path.is_none().then(|| tr!("crash.javaHint", "A mod needs a newer Java than this Minecraft version uses.")),
                fix: inst.java_path.is_some().then_some(Fix::JavaAuto),
            },
        );
    }

    // Out of memory: more if this PC can give it (never past what it safely can), else lighter settings.
    if p.out_of_memory.is_match(&text) {
        let now = crate::core::automemory::effective(inst, &settings::get().await);
        let more = crate::core::automemory::more_after_oom(now, settings::total_memory_mb() as u32);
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
    if p.no_room.is_match(&text) {
        let s = settings::get().await;
        let now = crate::core::automemory::effective(inst, &s);
        let own_java = inst.java_path.as_deref().is_some_and(|j| !j.trim().is_empty()) || !s.java_path.trim().is_empty();
        let less = crate::core::automemory::less_after_no_room(now, settings::total_memory_mb() as u32, crate::core::automemory::available_memory_mb());
        add(
            "noRoom".into(),
            Problem {
                title: tr!("crash.noRoom", "Java couldn't get {now} MB of memory from this PC", now = now),
                detail: Some(if own_java {
                    tr!("crash.noRoomJava", "The chosen Java may be 32-bit, which can't use that much. Let ResinCraft pick Java, or give the game less memory.")
                } else {
                    tr!("crash.noRoomHint", "Close other programs, or give the game less memory.")
                }),
                fix: if inst.java_path.is_some() { Some(Fix::JavaAuto) } else { less.map(|mb| Fix::Memory { mb }) },
            },
        );
    }

    // The graphics driver itself crashed (only said when nothing else explains the crash).
    drop(add);
    if out.is_empty() && p.intel_driver.is_match(&text) {
        out.push(Problem {
            title: tr!("crash.intelDriver", "The Intel graphics driver crashed"),
            detail: Some(tr!(
                "crash.intelDriverHint",
                "Update the Intel graphics driver from Intel's website (the one Windows Update installs is often old). Shaders and high settings crash it more often: turn shaders off or use lighter settings."
            )),
            fix: Some(Fix::LowEnd),
        });
    } else if out.is_empty() && p.driver.is_match(&text) {
        out.push(
            Problem {
                title: tr!("crash.driver", "The graphics driver crashed"),
                detail: Some(tr!("crash.driverHint", "Update your graphics driver. Shader mods (Iris, Oculus, OptiFine) can also cause this: try turning them off.")),
                fix: None,
            },
        );
    }
    out
}

/// What went wrong, from game output `text` (no crash report), with `mods` as the mods folder: for checks and tools.
pub async fn diagnose_output(inst: &Instance, mods: &Path, text: &str) -> Vec<Problem> {
    problems(inst, mods, text, None).await
}

/// `problems` for a test: `text` as the game's output, `dir/mods` as the mods folder.
#[cfg(test)]
async fn diagnose_text(inst: &Instance, dir: &Path, text: String) -> Vec<Problem> {
    problems(inst, &dir.join("mods"), &text, None).await
}

/// The fix that puts back the version of mod `id` (installed: `have`, in `file`) before the one installed, from Modrinth,
/// for this instance's game and loader. None when it isn't on Modrinth or nothing older is.
async fn earlier_version(inst: &Instance, id: &str, name: &str, have: &str, file: &str) -> Option<Fix> {
    let project_id = modrinth_project(id).await?;
    let list = crate::content::modrinth::versions_for(&project_id, Some(inst)).await.ok()?;
    let v = before(&list, have)?;
    Some(Fix::ReplaceMod { file: file.to_string(), project_id, version_id: v.id.clone(), name: name.to_string(), version: plain_version(&v.version_number) })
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

/// A Modrinth project for mod id `id` (mod ids and Modrinth slugs usually match; `_` is often `-`).
async fn modrinth_project(id: &str) -> Option<String> {
    let mut tries = vec![id.to_string()];
    if id.contains('_') {
        tries.push(id.replace('_', "-"));
    }
    for slug in tries {
        let url = format!("https://api.modrinth.com/v2/project/{}", urlencoding::encode(&slug));
        if let Ok(v) = crate::core::net::fetch_json::<serde_json::Value>(&url).await {
            if v["project_type"] == "mod" {
                return v["id"].as_str().map(str::to_string);
            }
        }
    }
    None
}

/// Does what a Fix button says, for instance `id`.
pub async fn apply(id: &str, fix: &Fix) -> Result<()> {
    match fix {
        Fix::InstallMod { project_id, .. } => crate::content::sources::install(id, project_id, ContentKind::Mod, None).await,
        Fix::DisableMod { file } => {
            if file.contains(['/', '\\']) || !file.to_lowercase().ends_with(".jar") {
                bail!("Not a mod file: {file}");
            }
            crate::content::modrinth::toggle_content(id, ContentKind::Mod, file).await
        }
        Fix::JavaAuto => instances::update(id, json!({ "javaPath": null })).await.map(|_| ()),
        Fix::Memory { mb } => instances::update(id, json!({ "memoryMb": mb })).await.map(|_| ()),
        Fix::LowEnd => crate::core::automemory::apply_low_end(id).await,
        Fix::ReplaceMod { file, project_id, version_id, .. } => {
            if file.contains(['/', '\\']) || !file.to_lowercase().ends_with(".jar") {
                bail!("Not a mod file: {file}");
            }
            crate::content::sources::install(id, project_id, ContentKind::Mod, Some(version_id.clone())).await?;
            // A jar the launcher didn't install itself is still there: it's turned off, not left beside the new one.
            if paths::game_dir(id).join("mods").join(file).exists() {
                crate::content::modrinth::toggle_content(id, ContentKind::Mod, file).await?;
            }
            Ok(())
        }
        // The newest version of the instance's own loader, as Instance settings → Version does when none is picked.
        Fix::UpdateLoader { .. } => {
            let inst = instances::get(id).await?;
            if !matches!(inst.loader, crate::core::types::LoaderType::Fabric | crate::core::types::LoaderType::Quilt) {
                bail!("{} has no Fabric or Quilt Loader to update", inst.name);
            }
            instances::set_version(id, &inst.mc_version, inst.loader, None).await.map(|_| ())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_mod_that_needs_a_newer_loader() {
        let p = patterns();
        let fabric = "	 - Mod 'Controlify' (controlify) 3.0.1+lts+1.21.1-fabric requires version 0.18.0 or later of mod 'Fabric Loader' (fabricloader), but only the wrong version is present: 0.16.5!
	 - Mod 'YetAnotherConfigLib' (yet_another_config_lib_v3) 3.8.2+1.21.1-fabric requires version 0.17.0 or later of mod 'Fabric Loader' (fabricloader), but only the wrong version is present: 0.16.5!
	 - Mod 'Iris' (iris) 1.8.0 requires version 0.6.0 or later of mod 'Sodium' (sodium), but only the wrong version is present: 0.5.11!";
        let found: Vec<(String, String, String, String)> =
            p.fabric_wrong_version.captures_iter(fabric).map(|c| (c["who"].to_string(), c["id"].to_string(), c["want"].to_string(), c["have"].to_string())).collect();
        assert_eq!(
            found,
            [
                ("Controlify".into(), "fabricloader".into(), "0.18.0 or later".into(), "0.16.5".into()),
                ("YetAnotherConfigLib".into(), "fabricloader".into(), "0.17.0 or later".into(), "0.16.5".into()),
                ("Iris".into(), "sodium".into(), "0.6.0 or later".into(), "0.5.11".into()),
            ]
        );
        // Not mistaken for a missing mod.
        assert!(p.fabric_missing.captures(fabric).is_none());
        assert!(loader_gave_up("Incompatible mods found!"));
    }

    #[tokio::test]
    async fn a_newer_loader_is_offered_once_and_other_mods_get_a_hint() {
        let dir = std::env::temp_dir().join(format!("resin-crashfix-loader-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("mods")).unwrap();
        let inst: Instance = serde_json::from_value(json!({ "id": "x", "name": "X", "mcVersion": "1.21.1", "loader": "fabric", "loaderVersion": "0.16.5", "color": "#fff", "createdAt": 0 })).unwrap();
        let console: Vec<String> = [
            "Incompatible mods found!",
            "	 - Mod 'Controlify' (controlify) 3.0.1+lts+1.21.1-fabric requires version 0.18.0 or later of mod 'Fabric Loader' (fabricloader), but only the wrong version is present: 0.16.5!",
            "	 - Mod 'YetAnotherConfigLib' (yet_another_config_lib_v3) 3.8.2+1.21.1-fabric requires version 0.17.0 or later of mod 'Fabric Loader' (fabricloader), but only the wrong version is present: 0.16.5!",
        ]
        .map(String::from)
        .to_vec();
        let problems = diagnose_text(&inst, &dir, console.join("
")).await;
        let fixes: Vec<&Fix> = problems.iter().filter_map(|p| p.fix.as_ref()).collect();
        assert_eq!(fixes, [&Fix::UpdateLoader { loader: "Fabric Loader".into(), needs: "0.18.0 or later".into() }]);
        assert_eq!(serde_json::to_value(fixes[0]).unwrap()["kind"], "updateLoader");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn reads_low_end_crashes() {
        let p = patterns();
        // OutOfMemoryError in its usual forms.
        for t in ["java.lang.OutOfMemoryError: Java heap space", "Exception in thread \"Server thread\" java.lang.OutOfMemoryError: GC overhead limit exceeded"] {
            assert!(p.out_of_memory.is_match(t), "{t}");
        }
        // Java couldn't get the heap at all.
        for t in [
            "Error occurred during initialization of VM\nCould not reserve enough space for 4194304KB object heap",
            "Could not reserve enough space for object heap",
            "# There is insufficient memory for the Java Runtime Environment to continue.\n# Native memory allocation (mmap) failed to map 5767168000 bytes for committing reserved memory.",
            "# Native memory allocation (malloc) failed to allocate 32744 bytes for ChunkPool::allocate",
        ] {
            assert!(p.no_room.is_match(t), "{t}");
        }
        assert!(!p.no_room.is_match("java.lang.OutOfMemoryError: Java heap space"));
        // Intel's driver, in Java's crash file.
        let hs = "#  EXCEPTION_ACCESS_VIOLATION (0xc0000005) at pc=0x00007ffb1a2c3d4e, pid=4242, tid=9100\n#\n# Problematic frame:\n# C  [ig9icd64.dll+0x2c3d4e]";
        assert!(p.intel_driver.is_match(hs) && p.driver.is_match(hs));
        for dll in ["ig75icd64.dll", "ig7icd32.dll", "igxelpicd64.dll", "IG4ICD64.DLL"] {
            assert!(p.intel_driver.is_match(&format!("C  [{dll}+0x1]")), "{dll}");
        }
        assert!(!p.intel_driver.is_match("C  [nvoglv64.dll+0x1]"));
        assert!(!p.intel_driver.is_match("C  [atio6axx.dll+0x1]"));
    }

    #[tokio::test]
    async fn an_intel_driver_crash_offers_lighter_settings_and_reads_java_crash_files() {
        let dir = std::env::temp_dir().join(format!("resin-crashfix-intel-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("mods")).unwrap();
        let inst: Instance = serde_json::from_value(json!({ "id": "x", "name": "RLCraft", "mcVersion": "1.12.2", "loader": "forge", "color": "#fff", "createdAt": 0 })).unwrap();
        let since = SystemTime::now() - std::time::Duration::from_secs(5);
        std::fs::write(dir.join("hs_err_pid4242.log"), "#  EXCEPTION_ACCESS_VIOLATION (0xc0000005)\n# Problematic frame:\n# C  [ig9icd64.dll+0x2c3d4e]\n").unwrap();
        let text = java_error_file(&dir, since).unwrap();
        assert!(text.contains("ig9icd64.dll"));
        let problems = diagnose_text(&inst, &dir, text).await;
        assert_eq!(problems.len(), 1);
        assert_eq!(problems[0].title.key, "crash.intelDriver");
        assert_eq!(problems[0].fix, Some(Fix::LowEnd));
        assert_eq!(serde_json::to_value(Fix::LowEnd).unwrap(), json!({ "kind": "lowEnd" }));
        // An older crash file is someone else's.
        assert!(java_error_file(&dir, SystemTime::now() + std::time::Duration::from_secs(60)).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn reads_fabric_and_forge_messages() {
        let p = patterns();
        let fabric = "\t - Mod 'Sodium Extra' (sodium-extra) 0.5.1 requires any version of mod sodium, which is missing!\n\t - Mod 'Iris' (iris) 1.7.0 requires version 0.15.0 or later of 'Fabric API' (fabric-api), which is missing!";
        let found: Vec<(String, String)> = p
            .fabric_missing
            .captures_iter(fabric)
            .map(|c| (c["who"].to_string(), c.name("id1").or(c.name("id2")).unwrap().as_str().to_string()))
            .collect();
        assert_eq!(found, [("Sodium Extra".into(), "sodium".into()), ("Iris".into(), "fabric-api".into())]);

        let forge = "Missing or unsupported mandatory dependencies:\n\tMod ID: 'geckolib', Requested by: 'mowziesmobs', Expected range: '[4.4,)', Actual version: '[MISSING]'";
        let c = p.forge_missing.captures(forge).unwrap();
        assert_eq!((&c["id"], &c["by"]), ("geckolib", "mowziesmobs"));

        let java = "java.lang.UnsupportedClassVersionError: net/fabricmc/x has been compiled by a more recent version of the Java Runtime (class file version 65.0), this version of the Java Runtime only recognizes class file versions up to 61.0";
        assert_eq!(&p.class_version.captures(java).unwrap()["v"], "65");

        let mixin = "org.spongepowered.asm.mixin.transformer.throwables.MixinTransformerError: An unexpected critical error was encountered\nCaused by: org.spongepowered.asm.mixin.throwables.MixinApplyError: Mixin [sodium.mixins.json:core.MixinWindow] from mod sodium failed";
        let c = p.mixin_mod.captures(mixin).unwrap();
        assert_eq!(c.name("b").or(c.name("c")).unwrap().as_str(), "sodium");

        // Fabric's "A mod crashed on startup!" window.
        let entry = "java.lang.RuntimeException: Could not execute entrypoint stage 'preLaunch' due to errors, provided by 'sodium' at 'net.caffeinemc.mods.sodium.fabric.SodiumPreLaunch'!";
        assert_eq!(&p.entrypoint.captures(entry).unwrap()["id"], "sodium");
        let entry2 = "Caused by: net.fabricmc.loader.api.EntrypointException: Exception while loading entries for entrypoint 'preLaunch' provided by 'sodium'";
        assert_eq!(&p.entrypoint.captures(entry2).unwrap()["id"], "sodium");

        let inc = "\t - Mod 'Iris' (iris) 1.7.0 is incompatible with any version of mod 'OptiFabric' (optifabric), but a matching version is present: 1.14.3!";
        let c = p.fabric_incompatible.captures(inc).unwrap();
        assert_eq!((&c["whoid"], c["other"].trim(), &c["otherid"]), ("iris", "OptiFabric", "optifabric"));
        assert!(c.name("range").is_none());

        // Only some versions clash: a new Sodium refusing an older Iris.
        let ranged = "\t - Mod 'Sodium' (sodium) 0.9.4-beta.2+mc26.3 is incompatible with version 1.12.0 or earlier of mod 'Iris' (iris), yet a conflicting version is present: 1.11.7+mc26.3!";
        let c = p.fabric_incompatible.captures(ranged).unwrap();
        assert_eq!((&c["whoid"], &c["whover"], &c["range"], c["other"].trim()), ("sodium", "0.9.4-beta.2+mc26.3", "1.12.0 or earlier", "Iris"));
    }

    #[test]
    fn versions_are_shown_plain() {
        assert_eq!(plain_version("mc26.3-0.9.3-fabric"), "0.9.3");
        assert_eq!(plain_version("0.9.4-beta.2+mc26.3"), "0.9.4-beta.2");
        assert_eq!(plain_version("mc26.3-0.9.4-beta.2-fabric"), "0.9.4-beta.2");
        assert_eq!(plain_version("1.11.7-mc26.3"), "1.11.7");
        assert_eq!(plain_version("3.0.10"), "3.0.10");
        // Nothing left to show: as it was.
        assert_eq!(plain_version("fabric"), "fabric");
    }

    #[test]
    fn the_version_before_is_picked() {
        let v = |n: &str, kind: &str| crate::core::types::ProjectVersion {
            id: n.into(),
            name: n.into(),
            version_number: n.into(),
            game_versions: vec![],
            loaders: vec![],
            kind: kind.into(),
            published: String::new(),
            downloads: 0,
        };
        // Sodium for 26.3 on Modrinth, newest first.
        let list = [
            v("mc26.3-0.9.4-beta.2-fabric", "beta"),
            v("mc26.3-0.9.4-beta.1-fabric", "beta"),
            v("mc26.3-0.9.3-fabric", "release"),
            v("mc26.3-0.9.3-beta.5-fabric", "beta"),
        ];
        assert_eq!(before(&list, "0.9.4-beta.2+mc26.3").unwrap().version_number, "mc26.3-0.9.3-fabric");
        // No release older: the one just before.
        assert_eq!(before(&list[..2], "0.9.4-beta.2+mc26.3").unwrap().version_number, "mc26.3-0.9.4-beta.1-fabric");
        // Plain numbers, and "0.9.3" isn't taken for "0.9.3-beta.5".
        let plain = [v("1.2.0", "release"), v("1.1.9", "release")];
        assert_eq!(before(&plain, "1.2.0").unwrap().version_number, "1.1.9");
        assert_eq!(before(&list, "0.9.3+mc26.3").unwrap().version_number, "mc26.3-0.9.3-beta.5-fabric");
        // Not on the list, or the oldest: nothing.
        assert!(before(&list, "0.8.0").is_none());
        assert!(before(&plain, "1.1.9").is_none());
    }
}
