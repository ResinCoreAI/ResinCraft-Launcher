//! Resin Stream Actions: an extension for ResinCraft Launcher. Twitch, YouTube and TikTok events (from ResinCraft's
//! event feed) run Minecraft commands in the streamer's game or hosted server, by the streamer's rules.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod rules;

fn main() {
    tauri::Builder::default()
        .setup(|a| {
            app::start(a.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![app::state, app::save_settings, app::presets, app::try_rule, app::clear_queue, app::clear_log])
        .run(tauri::generate_context!())
        .expect("Resin Stream Actions couldn't start");
}
