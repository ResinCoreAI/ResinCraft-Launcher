//! VR play (`vr:*`): which VR runtimes this PC has, for Instance → Settings → "Play in VR".
//!
//! VR itself comes from Vivecraft (LGPL-3.0, github.com/Vivecraft/VivecraftMod), which the renderer installs per
//! instance from its official Modrinth releases like any other mod. The game reaches the headset through SteamVR
//! (OpenVR) or the active OpenXR runtime, so all the launcher has to tell the player is whether one is there:
//! SteamVR covers HTC Vive, Valve Index, Windows Mixed Reality and Meta Quest over Steam Link; the Meta Quest Link
//! app (Oculus runtime) covers Rift and Quest over Link / Air Link; Virtual Desktop, WMR, VIVE, Varjo and Pimax set
//! themselves as the OpenXR runtime.

use std::path::{Path, PathBuf};

use anyhow::{bail, Result};
use serde::Serialize;
use serde_json::Value;

use crate::core::router::json;
use crate::core::types::{ContentKind, Instance, LoaderType};
use crate::core::Args;

/// Resin VR, ResinCraft's own VR mod (2.0 and later: written from scratch, AGPL-3.0-only, mod id `resinvr`; Fabric,
/// Quilt and NeoForge, Minecraft 1.21.1 and newer): its GitHub releases name every version and loader
/// (`ResinVR-2.0.0-fabric-1.21.1.jar`). It opens the game straight in VR when given `-Dresinvr.start=true`.
pub const RESIN_VR_GITHUB: &str = "gh:ResinCoreAI/ResinVR";
/// Resin VR 1.x, the earlier Vivecraft fork (LGPL-3.0, mod id `vivecraft`), now in its own repository: builds for
/// Forge and Minecraft 1.18.2 - 1.20.x, where Resin VR has none yet, and VR players' server side (Vivecraft's), which
/// Resin VR 2 doesn't have yet. Same file names, same `-Dresinvr.start`.
pub const RESIN_VR_FORK_GITHUB: &str = "gh:ResinCoreAI/ResinVR-Vivecraft";
/// Vivecraft on Modrinth (LGPL-3.0): builds for Fabric/Quilt, Forge and NeoForge, Minecraft 1.18.2 and newer. Used
/// where Resin VR has no build.
pub const VIVECRAFT_MODRINTH: &str = "wGoQDPN5";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VrRuntimes {
    /// SteamVR is installed (OpenVR's runtime folder exists).
    pub steamvr: bool,
    /// The active OpenXR runtime's name ("SteamVR", "Oculus", "Windows Mixed Reality", …), if one is set.
    pub openxr: Option<String>,
    /// The Meta Quest Link / Oculus PC app is installed.
    pub oculus: bool,
}

impl VrRuntimes {
    pub fn any(&self) -> bool {
        self.steamvr || self.openxr.is_some() || self.oculus
    }
}

pub async fn handle(channel: &str, _args: Args) -> Result<Value> {
    match channel {
        "vr:runtimes" => json(tokio::task::spawn_blocking(detect).await?),
        "vr:install" => {
            let id: String = _args.get(0)?;
            json(install_vanilla(&id).await?)
        }
        "vr:needsVivecraft" => {
            let id: String = _args.get(0)?;
            json(vivecraft_needed_by(&crate::core::instances::get(&id).await?).await)
        }
        _ => bail!("Unknown request: {channel}"),
    }
}

/// Looks for SteamVR, the active OpenXR runtime and the Oculus runtime on this PC.
pub fn detect() -> VrRuntimes {
    let steamvr = openvr_paths_file()
        .and_then(|f| std::fs::read_to_string(f).ok())
        .is_some_and(|text| steamvr_installed(&text, |p| p.is_dir()));
    let openxr = openxr_manifest().and_then(|path| {
        let text = std::fs::read_to_string(&path).ok();
        // A manifest the registry names but that is gone (runtime uninstalled) is no runtime.
        text.as_ref()?;
        Some(openxr_runtime_name(&path.to_string_lossy(), text.as_deref()))
    });
    VrRuntimes { steamvr, openxr, oculus: oculus_installed() }
}

/// OpenVR's `openvrpaths.vrpath` lists SteamVR's folder under `runtime`; SteamVR is there when one of them exists.
pub fn steamvr_installed(vrpath: &str, exists: impl Fn(&Path) -> bool) -> bool {
    let Ok(v) = serde_json::from_str::<Value>(vrpath) else { return false };
    v.get("runtime")
        .and_then(Value::as_array)
        .is_some_and(|dirs| dirs.iter().filter_map(Value::as_str).any(|d| exists(Path::new(d))))
}

/// The OpenXR runtime's name: its manifest's `runtime.name` when it has one, else what its path says it is.
pub fn openxr_runtime_name(manifest_path: &str, manifest: Option<&str>) -> String {
    let named = manifest
        .and_then(|t| serde_json::from_str::<Value>(t).ok())
        .and_then(|v| v.pointer("/runtime/name").and_then(Value::as_str).map(str::trim).map(str::to_owned))
        .filter(|n| !n.is_empty());
    if let Some(n) = named {
        return n;
    }
    let lower = manifest_path.to_lowercase();
    const KNOWN: &[(&str, &str)] = &[
        ("steamvr", "SteamVR"),
        ("oculus", "Oculus"),
        ("mixedreality", "Windows Mixed Reality"),
        ("virtualdesktop", "Virtual Desktop"),
        ("vive", "VIVE"),
        ("varjo", "Varjo"),
        ("pimax", "Pimax"),
        ("wivrn", "WiVRn"),
        ("monado", "Monado"),
        ("alvr", "ALVR"),
    ];
    if let Some((_, name)) = KNOWN.iter().find(|(k, _)| lower.contains(k)) {
        return (*name).to_owned();
    }
    Path::new(manifest_path)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "OpenXR".to_owned())
}

/// `XR_RUNTIME_JSON` overrides the active runtime for every OpenXR app.
fn openxr_override() -> Option<PathBuf> {
    std::env::var_os("XR_RUNTIME_JSON").filter(|v| !v.is_empty()).map(PathBuf::from)
}

#[cfg(windows)]
fn openvr_paths_file() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("openvr").join("openvrpaths.vrpath"))
}

#[cfg(not(windows))]
fn config_home() -> Option<PathBuf> {
    std::env::var_os("XDG_CONFIG_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
}

#[cfg(not(windows))]
fn openvr_paths_file() -> Option<PathBuf> {
    config_home().map(|c| c.join("openvr").join("openvrpaths.vrpath"))
}

#[cfg(windows)]
fn openxr_manifest() -> Option<PathBuf> {
    openxr_override().or_else(|| {
        registry::string(registry::Hive::LocalMachine, r"SOFTWARE\Khronos\OpenXR\1", "ActiveRuntime").map(PathBuf::from)
    })
}

#[cfg(not(windows))]
fn openxr_manifest() -> Option<PathBuf> {
    openxr_override().or_else(|| {
        let user = config_home().map(|c| c.join("openxr/1/active_runtime.json"));
        let system = Some(PathBuf::from("/etc/xdg/openxr/1/active_runtime.json"));
        [user, system].into_iter().flatten().find(|p| p.exists())
    })
}

#[cfg(windows)]
fn oculus_installed() -> bool {
    let base = std::env::var_os("OculusBase")
        .map(PathBuf::from)
        .or_else(|| registry::string(registry::Hive::LocalMachine, r"SOFTWARE\Oculus VR, LLC\Oculus", "Base").map(PathBuf::from));
    base.is_some_and(|b| b.is_dir())
}

#[cfg(not(windows))]
fn oculus_installed() -> bool {
    false
}

// ---------- VR mode (Settings → Game) ----------

/// The processes of a running VR runtime, by name without `.exe`, with what to call it.
const RUNTIME_PROCESSES: &[(&str, &str)] = &[
    ("vrserver", "SteamVR"),
    ("ovrserver_x64", "Meta Quest Link"),
    ("mixedrealityportal", "Windows Mixed Reality"),
    ("monado-service", "Monado"),
    ("wivrn-server", "WiVRn"),
];

/// Which VR runtime is running, if any, among these process names.
pub fn running_runtime<'a>(process_names: impl IntoIterator<Item = &'a str>) -> Option<&'static str> {
    let names: Vec<String> = process_names
        .into_iter()
        .map(|n| {
            let n = n.to_lowercase();
            n.strip_suffix(".exe").map(str::to_owned).unwrap_or(n)
        })
        .collect();
    RUNTIME_PROCESSES.iter().find(|(p, _)| names.iter().any(|n| n == p)).map(|(_, name)| *name)
}

/// Which VR runtime is running on this PC now (SteamVR, Meta Quest Link, …): the headset counts as connected then.
pub fn runtime_running() -> Option<&'static str> {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
    let mut sys = System::new();
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    let names: Vec<String> = sys.processes().values().map(|p| p.name().to_string_lossy().into_owned()).collect();
    running_runtime(names.iter().map(String::as_str))
}

/// The two VR mods an instance can play with. Only one may be on: both hook the same rendering, and Resin VR 1 even
/// shares Vivecraft's mod id, so the game won't start with both.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VrMod {
    /// Resin VR 2 and Resin VR 1 (the Vivecraft fork): files named `ResinVR-…`.
    Resin,
    /// Vivecraft itself (Modrinth, CurseForge): files named `vivecraft-…`.
    Vivecraft,
}

impl VrMod {
    pub fn of_file(file: &str) -> Option<VrMod> {
        let f = file.to_lowercase();
        if !(f.ends_with(".jar") || f.ends_with(".jar.disabled")) {
            return None;
        }
        // Resin VR first: a Resin VR 1 file may say "vivecraft" too.
        if f.contains("resinvr") || f.contains("resin-vr") || f.contains("resin_vr") {
            Some(VrMod::Resin)
        } else if f.contains("vivecraft") {
            Some(VrMod::Vivecraft)
        } else {
            None
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            VrMod::Resin => "Resin VR",
            VrMod::Vivecraft => "Vivecraft",
        }
    }
}

/// The instance's own choice (Instance → Settings → VR mod), None when it's automatic.
pub fn chosen(inst: &Instance) -> Option<VrMod> {
    match inst.vr_mod.as_deref() {
        Some("resinvr") => Some(VrMod::Resin),
        Some("vivecraft") => Some(VrMod::Vivecraft),
        _ => None,
    }
}

/// The VR mod this instance plays with: the player's choice; automatic, Vivecraft when a mod that's on needs it
/// (`needs_vivecraft`: Resin VR 2's mod id is `resinvr`, so a Vivecraft add-on won't load with it) or a Vivecraft is in
/// the mods folder (the player added it, on or off: the launcher only adds Vivecraft where Resin VR has no build, and
/// then there's no Resin VR to keep); else Resin VR.
pub fn wanted(mod_files: &[String], choice: Option<VrMod>, needs_vivecraft: bool) -> VrMod {
    choice.unwrap_or_else(|| {
        if needs_vivecraft || mod_files.iter().any(|f| VrMod::of_file(f) == Some(VrMod::Vivecraft)) {
            VrMod::Vivecraft
        } else {
            VrMod::Resin
        }
    })
}

/// What VR mode does to an instance's mods before it starts.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct VrStep {
    /// Turn these VR mod files on (`*.jar.disabled`).
    pub enable: Vec<String>,
    /// Turn these VR mod files off (`*.jar`): no VR runtime is running, or they're the VR mod not played with.
    pub disable: Vec<String>,
    /// A VR runtime is running and the instance doesn't have this VR mod: add it.
    pub install: Option<VrMod>,
}

/// The step for these files in the mods folder, with or without a running VR runtime, for the VR mod `want`.
pub fn plan(mod_files: &[String], vr_running: bool, want: VrMod) -> VrStep {
    let on = |f: &&String| !f.to_lowercase().ends_with(".disabled");
    let mut step = VrStep::default();
    if !vr_running {
        step.disable = mod_files.iter().filter(|f| VrMod::of_file(f).is_some()).filter(on).cloned().collect();
        return step;
    }
    step.disable = mod_files.iter().filter(|f| VrMod::of_file(f).is_some_and(|m| m != want)).filter(on).cloned().collect();
    let mine: Vec<&String> = mod_files.iter().filter(|f| VrMod::of_file(f) == Some(want)).collect();
    if !mine.iter().any(on) {
        match mine.iter().max() {
            // Several turned-off copies (older updates): only one goes on.
            Some(newest) => step.enable.push((*newest).clone()),
            None => step.install = Some(want),
        }
    }
    step
}

/// With VR mode off or on: when both VR mods are on, the one the instance doesn't play with is turned off, so a
/// Vivecraft the player added doesn't crash against Resin VR (or the other way round with Resin VR chosen).
pub fn clash(mod_files: &[String], want: VrMod) -> Vec<String> {
    let on: Vec<&String> = mod_files.iter().filter(|f| VrMod::of_file(f).is_some() && !f.to_lowercase().ends_with(".disabled")).collect();
    if on.iter().any(|f| VrMod::of_file(f) == Some(want)) {
        on.into_iter().filter(|f| VrMod::of_file(f) != Some(want)).cloned().collect()
    } else {
        Vec::new()
    }
}

/// Vivecraft's mod id, which add-ons for it list as a required dependency.
const VIVECRAFT_ID: &str = "vivecraft";

/// Of the mod files that are on, with their metadata, the add-ons that need Vivecraft. Read from the metadata, not the
/// file name: an add-on may be named `vivecraft-…` too, and Resin VR 1 (a Vivecraft fork) is Vivecraft itself.
pub fn needing_vivecraft(mods: &[(String, crate::content::moddeps::Links)]) -> Vec<String> {
    mods.iter()
        .filter(|(f, l)| {
            f.to_lowercase().ends_with(".jar") && l.needs.contains(VIVECRAFT_ID) && !l.ids.contains(VIVECRAFT_ID) && !l.ids.contains("resinvr")
        })
        .map(|(f, _)| f.clone())
        .collect()
}

/// The instance's mods (files that are on) that need Vivecraft, read from their own metadata.
pub async fn vivecraft_needed_by(inst: &Instance) -> Vec<String> {
    if matches!(inst.loader, LoaderType::Horizon | LoaderType::Vanilla) {
        return Vec::new();
    }
    let folder = crate::content::index::folder_of(inst, ContentKind::Mod);
    let files: Vec<String> = mod_files(inst).await.into_iter().filter(|f| f.to_lowercase().ends_with(".jar")).collect();
    tokio::task::spawn_blocking(move || {
        let read: Vec<(String, crate::content::moddeps::Links)> =
            files.into_iter().map(|f| (f.clone(), crate::content::moddeps::own_links_of(&folder.join(&f)))).collect();
        needing_vivecraft(&read)
    })
    .await
    .unwrap_or_default()
}

/// The VR mod this instance plays with, the mods that need Vivecraft, and the mods folder without those add-ons (one
/// named `vivecraft-…` isn't a copy of Vivecraft: it must neither be turned off as one nor stand in for it).
async fn decide(inst: &Instance, files: Vec<String>) -> (VrMod, Vec<String>, Vec<String>) {
    let needing = vivecraft_needed_by(inst).await;
    let files: Vec<String> = files.into_iter().filter(|f| !needing.contains(f)).collect();
    (wanted(&files, chosen(inst), !needing.is_empty()), needing, files)
}

/// A game log line about mods that need Vivecraft: why Vivecraft is used, or that they won't load with Resin VR.
fn needing_line(needing: &[String], want: VrMod) -> Option<(String, bool)> {
    if needing.is_empty() {
        return None;
    }
    let names = needing.join(", ");
    Some(match want {
        VrMod::Vivecraft => (format!("VR: {names} needs Vivecraft, so this instance plays with Vivecraft"), false),
        VrMod::Resin => (format!("VR: {names} needs Vivecraft, but this instance plays with Resin VR (Instance → Settings → VR mod); it may not load"), true),
    })
}

async fn mod_files(inst: &Instance) -> Vec<String> {
    let folder = crate::content::index::folder_of(inst, ContentKind::Mod);
    let mut files = Vec::new();
    if let Ok(mut dir) = tokio::fs::read_dir(&folder).await {
        while let Ok(Some(e)) = dir.next_entry().await {
            files.push(e.file_name().to_string_lossy().into_owned());
        }
    }
    files
}

/// Turns off the VR mod this instance doesn't play with, when both are on (see [`clash`]). Lines for the game log.
pub async fn one_vr_mod(inst: &Instance) -> Vec<(String, bool)> {
    if inst.loader == LoaderType::Horizon || inst.loader.legacy_fabric() {
        return Vec::new();
    }
    let files = mod_files(inst).await;
    // Only when both VR mods are on is there anything to do (and a reason to read the mods' metadata).
    let on = |m: VrMod| files.iter().any(|f| VrMod::of_file(f) == Some(m) && !f.to_lowercase().ends_with(".disabled"));
    if !(on(VrMod::Resin) && on(VrMod::Vivecraft)) {
        return Vec::new();
    }
    let (want, needing, files) = decide(inst, files).await;
    let mut lines: Vec<(String, bool)> = needing_line(&needing, want).into_iter().collect();
    for n in clash(&files, want) {
        match crate::content::modrinth::toggle_content(&inst.id, ContentKind::Mod, &n).await {
            Ok(()) => lines.push((format!("VR: this instance plays with {}, so {n} is turned off (only one VR mod can be on)", want.name()), false)),
            Err(e) => lines.push((format!("VR: {n} couldn't be turned off ({e}); the game may not start with two VR mods"), true)),
        }
    }
    lines
}

/// VR mode, before a modded instance starts: with a VR runtime running, the instance gets its VR mod (added, or turned
/// back on) and the other one is turned off; without one, VR mods are turned off so the game starts on the monitor.
/// Returns lines for the game log, (text, is a warning).
pub async fn before_launch(inst: &Instance) -> Vec<(String, bool)> {
    // No VR mod is made for Legacy Fabric or Ornithe (old versions).
    if inst.loader == LoaderType::Horizon || inst.loader.legacy_fabric() || (inst.loader == LoaderType::Vanilla && !vanilla_vr_possible(inst)) {
        return Vec::new();
    }
    let running = tokio::task::spawn_blocking(runtime_running).await.ok().flatten();
    let files = mod_files(inst).await;
    let (want, needing, files) = decide(inst, files).await;
    let step = plan(&files, running.is_some(), want);
    let mut lines: Vec<(String, bool)> = if running.is_some() { needing_line(&needing, want).into_iter().collect() } else { Vec::new() };
    for n in step.disable {
        let why = if running.is_some() {
            format!("this instance plays with {}", want.name())
        } else {
            "no VR runtime is running (SteamVR, Meta Quest Link…)".to_string()
        };
        match crate::content::modrinth::toggle_content(&inst.id, ContentKind::Mod, &n).await {
            Ok(()) if running.is_some() => lines.push((format!("VR mode: {why}, so {n} is turned off"), false)),
            Ok(()) => lines.push((format!("VR mode: {why}, so {n} is turned off and the game starts on the monitor"), false)),
            Err(e) => lines.push((format!("VR mode: {n} couldn't be turned off ({e})"), true)),
        }
    }
    for n in step.enable {
        match crate::content::modrinth::toggle_content(&inst.id, ContentKind::Mod, &n).await {
            Ok(()) => lines.push((format!("VR mode: {} is running, so {n} is turned on", running.unwrap_or("VR")), false)),
            Err(e) => lines.push((format!("VR mode: {n} couldn't be turned on ({e})"), true)),
        }
    }
    if let Some(m) = step.install {
        let runtime = running.unwrap_or("VR");
        let added = if inst.loader == LoaderType::Vanilla {
            install_vanilla(&inst.id).await
        } else {
            install_modded(&inst.id, m).await
        };
        match added {
            Ok(name) => lines.push((format!("VR mode: {runtime} is running, so {name} is added to this instance"), false)),
            Err(e) => lines.push((format!("VR mode: no VR mod could be added for this version, so the game starts without VR ({e})"), true)),
        }
    }
    lines
}

/// Adds the VR mod to a modded instance. Resin VR: Resin VR 2, else Resin VR 1 (the Vivecraft fork), else Vivecraft
/// where neither has a build for this version and loader. Vivecraft: from Modrinth.
async fn install_modded(id: &str, m: VrMod) -> Result<&'static str> {
    if m == VrMod::Resin
        && (crate::content::github::install(id, RESIN_VR_GITHUB, ContentKind::Mod, None).await.is_ok()
            || crate::content::github::install(id, RESIN_VR_FORK_GITHUB, ContentKind::Mod, None).await.is_ok())
    {
        return Ok("Resin VR");
    }
    crate::content::modrinth::install(id, VIVECRAFT_MODRINTH, ContentKind::Mod, None).await.map(|()| "Vivecraft")
}

// ---------- VR on vanilla instances ----------

/// Whether a vanilla instance can play in VR: its game then starts with the Fabric loader and the VR mod alone, while the
/// instance itself stays vanilla. Not with OptiFine on vanilla, which starts through launchwrapper.
pub fn vanilla_vr_possible(inst: &Instance) -> bool {
    inst.loader == LoaderType::Vanilla && inst.optifine.is_none()
}

/// Whether the instance's mods folder has a VR mod turned on.
pub fn has_vr_on(inst: &Instance) -> bool {
    std::fs::read_dir(crate::content::index::folder_of(inst, ContentKind::Mod))
        .into_iter()
        .flatten()
        .flatten()
        .any(|e| vr_mod_on(&e.file_name().to_string_lossy()))
}

fn vr_mod_on(file: &str) -> bool {
    VrMod::of_file(file).is_some() && !file.to_lowercase().ends_with(".disabled")
}

/// The vanilla instance as its VR game starts: Fabric's newest stable loader for its version, and no live mods (they'd
/// add Fabric API and an agent to a game that should only get VR).
pub async fn with_fabric(inst: &Instance) -> Result<Instance> {
    let mut game = inst.clone();
    game.loader_version = Some(crate::game::loaders::latest_loader(LoaderType::Fabric, &inst.mc_version).await?);
    game.loader = LoaderType::Fabric;
    game.live_mods = Some(false);
    game.live_mixins = Some(false);
    Ok(game)
}

/// Adds the VR mod's Fabric build to a vanilla instance: Resin VR, else Resin VR 1 (the Vivecraft fork), else
/// Vivecraft; Vivecraft straight away when the instance plays with it. Returns which one was added.
pub async fn install_vanilla(id: &str) -> Result<&'static str> {
    let inst = crate::core::instances::get(id).await?;
    if !vanilla_vr_possible(&inst) {
        bail!("VR on {} needs a vanilla or modded instance without OptiFine", inst.name);
    }
    let mut fabric = inst.clone();
    fabric.loader = LoaderType::Fabric;
    crate::core::events::Task::run(crate::tr!("vr.installing", "Adding the VR mod made for this version…"), Some(inst.id.clone()), move |task| async move {
        use crate::content::index::{load_index, save_index};
        let mut idx = load_index(&fabric.id).await;
        let mut resin = Err(anyhow::anyhow!("Vivecraft chosen"));
        if chosen(&fabric) != Some(VrMod::Vivecraft) {
            resin = crate::content::github::install_into(&fabric, &task, &mut idx, RESIN_VR_GITHUB, ContentKind::Mod, None).await;
            if resin.is_err() {
                resin = crate::content::github::install_into(&fabric, &task, &mut idx, RESIN_VR_FORK_GITHUB, ContentKind::Mod, None).await;
            }
        }
        let name = match resin {
            Ok(()) => "Resin VR",
            Err(_) => {
                let mut guard = crate::content::dupes::Guard::open(&fabric, ContentKind::Mod, &idx).await;
                let res = crate::content::modrinth::install_into(&fabric, &task, &mut idx, &mut guard, VIVECRAFT_MODRINTH, ContentKind::Mod, None, &mut crate::content::fit::Fit::off()).await;
                guard.save().await;
                res?;
                "Vivecraft"
            }
        };
        save_index(&fabric.id, &idx).await?;
        Ok(name)
    })
    .await
}

/// `-Dresinvr.start=true|false` for Resin VR, with VR mode on: the game opens in the headset when a VR runtime is
/// running, on the monitor when none is. Vivecraft ignores it.
pub fn start_argument(inst: &Instance, vr_mode: bool) -> Option<String> {
    if !vr_mode || matches!(inst.loader, LoaderType::Vanilla | LoaderType::Horizon) {
        return None;
    }
    Some(start_flag(runtime_running().is_some()))
}

fn start_flag(running: bool) -> String {
    format!("-Dresinvr.start={running}")
}

#[cfg(windows)]
mod registry {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{RegGetValueW, HKEY, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};

    pub enum Hive {
        LocalMachine,
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// A REG_SZ value, or None when the key or value isn't there.
    pub fn string(hive: Hive, key: &str, value: &str) -> Option<String> {
        let hkey: HKEY = match hive {
            Hive::LocalMachine => HKEY_LOCAL_MACHINE,
        };
        let (key, value) = (wide(key), wide(value));
        let mut size = 0u32;
        // SAFETY: both names are NUL-terminated UTF-16; the first call only asks for the size.
        let first = unsafe { RegGetValueW(hkey, PCWSTR(key.as_ptr()), PCWSTR(value.as_ptr()), RRF_RT_REG_SZ, None, None, Some(&mut size)) };
        if first != ERROR_SUCCESS || size < 2 {
            return None;
        }
        let mut buf = vec![0u16; (size as usize).div_ceil(2)];
        // SAFETY: `buf` holds `size` bytes, which the call is told about.
        let second = unsafe {
            RegGetValueW(hkey, PCWSTR(key.as_ptr()), PCWSTR(value.as_ptr()), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr().cast()), Some(&mut size))
        };
        if second != ERROR_SUCCESS {
            return None;
        }
        let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        Some(String::from_utf16_lossy(&buf[..end])).filter(|s| !s.is_empty())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steamvr_is_found_through_openvr_paths() {
        let vrpath = r#"{"config":["C:\\Program Files (x86)\\Steam\\config"],"runtime":["C:\\Gone","C:\\Program Files (x86)\\Steam\\steamapps\\common\\SteamVR"],"version":1}"#;
        // Compared as text: the paths are Windows paths, which other systems read as one file name.
        assert!(steamvr_installed(vrpath, |p| p.to_string_lossy().ends_with("SteamVR")));
        assert!(!steamvr_installed(vrpath, |_| false));
        assert!(!steamvr_installed(r#"{"runtime":[]}"#, |_| true));
        assert!(!steamvr_installed("not json", |_| true));
    }

    #[test]
    fn openxr_runtime_names() {
        assert_eq!(openxr_runtime_name(r"C:\x\steamxr_win64.json", Some(r#"{"runtime":{"name":"SteamVR","library_path":"a.dll"}}"#)), "SteamVR");
        // No name in the manifest: the path tells.
        let oculus = r"C:\Program Files\Oculus\Support\oculus-runtime\oculus_openxr_64.json";
        assert_eq!(openxr_runtime_name(oculus, Some(r#"{"runtime":{"library_path":"a.dll"}}"#)), "Oculus");
        assert_eq!(openxr_runtime_name(r"C:\Windows\system32\MixedRealityRuntime.json", None), "Windows Mixed Reality");
        assert_eq!(openxr_runtime_name(r"C:\Program Files\VirtualDesktop\OpenXR\virtualdesktop-openxr.json", Some("")), "Virtual Desktop");
        assert_eq!(openxr_runtime_name("/usr/share/openxr/1/openxr_monado.json", None), "Monado");
        assert_eq!(openxr_runtime_name("/opt/something/custom_runtime.json", Some(r#"{"runtime":{"name":"  "}}"#)), "custom_runtime");
    }

    /// What this PC has: `cargo test --lib game::vr -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn this_pc() {
        println!("{:?}", detect());
    }

    #[cfg(windows)]
    #[test]
    fn registry_strings() {
        let product = registry::string(registry::Hive::LocalMachine, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion", "ProductName");
        assert!(product.is_some_and(|p| p.starts_with("Windows")));
        assert_eq!(registry::string(registry::Hive::LocalMachine, r"SOFTWARE\ResinCraft\NoSuchKey", "x"), None);
    }

    #[test]
    fn running_runtimes_by_process() {
        assert_eq!(running_runtime(["explorer.exe", "vrserver.exe"]), Some("SteamVR"));
        assert_eq!(running_runtime(["OVRServer_x64.exe"]), Some("Meta Quest Link"));
        assert_eq!(running_runtime(["monado-service"]), Some("Monado"));
        assert_eq!(running_runtime(["vrmonitor.exe", "java.exe"]), None);
        assert_eq!(running_runtime(Vec::<&str>::new()), None);
    }

    #[test]
    fn vr_mode_plans() {
        let files = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let r = VrMod::Resin;
        let step = |enable: &[&str], disable: &[&str], install: Option<VrMod>| VrStep { enable: files(enable), disable: files(disable), install };
        // Headset on: added when missing, turned on when off, left alone when on.
        assert_eq!(plan(&files(&["sodium.jar"]), true, r), step(&[], &[], Some(r)));
        assert_eq!(plan(&files(&["ResinVR-2.0.0-fabric-1.21.1.jar.disabled"]), true, r), step(&["ResinVR-2.0.0-fabric-1.21.1.jar.disabled"], &[], None));
        assert_eq!(
            plan(&files(&["ResinVR-2.0.0-fabric-1.21.1.jar.disabled", "ResinVR-2.0.1-fabric-1.21.1.jar.disabled"]), true, r),
            step(&["ResinVR-2.0.1-fabric-1.21.1.jar.disabled"], &[], None)
        );
        assert_eq!(plan(&files(&["ResinVR-2.0.0-fabric-1.21.1.jar"]), true, r), VrStep::default());
        // Headset off: every VR mod turned off, nothing to add.
        assert_eq!(plan(&files(&["Vivecraft-1.21.1.jar", "ResinVR-2.0.0.jar", "sodium.jar"]), false, r), step(&[], &["Vivecraft-1.21.1.jar", "ResinVR-2.0.0.jar"], None));
        assert_eq!(plan(&files(&["vivecraft.jar.disabled"]), false, r), VrStep::default());
        assert_eq!(plan(&files(&["sodium.jar"]), false, r), VrStep::default());
        assert_eq!(start_flag(true), "-Dresinvr.start=true");
        assert!(vr_mod_on("ResinVR-1.0.0-fabric-1.21-1.21.1.jar") && !vr_mod_on("vivecraft-1.21.1.jar.disabled") && !vr_mod_on("sodium.jar"));
        // Not mods: a config file named after it.
        assert_eq!(plan(&files(&["vivecraft-config.properties"]), true, r), step(&[], &[], Some(r)));
    }

    #[test]
    fn mods_that_need_vivecraft() {
        use crate::content::moddeps::Links;
        let set = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<std::collections::BTreeSet<_>>();
        let jar = |f: &str, ids: &[&str], needs: &[&str]| (f.to_string(), Links { ids: set(ids), needs: set(needs), ..Default::default() });
        let mods = vec![
            // Named like Vivecraft, but an add-on: its metadata needs it.
            jar("vivecraft-addon-1.0.jar", &["vrextras"], &["vivecraft", "fabric-api"]),
            jar("cool-vr-hands.jar", &["vrhands"], &["vivecraft"]),
            jar("off-addon.jar.disabled", &["off"], &["vivecraft"]),
            jar("sodium.jar", &["sodium"], &["fabric-api"]),
            // Vivecraft itself, and Resin VR 1 (a Vivecraft fork, mod id vivecraft).
            jar("vivecraft-1.21.1-1.3.15-fabric.jar", &["vivecraft"], &[]),
            jar("ResinVR-1.0.0-forge-1.20.1.jar", &["vivecraft"], &[]),
        ];
        assert_eq!(needing_vivecraft(&mods), vec!["vivecraft-addon-1.0.jar".to_string(), "cool-vr-hands.jar".to_string()]);
        assert_eq!(needing_line(&[], VrMod::Resin), None);
        assert!(needing_line(&["a.jar".into()], VrMod::Resin).is_some_and(|(_, warn)| warn));
        assert!(needing_line(&["a.jar".into()], VrMod::Vivecraft).is_some_and(|(_, warn)| !warn));
    }

    #[test]
    fn the_player_picks_the_vr_mod() {
        let files = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let (r, v) = (VrMod::Resin, VrMod::Vivecraft);
        assert_eq!(VrMod::of_file("ResinVR-1.0.0-forge-1.20.1.jar"), Some(r));
        assert_eq!(VrMod::of_file("vivecraft-1.21.1-1.3.15-fabric.jar.disabled"), Some(v));
        assert_eq!(VrMod::of_file("vivecraft-config.properties"), None);
        // Automatic: a Vivecraft the player added wins, on or off; else Resin VR.
        let both = files(&["ResinVR-2.0.0-fabric-1.21.1.jar", "vivecraft-1.21.1-1.3.15-fabric.jar"]);
        assert_eq!(wanted(&both, None, false), v);
        assert_eq!(wanted(&files(&["vivecraft-1.21.1.jar.disabled", "ResinVR-2.0.0.jar"]), None, false), v);
        assert_eq!(wanted(&files(&["ResinVR-2.0.0.jar"]), None, false), r);
        assert_eq!(wanted(&files(&["sodium.jar"]), None, false), r);
        // A mod that needs Vivecraft: automatic plays with Vivecraft even with only Resin VR there.
        assert_eq!(wanted(&files(&["ResinVR-2.0.0.jar"]), None, true), v);
        // The player's choice wins over what's there.
        assert_eq!(wanted(&both, Some(r), false), r);
        assert_eq!(wanted(&files(&["ResinVR-2.0.0.jar"]), Some(r), true), r);
        // Both on: the other one is turned off, with VR mode or without.
        assert_eq!(clash(&both, v), files(&["ResinVR-2.0.0-fabric-1.21.1.jar"]));
        assert_eq!(clash(&both, r), files(&["vivecraft-1.21.1-1.3.15-fabric.jar"]));
        assert!(clash(&files(&["ResinVR-2.0.0.jar", "vivecraft-1.21.1.jar.disabled"]), v).is_empty(), "only one is on");
        assert!(clash(&files(&["ResinVR-2.0.0.jar"]), v).is_empty(), "the chosen one isn't there: Resin VR stays until VR mode adds Vivecraft");
        // Headset on, Vivecraft chosen, Resin VR on and Vivecraft off: swap them.
        let swap = files(&["ResinVR-2.0.0.jar", "vivecraft-1.21.1.jar.disabled"]);
        assert_eq!(plan(&swap, true, v), VrStep { enable: files(&["vivecraft-1.21.1.jar.disabled"]), disable: files(&["ResinVR-2.0.0.jar"]), install: None });
        // Vivecraft chosen and not there: Resin VR off, Vivecraft added.
        assert_eq!(plan(&files(&["ResinVR-2.0.0.jar"]), true, v), VrStep { enable: vec![], disable: files(&["ResinVR-2.0.0.jar"]), install: Some(v) });
    }

    #[test]
    fn any_runtime() {
        assert!(!VrRuntimes::default().any());
        assert!(VrRuntimes { oculus: true, ..Default::default() }.any());
        assert!(VrRuntimes { openxr: Some("SteamVR".into()), ..Default::default() }.any());
    }
}
