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
use crate::core::Args;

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
    fn any_runtime() {
        assert!(!VrRuntimes::default().any());
        assert!(VrRuntimes { oculus: true, ..Default::default() }.any());
        assert!(VrRuntimes { openxr: Some("SteamVR".into()), ..Default::default() }.any());
    }
}
