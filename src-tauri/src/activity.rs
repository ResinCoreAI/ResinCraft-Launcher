//! Friends' activity, like Discord's: when a game starts and stops, ResinCraft Relay hears what was played
//! (`POST /api/chat/activity`), and the player's friends see it on the Inbox's Friends page with a tag (New Player,
//! Returning, a streak), which the relay works out. Only what is shown goes: the pack's name and its picture on the web,
//! its Minecraft version and loader, its Modrinth or CurseForge project (so a friend can open it in Discover), and a
//! server only when it has a public name (never an IP address or a home network's name). Nothing is sent without a
//! relay and a Microsoft account; the relay keeps it from friends when the player turns "Share what I play" off or
//! shows as Invisible.

use serde_json::{json, Value};

use crate::core::types::{Instance, LoaderType};
use crate::game::launch::Target;

/// The game started: tell the relay, without holding up the launch.
pub fn started(inst: &Instance, target: Option<&Target>) {
    let body = play(inst, target);
    tauri::async_runtime::spawn(async move {
        let _ = send(body).await;
    });
}

/// The game ended.
pub fn stopped(inst: &Instance) {
    let body = json!({ "action": "stop", "key": key_of(inst) });
    tauri::async_runtime::spawn(async move {
        let _ = send(body).await;
    });
}

async fn send(body: Value) -> anyhow::Result<()> {
    if crate::server::relay::settings().is_none() || crate::player::accounts::active_microsoft_account().await.is_none() {
        return Ok(());
    }
    if let Err(e) = crate::chat::call("POST", "/api/chat/activity", Some(body)).await {
        eprintln!("[activity] the relay didn't take it: {e:#}");
    }
    Ok(())
}

/// What a start sends.
fn play(inst: &Instance, target: Option<&Target>) -> Value {
    let (source, project) = project_of(inst);
    let name = inst.modpack.as_ref().map(|m| m.name.trim()).filter(|n| !n.is_empty()).unwrap_or(inst.name.trim());
    json!({
        "action": "start",
        "key": key_of(inst),
        "name": name.chars().filter(|c| !c.is_control()).take(80).collect::<String>(),
        "icon": inst.icon_url.as_deref().filter(|u| u.starts_with("https://") && u.len() <= 300).unwrap_or(""),
        "mc": inst.mc_version.chars().take(20).collect::<String>(),
        "loader": loader_name(&inst.loader),
        "source": source,
        "project": project,
        "server": target.and_then(public_server).unwrap_or_default(),
    })
}

/// The pack's Discover link: ("modrinth" | "curseforge", its id), or ("", "") for anything else.
fn project_of(inst: &Instance) -> (&'static str, String) {
    let Some(id) = inst.modpack.as_ref().and_then(|m| m.project_id.as_deref()).map(str::trim).filter(|i| !i.is_empty()) else { return ("", String::new()) };
    let plain = |s: &str| !s.is_empty() && s.len() <= 64 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    match id.split_once(':') {
        Some(("cf", n)) if plain(n) => ("curseforge", n.to_string()),
        // atl:, ftb:, technic: and others have no Discover page to open.
        Some(_) => ("", String::new()),
        None if plain(id) => ("modrinth", id.to_string()),
        None => ("", String::new()),
    }
}

/// The same pack keeps the same key, so the relay can tell a first play from a return: its project, or vanilla's
/// version, or else a fingerprint of the instance's name.
fn key_of(inst: &Instance) -> String {
    let (source, project) = project_of(inst);
    let key = if !project.is_empty() {
        format!("{}:{}", if source == "curseforge" { "cf" } else { "mr" }, project.to_ascii_lowercase())
    } else if inst.modpack.is_none() && matches!(inst.loader, LoaderType::Vanilla) {
        format!("vanilla:{}", inst.mc_version.to_ascii_lowercase())
    } else {
        // FNV-1a: the same name gives the same key on every PC, and nothing of the name is sent this way.
        let mut h: u64 = 0xcbf29ce484222325;
        for b in inst.name.trim().to_lowercase().bytes() {
            h ^= b as u64;
            h = h.wrapping_mul(0x100000001b3);
        }
        format!("custom:{h:016x}")
    };
    key.chars().filter(|c| c.is_ascii_alphanumeric() || ":._-".contains(*c)).take(80).collect()
}

fn loader_name(l: &LoaderType) -> String {
    serde_json::to_value(l).ok().and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default().chars().take(20).collect()
}

/// A server's public name, like `play.example.net` (its port left out): never an IP address, `localhost` or a name only
/// a home network knows, which could tell friends where someone lives.
fn public_server(target: &Target) -> Option<String> {
    let Target::Server(addr) = target else { return None };
    let host = addr.trim().rsplit_once(':').filter(|(_, p)| p.bytes().all(|b| b.is_ascii_digit())).map_or(addr.trim(), |(h, _)| h);
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    let local = ["localhost", ".local", ".lan", ".home", ".internal", ".localdomain"];
    let named = host.contains('.') && host.parse::<std::net::IpAddr>().is_err() && host.bytes().any(|b| b.is_ascii_alphabetic());
    let ok = named && !local.iter().any(|l| host == l.trim_start_matches('.') || host.ends_with(l)) && host.len() <= 80 && host.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-');
    ok.then_some(host)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::types::ModpackRef;

    fn inst(name: &str, pack: Option<&str>, loader: LoaderType) -> Instance {
        let mut i: Instance = serde_json::from_value(json!({ "id": "a", "name": name, "mcVersion": "1.21.1", "loader": "vanilla", "color": "#fff", "createdAt": 0 })).unwrap();
        i.loader = loader;
        i.modpack = pack.map(|p| ModpackRef { project_id: Some(p.into()), version_id: None, name: format!("{name} pack") });
        i
    }

    #[test]
    fn keys_and_links_come_from_the_pack() {
        assert_eq!(key_of(&inst("x", Some("cf:925200"), LoaderType::Fabric)), "cf:925200");
        assert_eq!(project_of(&inst("x", Some("cf:925200"), LoaderType::Fabric)), ("curseforge", "925200".into()));
        assert_eq!(key_of(&inst("x", Some("AANobbMI"), LoaderType::Fabric)), "mr:aanobbmi");
        assert_eq!(project_of(&inst("x", Some("ftb:79"), LoaderType::Forge)), ("", String::new()));
        assert_eq!(key_of(&inst("Survival", None, LoaderType::Vanilla)), "vanilla:1.21.1");
        let a = key_of(&inst("My World", None, LoaderType::Fabric));
        assert!(a.starts_with("custom:") && a == key_of(&inst(" my world ", None, LoaderType::Fabric)) && !a.contains("world"));
    }

    #[test]
    fn only_public_server_names_are_shared() {
        let s = |a: &str| public_server(&Target::Server(a.into()));
        assert_eq!(s("Play.Example.net:25565"), Some("play.example.net".into()));
        assert_eq!(s("mc.hypixel.net"), Some("mc.hypixel.net".into()));
        for private in ["192.168.1.20:25565", "127.0.0.1", "localhost:25565", "minecraft.local", "pc.lan", "[::1]:25565", "server", "10.0.0.5"] {
            assert_eq!(s(private), None, "{private}");
        }
        assert_eq!(public_server(&Target::World("New World".into())), None);
    }

    #[test]
    fn a_start_sends_only_whats_shown() {
        let mut i = inst("Cozy", Some("cf:1"), LoaderType::Fabric);
        i.icon_url = Some("https://media.forgecdn.net/x.png".into());
        let v = play(&i, Some(&Target::Server("192.168.0.2".into())));
        assert_eq!(v["name"], "Cozy pack");
        assert_eq!(v["icon"], "https://media.forgecdn.net/x.png");
        assert_eq!(v["server"], "");
        assert_eq!(v["loader"], "fabric");
        i.icon_url = Some("C:\\Users\\me\\icon.png".into());
        assert_eq!(play(&i, None)["icon"], "");
    }
}
