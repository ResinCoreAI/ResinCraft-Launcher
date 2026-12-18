use std::sync::Mutex;

use anyhow::Result;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::fsutil::{read_json, write_json};
use super::paths;
use super::types::{EnvVar, LaunchCommands};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// "system" or a theme id (see src/renderer/src/themes.ts).
    pub theme: String,
    /// Holiday themes turn on by themselves: Halloween from 16 October, Christmas from 20 to 31 December (themes.ts).
    pub seasonal_themes: bool,
    /// The year's holiday the player picked their own theme for (e.g. "halloween-2026"), so it isn't forced.
    pub season_off: String,
    /// Snow falling over the launcher through December (Settings → Appearance; Snow.tsx).
    pub snowfall: bool,
    /// The player's own CSS, applied over any theme.
    pub custom_css: String,
    /// Themes the player made in Settings → Appearance → Create theme (the UI owns their shape; see themes.ts).
    /// A theme's uploaded background picture is a file in `<data>/themes` (`app:themeImage`).
    pub custom_themes: Vec<Value>,
    /// Auto backup (Settings → Backups; on by default): while a hosted server or the game runs, its worlds are zipped
    /// every `auto_backup_minutes`, keeping the newest `auto_backup_keep` (the oldest goes when a new one is made).
    pub auto_backup: bool,
    pub auto_backup_minutes: u32,
    pub auto_backup_keep: u32,
    /// Remote control from the web console (console.<relay domain>) while ResinCraft runs, signed in with the same
    /// Minecraft account (Settings → Remote control; off by default).
    pub remote_control: bool,
    /// The MCP server for AI assistants on this PC (Settings → AI assistants; off by default).
    pub mcp: bool,
    /// Its port on 127.0.0.1 (0 = mcp::DEFAULT_PORT).
    pub mcp_port: u16,
    /// Assistants may play the game through the MCP server (Settings → AI assistants; off by default): Java games on a
    /// supported Fabric version start with Resin Agent (game/agent.rs), Horizon games with Horizon's own agent control
    /// (game/horizon_agent.rs). Only in singleplayer and on own servers.
    pub mcp_play: bool,
    /// The player's own servers besides this PC's (`host` for any port, or `host:port`), where assistants may play too.
    pub mcp_play_servers: Vec<String>,
    /// Remote control may also use the file manager, Java settings and plugins from any link (they can run programs
    /// on this PC). Off by default.
    pub remote_full_control: bool,
    /// UI language: "system" (follow the OS) or a locale code such as "de" or "pt-BR".
    pub language: String,
    /// Memory for instances that use Settings' amount (and for those with automatic memory turned off).
    pub memory_mb: u32,
    /// Each instance gets the memory its modpack and mods need (core/automemory.rs) unless it picks its own.
    pub auto_memory: bool,
    pub jvm_args: String,
    /// ResinCraft's G1GC flags for games (an instance can choose its own; skipped when the JVM arguments pick a
    /// collector themselves).
    pub optimized_flags: bool,
    /// Those flags use ZGC instead of G1GC, on Java 21 or newer (an instance can choose its own).
    pub use_zgc: bool,
    /// Games start with friends/offline.rs's agent, so their Open to LAN worlds let offline players in (Quick join →
    /// Invite friends; off by default, nobody's name is checked then).
    pub friends_offline: bool,
    /// While an invite runs (Quick join → Invite friends), friends see Join next to the game the player is playing and
    /// join with the invite code without typing it (friends/mod.rs, activity.rs; needs "Share what I play"). On by default.
    pub friends_join: bool,
    /// Live mods (beta, game/livemods.rs): Fabric games start with ResinCraft's agent, so mods that leave Minecraft's
    /// code alone can be added or turned off while the game runs.
    pub live_mods: bool,
    /// Live mixin mods (beta, needs `live_mods`): those games run on a JetBrains Runtime, and mods with mixins can be
    /// added live too (their mixins are applied to the classes the game already loaded).
    pub live_mixins: bool,
    /// VR mode (game/vr.rs `before_launch`, on by default): while a VR runtime runs, every instance started gets VR
    /// (Resin VR added or turned on; a vanilla one starts with Fabric for it); without one, its VR mod is turned off so
    /// the game starts on the monitor.
    pub vr_mode: bool,
    /// Safety Mode's sandbox (game/sandbox, off by default while it's experimental): games start in a Windows
    /// AppContainer that can use the instance, the game's own files and the network, and not the rest of the PC.
    /// An instance can choose its own (`Instance::sandbox`).
    pub safety_sandbox: bool,
    /// Safety Mode's mod scan (content/scan.rs) runs on its own after installs and before every launch (on by
    /// default); off, jars are only scanned when the player presses Scan.
    pub safety_auto_scan: bool,
    /// Folders every sandboxed game may use besides its own (Settings → Safety Mode → Folders games can use).
    pub safety_folders: Vec<String>,
    /// Sandboxed games get a stand-in for the Minecraft sign-in token (game/sandbox/token.rs); the launcher swaps the
    /// real one in for Mojang's sign-in servers only, so a mod can't send it anywhere (beta, off by default).
    pub safety_hide_token: bool,
    /// Windows was asked once (UAC) to let sandboxed games reach this PC (localhost); not asked again after a no.
    pub safety_loopback_asked: bool,
    /// Controller detection (renderer controllerAuto.ts, on by default): a game started with a controller connected gets
    /// a controller mod, turned off again once no controller is connected. Off: only in controller mode.
    pub auto_controller: bool,
    pub java_path: String,
    pub auto_java: bool,
    /// "keep" | "minimize" | "hide"
    pub on_launch: String,
    pub game_width: u32,
    pub game_height: u32,
    /// The in-game mod store's hotkey (overlay.rs), such as "Ctrl+Shift+M"; empty: no in-game store.
    pub overlay_key: String,
    /// Overrides the Client ID built into the app (advanced; not shown in the UI).
    pub ms_client_id: String,
    /// Overrides the CurseForge key built into the app (advanced; not shown in the UI).
    pub curseforge_key: String,
    pub concurrency: usize,
    pub show_snapshots: bool,
    /// Install a new ResinCraft version by itself when the launcher starts (Settings → Updates).
    pub auto_update: bool,
    /// Install a found update in the background without asking, as soon as no game or hosted server is running
    /// (Settings → Updates).
    pub silent_update: bool,
    /// "stable", "beta" (pre-releases too) or "dev" (the relay's Dev builds, for invited accounts; Settings → Updates).
    pub update_channel: String,
    /// FreeMcHosting on the Servers page (fmch/): on by default since 2.2.1 (Settings → About turns it off). Saved as
    /// `fmch`: the beta's `fmchPreview`, off unless the player turned it on, isn't read, so everyone starts with it on.
    pub fmch: bool,
    /// Closing the window keeps ResinCraft running in the system tray (hosted servers, the Discord bot and
    /// downloads go on); Quit is in the tray icon's menu (Settings → Appearance).
    pub tray: bool,
    /// Out of sight for a while (in the tray, or hidden while a game runs), the window closes completely and
    /// WebView2's ~200 MB go back to Windows; it opens again in a second when it's wanted (Settings → Appearance).
    /// While it's used, its page runs at WebView2's low memory level too (`webview::lean_in_use`), and the launcher is
    /// kept under a memory budget (`webview::watch_budget`).
    pub free_memory_hidden: bool,
    /// When the same mod is on Modrinth and CurseForge: "ask" | "modrinth" | "curseforge" (Settings → Downloads,
    /// or "Don't ask again" in the duplicate dialog).
    pub preferred_mod_source: String,
    /// Folders besides Downloads where files for Download all are looked for (a browser that saves elsewhere).
    pub watch_folders: Vec<String>,
    /// Look for newer versions of installed modpacks (and instances changed since a server synced) at start and every
    /// few hours (Settings → Updates).
    pub auto_check_packs: bool,
    /// A RAM card on Home: the launcher, running games and servers, the PC (Settings → Appearance; off by default).
    pub show_memory_on_home: bool,
    /// Discord Rich Presence while a game runs (only in builds with a Discord app ID).
    pub discord_presence: bool,
    /// Use a game controller in the launcher (gamepad.ts; on by default).
    pub gamepad: bool,
    /// Rich Presence names the server joined; off by default, the address can be private.
    pub discord_show_server: bool,
    /// Rich Presence shows "In the launcher" while ResinCraft is open and no game runs (on by default).
    pub discord_in_launcher: bool,
    /// Which changed defaults this file has had applied (see `upgrade`). Missing in older files, so 0.
    #[serde(default)]
    pub defaults_version: u32,
    /// Environment variables for every game (an instance's own win; Settings → Commands).
    pub env: Vec<EnvVar>,
    /// Pre-launch, wrapper and post-exit commands for instances without their own (Settings → Commands).
    pub commands: LaunchCommands,
    /// Before sharing groups (2.1.1): game settings shared by every instance that didn't choose. Now only read by
    /// `upgrade`, which keeps the instances from then sharing (see `sync_legacy_until`); always off afterwards.
    pub sync_settings: bool,
    /// Sharing groups for game settings (player/settingsync.rs): instances in the same group share them. The first
    /// group, `main`, always exists; it's listed here only once renamed. An instance shares nothing until it's put in one.
    pub sync_groups: Vec<SyncGroup>,
    /// Instances made before this time (ms) that never chose share in `main`: they did when sharing was one switch
    /// for every instance. 0: none.
    pub sync_legacy_until: i64,
    /// With it: the server list, command history and creative hotbars are shared too.
    pub sync_servers: bool,
    pub sync_command_history: bool,
    pub sync_hotbars: bool,
}

/// A sharing group for game settings (Settings → Sync game settings).
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct SyncGroup {
    pub id: String,
    /// Empty for `main` until it's renamed: the UI shows its own name for it then.
    pub name: String,
}

pub fn total_memory_mb() -> u64 {
    let mut sys = sysinfo::System::new();
    sys.refresh_memory();
    sys.total_memory() / 1024 / 1024
}

impl Default for Settings {
    fn default() -> Self {
        let total = total_memory_mb() as u32;
        Settings {
            theme: "dark".into(),
            seasonal_themes: true,
            season_off: String::new(),
            snowfall: true,
            custom_css: String::new(),
            custom_themes: Vec::new(),
            auto_backup: true,
            auto_backup_minutes: 30,
            auto_backup_keep: 3,
            remote_control: false,
            mcp: false,
            mcp_port: 0,
            mcp_play: false,
            mcp_play_servers: Vec::new(),
            remote_full_control: false,
            language: "system".into(),
            // A quarter of system RAM, kept between 2 GB and 6 GB, suits most packs.
            memory_mb: ((total / 4 / 512) * 512).clamp(2048, 6144),
            auto_memory: true,
            jvm_args: String::new(),
            optimized_flags: true,
            use_zgc: false,
            friends_offline: false,
            friends_join: true,
            live_mods: false,
            live_mixins: false,
            vr_mode: true,
            safety_sandbox: false,
            safety_auto_scan: true,
            safety_folders: Vec::new(),
            safety_hide_token: false,
            safety_loopback_asked: false,
            auto_controller: true,
            java_path: String::new(),
            auto_java: true,
            on_launch: "minimize".into(),
            game_width: 1280,
            game_height: 720,
            overlay_key: crate::overlay::DEFAULT_KEY.into(),
            ms_client_id: String::new(),
            curseforge_key: String::new(),
            concurrency: 16,
            show_snapshots: false,
            auto_update: false,
            silent_update: false,
            update_channel: "stable".into(),
            fmch: true,
            tray: true,
            free_memory_hidden: true,
            preferred_mod_source: "ask".into(),
            watch_folders: Vec::new(),
            auto_check_packs: true,
            show_memory_on_home: false,
            discord_presence: true,
            gamepad: true,
            discord_show_server: false,
            discord_in_launcher: true,
            defaults_version: DEFAULTS_VERSION,
            env: Vec::new(),
            commands: LaunchCommands::default(),
            sync_settings: false,
            sync_groups: Vec::new(),
            sync_legacy_until: 0,
            sync_servers: true,
            sync_command_history: true,
            sync_hotbars: true,
        }
    }
}

static CACHE: Mutex<Option<Settings>> = Mutex::new(None);

/// Whether closing the window should keep ResinCraft in the tray (read where waiting isn't possible: the close
/// button's handler). Off until settings were read once.
pub fn tray_on() -> bool {
    CACHE.lock().unwrap().as_ref().is_some_and(|s| s.tray)
}

/// The in-game mod store's hotkey, read where waiting isn't possible (its keyboard thread); None until settings were
/// read once.
pub fn overlay_key() -> Option<String> {
    CACHE.lock().unwrap().as_ref().map(|s| s.overlay_key.clone())
}

/// Whether a hidden window may close to free its memory (before the settings are read: yes).
pub fn free_memory_hidden() -> bool {
    CACHE.lock().unwrap().as_ref().is_none_or(|s| s.free_memory_hidden)
}

/// A setting override if present, else the value compiled in by build.rs, else a runtime env var.
fn key_or_builtin(overridden: &str, builtin: Option<&'static str>, env: &str) -> String {
    let v = overridden.trim();
    if !v.is_empty() {
        return v.to_string();
    }
    builtin.map(str::to_string).or_else(|| std::env::var(env).ok()).unwrap_or_default().trim().to_string()
}

/// The Azure Client ID used for Microsoft sign-in ("" if this build has none).
pub async fn ms_client_id() -> String {
    key_or_builtin(&get().await.ms_client_id, option_env!("RESINCRAFT_MS_CLIENT_ID"), "RESINCRAFT_MS_CLIENT_ID")
}

/// A CurseForge API key of the player's own (the setting, or `RESINCRAFT_CURSEFORGE_KEY` while developing); "" for
/// none. Builds carry no CurseForge key: without one of the player's own, CurseForge calls go through ResinCraft
/// Relay, which holds the key (`content::curseforge::cf_raw`).
pub async fn curseforge_key() -> String {
    key_or_builtin(&get().await.curseforge_key, None, "RESINCRAFT_CURSEFORGE_KEY")
}

/// Until when (Unix seconds) the relay is known not to ask CurseForge for launchers: it has no CurseForge key, or is
/// from before it could (`content::curseforge::cf_raw` notices).
static CF_RELAY_OFF_UNTIL: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);

/// The relay said it can't ask CurseForge: hide CurseForge for half an hour, then try the relay again.
pub fn curseforge_relay_off() {
    CF_RELAY_OFF_UNTIL.store(super::fsutil::now_ms() / 1000 + 30 * 60, std::sync::atomic::Ordering::Relaxed);
}

/// CurseForge can be used: with the player's own key, or through ResinCraft Relay unless it said it can't.
pub async fn curseforge_available() -> bool {
    !curseforge_key().await.is_empty()
        || (crate::server::relay::settings().is_some() && CF_RELAY_OFF_UNTIL.load(std::sync::atomic::Ordering::Relaxed) <= super::fsutil::now_ms() / 1000)
}

/// MineSkin API key for the online skin search ("" if this build has none; the search still works, with lower limits).
pub fn mineskin_key() -> String {
    key_or_builtin("", option_env!("RESINCRAFT_MINESKIN_KEY"), "RESINCRAFT_MINESKIN_KEY")
}

/// Settings as the UI may see them: the service keys never leave the engine.
pub fn redacted(mut s: Settings) -> Settings {
    s.ms_client_id.clear();
    s.curseforge_key.clear();
    s
}

/// Bumped when a default changes in a way that should also reach existing settings files, once.
const DEFAULTS_VERSION: u32 = 3;

/// Applies the default changes a settings file from an older version hasn't had yet. Returns whether anything changed.
fn upgrade(s: &mut Settings) -> bool {
    let from = s.defaults_version;
    if from >= DEFAULTS_VERSION {
        return false;
    }
    // 1: "In the launcher" on Discord became on by default (1.2.4 rebuild); before, settings files saved it as off.
    if from < 1 {
        s.discord_in_launcher = true;
    }
    // 2: sharing groups, and new instances share nothing until they're put in one. Instances that shared through the
    // old switch keep sharing, in the first group.
    if from < 2 && s.sync_settings {
        s.sync_legacy_until = super::fsutil::now_ms();
        s.sync_settings = false;
    }
    // 3: "Keep running in the system tray" became on by default (2.1.3); before, settings files saved it as off.
    if from < 3 {
        s.tray = true;
    }
    s.defaults_version = DEFAULTS_VERSION;
    true
}

pub async fn get() -> Settings {
    if let Some(s) = CACHE.lock().unwrap().clone() {
        return s;
    }
    // Missing fields fall back to defaults thanks to #[serde(default)].
    let file = paths::settings_file();
    let mut s: Settings = read_json(&file).await.unwrap_or_default();
    if upgrade(&mut s) && file.exists() {
        let _ = write_json(&file, &s).await;
    }
    *CACHE.lock().unwrap() = Some(s.clone());
    s
}

/// How many files download at once: Settings → Downloads → Parallel downloads.
pub async fn parallel_downloads() -> usize {
    get().await.concurrency.clamp(1, 64)
}

/// Merges a partial settings object (as sent by the UI) and saves.
pub async fn set(patch: Value) -> Result<Settings> {
    let mut current = serde_json::to_value(get().await)?;
    if let (Value::Object(cur), Value::Object(p)) = (&mut current, patch) {
        for (k, v) in p {
            cur.insert(k, v);
        }
    }
    let s: Settings = serde_json::from_value(current)?;
    crate::game::commands::check_env(&s.env)?;
    write_json(&paths::settings_file(), &s).await?;
    let lean_changed = CACHE.lock().unwrap().as_ref().is_some_and(|old| old.free_memory_hidden != s.free_memory_hidden);
    *CACHE.lock().unwrap() = Some(s.clone());
    if lean_changed {
        // Turned on or off from Settings, so the window is in use: its level for that changes at once.
        crate::webview::set_low_memory(false);
    }
    crate::tray::sync(s.tray);
    crate::remote::sync(s.remote_control);
    crate::mcp::sync(s.mcp, s.mcp_port);
    Ok(s)
}

/// Settings → Reset settings: every setting back to its default. The player's own themes stay (they're things they
/// made, not settings), and so do the hidden service-key overrides, which the UI never shows.
pub async fn reset() -> Result<Settings> {
    let old = get().await;
    let s = Settings { custom_themes: old.custom_themes, ms_client_id: old.ms_client_id, curseforge_key: old.curseforge_key, ..Settings::default() };
    write_json(&paths::settings_file(), &s).await?;
    *CACHE.lock().unwrap() = Some(s.clone());
    crate::tray::sync(s.tray);
    crate::remote::sync(s.remote_control);
    Ok(s)
}

#[cfg(test)]
mod defaults_tests {
    use super::*;

    #[test]
    fn older_files_get_in_launcher_switched_on_once() {
        // A 1.2.3 file: the field written as off, no defaultsVersion.
        let mut old: Settings = serde_json::from_str(r#"{"discordInLauncher": false, "theme": "dark"}"#).unwrap();
        assert_eq!(old.defaults_version, 0);
        assert!(upgrade(&mut old));
        assert!(old.discord_in_launcher);
        // Turned off again afterwards: that choice stays.
        old.discord_in_launcher = false;
        let saved: Settings = serde_json::from_str(&serde_json::to_string(&old).unwrap()).unwrap();
        let mut again = saved;
        assert!(!upgrade(&mut again));
        assert!(!again.discord_in_launcher);
        // New installs start on.
        assert!(Settings::default().discord_in_launcher);
    }

    #[test]
    fn freemchosting_is_on_even_where_the_beta_saved_it_off() {
        let old: Settings = serde_json::from_str(r#"{"fmchPreview": false, "theme": "dark"}"#).unwrap();
        assert!(old.fmch, "the beta's switch isn't read");
        let off: Settings = serde_json::from_str(r#"{"fmch": false}"#).unwrap();
        assert!(!off.fmch, "turned off since 2.2.1: stays off");
        assert!(Settings::default().fmch);
    }

    #[test]
    fn older_files_get_the_tray_switched_on_once() {
        // A 2.1.2 file: the tray written as off.
        let mut old: Settings = serde_json::from_str(r#"{"tray": false, "defaultsVersion": 2}"#).unwrap();
        assert!(upgrade(&mut old));
        assert!(old.tray);
        // Turned off again afterwards: that choice stays.
        old.tray = false;
        let mut again: Settings = serde_json::from_str(&serde_json::to_string(&old).unwrap()).unwrap();
        assert!(!upgrade(&mut again));
        assert!(!again.tray);
        assert!(Settings::default().tray);
    }
}
