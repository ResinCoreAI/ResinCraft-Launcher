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

/// What VR mode does to an instance's mods before it starts.
#[derive(Debug, PartialEq, Eq)]
pub enum VrStep {
    Nothing,
    /// Turn these VR mod files on (`*.jar.disabled`).
    Enable(Vec<String>),
    /// Turn these VR mod files off (`*.jar`): no VR runtime is running.
    Disable(Vec<String>),
    /// A VR runtime is running and the instance has no VR mod: add one.
    Install,
}

fn is_vr_mod(file: &str) -> bool {
    let f = file.to_lowercase();
    (f.contains("vivecraft") || f.contains("resinvr")) && (f.ends_with(".jar") || f.ends_with(".jar.disabled"))
}

/// The step for these files in the mods folder, with or without a running VR runtime.
pub fn plan(mod_files: &[String], vr_running: bool) -> VrStep {
    let vr: Vec<&String> = mod_files.iter().filter(|f| is_vr_mod(f)).collect();
    let (off, on): (Vec<&String>, Vec<&String>) = vr.iter().partition(|f| f.to_lowercase().ends_with(".disabled"));
    if vr_running {
        if !on.is_empty() {
            VrStep::Nothing
        } else if let Some(newest) = off.iter().max() {
            // Several turned-off copies (older updates): only one goes on.
            VrStep::Enable(vec![(*newest).clone()])
        } else {
            VrStep::Install
        }
    } else if on.is_empty() {
        VrStep::Nothing
    } else {
        VrStep::Disable(on.into_iter().cloned().collect())
    }
}

/// VR mode, before a modded instance starts: with a VR runtime running, the instance gets VR (Vivecraft added from
/// Modrinth, or turned back on); without one, its VR mod is turned off so the game starts on the monitor. Returns lines
/// for the game log, (text, is a warning).
pub async fn before_launch(inst: &Instance) -> Vec<(String, bool)> {
    if inst.loader == LoaderType::Horizon || (inst.loader == LoaderType::Vanilla && !vanilla_vr_possible(inst)) {
        return Vec::new();
    }
    let running = tokio::task::spawn_blocking(runtime_running).await.ok().flatten();
    let folder = crate::content::index::folder_of(inst, ContentKind::Mod);
    let mut files = Vec::new();
    if let Ok(mut dir) = tokio::fs::read_dir(&folder).await {
        while let Ok(Some(e)) = dir.next_entry().await {
            files.push(e.file_name().to_string_lossy().into_owned());
        }
    }
    let mut lines = Vec::new();
    match plan(&files, running.is_some()) {
        VrStep::Nothing => {}
        VrStep::Enable(names) => {
            for n in names {
                match crate::content::modrinth::toggle_content(&inst.id, ContentKind::Mod, &n).await {
                    Ok(()) => lines.push((format!("VR mode: {} is running, so {n} is turned on", running.unwrap_or("VR")), false)),
                    Err(e) => lines.push((format!("VR mode: {n} couldn't be turned on ({e})"), true)),
                }
            }
        }
        VrStep::Disable(names) => {
            for n in names {
                match crate::content::modrinth::toggle_content(&inst.id, ContentKind::Mod, &n).await {
                    Ok(()) => lines.push((format!("VR mode: no VR runtime is running (SteamVR, Meta Quest Link…), so {n} is turned off and the game starts on the monitor"), false)),
                    Err(e) => lines.push((format!("VR mode: {n} couldn't be turned off ({e})"), true)),
                }
            }
        }
        VrStep::Install => {
            let runtime = running.unwrap_or("VR");
            // Resin VR first; Resin VR 1 (the Vivecraft fork), then Vivecraft, where it has no build for this version and
            // loader.
            let added = if inst.loader == LoaderType::Vanilla {
                install_vanilla(&inst.id).await
            } else if crate::content::github::install(&inst.id, RESIN_VR_GITHUB, ContentKind::Mod, None).await.is_ok()
                || crate::content::github::install(&inst.id, RESIN_VR_FORK_GITHUB, ContentKind::Mod, None).await.is_ok()
            {
                Ok("Resin VR")
            } else {
                crate::content::modrinth::install(&inst.id, VIVECRAFT_MODRINTH, ContentKind::Mod, None).await.map(|()| "Vivecraft")
            };
            match added {
                Ok(name) => lines.push((format!("VR mode: {runtime} is running, so {name} is added to this instance"), false)),
                Err(e) => lines.push((format!("VR mode: no VR mod could be added for this version, so the game starts without VR ({e})"), true)),
            }
        }
    }
    lines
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
    is_vr_mod(file) && !file.to_lowercase().ends_with(".disabled")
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
/// Vivecraft. Returns which one was added.
pub async fn install_vanilla(id: &str) -> Result<&'static str> {
    let inst = crate::core::instances::get(id).await?;
    if !vanilla_vr_possible(&inst) {
        bail!("VR on {} needs a vanilla or modded instance without OptiFine", inst.name);
    }
    let mut fabric = inst.clone();
    fabric.loader = LoaderType::Fabric;
    crate::core::events::Task::run(crate::tr!("vr.installing", "Adding Resin VR made for this version…"), Some(inst.id.clone()), move |task| async move {
        use crate::content::index::{load_index, save_index};
        let mut idx = load_index(&fabric.id).await;
        let mut resin = crate::content::github::install_into(&fabric, &task, &mut idx, RESIN_VR_GITHUB, ContentKind::Mod, None).await;
        if resin.is_err() {
            resin = crate::content::github::install_into(&fabric, &task, &mut idx, RESIN_VR_FORK_GITHUB, ContentKind::Mod, None).await;
        }
        let name = match resin {
            Ok(()) => "Resin VR",
            Err(_) => {
                let mut guard = crate::content::dupes::Guard::open(&fabric, ContentKind::Mod, &idx).await;
                let res = crate::content::modrinth::install_into(&fabric, &task, &mut idx, &mut guard, VIVECRAFT_MODRINTH, ContentKind::Mod, None).await;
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
        assert!(steamvr_installed(vrpath, |p| p.ends_with("SteamVR")));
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
        // Headset on: added when missing, turned on when off, left alone when on.
        assert_eq!(plan(&files(&["sodium.jar"]), true), VrStep::Install);
        assert_eq!(plan(&files(&["vivecraft-1.21.1-1.3.15-fabric.jar.disabled"]), true), VrStep::Enable(files(&["vivecraft-1.21.1-1.3.15-fabric.jar.disabled"])));
        assert_eq!(
            plan(&files(&["vivecraft-1.21.1-1.3.14-fabric.jar.disabled", "vivecraft-1.21.1-1.3.15-fabric.jar.disabled"]), true),
            VrStep::Enable(files(&["vivecraft-1.21.1-1.3.15-fabric.jar.disabled"]))
        );
        assert_eq!(plan(&files(&["Vivecraft-1.21.1.jar"]), true), VrStep::Nothing);
        // Headset off: turned off when on, nothing to add.
        assert_eq!(plan(&files(&["Vivecraft-1.21.1.jar", "sodium.jar"]), false), VrStep::Disable(files(&["Vivecraft-1.21.1.jar"])));
        assert_eq!(plan(&files(&["vivecraft.jar.disabled"]), false), VrStep::Nothing);
        assert_eq!(plan(&files(&["sodium.jar"]), false), VrStep::Nothing);
        // Resin VR's own files count too.
        assert_eq!(plan(&files(&["ResinVR-1.0.0-fabric-1.21-1.21.1.jar"]), false), VrStep::Disable(files(&["ResinVR-1.0.0-fabric-1.21-1.21.1.jar"])));
        assert_eq!(plan(&files(&["ResinVR-1.0.0-fabric-1.21-1.21.1.jar"]), true), VrStep::Nothing);
        assert_eq!(start_flag(true), "-Dresinvr.start=true");
        assert!(vr_mod_on("ResinVR-1.0.0-fabric-1.21-1.21.1.jar") && !vr_mod_on("vivecraft-1.21.1.jar.disabled") && !vr_mod_on("sodium.jar"));
        // Not mods: a config file named after it.
        assert_eq!(plan(&files(&["vivecraft-config.properties"]), true), VrStep::Install);
    }

    #[test]
    fn any_runtime() {
        assert!(!VrRuntimes::default().any());
        assert!(VrRuntimes { oculus: true, ..Default::default() }.any());
        assert!(VrRuntimes { openxr: Some("SteamVR".into()), ..Default::default() }.any());
    }
}
