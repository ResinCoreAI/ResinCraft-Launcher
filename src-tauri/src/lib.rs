//! ResinCraft Launcher: Tauri shell + Rust engine.
//!
//! The React UI talks to the engine through one command, `ipc(channel, args)`, with the channel names
//! from src/shared/bridge.ts. Feature groups:
//! - `app_cmds`: app, settings, instance CRUD
//! - `game`: Minecraft versions, mod loaders, Java, launching
//! - `content`: Modrinth / CurseForge / FTB / ATLauncher / Technic, modpack import & export
//! - `player`: accounts, worlds, servers, screenshots, notes
//! - `server`: hosting Minecraft servers on this computer
//! - `files`: the file manager and text editor for instance and server folders
//! - `friends`: inviting friends into an Open to LAN world with a code
//! - `updater`: checking for and installing new ResinCraft versions
//! - `discord`: Discord Rich Presence for running games
//! - `stream`: streamers' Twitch and YouTube chat and alerts over the game and in OBS
//! - `clips`: the replay buffer (beta): the last seconds of a game saved as a clip with a hotkey

pub mod app_cmds;
pub mod chat;
pub mod client;
pub mod clips;
pub mod content;
pub mod core;
pub mod discord;
pub mod activity;
pub mod files;
pub mod fmch;
pub mod friends;
pub mod game;
pub mod mail;
pub mod mcp;
pub mod migrate;
pub mod openfile;
pub mod overlay;
pub mod player;
pub mod screenshare;
pub mod server;
pub mod sharing;
pub mod remote;
pub mod remote_logins;
pub mod remoteview;
pub mod report;
pub mod status;
pub mod statussite;
pub mod stream;
pub mod tray;
pub mod webview;
pub mod webstorage;
pub mod updater;

use serde_json::Value;
use tauri::Manager;

#[tauri::command]
async fn ipc(channel: String, args: Vec<Value>) -> Result<Value, Value> {
    core::router::dispatch(&channel, core::Args::new(args)).await.map_err(|e| {
        eprintln!("[{channel}] {e:#}");
        // {message, key?, params?}: the UI shows `key` in the player's language (see core::text).
        core::text::error_payload(&e)
    })
}

/// ResinCraft's identity on the taskbar: the same id tauri.conf.json has (`identifier`), which the installer also
/// puts on ResinCraft's own shortcuts.
#[cfg(windows)]
pub(crate) const APP_ID: &str = "ai.resincore.resincraft";

/// Tells Windows which app this process is, before any window exists. Without it, a launcher started from an
/// instance's desktop shortcut (core/shortcut.rs) is taken for that shortcut: its taskbar button wears the
/// instance's icon instead of ResinCraft's, and doesn't sit with a pinned ResinCraft.
#[cfg(windows)]
fn claim_taskbar_identity() {
    use windows::core::HSTRING;
    use windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
    // A Store (MSIX) copy already has its identity from the package; setting another one would split its taskbar
    // button from the pinned Store app.
    if crate::updater::packaged() {
        return;
    }
    // Safety: a plain Win32 call with a string that outlives it. A failure only leaves things as they were.
    let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(APP_ID)) };
}

pub fn run() {
    // The uninstaller's "save your chat history": no window, just the file (chat.rs).
    let args: Vec<String> = std::env::args().collect();
    // Safety Mode's one-time admin step, run elevated by the launcher itself (game/sandbox/windows.rs `setup`).
    #[cfg(windows)]
    if let Some(i) = args.iter().position(|a| a == "--safety-setup") {
        std::process::exit(game::sandbox::windows::elevated_setup(&args[i + 1..]));
    }
    if let Some(i) = args.iter().position(|a| a == "--export-chats") {
        let folder = args.get(i + 1).map(std::path::PathBuf::from).unwrap_or_else(std::env::temp_dir);
        std::process::exit(chat::export_cli(&folder));
    }
    #[cfg(windows)]
    claim_taskbar_identity();
    // Before anything connects: post-quantum TLS key exchange where servers support it (core/net.rs).
    core::net::install_tls_provider();
    tauri::Builder::default()
        // A second start (e.g. while hidden in the tray) brings the running ResinCraft back instead, with the file it was
        // asked to open (a theme, backup or modpack double-clicked in Windows).
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let fresh = tray::show(app);
            openfile::opened(args, fresh);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Clips' videos and thumbnails for the Clips page's player (clips/mod.rs `serve`), read off the UI's thread.
        .register_asynchronous_uri_scheme_protocol("clip", |_ctx, request, responder| {
            std::thread::spawn(move || responder.respond(clips::serve(&request)));
        })
        .setup(|app| {
            let data_dir = core::paths::default_data_dir(app.path().config_dir().ok());
            std::fs::create_dir_all(&data_dir)?;
            core::ctx::init(data_dir, Some(app.handle().clone()));
            openfile::at_start();
            updater::clean_moved_aside();
            // Servers that an update stopped start again by themselves.
            tauri::async_runtime::spawn(server::runtime::resume_after_update());
            // resincraft:// links open this copy. Installed builds only: a test build would take them over.
            #[cfg(all(not(debug_assertions), any(windows, target_os = "linux")))]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                if let Err(e) = app.deep_link().register_all() {
                    eprintln!("[links] couldn't register resincraft:// links: {e}");
                }
            }
            tauri::async_runtime::spawn(discord::init());
            // Play starts with a valid Minecraft token instead of signing in first.
            player::accounts::keep_token_fresh();
            webview::started();
            // Calls and voice messages use the microphone and camera without WebView2's own question.
            webview::allow_own_media();
            tauri::async_runtime::spawn(server::discordbot::init());
            tauri::async_runtime::spawn(remote::init());
            tauri::async_runtime::spawn(mcp::init());
            tauri::async_runtime::spawn(core::autobackup::init());
            tauri::async_runtime::spawn(content::scan::check_pc_later());
            tauri::async_runtime::spawn(player::worlds::return_lent_worlds());
            tauri::async_runtime::spawn(server::clientfiles::init());
            tauri::async_runtime::spawn(server::listing::watch_joins());
            // Reads the settings once, so the close button knows about tray mode.
            tauri::async_runtime::spawn(async {
                tray::sync(core::settings::get().await.tray);
            });
            // The in-game mod store's hotkey, while a game runs.
            overlay::init();
            // "AI playing" over a Horizon game while an assistant plays it.
            game::agent_badge::init();
            // Streamers' chat and alerts: the connections, the OBS page and the panel over the game.
            stream::init();
            // Clips (beta): the replay buffer while a game runs, and its hotkey.
            clips::init();
            tray::build(app.handle())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![ipc])
        .build(tauri::generate_context!())
        .expect("error while running ResinCraft")
        .run(|app, event| {
            // Tray mode: the close button hides the window; ResinCraft goes on in the background.
            // Looked at again (from the tray, the taskbar, or after another program): the memory level for using it;
            // left for another program: little memory (see `webview::focus_changed`).
            if let tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Focused(focused), .. } = &event {
                if label == "main" {
                    webview::focus_changed(*focused);
                }
                if label == overlay::LABEL {
                    overlay::focus_changed(*focused);
                }
            }
            if let tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::CloseRequested { api, .. }, .. } = &event {
                // The in-game store (Alt+F4) closes like with its hotkey: hidden, the game back in front.
                if label == overlay::LABEL {
                    api.prevent_close();
                    overlay::close(true);
                    return;
                }
                // Only the launcher itself goes to the tray; other windows (sign-in, relay dashboard) really close.
                if label == "main" && core::settings::tray_on() && !tray::quitting() {
                    api.prevent_close();
                    if let Some(w) = app.get_webview_window(label) {
                        let _ = w.hide();
                    }
                    webview::hidden();
                    return;
                }
            }
            // The window closed to save memory: ResinCraft goes on (tray, hosted servers, the game) until it's opened again.
            if let tauri::RunEvent::ExitRequested { api, code: None, .. } = &event {
                if webview::unloaded() {
                    api.prevent_exit();
                    return;
                }
            }
            // Hosted servers would otherwise keep running (and holding their port) after the launcher closes.
            if let tauri::RunEvent::Exit = event {
                discord::shutdown();
                tauri::async_runtime::block_on(friends::shutdown());
                tauri::async_runtime::block_on(server::runtime::shutdown_all(std::time::Duration::from_secs(20)));
            }
        });
}

#[cfg(all(test, windows))]
mod taskbar_identity {
    #[test]
    fn app_id_is_the_configured_identifier() {
        let conf = include_str!("../tauri.conf.json");
        assert!(conf.contains(&format!("\"identifier\": \"{}\"", super::APP_ID)), "APP_ID must match tauri.conf.json's identifier");
    }
}
