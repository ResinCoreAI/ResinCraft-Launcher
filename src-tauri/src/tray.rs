//! The system tray icon for tray mode (Settings → Appearance): closing the window keeps ResinCraft running in the
//! background (hosted servers, the Discord bot, downloads), and the icon brings the window back or quits.
//! The icon only shows while tray mode is on. Its menu lists the instances played last (newest first) above Open and
//! Quit: one starts like its Play button, and the window comes back only when the start has something to ask or
//! went wrong.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use anyhow::{bail, Result};
use serde_json::{json, Value};
use tauri::menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

use crate::core::types::Instance;
use crate::core::Args;

const ID: &str = "main";
/// How many instances the menu lists.
const RECENT: usize = 5;
/// A menu item that starts an instance: this, then its id.
const PLAY: &str = "play:";

static QUITTING: AtomicBool = AtomicBool::new(false);
/// Whether tray mode is on, as [`sync`] last heard. The setting is read at start on another task, which can finish
/// before [`build`] made the icon: the icon then shows as soon as it's made, instead of staying hidden.
static WANTED: AtomicBool = AtomicBool::new(false);

/// Whether the player chose Quit (the window's close then really closes).
pub fn quitting() -> bool {
    QUITTING.load(Ordering::SeqCst)
}

/// Quits for real (tray mode would otherwise only hide the window), e.g. so the uninstaller can run.
pub fn quit(app: &AppHandle) {
    QUITTING.store(true, Ordering::SeqCst);
    app.exit(0);
}

/// Before the updater starts the installer and exits: the window and the tray icon go away at once, so nothing looks
/// left open while the old process finishes (installer/hooks.nsh waits for it, and stops it if it hangs).
pub fn leave_for_update(app: &AppHandle) {
    use tauri::Manager;
    QUITTING.store(true, Ordering::SeqCst);
    if let Some(tray) = app.tray_by_id(ID) {
        let _ = tray.set_visible(false);
    }
    for window in app.webview_windows().values() {
        let _ = window.hide();
    }
}

/// Brings the main window back (from the tray, minimised, or behind other windows).
/// True when the window had closed to save memory and is being made again.
pub fn show(app: &AppHandle) -> bool {
    crate::webview::show(app)
}

/// The instances the menu lists: played at least once, on a disk that's connected, newest first; each with its
/// menu text (an `&` would underline the next letter on Windows, so it's doubled).
pub fn recent(list: &[Instance], n: usize) -> Vec<(String, String)> {
    let mut played: Vec<&Instance> = list.iter().filter(|i| i.last_played.is_some() && !i.disk_missing).collect();
    played.sort_by_key(|i| std::cmp::Reverse(i.last_played));
    played
        .into_iter()
        .take(n)
        .map(|i| {
            let name: String = i.name.trim().chars().take(60).collect();
            (i.id.clone(), if name.is_empty() { i.id.clone() } else { name }.replace('&', "&&"))
        })
        .collect()
}

fn menu(app: &AppHandle, recent: &[(String, String)]) -> tauri::Result<Menu<Wry>> {
    let mut items: Vec<Box<dyn IsMenuItem<Wry>>> = Vec::new();
    for (id, name) in recent {
        items.push(Box::new(MenuItem::with_id(app, format!("{PLAY}{id}"), name, true, None::<&str>)?));
    }
    if !recent.is_empty() {
        items.push(Box::new(PredefinedMenuItem::separator(app)?));
    }
    items.push(Box::new(MenuItem::with_id(app, "open", "Open ResinCraft", true, None::<&str>)?));
    items.push(Box::new(MenuItem::with_id(app, "quit", "Quit ResinCraft", true, None::<&str>)?));
    let refs: Vec<&dyn IsMenuItem<Wry>> = items.iter().map(|b| b.as_ref()).collect();
    Menu::with_items(app, &refs)
}

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let menu = menu(app, &[])?;
    let mut tray = TrayIconBuilder::with_id(ID)
        .tooltip("ResinCraft")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id.as_ref() {
            "open" => {
                show(app);
            }
            "quit" => self::quit(app),
            other => {
                if let Some(id) = other.strip_prefix(PLAY) {
                    play(app, id.to_string());
                }
            }
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    let tray = tray.build(app)?;
    let _ = tray.set_visible(WANTED.load(Ordering::SeqCst));
    refresh_soon();
    Ok(())
}

/// Starts an instance from the menu, as its Play button would. With the window there (hidden in the tray or not),
/// the window's own Play does it (TrayPlay.tsx: the controller step, the pack, memory and build prompts), and it
/// comes forward only when one of those asks something or the start fails. With the window closed to save memory, the
/// engine starts it; anything that stops it (a question, an error) opens the window, whose Play then asks.
fn play(app: &AppHandle, id: String) {
    if app.get_webview_window("main").is_some() {
        crate::core::events::emit("trayPlay", json!({ "id": id }));
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if crate::game::launch_as(&id, None, None).await.is_err() {
            let fresh = show(&app);
            crate::openfile::opened(vec![String::new(), format!("--play={id}")], fresh);
        }
    });
}

static GENERATION: AtomicU64 = AtomicU64::new(0);

/// Lists the recent instances again, a moment from now (once for a burst of changes): after a game starts or ends,
/// and when instances change.
pub fn refresh_soon() {
    if crate::core::ctx::app().is_none() {
        return;
    }
    let mine = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(800)).await;
        if GENERATION.load(Ordering::SeqCst) != mine {
            return;
        }
        let Some(app) = crate::core::ctx::app() else { return };
        let Some(tray) = app.tray_by_id(ID) else { return };
        let list = crate::core::instances::list().await.unwrap_or_default();
        if let Ok(m) = menu(app, &recent(&list, RECENT)) {
            let _ = tray.set_menu(Some(m));
        }
    });
}

/// `tray:show`: the window's Play (TrayPlay.tsx) brings it forward when a start from the tray asks something.
pub async fn handle(channel: &str, _args: Args) -> Result<Value> {
    match channel {
        "tray:show" => {
            if let Some(app) = crate::core::ctx::app() {
                show(app);
            }
            Ok(Value::Null)
        }
        _ => bail!("Unknown channel {channel}"),
    }
}

/// Shows the tray icon while tray mode is on (at start, and when the setting changes).
pub fn sync(on: bool) {
    WANTED.store(on, Ordering::SeqCst);
    if let Some(tray) = crate::core::ctx::app().and_then(|a| a.tray_by_id(ID)) {
        let _ = tray.set_visible(on);
    }
    if on {
        refresh_soon();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn inst(id: &str, name: &str, played: Option<i64>, missing: bool) -> Instance {
        let mut i: Instance = serde_json::from_value(json!({ "id": id, "name": name, "mcVersion": "1.21.1", "loader": "vanilla", "color": "#fff", "createdAt": 1 })).unwrap();
        i.last_played = played;
        i.disk_missing = missing;
        i
    }

    #[test]
    fn the_menu_lists_the_instances_played_last() {
        let list = vec![
            inst("a", "Survival", Some(10), false),
            inst("b", "Never played", None, false),
            inst("c", "Mods & More", Some(30), false),
            inst("d", "Unplugged disk", Some(40), true),
            inst("e", "  ", Some(20), false),
            inst("f", "Old", Some(1), false),
        ];
        let got = recent(&list, 3);
        assert_eq!(got, vec![("c".into(), "Mods && More".into()), ("e".into(), "e".into()), ("a".into(), "Survival".into())]);
        assert_eq!(recent(&list, 5).len(), 4, "never played and unplugged ones aren't listed");
        assert!(recent(&[], 5).is_empty());
    }
}
