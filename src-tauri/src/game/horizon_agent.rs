//! Assistants playing a Horizon game (Settings → AI assistants → "Let assistants play the game"), through Horizon's own
//! agent control (Horizon's docs: docs/agent-control.md). With the switch on, a Horizon game starts with a control
//! endpoint (`--control-socket <path>`, or `--control` where a build offers only that), and the launcher runs that
//! build's `horizon-ctl mcp` (MCP over its standard input and output) as a hidden child to reach it. The launcher's MCP
//! server lists Horizon's tools as `horizon_<name>` with Horizon's own schemas, and forwards them.
//!
//! Only tools for playing are passed on (`ALLOWED`): not `launch` (the launcher starts games), joining servers, LAN,
//! friends, recording or benchmarks. Before each one the game's `status` is read, and a game on a server that isn't one
//! of the player's own is refused, as Resin Agent does in Java games.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use anyhow::{anyhow, bail, Context, Result};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout};

use crate::core::paths;
use crate::core::settings::Settings;

/// Horizon tools an assistant may use in a ResinCraft game: reading the game, moving, acting, menus and chat. Horizon
/// marks chat and command "only when the player asks", and checks the cheat-like ones itself (only the world's host).
const ALLOWED: &[&str] = &[
    "hello", "status", "state", "looking_at", "entities", "block", "light", "blocks", "find_block", "inventory", "screen", "messages",
    "narration", "events", "input_log", "wait_for", "wait_ready", "wait", "logs", "screenshot", "move", "goto", "jump", "look", "turn",
    "mouse_move", "look_at", "look_at_block", "look_at_entity", "camera", "break", "place", "interact", "interact_entity", "use_item",
    "attack", "hunt", "collect", "select", "drop", "key", "mouse", "pad", "release", "stop", "emote", "open_inventory", "click_slot",
    "close", "ui", "click", "set", "click_button", "click_at", "drag_at", "scroll_at", "type", "book", "signedit", "mount_menu", "pause",
    "resume", "respawn", "chat", "command", "worlds", "open", "save", "give", "time", "setblock", "summon", "effect", "effects", "xp",
    "enchant", "potion", "container",
];
/// Tools that only read, and so need no check of where the game is.
const READ_ONLY: &[&str] = &["hello", "status", "logs", "worlds", "screen", "ui"];
/// How long a server check stays good.
const STATUS_FRESH: Duration = Duration::from_secs(3);
/// The longest a Horizon tool may take.
const CALL_WAIT: Duration = Duration::from_secs(60);

/// When an assistant last acted in a Horizon game (the badge shows for a while after).
static LAST_ACT: Mutex<Option<Instant>> = Mutex::new(None);
/// How long "AI playing" stays up after an assistant's last action.
const ACTIVE_FOR: Duration = Duration::from_secs(15);

/// Whether an assistant is playing a Horizon game now (agent_badge.rs).
pub fn active() -> bool {
    LAST_ACT.lock().unwrap().is_some_and(|at| at.elapsed() < ACTIVE_FOR) && !runs(|m| m.is_empty())
}

/// The prefix of Horizon's tools on the launcher's MCP server.
pub const PREFIX: &str = "horizon_";

/// The game's control options for a build that offers them (from its `--launch-api` reply), and whether the endpoint
/// is the given path (`--control-socket`) or Horizon's default (`--control`). None when it offers neither.
pub fn control_args(options: &[String], endpoint: &Path) -> Option<(Vec<String>, bool)> {
    let has = |name: &str| options.iter().any(|o| o == name);
    if has("--control-socket") {
        Some((vec!["--control-socket".into(), super::mojang::plain(endpoint)], true))
    } else if has("--control") {
        Some((vec!["--control".into()], false))
    } else {
        None
    }
}

/// Whether Horizon games start under agent control.
pub fn wanted(settings: &Settings) -> bool {
    settings.mcp && settings.mcp_play
}

/// Where a run's control endpoint goes.
pub fn endpoint_for(run_id: &str) -> PathBuf {
    paths::root().join("horizon-control").join(endpoint_name(run_id))
}

/// A run id as a plain file name.
fn endpoint_name(run_id: &str) -> String {
    run_id.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' }).collect()
}

/// `horizon-ctl` next to a build's game program.
pub fn ctl_next_to(exe: &Path) -> PathBuf {
    exe.with_file_name(if cfg!(windows) { "horizon-ctl.exe" } else { "horizon-ctl" })
}

/// A Horizon game under agent control.
struct Run {
    instance_id: String,
    ctl: PathBuf,
    /// The endpoint the game was given; None: Horizon's default.
    endpoint: Option<PathBuf>,
    child: Arc<tokio::sync::Mutex<Option<Ctl>>>,
    /// The last server check: when, and the refusal if it failed.
    checked: Option<(Instant, Option<String>)>,
    /// Own servers when it started.
    own: Vec<String>,
}

static RUNS: Mutex<Option<HashMap<String, Run>>> = Mutex::new(None);

fn runs<R>(f: impl FnOnce(&mut HashMap<String, Run>) -> R) -> R {
    f(RUNS.lock().unwrap().get_or_insert_with(HashMap::new))
}

/// A Horizon game started under agent control (its `horizon-ctl` found next to its program).
pub fn started(run_id: &str, instance_id: &str, ctl: PathBuf, endpoint: Option<PathBuf>, settings: &Settings) {
    let own = super::agent::own_servers(settings);
    runs(|m| m.insert(run_id.to_string(), Run { instance_id: instance_id.to_string(), ctl, endpoint, child: Arc::default(), checked: None, own }));
}

/// The game closed: its `horizon-ctl` goes with it (kill_on_drop).
pub fn exited(run_id: &str) {
    if let Some(run) = runs(|m| m.remove(run_id)) {
        if let Some(path) = run.endpoint {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// Instances with a Horizon game under agent control.
pub fn playable() -> Vec<String> {
    runs(|m| m.values().map(|r| r.instance_id.clone()).collect())
}

/// One `horizon-ctl mcp`: MCP JSON-RPC, one message per line.
struct Ctl {
    _child: Child,
    stdin: ChildStdin,
    stdout: Lines<BufReader<ChildStdout>>,
    next: u64,
}

impl Ctl {
    async fn start(ctl: &Path, endpoint: Option<&Path>) -> Result<Ctl> {
        if !ctl.is_file() {
            bail!("This Horizon build has no horizon-ctl, so assistants can't play it. Update Horizon (Settings → Horizon).");
        }
        let mut cmd = super::java::hidden_command(&super::mojang::plain(ctl));
        cmd.arg("mcp").stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null()).kill_on_drop(true);
        if let Some(e) = endpoint {
            cmd.env("HORIZON_CONTROL", super::mojang::plain(e));
        }
        let mut child = cmd.spawn().context("Couldn't start horizon-ctl")?;
        let stdin = child.stdin.take().ok_or_else(|| anyhow!("horizon-ctl has no input"))?;
        let stdout = BufReader::new(child.stdout.take().ok_or_else(|| anyhow!("horizon-ctl has no output"))?).lines();
        let mut c = Ctl { _child: child, stdin, stdout, next: 1 };
        c.request("initialize", json!({ "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "resincraft", "version": env!("CARGO_PKG_VERSION") } }))
            .await?;
        c.send(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await?;
        Ok(c)
    }

    async fn send(&mut self, msg: &Value) -> Result<()> {
        self.stdin.write_all(format!("{msg}\n").as_bytes()).await?;
        self.stdin.flush().await?;
        Ok(())
    }

    /// One request and its answer (lines that aren't it, such as notifications, are skipped).
    async fn request(&mut self, method: &str, params: Value) -> Result<Value> {
        let id = self.next;
        self.next += 1;
        self.send(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params })).await?;
        let wait = async {
            loop {
                let line = self.stdout.next_line().await?.ok_or_else(|| anyhow!("horizon-ctl closed"))?;
                let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
                if v["id"].as_u64() == Some(id) {
                    if let Some(e) = v.get("error") {
                        bail!("Horizon: {}", e["message"].as_str().unwrap_or("error"));
                    }
                    return Ok(v["result"].clone());
                }
            }
        };
        tokio::time::timeout(CALL_WAIT, wait).await.map_err(|_| anyhow!("Horizon didn't answer in time"))?
    }
}

/// Horizon's tools as the launcher lists them: allowed ones only, renamed `horizon_<name>`, said to be Horizon's.
pub fn renamed(tools: &Value) -> Vec<Value> {
    tools["tools"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|t| {
            let name = t["name"].as_str()?.replace('-', "_");
            ALLOWED.contains(&name.as_str()).then(|| {
                let mut t = t.clone();
                t["name"] = json!(format!("{PREFIX}{name}"));
                let d = t["description"].as_str().unwrap_or_default();
                t["description"] = json!(format!("Horizon games only: {d}"));
                if !t["inputSchema"].is_object() {
                    t["inputSchema"] = json!({ "type": "object", "properties": {} });
                }
                t
            })
        })
        .collect()
}

/// The tool list of the newest installed Horizon build, read once from its `horizon-ctl mcp` (no game needed).
static LISTED: tokio::sync::Mutex<Option<(PathBuf, Vec<Value>)>> = tokio::sync::Mutex::const_new(None);

/// Horizon's tools to list, or none when no build is installed or its horizon-ctl can't say.
pub async fn tools(ctl: Option<PathBuf>) -> Vec<Value> {
    let Some(ctl) = ctl else { return Vec::new() };
    let mut cached = LISTED.lock().await;
    if let Some((path, list)) = cached.as_ref() {
        if *path == ctl {
            return list.clone();
        }
    }
    let list = match Ctl::start(&ctl, None).await {
        Ok(mut c) => c.request("tools/list", json!({})).await.map(|t| renamed(&t)).unwrap_or_default(),
        Err(_) => Vec::new(),
    };
    *cached = Some((ctl, list.clone()));
    list
}

/// The run an assistant means: the one for `instance_id`, or the only Horizon game under control.
fn pick(instance_id: Option<&str>) -> Result<String> {
    let all: Vec<(String, String)> = runs(|m| m.iter().map(|(k, r)| (k.clone(), r.instance_id.clone())).collect());
    let mine: Vec<&(String, String)> = all.iter().filter(|(_, i)| instance_id.is_none_or(|id| id == i)).collect();
    match mine.as_slice() {
        [] => bail!("No Horizon game is running under agent control. Start a Horizon instance with launch_instance (Settings → AI assistants → Let assistants play the game must be on)."),
        [one] => Ok(one.0.clone()),
        _ => bail!("Several Horizon games are running; give instance_id."),
    }
}

/// The server a Horizon `status` answer says the game is on, if any (any field named like a server address).
pub fn server_in(status: &Value) -> Option<String> {
    fn find(v: &Value, depth: u32) -> Option<String> {
        if depth > 4 {
            return None;
        }
        let obj = v.as_object()?;
        for (k, val) in obj {
            let k = k.to_ascii_lowercase();
            if (k.contains("address") || k == "server" || k == "host" || k == "server_ip") && !k.contains("bind") {
                if let Some(s) = val.as_str().filter(|s| !s.trim().is_empty()) {
                    return Some(s.trim().to_string());
                }
            }
        }
        obj.values().find_map(|val| find(val, depth + 1))
    }
    // MCP answers carry the JSON as text content.
    if let Some(text) = status["content"].as_array().and_then(|c| c.iter().find_map(|p| p["text"].as_str())) {
        if let Ok(v) = serde_json::from_str::<Value>(text) {
            return find(&v, 0);
        }
    }
    find(status, 0)
}

/// Calls a Horizon tool (`name` without the prefix) in the game an assistant means. The MCP result comes back as
/// Horizon gave it, images included.
pub async fn call(instance_id: Option<&str>, name: &str, args: Value) -> Result<Value> {
    let name = name.replace('-', "_");
    if !ALLOWED.contains(&name.as_str()) {
        bail!("{PREFIX}{name} isn't one of the Horizon tools assistants may use here.");
    }
    let run_id = pick(instance_id)?;
    let (ctl, endpoint, child, checked, own) = runs(|m| m.get(&run_id).map(|r| (r.ctl.clone(), r.endpoint.clone(), r.child.clone(), r.checked.clone(), r.own.clone())))
        .ok_or_else(|| anyhow!("The game closed."))?;
    let mut guard = child.lock().await;
    if guard.is_none() {
        *guard = Some(Ctl::start(&ctl, endpoint.as_deref()).await?);
    }
    let c = guard.as_mut().expect("started");
    if !READ_ONLY.contains(&name.as_str()) {
        let refusal = match checked.filter(|(at, _)| at.elapsed() < STATUS_FRESH) {
            Some((_, r)) => r,
            None => {
                let status = c.request("tools/call", json!({ "name": "status", "arguments": {} })).await?;
                let r = server_in(&status).filter(|s| !super::agent::is_own_server(&own, s)).map(|s| {
                    format!("The game is on {s}, someone else's server. Automated play breaks most servers' rules (Hypixel bans it), so assistants only play in singleplayer and on your own servers (Settings → AI assistants).")
                });
                runs(|m| {
                    if let Some(run) = m.get_mut(&run_id) {
                        run.checked = Some((Instant::now(), r.clone()));
                    }
                });
                r
            }
        };
        if let Some(r) = refusal {
            bail!(r);
        }
        *LAST_ACT.lock().unwrap() = Some(Instant::now());
    }
    let result = c.request("tools/call", json!({ "name": name, "arguments": args })).await;
    if result.is_err() {
        // A broken pipe: start a new horizon-ctl next time.
        *guard = None;
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn control_goes_where_the_build_offers_it() {
        let p = Path::new("C:/data/horizon-control/run1");
        let socket = control_args(&["--resources".into(), "--control-socket".into(), "--control".into()], p).unwrap();
        assert_eq!(socket.0[0], "--control-socket");
        assert!(socket.1);
        let plain = control_args(&["--control".into()], p).unwrap();
        assert_eq!(plain, (vec!["--control".to_string()], false));
        assert!(control_args(&["--resources".into()], p).is_none());
    }

    #[test]
    fn only_tools_for_playing_are_listed_and_renamed() {
        let listed = json!({ "tools": [
            { "name": "move", "description": "Walk.", "inputSchema": { "type": "object", "properties": { "direction": { "type": "string" } } } },
            { "name": "launch", "description": "Start the game." },
            { "name": "connect", "description": "Join a server." },
            { "name": "record_start", "description": "Record." },
            { "name": "look-at", "description": "Aim." },
            { "name": "friends" },
        ] });
        let out = renamed(&listed);
        let names: Vec<&str> = out.iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert_eq!(names, vec!["horizon_move", "horizon_look_at"]);
        assert_eq!(out[0]["description"], "Horizon games only: Walk.");
        assert_eq!(out[1]["inputSchema"]["type"], "object");
        for blocked in ["launch", "connect", "disconnect", "friends", "lan", "servers", "bench", "profile", "audio", "record_start", "world_delete", "options_set", "share_log"] {
            assert!(!ALLOWED.contains(&blocked), "{blocked}");
        }
    }

    #[test]
    fn the_server_is_found_in_a_status_answer() {
        let text = json!({ "content": [{ "type": "text", "text": "{\"game\":{\"world\":\"multiplayer\",\"connection\":{\"server_address\":\"mc.hypixel.net\"}}}" }] });
        assert_eq!(server_in(&text).as_deref(), Some("mc.hypixel.net"));
        assert_eq!(server_in(&json!({ "world": { "kind": "singleplayer", "name": "New World" } })), None);
        assert_eq!(server_in(&json!({ "server": "" })), None);
        assert_eq!(server_in(&json!({ "bind_address": "0.0.0.0" })), None);
    }

    #[test]
    fn endpoints_are_plain_file_names() {
        assert_eq!(endpoint_name("inst/../x#2"), "inst____x_2");
    }

    #[tokio::test]
    async fn a_tool_with_no_game_says_how_to_start_one() {
        let e = call(Some("no-such-horizon"), "move", json!({})).await.unwrap_err().to_string();
        assert!(e.contains("No Horizon game"), "{e}");
        let e = call(None, "connect", json!({})).await.unwrap_err().to_string();
        assert!(e.contains("isn't one of"), "{e}");
    }
}
