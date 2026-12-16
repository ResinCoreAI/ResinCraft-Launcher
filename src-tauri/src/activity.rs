//! Friends' activity, like Discord's: when a game starts and stops, ResinCraft Relay hears what was played
//! (`POST /api/chat/activity`), and the player's friends see it in chat (the chat's header, the friends list, the
//! profile card and the Friends page) with a tag (New Player, Returning, a streak), which the relay works out.
//!
//! While the game runs, friends see what's going on now: the instance (and its modpack, Minecraft version and loader),
//! how many mods it has with a few of their names, and where the player is: on a server, in singleplayer (never the
//! world's name) or on the title screen. The game's log says when that changes ("Connecting to host, port", a world
//! opening or closing, as `game/rejoin.rs` reads it), and an `update` goes to the relay a moment later, which wakes
//! friends' chat syncs. A server goes only when it has a public name (never an IP address or a home network's name);
//! the relay also leaves out servers it hosts that aren't on its server list.
//!
//! Only what is shown goes: the pack's name and its picture on the web, its versions, its Modrinth or CurseForge
//! project (so a friend can open it in Discover), the mods' names. Nothing at all is sent while "Share what I play" is
//! off (Settings → Voice & chat), and no server while "Show the server I'm on" is off; both live on the relay with the
//! account, and the launcher keeps what the relay last said (every chat sync carries them).
//!
//! While the player invites friends into a world opened to LAN (friends/mod.rs) and lets friends join without the code
//! (Settings `friends_join`), the invite code goes with the game's play (`{action: "join", key, code}`), so friends see
//! Join next to it; it's taken back (`""`) when the invite ends, and the relay drops it when the game stops.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};

use crate::core::types::{ContentItem, ContentKind, Instance, LoaderType};
use crate::game::launch::Target;

/// How long a move in the game waits before it's sent, so passing through a lobby or a quick rejoin is one update.
const SETTLE: Duration = Duration::from_secs(3);
/// The most mod names sent (the relay keeps as many).
const MOD_NAMES: usize = 12;

/// The account's two switches, as the relay last said them.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Privacy {
    /// "Share what I play".
    share: bool,
    /// "Show the server I'm on".
    server: bool,
}

/// Where in the game the player is.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
enum Place {
    #[default]
    Menu,
    /// The address as the log or the launch had it ("host" or "host:port").
    Server(String),
    World,
}

/// A running game, as friends are told about it.
struct Run {
    key: String,
    /// The start's fields, without where the player is.
    body: Value,
    place: Place,
    /// Bumped on every move, so only the last of quick moves is sent.
    moves: u64,
    /// The relay has the start.
    started: bool,
    /// The place and server the relay has.
    sent: (String, String),
    /// The invite code friends may join with ("" for none), and the one the relay has.
    join: String,
    join_sent: String,
}

static PRIVACY: Mutex<Option<Privacy>> = Mutex::new(None);
static RUNS: Mutex<Option<HashMap<String, Run>>> = Mutex::new(None);
/// One post at a time, so a run's start is in before its updates and stop.
static SENDING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn runs<R>(f: impl FnOnce(&mut HashMap<String, Run>) -> R) -> R {
    f(RUNS.lock().unwrap().get_or_insert_with(HashMap::new))
}

/// The game started (into `target` when it was told where to go): tell the relay, without holding up the launch.
pub fn started(run_id: &str, inst: &Instance, target: Option<&Target>) {
    let place = match target {
        Some(Target::Server(addr)) => Place::Server(addr.clone()),
        Some(Target::World(_)) => Place::World,
        None => Place::Menu,
    };
    runs(|m| m.insert(run_id.to_string(), Run { key: key_of(inst), body: play(inst), place, moves: 0, started: false, sent: Default::default(), join: String::new(), join_sent: String::new() }));
    let (run_id, inst) = (run_id.to_string(), inst.clone());
    tauri::async_runtime::spawn(async move {
        let (count, names) = mods_of(&inst).await;
        runs(|m| {
            if let Some(r) = m.get_mut(&run_id) {
                r.body["mods"] = json!(count);
                r.body["modNames"] = json!(names);
            }
        });
        sync(&run_id).await;
    });
}

/// A line of the game's log: notes when the player joins a server or a world, or leaves one.
pub fn line(run_id: &str, text: &str) {
    let Some(seen) = crate::game::rejoin::place_in(text) else { return };
    let next = match seen {
        crate::game::rejoin::Seen::Server(addr) => Place::Server(addr),
        crate::game::rejoin::Seen::World => Place::World,
        crate::game::rejoin::Seen::Left => Place::Menu,
    };
    let moved = runs(|m| {
        let r = m.get_mut(run_id)?;
        if r.place == next {
            return None;
        }
        r.place = next;
        r.moves += 1;
        Some(r.moves)
    });
    let Some(this) = moved else { return };
    let run_id = run_id.to_string();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(SETTLE).await;
        if runs(|m| m.get(&run_id).is_some_and(|r| r.moves == this)) {
            sync(&run_id).await;
        }
    });
}

/// Friends may join the world this game hosts with `code` ("" takes it back): sent with the game's play once the relay has it.
pub fn set_join(run_id: &str, code: &str) {
    let changed = runs(|m| m.get_mut(run_id).filter(|r| r.join != code).map(|r| r.join = code.to_string()).is_some());
    if changed {
        let run_id = run_id.to_string();
        tauri::async_runtime::spawn(async move { sync(&run_id).await });
    }
}

/// The game ended.
pub fn stopped(run_id: &str) {
    let Some(run) = runs(|m| m.remove(run_id)) else { return };
    tauri::async_runtime::spawn(async move {
        let _one = SENDING.lock().await;
        if run.started {
            post(json!({ "action": "stop", "key": run.key })).await;
        }
    });
}

/// The account's own profile, as a chat sync or the privacy switches gave it: keeps the two switches, and tells the
/// relay about running games when they changed (turned on: the game now; the server hidden or shown).
pub fn remember(profile: &Value) {
    let Some(share) = profile.get("activity").and_then(Value::as_bool) else { return };
    // A relay from before the server switch shows servers.
    let next = Privacy { share, server: profile.get("activityServer").and_then(Value::as_bool).unwrap_or(true) };
    let was = PRIVACY.lock().unwrap().replace(next);
    if was == Some(next) {
        return;
    }
    let ids: Vec<String> = runs(|m| m.keys().cloned().collect());
    if ids.is_empty() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        for id in ids {
            sync(&id).await;
        }
    });
}

/// The switches, asking the relay once when no chat sync said them yet. None: no relay or no Microsoft account.
async fn privacy() -> Option<Privacy> {
    if let Some(p) = *PRIVACY.lock().unwrap() {
        return Some(p);
    }
    // `chat::call` hands the answer to `remember`.
    let answer = crate::chat::call("GET", "/api/chat/profile", None).await.ok()?;
    remember(&answer);
    *PRIVACY.lock().unwrap()
}

/// Brings the relay up to date with a run: its start once sharing is on, then where the player is when that changed.
async fn sync(run_id: &str) {
    let _one = SENDING.lock().await;
    let Some(p) = privacy().await else { return };
    if !p.share {
        return;
    }
    let Some((key, body, started, sent, now)) = runs(|m| m.get(run_id).map(|r| (r.key.clone(), r.body.clone(), r.started, r.sent.clone(), shown(&r.place, p)))) else {
        return;
    };
    let ok = if !started {
        let mut body = body;
        body["place"] = json!(now.0);
        body["server"] = json!(now.1);
        post(body).await
    } else if sent != now {
        post(json!({ "action": "update", "key": key, "place": now.0, "server": now.1 })).await
    } else {
        true
    };
    if !ok {
        return;
    }
    let join = runs(|m| {
        let r = m.get_mut(run_id)?;
        r.started = true;
        r.sent = now;
        (r.join != r.join_sent).then(|| r.join.clone())
    });
    // The invite code, once the relay has the play to put it on.
    if let Some(code) = join {
        if post(json!({ "action": "join", "key": key, "code": code })).await {
            runs(|m| {
                if let Some(r) = m.get_mut(run_id) {
                    r.join_sent = code;
                }
            });
        }
    }
}

async fn post(body: Value) -> bool {
    match crate::chat::call("POST", "/api/chat/activity", Some(body)).await {
        Ok(_) => true,
        Err(e) => {
            eprintln!("[activity] the relay didn't take it: {e:#}");
            false
        }
    }
}

/// Where the player is as friends may see it: ("server" | "singleplayer" | "", a public server name or "").
fn shown(place: &Place, p: Privacy) -> (String, String) {
    match place {
        Place::Menu => (String::new(), String::new()),
        Place::World => ("singleplayer".into(), String::new()),
        Place::Server(addr) => ("server".into(), if p.server { public_host(addr).unwrap_or_default() } else { String::new() }),
    }
}

/// What a start sends (where the player is goes with it when it's sent).
fn play(inst: &Instance) -> Value {
    let (source, project) = project_of(inst);
    let line = |s: &str, max: usize| s.trim().chars().filter(|c| !c.is_control()).take(max).collect::<String>();
    let name = inst.modpack.as_ref().map(|m| m.name.trim()).filter(|n| !n.is_empty()).unwrap_or(inst.name.trim());
    let loader_version = inst.loader_version.as_deref().unwrap_or("").trim();
    let plain = !loader_version.is_empty() && loader_version.len() <= 40 && loader_version.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-+".contains(&b));
    json!({
        "action": "start",
        "key": key_of(inst),
        "name": line(name, 80),
        // A modpack's play is named after the pack; the instance's own name says which copy of it.
        "instance": if inst.modpack.is_some() { line(&inst.name, 80) } else { String::new() },
        "icon": inst.icon_url.as_deref().filter(|u| u.starts_with("https://") && u.len() <= 300).unwrap_or(""),
        "mc": inst.mc_version.chars().take(20).collect::<String>(),
        "loader": loader_name(&inst.loader),
        "loaderVersion": if plain && inst.loader != LoaderType::Vanilla { loader_version } else { "" },
        "source": source,
        "project": project,
        "mods": 0,
        "modNames": [],
    })
}

/// How many mods the instance has on, and a few of their names: the ones that are a mod of their own before
/// libraries and APIs, then by name.
async fn mods_of(inst: &Instance) -> (usize, Vec<String>) {
    if inst.loader == LoaderType::Vanilla {
        return (0, Vec::new());
    }
    // What the content index already knows: nothing is hashed or looked up for this.
    let items = crate::content::modrinth::list_known_content(&inst.id, ContentKind::Mod).await.unwrap_or_default();
    mod_summary(&items)
}

fn mod_summary(items: &[ContentItem]) -> (usize, Vec<String>) {
    let on: Vec<&ContentItem> = items.iter().filter(|i| i.enabled).collect();
    let named = |i: &ContentItem| -> String {
        let n = i.title.as_deref().map(str::trim).filter(|t| !t.is_empty()).map(str::to_string).unwrap_or_else(|| {
            let f = i.filename.trim_end_matches(".disabled");
            f.strip_suffix(".jar").unwrap_or(f).to_string()
        });
        n.chars().filter(|c| !c.is_control()).take(60).collect::<String>().trim().to_string()
    };
    let library = |n: &str| {
        let l = n.to_lowercase();
        l.split(|c: char| !c.is_alphanumeric()).any(|w| matches!(w, "api" | "lib" | "library" | "core" | "config" | "compat")) || l.ends_with("lib")
    };
    let mut names: Vec<(bool, bool, String)> = on.iter().map(|i| (named(i), i.title.is_none())).filter(|(n, _)| !n.is_empty()).map(|(n, untitled)| (library(&n), untitled, n)).collect();
    names.sort_by(|a, b| (a.0, a.1, a.2.to_lowercase()).cmp(&(b.0, b.1, b.2.to_lowercase())));
    let mut out: Vec<String> = Vec::new();
    for (_, _, n) in names {
        if out.len() == MOD_NAMES {
            break;
        }
        if !out.iter().any(|o| o.eq_ignore_ascii_case(&n)) {
            out.push(n);
        }
    }
    (on.len(), out)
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
fn public_host(addr: &str) -> Option<String> {
    let addr = addr.trim();
    if addr.starts_with('[') {
        return None;
    }
    let host = addr.rsplit_once(':').filter(|(_, p)| p.bytes().all(|b| b.is_ascii_digit())).map_or(addr, |(h, _)| h);
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    let local = ["localhost", ".local", ".lan", ".home", ".internal", ".localdomain", ".home.arpa"];
    let named = host.contains('.') && host.parse::<std::net::IpAddr>().is_err() && host.bytes().any(|b| b.is_ascii_alphabetic());
    let ok = named
        && !local.iter().any(|l| host == l.trim_start_matches('.') || host.ends_with(l))
        && host.len() <= 80
        && !host.starts_with(['.', '-'])
        && host.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-');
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

    fn item(file: &str, title: Option<&str>, enabled: bool) -> ContentItem {
        ContentItem {
            filename: file.into(),
            enabled,
            size: 1,
            kind: ContentKind::Mod,
            title: title.map(str::to_string),
            project_id: None,
            version_id: None,
            version_number: None,
            icon_url: None,
            update: None,
            native: false,
            held: false,
        }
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
        assert_eq!(public_host("Play.Example.net:25565"), Some("play.example.net".into()));
        assert_eq!(public_host("mc.hypixel.net"), Some("mc.hypixel.net".into()));
        for private in ["192.168.1.20:25565", "127.0.0.1", "localhost:25565", "minecraft.local", "pc.lan", "[::1]:25565", "[::1]", "server", "10.0.0.5", "box.home.arpa"] {
            assert_eq!(public_host(private), None, "{private}");
        }
    }

    #[test]
    fn a_start_sends_only_whats_shown() {
        let mut i = inst("Cozy", Some("cf:1"), LoaderType::Fabric);
        i.icon_url = Some("https://media.forgecdn.net/x.png".into());
        i.loader_version = Some("0.16.5".into());
        let v = play(&i);
        assert_eq!((v["name"].as_str(), v["instance"].as_str()), (Some("Cozy pack"), Some("Cozy")));
        assert_eq!(v["icon"], "https://media.forgecdn.net/x.png");
        assert_eq!((v["loader"].as_str(), v["loaderVersion"].as_str()), (Some("fabric"), Some("0.16.5")));
        assert!(v.get("server").is_none() && v.get("place").is_none(), "where the player is goes when it's sent");
        i.icon_url = Some("C:\\Users\\me\\icon.png".into());
        i.loader_version = Some("1.0 <b>".into());
        let v = play(&i);
        assert_eq!((v["icon"].as_str(), v["loaderVersion"].as_str()), (Some(""), Some("")));
        // No modpack: the play is the instance itself.
        assert_eq!(play(&inst("Mine", None, LoaderType::Vanilla))["instance"], "");
    }

    #[test]
    fn where_the_player_is_follows_the_switches() {
        let on = Privacy { share: true, server: true };
        let hidden = Privacy { server: false, ..on };
        assert_eq!(shown(&Place::Server("Play.Example.net:25570".into()), on), ("server".into(), "play.example.net".into()));
        assert_eq!(shown(&Place::Server("play.example.net".into()), hidden), ("server".into(), String::new()));
        assert_eq!(shown(&Place::Server("192.168.0.2:25565".into()), on), ("server".into(), String::new()), "a LAN server is a server, not where");
        assert_eq!(shown(&Place::World, on), ("singleplayer".into(), String::new()), "never a world's name");
        assert_eq!(shown(&Place::Menu, on), (String::new(), String::new()));
    }

    #[test]
    fn mods_are_counted_and_a_few_named() {
        let mut items = vec![
            item("fabric-api.jar", Some("Fabric API"), true),
            item("sodium.jar", Some("Sodium"), true),
            item("create.jar", Some("Create"), true),
            item("off.jar.disabled", Some("Turned Off"), false),
            item("handmade-1.0.jar", None, true),
            item("cloth.jar", Some("Cloth Config API"), true),
            item("geckolib.jar", Some("GeckoLib"), true),
            item("sodium-copy.jar", Some("sodium"), true),
        ];
        let (count, names) = mod_summary(&items);
        assert_eq!(count, 7, "only mods that are on");
        assert_eq!(names, ["Create", "Sodium", "handmade-1.0", "Cloth Config API", "Fabric API", "GeckoLib"]);
        items.extend((0..20).map(|i| item(&format!("m{i:02}.jar"), Some(&format!("Mod {i:02}")), true)));
        let (count, names) = mod_summary(&items);
        assert_eq!((count, names.len()), (27, MOD_NAMES));
        assert_eq!(names[0], "Create");
    }
}
