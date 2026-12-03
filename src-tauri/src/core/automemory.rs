//! Automatic memory: how much RAM an instance's game gets when the player hasn't picked an amount for it.
//!
//! The amount comes from what the instance holds: its modpack's own recommendation (CurseForge's
//! `recommendedRam`, FTB's specs, ATLauncher's and Technic's `memory`, kept as `Instance::pack_memory_mb`), else
//! the mod loader and how many mods are in `mods/`, more with shaders or a known heavy mod (Distant Horizons). It is
//! never more than the PC can give: three quarters of its RAM, leaving at least 2 GB for the system.
//!
//! It is worked out again whenever it's asked for (each start, the instance's settings page), so installing,
//! updating or switching the pack and adding or removing mods change it without anything stored.

use std::path::Path;

use serde::Serialize;

use super::paths;
use super::settings::Settings;
use super::types::{Instance, LoaderType};

/// The most memory chosen automatically from the mods alone; past it Java's garbage collector only works harder.
/// A pack that asks for more still gets it.
const MOST_FROM_MODS: u32 = 12288;
/// The least any game gets.
const LEAST: u32 = 1024;

/// Which memory an instance's game starts with.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Mode {
    /// Worked out from the instance (this module).
    Auto,
    /// The amount in Settings.
    Settings,
    /// The instance's own amount (`memory_mb`).
    Custom,
}

/// What the amount is worked out from.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Contents {
    pub loader: Option<LoaderType>,
    pub mc_version: String,
    /// Mods turned on in `mods/`.
    pub mods: u32,
    /// A shader loader (Iris, Oculus, OptiFine) and at least one shader pack.
    pub shaders: bool,
    /// Known heavy mods found, by name.
    pub heavy: Vec<String>,
    /// The modpack's own recommendation.
    pub pack_mb: Option<u32>,
}

/// The automatic amount and why, for the instance's settings page.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoMemory {
    pub mb: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pack_mb: Option<u32>,
    pub mods: u32,
    pub shaders: bool,
    pub heavy: Vec<String>,
    /// The amount the mods asked for was more than this PC can give.
    pub capped: bool,
    /// The most this PC gives a game.
    pub most_mb: u32,
}

/// The memory an instance's game starts with, and how it was chosen (`instances:memory`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceMemory {
    pub mode: Mode,
    pub mb: u32,
    pub settings_mb: u32,
    pub auto_memory: AutoMemory,
}

fn round_up(mb: u32) -> u32 {
    mb.div_ceil(512) * 512
}

/// The most a game gets on a PC with `total_mb` of RAM: three quarters of it, leaving the system at least 2 GB.
pub fn most_for(total_mb: u32) -> u32 {
    let most = (total_mb / 4 * 3).min(total_mb.saturating_sub(2048));
    (most / 512 * 512).max(LEAST)
}

/// A pack's stated memory in MB. Some packs say it in GB ("8"); a few say nonsense (0, 100).
pub fn pack_mb(value: u64) -> Option<u32> {
    match value {
        1..=64 => Some(value as u32 * 1024),
        512..=262_144 => Some(value as u32),
        _ => None,
    }
}

/// Whether `mc` is 1.13 or newer (Forge got much heavier with the flattening).
fn modern(mc: &str) -> bool {
    let mut parts = mc.split(['.', '-', ' ']).map(|p| p.parse::<u32>().unwrap_or(0));
    let (major, minor) = (parts.next().unwrap_or(0), parts.next().unwrap_or(0));
    // Snapshots like "24w14a" and anything unreadable count as new.
    major != 1 || minor >= 13 || !mc.starts_with("1.")
}

/// The sizing rules.
pub fn size(c: &Contents, total_mb: u32) -> AutoMemory {
    // A base for the loader, and a little more for each mod.
    let (base, per_mod) = match c.loader {
        None | Some(LoaderType::Vanilla) | Some(LoaderType::Horizon) => (2048, 0),
        Some(LoaderType::Fabric) | Some(LoaderType::Quilt) => (2048, 12),
        Some(LoaderType::Forge) | Some(LoaderType::Neoforge) if modern(&c.mc_version) => (3072, 16),
        Some(LoaderType::Forge) | Some(LoaderType::Neoforge) | Some(LoaderType::Liteloader) => (2560, 12),
    };
    let mut mb = base + c.mods.min(2000) * per_mod;
    if c.shaders {
        mb += 1024;
    }
    mb += 1024 * c.heavy.len() as u32;
    mb = round_up(mb).min(MOST_FROM_MODS);
    if let Some(p) = c.pack_mb {
        mb = mb.max(round_up(p));
    }
    let most = most_for(total_mb);
    let capped = mb > most;
    AutoMemory {
        mb: mb.min(most).max(LEAST),
        pack_mb: c.pack_mb,
        mods: c.mods,
        shaders: c.shaders,
        heavy: c.heavy.clone(),
        capped,
        most_mb: most,
    }
}

/// Heavy mods, by the start of their jar's name (lowercase, without separators).
const HEAVY: &[(&str, &str)] = &[("distanthorizons", "Distant Horizons")];
/// Mods that load shader packs.
const SHADER_LOADERS: &[&str] = &["iris", "oculus", "optifine"];

fn squash(name: &str) -> String {
    name.to_lowercase().chars().filter(|c| c.is_ascii_alphanumeric()).collect()
}

/// Looks at an instance's game folder: its mods and shader packs.
pub fn scan(game: &Path, optifine: bool) -> (u32, bool, Vec<String>) {
    let mut mods = 0;
    let mut shader_loader = optifine;
    let mut heavy: Vec<String> = Vec::new();
    for e in std::fs::read_dir(game.join("mods")).into_iter().flatten().flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if !name.to_lowercase().ends_with(".jar") || !e.file_type().is_ok_and(|t| t.is_file()) {
            continue;
        }
        mods += 1;
        let s = squash(&name);
        shader_loader |= SHADER_LOADERS.iter().any(|l| s.starts_with(l));
        for (key, label) in HEAVY {
            if s.starts_with(key) && !heavy.iter().any(|h| h == label) {
                heavy.push(label.to_string());
            }
        }
    }
    let packs = std::fs::read_dir(game.join("shaderpacks"))
        .into_iter()
        .flatten()
        .flatten()
        .any(|e| !e.file_name().to_string_lossy().to_lowercase().ends_with(".txt"));
    (mods, shader_loader && packs, heavy)
}

/// What an instance holds now.
pub fn contents(inst: &Instance) -> Contents {
    let (mods, shaders, heavy) = scan(&paths::game_dir(&inst.id), inst.optifine.is_some());
    Contents { loader: Some(inst.loader), mc_version: inst.mc_version.clone(), mods, shaders, heavy, pack_mb: inst.pack_memory_mb }
}

/// The automatic amount for an instance on this PC.
pub fn auto_for(inst: &Instance) -> AutoMemory {
    size(&contents(inst), super::settings::total_memory_mb() as u32)
}

/// How an instance's memory is chosen: its own amount, else its own choice of automatic or Settings, else Settings'.
pub fn mode(inst: &Instance, settings: &Settings) -> Mode {
    if inst.memory_mb.is_some() {
        Mode::Custom
    } else if inst.memory_auto.unwrap_or(settings.auto_memory) {
        Mode::Auto
    } else {
        Mode::Settings
    }
}

/// The memory (-Xmx, MB) an instance's game starts with.
pub fn effective(inst: &Instance, settings: &Settings) -> u32 {
    match (mode(inst, settings), inst.memory_mb) {
        (Mode::Custom, Some(mb)) => mb,
        (Mode::Auto, _) => auto_for(inst).mb,
        _ => settings.memory_mb,
    }
}

/// `instances:memory`: the memory an instance starts with and how it was chosen.
pub async fn for_instance(id: &str) -> anyhow::Result<InstanceMemory> {
    let inst = super::instances::get(id).await?;
    let settings = super::settings::get().await;
    let out = tokio::task::spawn_blocking(move || {
        let auto_memory = auto_for(&inst);
        let mode = mode(&inst, &settings);
        let mb = match mode {
            Mode::Custom => inst.memory_mb.unwrap_or(settings.memory_mb),
            Mode::Auto => auto_memory.mb,
            Mode::Settings => settings.memory_mb,
        };
        InstanceMemory { mode, mb, settings_mb: settings.memory_mb, auto_memory }
    })
    .await?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(loader: LoaderType, mc: &str, mods: u32) -> Contents {
        Contents { loader: Some(loader), mc_version: mc.into(), mods, ..Default::default() }
    }

    #[test]
    fn vanilla_and_light_packs() {
        assert_eq!(size(&c(LoaderType::Vanilla, "1.21.4", 0), 16384).mb, 2048);
        // Mods in a vanilla instance don't load, so they don't count.
        assert_eq!(size(&c(LoaderType::Vanilla, "1.21.4", 40), 16384).mb, 2048);
        assert_eq!(size(&c(LoaderType::Fabric, "1.21.1", 0), 16384).mb, 2048);
        assert_eq!(size(&c(LoaderType::Fabric, "1.21.1", 30), 16384).mb, 2560);
        assert_eq!(size(&c(LoaderType::Quilt, "1.20.1", 150), 16384).mb, 4096);
    }

    #[test]
    fn heavy_forge_packs() {
        assert_eq!(size(&c(LoaderType::Forge, "1.20.1", 200), 32768).mb, 6656);
        assert_eq!(size(&c(LoaderType::Neoforge, "1.21.1", 400), 32768).mb, 9728);
        // Old Forge is lighter per mod.
        assert_eq!(size(&c(LoaderType::Forge, "1.12.2", 150), 32768).mb, 4608);
        // From the mods alone it stops at 12 GB.
        let huge = size(&c(LoaderType::Forge, "1.20.1", 900), 65536);
        assert_eq!((huge.mb, huge.capped), (12288, false));
    }

    #[test]
    fn shaders_and_heavy_mods_add() {
        let mut x = c(LoaderType::Fabric, "1.21.1", 150);
        x.shaders = true;
        assert_eq!(size(&x, 16384).mb, 5120);
        x.heavy = vec!["Distant Horizons".into()];
        assert_eq!(size(&x, 16384).mb, 6144);
    }

    #[test]
    fn pack_recommendation_is_the_floor() {
        let mut x = c(LoaderType::Forge, "1.20.1", 300);
        x.pack_mb = Some(10240);
        assert_eq!(size(&x, 32768).mb, 10240);
        // More mods than the pack planned for still get more.
        x.pack_mb = Some(4096);
        assert_eq!(size(&x, 32768).mb, 8192);
        // A pack may ask for more than the mods alone ever would.
        x.pack_mb = Some(16384);
        assert_eq!(size(&x, 65536).mb, 16384);
        // Odd values round up to 512.
        x.pack_mb = Some(9000);
        assert_eq!(size(&x, 65536).mb, 9216);
    }

    #[test]
    fn the_pc_caps_it() {
        assert_eq!(most_for(4096), 2048);
        assert_eq!(most_for(8192), 6144);
        assert_eq!(most_for(16384), 12288);
        assert_eq!(most_for(32768), 24576);
        assert_eq!(most_for(1024), 1024);
        let mut x = c(LoaderType::Forge, "1.20.1", 400);
        x.pack_mb = Some(10240);
        let a = size(&x, 8192);
        assert_eq!((a.mb, a.capped, a.most_mb), (6144, true, 6144));
        let small = size(&c(LoaderType::Fabric, "1.21.1", 150), 4096);
        assert_eq!((small.mb, small.capped), (2048, true));
        // Never below 1 GB, even on a tiny PC.
        assert_eq!(size(&c(LoaderType::Vanilla, "1.8.9", 0), 2048).mb, 1024);
    }

    #[test]
    fn pack_values_in_gb_or_nonsense() {
        assert_eq!(pack_mb(8), Some(8192));
        assert_eq!(pack_mb(6144), Some(6144));
        assert_eq!(pack_mb(0), None);
        assert_eq!(pack_mb(100), None);
        assert_eq!(pack_mb(10_000_000), None);
    }

    #[test]
    fn versions() {
        assert!(modern("1.13"));
        assert!(modern("1.20.1"));
        assert!(modern("24w14a"));
        assert!(!modern("1.12.2"));
        assert!(!modern("1.7.10"));
    }

    #[test]
    fn scans_the_game_folder() {
        let dir = std::env::temp_dir().join(format!("rc-automem-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("mods/sub")).unwrap();
        for f in ["sodium-0.6.jar", "iris-1.8.jar", "DistantHorizons-2.3.jar", "Distant_Horizons-old.jar", "lithium.jar.disabled", "notes.txt"] {
            std::fs::write(dir.join("mods").join(f), b"x").unwrap();
        }
        let (mods, shaders, heavy) = scan(&dir, false);
        assert_eq!(mods, 4);
        assert!(!shaders, "no shader pack yet");
        assert_eq!(heavy, vec!["Distant Horizons".to_string()]);

        std::fs::create_dir_all(dir.join("shaderpacks")).unwrap();
        std::fs::write(dir.join("shaderpacks/BSL.zip.txt"), b"x").unwrap();
        assert!(!scan(&dir, false).1, "an options file isn't a pack");
        std::fs::write(dir.join("shaderpacks/BSL.zip"), b"x").unwrap();
        assert!(scan(&dir, false).1);

        std::fs::remove_file(dir.join("mods/iris-1.8.jar")).unwrap();
        assert!(!scan(&dir, false).1, "packs without a shader loader do nothing");
        assert!(scan(&dir, true).1, "imported OptiFine loads them");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn modes() {
        let settings = Settings { auto_memory: true, memory_mb: 4096, ..Default::default() };
        let mut inst: Instance = serde_json::from_value(serde_json::json!({
            "id": "x", "name": "x", "mcVersion": "1.21.1", "loader": "vanilla", "color": "#fff", "createdAt": 0
        }))
        .unwrap();
        assert_eq!(mode(&inst, &settings), Mode::Auto);
        let off = Settings { auto_memory: false, ..settings.clone() };
        assert_eq!(mode(&inst, &off), Mode::Settings);
        assert_eq!(effective(&inst, &off), 4096);
        inst.memory_auto = Some(true);
        assert_eq!(mode(&inst, &off), Mode::Auto);
        inst.memory_auto = Some(false);
        assert_eq!(mode(&inst, &settings), Mode::Settings);
        inst.memory_mb = Some(3072);
        assert_eq!(mode(&inst, &settings), Mode::Custom);
        assert_eq!(effective(&inst, &settings), 3072);
    }
}
