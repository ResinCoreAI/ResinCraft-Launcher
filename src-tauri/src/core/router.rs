//! The single `ipc(channel, args)` entry point the UI calls, routed to each feature group.
//! Channel names match the UI's API (see src/shared/bridge.ts).

use anyhow::{bail, Context, Result};
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;

/// Positional arguments from the UI. Missing trailing arguments read as `null` (fine for `Option<T>`).
pub struct Args(Vec<Value>);

impl Args {
    pub fn new(v: Vec<Value>) -> Self {
        Args(v)
    }
    pub fn get<T: DeserializeOwned>(&self, i: usize) -> Result<T> {
        let v = self.0.get(i).cloned().unwrap_or(Value::Null);
        serde_json::from_value(v).with_context(|| format!("Argument {} is invalid", i + 1))
    }
    pub fn raw(&self, i: usize) -> Value {
        self.0.get(i).cloned().unwrap_or(Value::Null)
    }
}

/// Serialises a handler's return value.
pub fn json<T: Serialize>(v: T) -> Result<Value> {
    Ok(serde_json::to_value(v)?)
}

/// For handlers that return nothing.
pub fn done() -> Result<Value> {
    Ok(Value::Null)
}

pub async fn dispatch(channel: &str, args: Args) -> Result<Value> {
    let group = channel.split(':').next().unwrap_or_default();
    match (group, channel) {
        (_, "instances:launch" | "instances:kill" | "instances:restart" | "instances:restartStates" | "instances:running" | "instances:runs" | "instances:crashFix" | "instances:crashUndo" | "instances:crashCheck" | "instances:bisect" | "instances:reinstall") => crate::game::handle(channel, args).await,
        ("app" | "settings" | "instances" | "screen", _) => crate::app_cmds::handle(channel, args).await,
        ("versions" | "java", _) => crate::game::handle(channel, args).await,
        // Instance → Settings → Play in VR: which VR runtimes this PC has (game/vr.rs).
        ("vr", _) => crate::game::vr::handle(channel, args).await,
        // Whether a controller is plugged in, asked of the system (game/gamepad.rs).
        ("gamepad", _) => crate::game::gamepad::handle(channel, args).await,
        ("optifine", _) => crate::game::optifine::handle(channel, args).await,
        // Settings → Safety Mode's sandbox: whether it works here, the localhost exemption, allowed folders.
        ("safety", _) => crate::game::sandbox::handle(channel, args).await,
        ("content", _) => {
            // A shared instance's mods changed by the launcher go to the other players at once (sharing::touched).
            let touched = matches!(
                channel,
                "content:install" | "content:installMany" | "content:installFromLink" | "content:toggle" | "content:remove" | "content:update" | "content:updateMany" | "content:changeVersion" | "content:boostInstall" | "content:boostRemove"
            )
            .then(|| args.get::<String>(0).ok())
            .flatten();
            let out = crate::content::handle(channel, args).await;
            if let (Ok(_), Some(id)) = (&out, touched) {
                crate::sharing::touched(&id);
            }
            out
        }
        ("server", _) => crate::server::handle(channel, args).await,
        ("migrate", _) => crate::migrate::handle(channel, args).await,
        ("files", _) => crate::files::handle(channel, args).await,
        ("update", _) => crate::updater::handle(channel, args).await,
        ("remote", _) => crate::remote::handle(channel, args).await,
        ("remoteView", _) => crate::remoteview::handle(channel, args).await,
        ("storage", _) => crate::core::storage::handle(channel, args).await,
        ("accounts" | "skins" | "notes" | "worlds" | "servers" | "quickjoin" | "screenshots", _) => crate::player::handle(channel, args).await,
        ("bedrock", _) => crate::player::bedrock::handle(channel, args).await,
        // Custom capes on ResinCraft Relay, for Accounts → Manage → Cape (player/capes.rs).
        ("capes", _) => crate::player::capes::handle(channel, args).await,
        ("friends", _) => crate::friends::handle(channel, args).await,
        ("mail", _) => crate::mail::handle(channel, args).await,
        ("chat", _) => crate::chat::handle(channel, args).await,
        ("horizon", _) => crate::player::horizon::handle(channel, args).await,
        ("backup", _) => crate::core::backup::handle(channel, args).await,
        // Sending chosen mods, packs, shaders and worlds in chat, and taking them in (content/send.rs).
        ("share", _) => crate::content::send::handle(channel, args).await,
        // Discover → My projects: posting to ResinCraft Relay (content/community.rs).
        ("community", _) => crate::content::community::handle(channel, args).await,
        // Shared instances kept the same between friends, with roles (sharing/).
        ("sharedInst", _) => crate::sharing::handle(channel, args).await,
        // Files of a shared instance only some roles or players get (sharing/locks.rs).
        ("shareLocks", _) => crate::sharing::locks::handle(channel, args).await,
        // Share links for shared instances: a share code as a link, and its card (sharing/links.rs).
        ("shareLinks", _) => crate::sharing::links::handle(channel, args).await,
        // Crash reports to a shared instance's or a pack server's owner (sharing/ownerreports.rs).
        ("ownerReports", _) => crate::sharing::ownerreports::handle(channel, args).await,
        // The tray menu's recent games (tray.rs).
        ("tray", _) => crate::tray::handle(channel, args).await,
        // A shared instance's server page, news, the public instances list and owner tools (sharing/page.rs).
        ("sharePage", _) => crate::sharing::page::handle(channel, args).await,
        // The in-game mod store over a running game (overlay.rs).
        ("overlay", _) => crate::overlay::handle(channel, args).await,
        // Streamers' Twitch and YouTube chat and alerts (stream/).
        ("stream", _) => crate::stream::handle(channel, args).await,
        // Clips (beta): the replay buffer and the clips folder (clips/).
        ("clips", _) => crate::clips::handle(channel, args).await,
        // ResinCraft Client: Resin HUD and Resin Tweaks for every game, and their settings (client/).
        ("client", _) => crate::client::handle(channel, args).await,
        // FreeMcHosting servers, behind the fmchPreview setting (fmch/).
        ("fmch", _) => crate::fmch::handle(channel, args).await,
        _ => bail!("Unknown request: {channel}"),
    }
}

#[cfg(test)]
mod tests {
    /// Every request group the UI uses (src/shared/bridge.ts) has a route above, so none ends as "Unknown request".
    #[test]
    fn every_ui_request_group_is_routed() {
        let bridge = include_str!("../../../src/shared/bridge.ts");
        let router = include_str!("router.rs");
        let routes = &router[..router.find("#[cfg(test)]").unwrap_or(router.len())];
        let mut missing = Vec::new();
        for part in bridge.split("fn('").skip(1) {
            let Some(group) = part.split(':').next() else { continue };
            if !routes.contains(&format!("\"{group}\"")) && !missing.contains(&group) {
                missing.push(group);
            }
        }
        assert!(missing.is_empty(), "request groups without a route: {missing:?}");
    }
}
