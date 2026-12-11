//! Automatic memory: how much RAM an instance's game gets when the player hasn't picked an amount for it.
//!
//! The amount comes from what the instance holds: its modpack's own recommendation (CurseForge's
//! `recommendedRam`, FTB's specs, ATLauncher's and Technic's `memory`, kept as `Instance::pack_memory_mb`), else
//! the mod loader and how many mods are in `mods/`, more with shaders or a known heavy mod (Distant Horizons). It is
//! never more than the PC can safely give (`most_for`): Windows and other programs keep a share, and Java needs memory
//! of its own beside the heap, so on an 8 GB PC a game gets 4 GB, not the 5.5 or 6 a pack may ask for (that pages
//! to disk or crashes).
//!
//! It is worked out again whenever it's asked for (each start, the instance's settings page), so installing,
//! updating or switching the pack and adding or removing mods change it without anything stored.
//!
//! Before a start (`before_launch`), the amount is checked against the PC: more than it can safely give, a pack that
//! asks for more than that, or less memory free right now than the game will use. The launch stops with
//! `memory.overPc`, `memory.packTooBig` or `memory.lowFree` and the UI asks; "Start anyway" lets the next start
//! through (`allow_once`). On a low-end PC the game also gets lighter Java flags (game/launch.rs `client_flags`), and
//! `apply_low_end` offers lighter game settings.

use std::collections::HashSet;
use std::path::Path;
use std::sync::Mutex;

use anyhow::Result;
use serde::Serialize;
use serde_json::json;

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

/// Java's own memory beside the heap (MB): classes, compiled code, threads, LWJGL's and the driver's buffers.
pub fn off_heap(heap_mb: u32) -> u32 {
    768 + heap_mb / 8
}

/// What Windows (or another system) and the programs around the game keep: a quarter of the RAM, at least 2.5 GB.
fn reserve(total_mb: u32) -> u32 {
    (total_mb / 4).max(2560)
}

/// The largest heap that fits in `room_mb` together with Java's own memory, rounded down to 512 (may be 0).
pub fn fits_in(room_mb: u32) -> u32 {
    let heap = (room_mb.saturating_sub(768) as u64 * 8 / 9) as u32;
    heap / 512 * 512
}

/// The most a game gets on a PC with `total_mb` of RAM: what's left after the system's share and Java's own memory,
/// and never over three quarters of it. 8 GB → 4 GB, 16 GB → 10 GB, 32 GB → 20.5 GB.
pub fn most_for(total_mb: u32) -> u32 {
    let most = fits_in(total_mb.saturating_sub(reserve(total_mb))).min(total_mb / 4 * 3);
    (most / 512 * 512).max(LEAST)
}

/// A PC short of memory: 8 GB or less (it reports a little under, after what the hardware and graphics keep).
pub fn low_end(total_mb: u32) -> bool {
    total_mb <= 10240
}

/// The RAM free right now (MB), counting what Windows can drop at once (its standby cache).
pub fn available_memory_mb() -> u32 {
    let mut sys = sysinfo::System::new();
    sys.refresh_memory();
    (sys.available_memory() / 1024 / 1024) as u32
}

/// Windows pages out idle programs' memory when a game needs it, so some of what's in use counts as free.
fn slack(total_mb: u32) -> u32 {
    total_mb / 6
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
        // Old versions (mostly 1.8.9) with light mods.
        Some(LoaderType::Legacyfabric) | Some(LoaderType::Ornithe) => (2048, 8),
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
    // RTX Remix needs 6 GB to start its renderer, and past the RTX Pack's 8 GB a bigger heap only starves the
    // runtime's own buffers in system memory (content/rtxpack.rs `REMIX_MAX_MB`).
    if c.heavy.iter().any(|h| h == RTX_REMIX) {
        mb = mb.clamp(REMIX_LEAST_MB, crate::content::rtxpack::REMIX_MAX_MB);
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

/// RTX Remix's renderer mod, as it's named among the heavy mods.
const RTX_REMIX: &str = "RTX Remix";
/// The least a game running RTX Remix gets.
const REMIX_LEAST_MB: u32 = 6144;
/// Heavy mods, by the start of their jar's name (lowercase, without separators).
const HEAVY: &[(&str, &str)] = &[("distanthorizons", "Distant Horizons"), ("rtxremixrenderer", RTX_REMIX)];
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

/// What's wrong with the memory a game is about to start with.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Warning {
    /// More than this PC can safely give (the player's or Settings' amount).
    OverPc,
    /// The pack asks for more than this PC can safely give.
    PackTooBig,
    /// Less memory is free right now than the game will use.
    LowFree,
}

/// The numbers a warning is about (MB).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    pub warning: Warning,
    pub heap_mb: u32,
    /// The most this PC safely gives a game.
    pub safe_mb: u32,
    /// The heap with Java's own memory beside it.
    pub need_mb: u32,
    pub free_mb: u32,
    pub pack_mb: Option<u32>,
    /// A smaller amount that would fit, when the heap is the player's or Settings' own (automatic already fits the PC).
    pub suggest_mb: Option<u32>,
}

/// Whether a game with `heap_mb` fits a PC with `total_mb` of RAM and `free_mb` free now.
pub fn check(heap_mb: u32, mode: Mode, pack_mb: Option<u32>, total_mb: u32, free_mb: u32) -> Option<Check> {
    let safe = most_for(total_mb);
    let need = heap_mb + off_heap(heap_mb);
    let room = fits_in(free_mb + slack(total_mb)).max(LEAST);
    let (warning, suggest) = if heap_mb > safe {
        (Warning::OverPc, Some(safe.min(room)))
    } else if pack_mb.is_some_and(|p| round_up(p) > safe) {
        (Warning::PackTooBig, None)
    } else if need > free_mb + slack(total_mb) {
        (Warning::LowFree, (mode != Mode::Auto && room < heap_mb).then_some(room))
    } else {
        return None;
    };
    Some(Check { warning, heap_mb, safe_mb: safe, need_mb: need, free_mb, pack_mb, suggest_mb: suggest.filter(|s| *s < heap_mb) })
}

/// Instances whose next start goes ahead without the memory check ("Start anyway").
static ALLOWED: Mutex<Option<HashSet<String>>> = Mutex::new(None);

/// `instances:memoryOnce`: the next start of `id` skips the memory check.
pub fn allow_once(id: &str) {
    ALLOWED.lock().unwrap().get_or_insert_with(HashSet::new).insert(id.to_string());
}

fn take_allowed(id: &str) -> bool {
    ALLOWED.lock().unwrap().as_mut().is_some_and(|s| s.remove(id))
}

/// The memory check before a start (game::launch_then): stops the launch with a `memory.*` error the UI asks about,
/// unless the player said to start anyway, or not to ask for this instance.
pub async fn before_launch(id: &str) -> Result<()> {
    if take_allowed(id) {
        return Ok(());
    }
    let inst = super::instances::get(id).await?;
    if inst.loader == LoaderType::Horizon || inst.memory_warning_off == Some(true) {
        return Ok(());
    }
    let settings = super::settings::get().await;
    let found = tokio::task::spawn_blocking(move || {
        let mode = mode(&inst, &settings);
        let heap = effective(&inst, &settings);
        let total = super::settings::total_memory_mb() as u32;
        check(heap, mode, inst.pack_memory_mb, total, available_memory_mb()).map(|c| (c, inst))
    })
    .await?;
    let Some((c, inst)) = found else { return Ok(()) };
    Err(warning_error(&c, &inst).into())
}

fn warning_error(c: &Check, inst: &Instance) -> super::text::Text {
    let pack = inst.modpack.as_ref().map(|p| p.name.clone()).unwrap_or_else(|| inst.name.clone());
    let mut text = match c.warning {
        Warning::OverPc => crate::tr!(
            "memory.overPc",
            "{name} is set to {heap} MB, more than this PC can safely give a game ({safe} MB). It may freeze or crash.",
            name = inst.name.clone(),
            heap = c.heap_mb,
            safe = c.safe_mb
        ),
        Warning::PackTooBig => crate::tr!(
            "memory.packTooBig",
            "{pack} recommends {recommended} MB, but this PC can safely give a game only {safe} MB. It may run short of memory.",
            pack = pack,
            recommended = c.pack_mb.unwrap_or_default(),
            safe = c.safe_mb
        ),
        Warning::LowFree => crate::tr!(
            "memory.lowFree",
            "Only {free} MB of memory is free right now, and {name} will use about {need} MB. Close other programs first, or it may freeze or crash.",
            free = c.free_mb,
            name = inst.name.clone(),
            need = c.need_mb
        ),
    };
    text.params.insert("check".into(), json!(c));
    text.params.insert("instance".into(), json!(inst.id));
    text
}

/// Lighter game settings for a PC short of memory or with integrated graphics, in options.txt: a shorter view
/// distance, capped frame rate, fast graphics, few particles, no mipmaps or entity shadows. Only lowers what's
/// higher; returns the new text.
pub fn low_end_options(text: &str, mc: &str) -> String {
    use crate::content::rtxpack::set_option;
    use crate::game::loaders::compare_versions;
    use std::cmp::Ordering::Less;
    let get = |key: &str| text.lines().find_map(|l| l.strip_prefix(&format!("{key}:"))).and_then(|v| v.trim().parse::<i64>().ok());
    let mut t = text.to_string();
    let lower = |t: &mut String, key: &str, most: i64| {
        if get(key).is_none_or(|v| v > most) {
            *t = set_option(t, key, &most.to_string());
        }
    };
    lower(&mut t, "renderDistance", 6);
    if compare_versions(mc, "1.18") != Less {
        lower(&mut t, "simulationDistance", 5);
    }
    // 260 is "unlimited".
    lower(&mut t, "maxFps", 60);
    lower(&mut t, "mipmapLevels", 0);
    if compare_versions(mc, "1.16") == Less {
        t = set_option(&t, "fancyGraphics", "false");
    } else {
        lower(&mut t, "graphicsMode", 0);
    }
    // 0 all, 1 decreased, 2 minimal.
    if get("particles").is_none_or(|v| v < 2) {
        t = set_option(&t, "particles", "2");
    }
    t = set_option(&t, "entityShadows", "false");
    t
}

/// `instances:lowEnd`: lighter game settings for `id` (`low_end_options`). Asked for by the player only.
pub async fn apply_low_end(id: &str) -> Result<()> {
    let inst = super::instances::get(id).await?;
    if crate::game::running_ids().iter().any(|r| r == id) {
        crate::bail_tr!("memory.lowEndRunning", "Close {name} first, then apply the low-end settings.", name = inst.name.clone());
    }
    let path = paths::game_dir(id).join("options.txt");
    let text = tokio::fs::read_to_string(&path).await.unwrap_or_default();
    if let Some(dir) = path.parent() {
        tokio::fs::create_dir_all(dir).await?;
    }
    tokio::fs::write(&path, low_end_options(&text, &inst.mc_version)).await?;
    Ok(())
}

/// The memory to offer after the game ran out of it, or None when this PC can't give more.
pub fn more_after_oom(now_mb: u32, total_mb: u32) -> Option<u32> {
    let more = round_up(now_mb + 1024).min(most_for(total_mb));
    (more > now_mb).then_some(more)
}

/// The memory to offer after Java couldn't get its heap from the PC, or None when it's already the least.
pub fn less_after_no_room(now_mb: u32, total_mb: u32, free_mb: u32) -> Option<u32> {
    let fits = fits_in(free_mb + slack(total_mb)).min(most_for(total_mb)).max(LEAST);
    let less = fits.min(now_mb.saturating_sub(512) / 512 * 512).max(LEAST);
    (less < now_mb).then_some(less)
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
    fn rtx_remix_gets_6_to_8_gb() {
        let mut x = c(LoaderType::Fabric, "1.21.1", 2);
        x.heavy = vec![RTX_REMIX.into()];
        assert_eq!(size(&x, 32768).mb, 6144);
        x.mods = 600;
        assert_eq!(size(&x, 32768).mb, 8192);
        // The PC still caps it: an 8 GB PC can't give 6.
        x.mods = 2;
        let a = size(&x, 8192);
        assert_eq!((a.mb, a.capped), (4096, true));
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
        // Windows' share and Java's own memory first: an 8 GB PC (reports ~7.8 GB) gives 4 GB, not 5.5 or 6.
        assert_eq!(most_for(4096), 1024);
        assert_eq!(most_for(7987), 4096);
        assert_eq!(most_for(8192), 4096);
        assert_eq!(most_for(16384), 10240);
        assert_eq!(most_for(32768), 20992);
        assert_eq!(most_for(1024), 1024);
        // The heap and Java's own memory together stay inside what's left after the system's share.
        for total in [6144, 8192, 12288, 16384, 24576, 32768] {
            let h = most_for(total);
            assert!(h + off_heap(h) + reserve(total) <= total, "{total}");
        }
        // RLCraft-like: Forge 1.12.2, ~170 mods, the pack asks for 5.5 GB.
        let mut rl = c(LoaderType::Forge, "1.12.2", 170);
        rl.pack_mb = Some(5632);
        let a = size(&rl, 8192);
        assert_eq!((a.mb, a.capped, a.most_mb), (4096, true, 4096));
        assert_eq!(size(&rl, 16384).mb, 5632);
        let small = size(&c(LoaderType::Fabric, "1.21.1", 150), 4096);
        assert_eq!((small.mb, small.capped), (1024, true));
        // Never below 1 GB, even on a tiny PC.
        assert_eq!(size(&c(LoaderType::Vanilla, "1.8.9", 0), 2048).mb, 1024);
    }

    #[test]
    fn warns_before_a_start_that_wont_fit() {
        // 8 GB PC, the player set 5.5 GB: more than it can safely give; 4 GB is offered.
        let c = check(5632, Mode::Custom, None, 8192, 6000).unwrap();
        assert_eq!((c.warning, c.safe_mb, c.suggest_mb), (Warning::OverPc, 4096, Some(4096)));
        // The pack asks for 5.5 GB on that PC; automatic gives 4 GB and says why.
        let c = check(4096, Mode::Auto, Some(5632), 8192, 6000).unwrap();
        assert_eq!((c.warning, c.suggest_mb), (Warning::PackTooBig, None));
        // 5.5 GB already in use on an 8 GB PC (2.5 GB free): 4 GB plus Java's own won't fit.
        let c = check(4096, Mode::Auto, None, 8192, 2560).unwrap();
        assert_eq!((c.warning, c.need_mb, c.suggest_mb), (Warning::LowFree, 4096 + 1280, None));
        // With the player's own amount, a smaller one that fits is offered.
        let c = check(4096, Mode::Custom, None, 8192, 2560).unwrap();
        assert_eq!(c.suggest_mb, Some(2560));
        // A usual 8 GB PC with Windows and the launcher open (about 4 GB free) starts without asking.
        assert_eq!(check(4096, Mode::Auto, None, 8192, 4096), None);
        assert_eq!(check(2048, Mode::Auto, None, 8192, 2560), None);
        assert_eq!(check(8192, Mode::Custom, Some(8192), 32768, 20000), None);
    }

    #[test]
    fn crash_fixes_stay_inside_the_pc() {
        // Ran out of memory at 4 GB on 16 GB: 5 GB. On 8 GB it can't have more.
        assert_eq!(more_after_oom(4096, 16384), Some(5120));
        assert_eq!(more_after_oom(4096, 8192), None);
        assert_eq!(more_after_oom(3072, 8192), Some(4096));
        // Java couldn't get 5.5 GB with 2.5 GB free on 8 GB: what fits now.
        assert_eq!(less_after_no_room(5632, 8192, 2560), Some(2560));
        assert_eq!(less_after_no_room(1024, 4096, 300), None);
    }

    #[test]
    fn low_end_settings_only_lower() {
        let old = low_end_options("renderDistance:12\nmaxFps:260\nfancyGraphics:true\nparticles:0\nmipmapLevels:4\nfov:0.5\n", "1.12.2");
        assert_eq!(old, "renderDistance:6\nmaxFps:60\nfancyGraphics:false\nparticles:2\nmipmapLevels:0\nfov:0.5\nentityShadows:false\n");
        let new = low_end_options("renderDistance:4\nsimulationDistance:12\ngraphicsMode:1\nmaxFps:30\n", "1.21.1");
        assert_eq!(new, "renderDistance:4\nsimulationDistance:5\ngraphicsMode:0\nmaxFps:30\nmipmapLevels:0\nparticles:2\nentityShadows:false\n");
        // No options.txt yet (the game never ran).
        assert!(low_end_options("", "1.20.1").starts_with("renderDistance:6\nsimulationDistance:5\nmaxFps:60\n"));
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
