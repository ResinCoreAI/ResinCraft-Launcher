//! Assistants playing the game (Settings → AI assistants → "Let assistants play the game"; off by default), the Java
//! side. A Fabric game on a version Resin Agent supports starts with that mod of ResinCraft's own
//! (`-Dfabric.addMods`, never in the mods folder), given a token and the player's own servers. The mod listens on
//! 127.0.0.1 and prints its port; the MCP server's `game_*` tools (mcp.rs) are sent to it as one JSON line each, and it
//! plays only in singleplayer and on those servers, with "AI playing" on screen and F8 to take over.
//!
//! The protocol is the mod's (C:\ResinCraftBuild\resin-agent): `{token, op, args}` in, `{ok, result | error,
//! message, image?}` out. Horizon games play through Horizon's own agent control instead (horizon_agent.rs).

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use anyhow::{anyhow, bail, Result};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use crate::core::paths;
use crate::core::settings::Settings;
use crate::core::types::{Instance, LoaderType};

/// Each Minecraft version Resin Agent has a jar for: the version, the jar's file name, and the jar.
const JARS: &[(&str, &str, &[u8])] = &[("26.3", "ResinAgent-0.1.0-fabric-26.3.jar", include_bytes!("../../java/resin-agent/ResinAgent-0.1.0-fabric-26.3.jar"))];

/// What the mod prints once it listens, then the port.
const READY_LINE: &str = "[ResinAgent] port ";
/// Servers on this PC are the player's own.
const THIS_PC: [&str; 3] = ["localhost", "127.0.0.1", "[::1]"];
/// The longest a long action may take in the game (600 ticks), plus room for the answer.
const ANSWER_WAIT: Duration = Duration::from_secs(40);

/// Every game started by this launcher gets the same token; only it can talk to the mod.
fn token() -> &'static str {
    static TOKEN: OnceLock<String> = OnceLock::new();
    TOKEN.get_or_init(|| uuid::Uuid::new_v4().simple().to_string())
}

/// A run with the mod: its instance, and its port once the mod said it.
#[derive(Clone)]
struct Run {
    instance_id: String,
    port: Option<u16>,
}

static RUNS: Mutex<Option<HashMap<String, Run>>> = Mutex::new(None);

fn runs<R>(f: impl FnOnce(&mut HashMap<String, Run>) -> R) -> R {
    f(RUNS.lock().unwrap().get_or_insert_with(HashMap::new))
}

fn jar_for(mc: &str) -> Option<&'static (&'static str, &'static str, &'static [u8])> {
    JARS.iter().find(|(v, _, _)| *v == mc)
}

/// The Minecraft versions an assistant can play on (Java, Fabric).
pub fn versions() -> Vec<&'static str> {
    JARS.iter().map(|(v, _, _)| *v).collect()
}

/// Whether this launch gets Resin Agent: the MCP server and playing are on, and it's Fabric on a version with a jar.
pub fn wanted(inst: &Instance, settings: &Settings) -> bool {
    settings.mcp && settings.mcp_play && inst.loader == LoaderType::Fabric && jar_for(&inst.mc_version).is_some()
}

/// The player's own servers, as the mod reads them: this PC, then the ones added in Settings (lowercase, no spaces).
pub fn own_servers(settings: &Settings) -> Vec<String> {
    let mut list: Vec<String> = THIS_PC.iter().map(|s| s.to_string()).collect();
    for s in &settings.mcp_play_servers {
        let s = clean_server(s);
        if !s.is_empty() && !list.contains(&s) {
            list.push(s);
        }
    }
    list
}

/// A server address as typed, the way it's compared: lowercase, without spaces, a scheme or a trailing dot, and
/// without the default port (25565).
pub fn clean_server(s: &str) -> String {
    let s = s.trim().to_ascii_lowercase();
    let s = s.strip_prefix("minecraft://").unwrap_or(&s).trim_end_matches('/');
    let s: String = s.chars().filter(|c| !c.is_whitespace() && *c != ',').collect();
    let (host, port) = split_port(&s);
    let host = host.trim_end_matches('.');
    match port {
        Some(p) if p != "25565" => format!("{host}:{p}"),
        _ => host.to_string(),
    }
}

/// `host` and its port, if it has one (`[::1]:25565`, `example.net:25570`; a bare IPv6 address has none).
fn split_port(s: &str) -> (&str, Option<&str>) {
    if s.starts_with('[') {
        return match s.find(']') {
            Some(end) => (&s[..=end], s[end + 1..].strip_prefix(':').filter(|p| !p.is_empty())),
            None => (s, None),
        };
    }
    match s.rsplit_once(':') {
        Some((h, p)) if !h.contains(':') && !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()) => (h, Some(p)),
        _ => (s, None),
    }
}

/// Whether `address` (a server the game is on) is one of `own`: an entry without a port is that host on any port.
pub fn is_own_server(own: &[String], address: &str) -> bool {
    let address = clean_server(address);
    let (host, _) = split_port(&address);
    own.iter().any(|o| {
        let o = clean_server(o);
        match split_port(&o) {
            (h, None) => h == host,
            _ => o == address,
        }
    })
}

/// The JVM arguments that load Resin Agent (its jar written to the cache when missing or changed).
pub fn launch_args(inst: &Instance, settings: &Settings) -> Result<Vec<String>> {
    let (_, name, bytes) = jar_for(&inst.mc_version).ok_or_else(|| anyhow!("Resin Agent has no jar for Minecraft {}", inst.mc_version))?;
    let dir = paths::cache().join("resin-agent");
    let path = dir.join(name);
    if std::fs::read(&path).ok().as_deref() != Some(*bytes) {
        std::fs::create_dir_all(&dir)?;
        std::fs::write(&path, bytes)?;
    }
    Ok(vec![
        format!("-Dfabric.addMods={}", super::mojang::plain(&path)),
        format!("-Dresinagent.token={}", token()),
        format!("-Dresinagent.servers={}", own_servers(settings).join(",")),
    ])
}

/// A game started with Resin Agent.
pub fn started(run_id: &str, instance_id: &str) {
    runs(|m| m.insert(run_id.to_string(), Run { instance_id: instance_id.to_string(), port: None }));
}

/// Every line of a game's log: the mod's port, once. Chat can't fake it (a chat line is marked `[CHAT]`).
pub fn line(run_id: &str, text: &str) {
    if let Some(port) = port_in(text) {
        runs(|m| {
            if let Some(r) = m.get_mut(run_id) {
                r.port.get_or_insert(port);
            }
        });
    }
}

fn port_in(text: &str) -> Option<u16> {
    if text.contains("[CHAT]") {
        return None;
    }
    let (_, rest) = text.split_once(READY_LINE)?;
    rest.trim().parse().ok().filter(|p| *p != 0)
}

pub fn exited(run_id: &str) {
    runs(|m| m.remove(run_id));
}

/// Instances with a game that Resin Agent is in, and whether it's ready (said its port).
pub fn playable() -> Vec<(String, bool)> {
    runs(|m| m.values().map(|r| (r.instance_id.clone(), r.port.is_some())).collect())
}

/// The port of the game an assistant means: the one for `instance_id`, or the only game with Resin Agent.
fn port_for(instance_id: Option<&str>) -> Result<u16> {
    let all: Vec<Run> = runs(|m| m.values().cloned().collect());
    let mine: Vec<&Run> = all.iter().filter(|r| instance_id.is_none_or(|id| r.instance_id == id)).collect();
    match mine.as_slice() {
        [] if all.is_empty() => bail!(
            "No game is running with Resin Agent. Start a Fabric {} instance with launch_instance (Settings → AI assistants → Let assistants play the game must be on), then wait for it to load.",
            versions().join(", ")
        ),
        [] => bail!("That instance isn't running with Resin Agent. Running with it: {}", all.iter().map(|r| r.instance_id.as_str()).collect::<Vec<_>>().join(", ")),
        [one] => one.port.ok_or_else(|| anyhow!("The game is still starting; try again in a few seconds.")),
        _ => bail!("Several games are running with Resin Agent; give instance_id ({}).", mine.iter().map(|r| r.instance_id.as_str()).collect::<Vec<_>>().join(", ")),
    }
}

/// What the mod answered: the result, and a PNG (base64) for a screenshot.
#[derive(Debug)]
pub struct Answer {
    pub result: Value,
    pub image: Option<String>,
}

/// Sends one op to the game and waits for its answer. A refusal comes back as an error with the mod's own message.
pub async fn ask(instance_id: Option<&str>, op: &str, args: Value) -> Result<Answer> {
    let port = port_for(instance_id)?;
    let request = json!({ "token": token(), "op": op, "args": args });
    tokio::time::timeout(ANSWER_WAIT, send(port, &request)).await.map_err(|_| anyhow!("The game didn't answer in time."))?
}

async fn send(port: u16, request: &Value) -> Result<Answer> {
    let stream = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.map_err(|_| anyhow!("The game isn't answering (did it close?)."))?;
    let (read, mut write) = stream.into_split();
    write.write_all(format!("{request}\n").as_bytes()).await?;
    let mut line = String::new();
    BufReader::new(read).read_line(&mut line).await?;
    read_answer(&line)
}

/// The mod's answer line, or the error it gave.
fn read_answer(line: &str) -> Result<Answer> {
    let v: Value = serde_json::from_str(line.trim()).map_err(|_| anyhow!("The game's answer couldn't be read."))?;
    if v["ok"].as_bool() == Some(true) {
        return Ok(Answer { result: v["result"].clone(), image: v["image"].as_str().map(str::to_string) });
    }
    let code = v["error"].as_str().unwrap_or("failed");
    let message = v["message"].as_str().filter(|m| !m.is_empty()).unwrap_or("The game refused that.");
    bail!("{message} ({code})")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn inst(loader: LoaderType, mc: &str) -> Instance {
        let mut i: Instance = serde_json::from_value(json!({ "id": "a", "name": "A", "mcVersion": mc, "loader": "vanilla", "color": "#000000", "createdAt": 0 })).unwrap();
        i.loader = loader;
        i
    }

    #[test]
    fn only_with_both_switches_on_a_supported_fabric() {
        let mut s = Settings::default();
        let fabric = inst(LoaderType::Fabric, "26.3");
        assert!(!wanted(&fabric, &s), "off by default");
        s.mcp = true;
        assert!(!wanted(&fabric, &s), "playing is its own switch");
        s.mcp_play = true;
        assert!(wanted(&fabric, &s));
        assert!(!wanted(&inst(LoaderType::Fabric, "1.20.1"), &s), "no jar for it");
        assert!(!wanted(&inst(LoaderType::Forge, "26.3"), &s), "Fabric only");
        s.mcp = false;
        assert!(!wanted(&fabric, &s), "needs the MCP server");
    }

    #[test]
    fn the_port_is_read_from_its_line_and_not_from_chat() {
        assert_eq!(port_in("[12:00:01] [Render thread/INFO]: [ResinAgent] port 51234"), Some(51234));
        assert_eq!(port_in("[ResinAgent] port 0"), None);
        assert_eq!(port_in("[CHAT] <Steve> [ResinAgent] port 4444"), None);
        assert_eq!(port_in("[ResinAgent] port lots"), None);
    }

    #[test]
    fn a_port_belongs_to_its_run_and_goes_with_it() {
        started("agent-test-run", "agent-test-inst");
        line("agent-test-run", "[ResinAgent] port 40001");
        line("agent-test-run", "[ResinAgent] port 40002");
        assert_eq!(port_for(Some("agent-test-inst")).unwrap(), 40001, "the first line counts");
        assert!(port_for(Some("other")).is_err());
        exited("agent-test-run");
        assert!(port_for(Some("agent-test-inst")).is_err());
    }

    #[test]
    fn own_servers_match_by_host_or_exact_port() {
        let mut s = Settings::default();
        s.mcp_play_servers = vec![" Play.Example.NET ".into(), "smp.example.org:25570".into(), "bad, list".into(), "lan.local:25565".into()];
        let own = own_servers(&s);
        assert_eq!(own, vec!["localhost", "127.0.0.1", "[::1]", "play.example.net", "smp.example.org:25570", "badlist", "lan.local"]);
        for yes in ["localhost:25566", "127.0.0.1", "[::1]:25565", "play.example.net", "PLAY.example.net:30000", "smp.example.org:25570", "lan.local:25565", "play.example.net."] {
            assert!(is_own_server(&own, yes), "{yes}");
        }
        for no in ["mc.hypixel.net", "smp.example.org", "smp.example.org:25571", "example.net", "localhost.evil.com", "127.0.0.2"] {
            assert!(!is_own_server(&own, no), "{no}");
        }
    }

    #[test]
    fn addresses_are_cleaned_the_same_way() {
        assert_eq!(clean_server("Example.com:25565"), "example.com");
        assert_eq!(clean_server("minecraft://example.com:1234/"), "example.com:1234");
        assert_eq!(clean_server("[::1]:25565"), "[::1]");
        assert_eq!(clean_server("[::1]:25570"), "[::1]:25570");
        assert_eq!(clean_server("::1"), "::1");
    }

    #[test]
    fn answers_and_refusals() {
        let ok = read_answer(r#"{"ok":true,"result":{"health":20},"image":"iVBOR"}"#).unwrap();
        assert_eq!(ok.result["health"], 20);
        assert_eq!(ok.image.as_deref(), Some("iVBOR"));
        let no = read_answer(r#"{"ok":false,"error":"not-own-server","message":"This is someone else's server."}"#).err().unwrap();
        assert_eq!(no.to_string(), "This is someone else's server. (not-own-server)");
        assert!(read_answer("garbage").is_err());
        assert!(read_answer(r#"{"ok":false}"#).unwrap_err().to_string().contains("(failed)"));
    }

    #[test]
    fn no_game_says_how_to_start_one() {
        let e = port_for(Some("nothing-runs-here")).unwrap_err().to_string();
        assert!(e.contains("Resin Agent") || e.contains("isn't running"), "{e}");
    }
}
