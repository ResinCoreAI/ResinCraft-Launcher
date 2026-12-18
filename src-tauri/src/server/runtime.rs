//! Running hosted servers: start (Java + the server's launch spec, or Bedrock's own program), the live console
//! (log lines out, commands in on stdin), players from the log, graceful stop (`stop`, then kill after a timeout),
//! the router port while it runs (UDP for Bedrock and Geyser), world backups and stopping everything when the
//! launcher quits.

use std::collections::{BTreeSet, HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use anyhow::{anyhow, bail, Result};
use regex::Regex;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::{broadcast, mpsc};

use crate::core::events::{emit, Task};
use crate::core::text::{text_of, Text};
use crate::core::types::{LogLine, ResinNet, ServerEvent, ServerKind, ServerLogEvent, ServerMeta, ServerNet, TunnelMode};
use crate::game::java::hidden_command;
use crate::game::launch::{split_args, LogParser};
use crate::player::files::unique_name;

use super::{installers, network, playit, properties, relay, store, tunnel};

/// How long a server gets to save and shut down after `stop` before it's killed.
const STOP_TIMEOUT: Duration = Duration::from_secs(90);
/// Console lines kept per server (also after it stops, until the next start).
const LOG_KEEP: usize = 3000;

struct Proc {
    /// Distinguishes runs, so a stop timeout from an earlier run never kills a restarted server.
    run: u64,
    stdin: mpsc::UnboundedSender<String>,
    kill: mpsc::UnboundedSender<()>,
    state: &'static str,
    players: BTreeSet<String>,
    /// Players online by the server's own count (from the server-list ping), when it has answered.
    online: Option<i64>,
    stopping: bool,
    net: Option<ServerNet>,
    lines: broadcast::Sender<String>,
    /// Geyser next to a Java server: where Bedrock players join, and the UDP port opened on the router for it.
    bedrock: Option<String>,
    bedrock_port: Option<u16>,
    /// The server's process once started, and its Java memory limit (none for Bedrock), for the RAM display.
    pid: Option<u32>,
    max_mb: Option<u32>,
    /// What stops it cleanly (`stop`, or a proxy's own word).
    stop_command: &'static str,
}

#[derive(Default)]
struct World {
    procs: HashMap<String, Proc>,
    logs: HashMap<String, VecDeque<LogLine>>,
    /// How each server last ended ("stopped" / "crashed"), for the list.
    last: HashMap<String, &'static str>,
    /// Open relay connections (see tunnel.rs).
    tunnels: HashMap<String, tokio::task::JoinHandle<()>>,
}

static WORLD: Mutex<Option<World>> = Mutex::new(None);
static RUNS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

fn with<R>(f: impl FnOnce(&mut World) -> R) -> R {
    f(WORLD.lock().unwrap().get_or_insert_with(World::default))
}

pub fn is_running(id: &str) -> bool {
    with(|w| w.procs.contains_key(id))
}

pub fn running_ids() -> Vec<String> {
    with(|w| w.procs.keys().cloned().collect())
}

/// Running servers' processes: (server id, pid, Java memory limit), for the RAM display (see core/memory.rs).
pub fn server_processes() -> Vec<(String, u32, Option<u32>)> {
    with(|w| w.procs.iter().filter_map(|(id, p)| Some((id.clone(), p.pid?, p.max_mb))).collect())
}

/// The run a server is on, while it runs (each start is a new run).
pub fn current_run(id: &str) -> Option<u64> {
    with(|w| w.procs.get(id).map(|p| p.run))
}

pub fn state(id: &str) -> &'static str {
    with(|w| w.procs.get(id).map(|p| p.state).or_else(|| w.last.get(id).copied()).unwrap_or("stopped"))
}

pub fn players(id: &str) -> Vec<String> {
    with(|w| w.procs.get(id).map(|p| p.players.iter().cloned().collect()).unwrap_or_default())
}

pub fn online(id: &str) -> Option<i64> {
    with(|w| w.procs.get(id).and_then(|p| p.online))
}

pub fn net(id: &str) -> Option<ServerNet> {
    with(|w| {
        let p = w.procs.get(id)?;
        let mut n = p.net.clone()?;
        n.bedrock_address = p.bedrock.clone();
        Some(n)
    })
}

/// The console so far (the current run, or the last one).
pub fn log(id: &str) -> Vec<LogLine> {
    with(|w| w.logs.get(id).map(|l| l.iter().cloned().collect()).unwrap_or_default())
}

fn emit_state(id: &str, code: Option<i32>) {
    let event = ServerEvent { server_id: id.to_string(), state: state(id), players: players(id), online: online(id), net: net(id), code };
    emit("server", event);
}

fn set_net(id: &str, n: Option<ServerNet>) {
    let open_at = |n: &Option<ServerNet>| n.as_ref().filter(|n| n.state == "open").map(|n| n.address.clone());
    let now = open_at(&n);
    let before = with(|w| {
        let p = w.procs.get_mut(id)?;
        let was = open_at(&p.net);
        p.net = n;
        Some(was)
    });
    emit_state(id, None);
    // Newly reachable, or at a new address (not every traffic update): re-check (and with Cloudflare, update)
    // the server's own domain for this address.
    if now.is_some() && before.flatten() != now {
        tokio::spawn(super::domain::on_open(id.to_string()));
    }
}

/// Whether the server's own domain points at its current address (see domain.rs).
pub fn set_domain_ok(id: &str, ok: Option<bool>) {
    let changed = with(|w| match w.procs.get_mut(id).and_then(|p| p.net.as_mut()) {
        Some(n) if n.domain_ok != ok => {
            n.domain_ok = ok;
            true
        }
        _ => false,
    });
    if changed {
        emit_state(id, None);
    }
}

// ---------- Log patterns ----------

struct Patterns {
    ansi: Regex,
    done: Regex,
    joined: Regex,
    left: Regex,
    /// A real player name (not "Anonymous Player", which servers send when names are hidden).
    player_name: Regex,
    list: Regex,
    /// Bedrock Dedicated Server: "Player connected: Name, xuid: …" (gamertags may have spaces).
    bedrock_joined: Regex,
    bedrock_left: Regex,
}

fn patterns() -> &'static Patterns {
    static P: OnceLock<Patterns> = OnceLock::new();
    P.get_or_init(|| Patterns {
        ansi: Regex::new(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[()][A-Za-z0-9]").unwrap(),
        // The last ones: Velocity, BungeeCord, Glowstone and Cuberite.
        done: Regex::new(r#"Done \(\d+[.,]?\d*m?s\)!|INFO\] Server started\.|INFO\]:? Listening on /|Ready for connections|Started server; took|INFO \] Binding to /|Startup complete"#).unwrap(),
        joined: Regex::new(r"(?:\]|INFO)\]?: ([A-Za-z0-9_.]{1,17}) joined the game\s*$").unwrap(),
        left: Regex::new(r"(?:\]|INFO)\]?: ([A-Za-z0-9_.]{1,17}) left the game\s*$").unwrap(),
        player_name: Regex::new(r"^[A-Za-z0-9_.]{1,17}$").unwrap(),
        list: Regex::new(r"There are \d+ (?:of a max(?:imum)? of|out of maximum) \d+ players online[.:]?\s*(.*)$").unwrap(),
        bedrock_joined: Regex::new(r"Player connected: (.+?), xuid").unwrap(),
        bedrock_left: Regex::new(r"Player disconnected: (.+?), xuid").unwrap(),
    })
}

/// Reacts to one console line: "Done" means the server is up; joins/leaves/`list` keep the player list.
fn on_line(id: &str, text: &str) -> bool {
    let p = patterns();
    let mut changed = false;
    let mut became_running = false;
    with(|w| {
        let Some(proc) = w.procs.get_mut(id) else { return };
        if proc.state == "starting" && p.done.is_match(text) {
            proc.state = "running";
            changed = true;
            became_running = true;
        }
        if let Some(c) = p.joined.captures(text).or_else(|| p.bedrock_joined.captures(text)) {
            changed |= proc.players.insert(c[1].to_string());
        } else if let Some(c) = p.left.captures(text).or_else(|| p.bedrock_left.captures(text)) {
            changed |= proc.players.remove(&c[1]);
        } else if let Some(c) = p.list.captures(text) {
            let names: BTreeSet<String> = c[1].split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
            if names != proc.players {
                proc.players = names;
                changed = true;
            }
        }
    });
    if changed {
        emit_state(id, None);
    }
    became_running
}

// ---------- Start / stop ----------

/// Aikar's G1GC flags (https://mcflags.emc.gs), tuned for Minecraft servers. G1RSetUpdatingPauseIntervalMillis
/// is left out on purpose: newer JDKs reject it, and an unknown -XX option stops Java from starting.
pub fn optimized_flags(memory_mb: u32) -> Vec<String> {
    // Bigger heaps (over 12 GB) get a larger young generation and regions.
    let big = memory_mb > 12 * 1024;
    let (new_size, max_new, region, reserve, ihop) = if big { (40, 50, "16M", 15, 20) } else { (30, 40, "8M", 20, 15) };
    [
        "-XX:+UseG1GC".to_string(),
        "-XX:+ParallelRefProcEnabled".into(),
        "-XX:MaxGCPauseMillis=200".into(),
        "-XX:+UnlockExperimentalVMOptions".into(),
        "-XX:+DisableExplicitGC".into(),
        format!("-XX:G1NewSizePercent={new_size}"),
        format!("-XX:G1MaxNewSizePercent={max_new}"),
        format!("-XX:G1HeapRegionSize={region}"),
        format!("-XX:G1ReservePercent={reserve}"),
        "-XX:G1HeapWastePercent=5".into(),
        "-XX:G1MixedGCCountTarget=4".into(),
        format!("-XX:InitiatingHeapOccupancyPercent={ihop}"),
        "-XX:G1MixedGCLiveThresholdPercent=90".into(),
        "-XX:SurvivorRatio=32".into(),
        "-XX:+PerfDisableSharedMem".into(),
        "-XX:MaxTenuringThreshold=1".into(),
        "-Dusing.aikars.flags=https://mcflags.emc.gs".into(),
        "-Daikars.new.flags=true".into(),
    ]
    .to_vec()
}

/// A proxy's flags, as Birdflop's generator gives them (https://www.birdflop.com/resources/flags): a proxy keeps little
/// in memory, so small regions and none of Aikar's young-generation tuning. AlwaysPreTouch stays out, as for servers.
pub fn proxy_flags() -> Vec<String> {
    ["-XX:+UseG1GC", "-XX:G1HeapRegionSize=4M", "-XX:+UnlockExperimentalVMOptions", "-XX:+ParallelRefProcEnabled", "-XX:MaxInlineLevel=15"]
        .map(String::from)
        .to_vec()
}

/// Purpur, Pufferfish and Leaf draw maps with Java's vector API when its module is there; it needs Java 17, which
/// Minecraft 1.18 and newer run on (on older Java the flag would stop the server from starting).
fn uses_vectors(meta: &ServerMeta) -> bool {
    matches!(meta.kind, ServerKind::Purpur | ServerKind::Pufferfish | ServerKind::Leaf)
        && crate::game::loaders::compare_versions(&meta.mc_version, "1.18") != std::cmp::Ordering::Less
}

/// Puts the files the server still needs by hand in place when they turn up (kept copies, the same pack's instances,
/// Downloads), notes what it added and returns what's still missing. The server's list keeps only those.
async fn collect_downloads(meta: &ServerMeta, dir: &Path, notes: &mut Vec<String>) -> Vec<crate::core::types::PendingDownload> {
    if meta.pending_downloads.is_empty() {
        return Vec::new();
    }
    let pack = meta.modpack.as_ref().and_then(|m| m.project_id.as_deref());
    let Ok(got) = crate::content::manual::collect_for_server(dir, meta.pending_downloads.clone(), pack).await else {
        return meta.pending_downloads.clone();
    };
    if !got.found.is_empty() {
        if let Ok(mut m) = store::get(&meta.id).await {
            m.pending_downloads = got.remaining.clone();
            let _ = store::save(&m).await;
        }
    }
    notes.extend(got.found.iter().map(|f| format!("Found {f}, which the pack needs from its author's website")));
    got.remaining
}

/// The heap starts small and grows when the server needs it: same tick times, far less RAM on a quiet server.
fn heap_flags(memory_mb: u32) -> Vec<String> {
    vec![format!("-Xmx{memory_mb}M"), format!("-Xms{}M", memory_mb.min(1024))]
}

/// The Java arguments a server starts with: memory, optimised flags (if on), the player's own JVM arguments
/// (after ours, so they can override), then the server jar or @argument file and `nogui`.
pub fn launch_args(meta: &ServerMeta) -> Result<Vec<String>> {
    let memory = meta.memory_mb.max(512);
    let pack = if meta.pack_flags { store::dir(&meta.id).map(|d| pack_flags(&d)).unwrap_or_default() } else { Vec::new() };
    let mut args = if !pack.is_empty() {
        // The pack's own flags; the server's memory setting fills in when the pack doesn't cap the heap.
        let mut a = pack;
        if !a.iter().any(|f| f.starts_with("-Xmx")) {
            a.insert(0, format!("-Xmx{memory}M"));
        }
        a
    } else if meta.optimized_flags {
        let mut a = heap_flags(memory);
        a.extend(if meta.kind.proxy() { proxy_flags() } else { optimized_flags(memory) });
        if uses_vectors(meta) {
            a.push("--add-modules=jdk.incubator.vector".into());
        }
        a
    } else {
        heap_flags(memory)
    };
    // A Thai system locale makes Java write Buddhist-era years (2569) in the server's logs and file dates; the
    // player's own JVM arguments, added after, can still set another locale.
    args.extend(["-Duser.language=en".to_string(), "-Duser.country=US".to_string()]);
    if let Some(extra) = meta.jvm_args.as_deref() {
        args.extend(split_args(extra));
    }
    match (&meta.launch.jar, &meta.launch.args_file) {
        (_, Some(file)) => args.push(format!("@{file}")),
        (Some(jar), None) => {
            args.push("-jar".into());
            args.push(jar.clone());
        }
        (None, None) => bail!("{} isn't fully installed. Create it again.", meta.name),
    }
    if meta.kind == ServerKind::Velocity {
        args.extend(["--port".to_string(), meta.port.to_string()]);
    } else if meta.kind == ServerKind::Geyser {
        args.extend(["--nogui".to_string(), format!("--bedrock.port={}", meta.port)]);
    } else if !meta.kind.proxy() && !meta.kind.bedrock() && meta.kind != ServerKind::Glowstone && !args.iter().any(|a| a == "nogui" || a == "--nogui") {
        args.push("nogui".into());
    }
    Ok(args)
}

/// The port in the config of software without server.properties (Velocity takes it as an argument).
async fn write_own_port(meta: &ServerMeta, dir: &Path) -> Result<()> {
    let (file, text) = match meta.kind {
        ServerKind::Bungeecord | ServerKind::Waterfall | ServerKind::Travertine => ("config.yml", port_in_bungee_config(&tokio::fs::read_to_string(dir.join("config.yml")).await.unwrap_or_default(), meta.port)),
        ServerKind::Waterdogpe => ("config.yml", port_in_waterdog_config(&tokio::fs::read_to_string(dir.join("config.yml")).await.unwrap_or_default(), meta.port)),
        ServerKind::Pumpkin => ("pumpkin.toml", port_in_pumpkin_config(&tokio::fs::read_to_string(dir.join("pumpkin.toml")).await.unwrap_or_default(), meta.port)),
        ServerKind::Cuberite => ("settings.ini", port_in_cuberite_settings(&tokio::fs::read_to_string(dir.join("settings.ini")).await.unwrap_or_default(), meta.port)),
        ServerKind::Nanolimbo => match tokio::fs::read_to_string(dir.join("settings.yml")).await {
            Ok(text) => ("settings.yml", port_in_nanolimbo_settings(&text, meta.port)),
            Err(_) => return Ok(()),
        },
        _ => return Ok(()),
    };
    Ok(tokio::fs::write(dir.join(file), text).await?)
}

/// NanoLimbo's settings.yml listening on every address, on `port` (its own default is localhost:65535).
fn port_in_nanolimbo_settings(text: &str, port: u16) -> String {
    let ip = regex::Regex::new(r#"(?m)^([ \t]+ip:[ \t]*)"[^"]*""#).expect("valid pattern");
    let text = ip.replacen(text, 1, r#"${1}"0.0.0.0""#);
    let p = regex::Regex::new(r"(?m)^([ \t]+port:[ \t]*)\d+").expect("valid pattern");
    p.replacen(&text, 1, |c: &regex::Captures| format!("{}{port}", &c[1])).into_owned()
}

/// BungeeCord's config.yml with the listener on `port`; a new one holds only that (it fills in the rest itself).
fn port_in_bungee_config(text: &str, port: u16) -> String {
    if text.trim().is_empty() {
        return format!("listeners:\n- host: 0.0.0.0:{port}\n");
    }
    let re = regex::Regex::new(r"(?m)^([ \t]*-?[ \t]*host:[ \t]*)(\S+):\d+[ \t]*$").expect("valid pattern");
    re.replace(text, |c: &regex::Captures| format!("{}{}:{port}", &c[1], &c[2])).into_owned()
}

/// WaterdogPE's config.yml with its listener on `port`; a new one holds only that.
fn port_in_waterdog_config(text: &str, port: u16) -> String {
    if text.trim().is_empty() {
        return format!("listener:\n  host: 0.0.0.0:{port}\n");
    }
    port_in_bungee_config(text, port)
}

/// Pumpkin's pumpkin.toml with Java players on `port`; a new one holds only that.
fn port_in_pumpkin_config(text: &str, port: u16) -> String {
    let mut section = "";
    let mut out: Vec<String> = Vec::new();
    let mut found = false;
    for line in text.lines() {
        let t = line.trim();
        if t.starts_with('[') {
            section = t;
        }
        if section == "[networking.java]" && t.starts_with("address") {
            let host = t.split('"').nth(1).and_then(|a| a.rsplit_once(':')).map_or("0.0.0.0", |(h, _)| h);
            out.push(format!("address = \"{host}:{port}\""));
            found = true;
        } else {
            out.push(line.to_string());
        }
    }
    if !found {
        out.push(format!("[networking.java]\naddress = \"0.0.0.0:{port}\""));
    }
    out.join("\n") + "\n"
}

/// Cuberite's settings.ini with its port.
fn port_in_cuberite_settings(text: &str, port: u16) -> String {
    if text.trim().is_empty() {
        return format!("[Server]\nPorts={port}\n");
    }
    let re = regex::Regex::new(r"(?m)^Ports=.*$").expect("valid pattern");
    re.replace(text, format!("Ports={port}")).into_owned()
}

/// The Java flags a server pack sets for itself, in the order Java would read them: user_jvm_args.txt (Forge and
/// NeoForge), JAVA_ARGS in variables.txt (the common server start scripts), then the -X flags on the java line of a
/// start script. Repeated flags keep their first setting. Empty when the pack sets none.
pub fn pack_flags(dir: &Path) -> Vec<String> {
    let read = |name: &str| std::fs::read_to_string(dir.join(name)).unwrap_or_default();
    let mut found: Vec<String> = Vec::new();
    for line in read("user_jvm_args.txt").lines() {
        let l = line.trim();
        if !l.is_empty() && !l.starts_with('#') {
            found.extend(split_args(l));
        }
    }
    for line in read("variables.txt").lines() {
        if let Some(v) = line.trim().strip_prefix("JAVA_ARGS=") {
            found.extend(split_args(v.trim().trim_matches(|c| c == '"' || c == '\'')));
        }
    }
    for script in ["start.bat", "start.sh", "startserver.bat", "startserver.sh", "start.cmd", "ServerStart.bat", "ServerStart.sh"] {
        for line in read(script).lines() {
            let l = line.trim();
            if l.starts_with('#') || l.to_lowercase().starts_with("rem ") || !l.to_lowercase().contains("java") {
                continue;
            }
            // Only plain flags: anything built from the script's own variables can't be read here.
            found.extend(split_args(l).into_iter().filter(|a| a.starts_with("-X") && !a.contains('%') && !a.contains('$')));
        }
    }
    let key = |f: &str| -> String {
        for p in ["-Xmx", "-Xms", "-Xss", "-Xmn"] {
            if f.starts_with(p) {
                return p.to_string();
            }
        }
        // -XX:+Flag / -XX:-Flag / -XX:Flag=value, and -Dname=value, are one setting each.
        f.trim_start_matches("-XX:").trim_start_matches(['+', '-']).split('=').next().unwrap_or(f).to_string()
    };
    let mut seen = BTreeSet::new();
    found
        .into_iter()
        .filter(|f| f.starts_with('-') && f != "-jar" && f != "-cp" && !f.starts_with("-classpath"))
        .filter(|f| seen.insert(key(f)))
        .collect()
}

/// Starts a server. Returns once Java is running; the server is watched in the background and reports
/// through "server" / "serverLog" events.
pub async fn start(id: &str) -> Result<()> {
    crate::core::storage::ensure_not_moving()?;
    if is_running(id) {
        bail!("This server is already running");
    }
    if crate::content::packswitch::is_switching(&format!("server:{id}")) {
        crate::bail_tr!("packswitch.wait", "Wait for the modpack version switch to finish first");
    }
    let meta = store::get(id).await?;
    let dir = store::dir(id)?;
    if meta.kind.needs_eula() && !store::eula_accepted(id).await {
        bail!("Agree to the Minecraft EULA before starting {}.", meta.name);
    }
    let bedrock = meta.kind.bedrock();
    let port_free = if bedrock { network::udp_port_free(meta.port) } else { network::port_free(meta.port) };
    if !port_free {
        bail!("Port {} is already in use (maybe another server is running). Pick a different port in the server's settings.", meta.port);
    }
    // Bedrock, Cuberite, Pumpkin, Horizon and PocketMine's PHP are programs of their own; everything else runs Java.
    let args = if meta.launch.exe.is_some() { meta.launch.exe_args.clone() } else { launch_args(&meta)? };
    if meta.kind == ServerKind::Bedrock && meta.launch.exe.is_none() {
        bail!("{} isn't fully installed. Create it again.", meta.name);
    }
    for (_, file) in [("jar", &meta.launch.jar), ("args", &meta.launch.args_file), ("exe", &meta.launch.exe)] {
        if let Some(f) = file {
            if !crate::core::fsutil::safe_join(&dir, f)?.is_file() {
                bail!("{f} is missing from the server folder. Create the server again.");
            }
        }
    }

    // Register before the slow part (Java lookup) so a second click can't start it twice.
    let (stdin_tx, mut stdin_rx) = mpsc::unbounded_channel::<String>();
    let (kill_tx, mut kill_rx) = mpsc::unbounded_channel::<()>();
    let (lines_tx, _) = broadcast::channel::<String>(512);
    let run = RUNS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    with(|w| {
        w.procs.insert(
            id.to_string(),
            Proc {
                run,
                stdin: stdin_tx,
                kill: kill_tx,
                state: "starting",
                players: BTreeSet::new(),
                online: None,
                stopping: false,
                net: None,
                lines: lines_tx.clone(),
                bedrock: None,
                bedrock_port: None,
                pid: None,
                max_mb: None,
                stop_command: meta.kind.stop_command(),
            },
        );
        w.logs.insert(id.to_string(), VecDeque::new());
        w.last.remove(id);
    });
    emit_state(id, None);

    let fail = |e: anyhow::Error| {
        with(|w| w.procs.remove(id));
        emit_state(id, None);
        e
    };
    installers::refresh_horizon(&meta, &dir).await;
    let program = match &meta.launch.exe {
        Some(exe) => crate::game::mojang::plain(&crate::core::fsutil::safe_join(&dir, exe)?),
        _ => installers::choose_java(&meta).await.map_err(fail)?,
    };
    let mut ports = vec![("server-port", meta.port.to_string())];
    if bedrock {
        ports.push(("server-portv6", (meta.port + 1).to_string()));
    }
    if meta.kind.uses_properties() {
        properties::set_values(&dir, &ports).await.map_err(fail)?;
    } else {
        write_own_port(&meta, &dir).await.map_err(fail)?;
    }
    // Plugin/mod changes queued while the server last ran (normally applied when it stopped).
    let mut applied = take_notes(id);
    applied.extend(super::plugins::apply_pending(id).await.unwrap_or_default());
    let missing = collect_downloads(&meta, &dir, &mut applied).await;
    let started_at = std::time::SystemTime::now();

    // Only Paperclip, Spigot and Forge 1.7.10–1.12.2 need it (old log4j cuts jar URLs at the first '!' and then
    // scans the whole drive); other loaders resolve real paths and break across drives.
    let legacy_forge = meta.kind == ServerKind::Forge && crate::game::loaders::is_legacy_mc(&meta.mc_version);
    let run_dir = if meta.kind.bukkit() || legacy_forge || matches!(meta.kind, ServerKind::Magma | ServerKind::Catserver | ServerKind::Crucible) {
        launch_dir(id, &dir).await
    } else {
        dir.clone()
    };
    let mut cmd = hidden_command(&program);
    cmd.args(&args)
        .current_dir(&run_dir)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| fail(anyhow!("Couldn't start {program}: {e}")))?;
    let (pid, max_mb) = (child.id(), meta.launch.exe.is_none().then_some(meta.memory_mb));
    with(|w| {
        if let Some(p) = w.procs.get_mut(id) {
            p.pid = pid;
            p.max_mb = max_mb;
        }
    });
    store::touch_started(id).await;

    // Batch console lines so a chatty server doesn't flood the UI.
    let pending: Arc<Mutex<Vec<LogLine>>> = Arc::new(Mutex::new(Vec::new()));
    let flush = {
        let (pending, id) = (pending.clone(), id.to_string());
        move || {
            let lines = std::mem::take(&mut *pending.lock().unwrap());
            if !lines.is_empty() {
                emit("serverLog", ServerLogEvent { server_id: id.clone(), lines });
            }
        }
    };
    let push = {
        let (pending, id, lines_tx, public) = (pending.clone(), id.to_string(), lines_tx.clone(), meta.public);
        move |l: LogLine| {
            let text = patterns().ansi.replace_all(&l.text, "").trim_end().to_string();
            let text = text.trim_start_matches("> ").to_string();
            if text.trim().is_empty() {
                return;
            }
            let line = LogLine { text: text.clone(), level: l.level };
            with(|w| {
                let log = w.logs.entry(id.clone()).or_default();
                log.push_back(line.clone());
                while log.len() > LOG_KEEP {
                    log.pop_front();
                }
            });
            pending.lock().unwrap().push(line);
            let _ = lines_tx.send(text.clone());
            if on_line(&id, &text) {
                if public {
                    tokio::spawn(open_internet(id.clone()));
                }
                // Plugins only change while a server is down: its listing catches up here.
                let listed = id.clone();
                tokio::spawn(async move {
                    let _ = super::listing::get(&listed).await;
                });
            }
        }
    };
    push(LogLine { text: format!("ResinCraft is starting {} ({})", meta.name, installers::describe(&meta)), level: "info" });
    for text in applied {
        push(LogLine { text, level: "info" });
    }
    for p in &missing {
        push(LogLine {
            text: format!("Missing {} ({}): its author only allows downloads from their website. Download it from {} and put it in {}/, or the server may crash.", p.title, p.file_name, p.url, p.folder),
            level: "warn",
        });
    }
    if !bedrock {
        push(LogLine { text: format!("Java: {program}"), level: "info" });
        push(LogLine { text: format!("Command: java {}", args.join(" ")), level: "debug" });
    }

    let mut readers = Vec::new();
    if let Some(mut out) = child.stdout.take() {
        let push = push.clone();
        readers.push(tokio::spawn(async move {
            let mut parser = LogParser::new(push);
            let mut buf = vec![0u8; 16 * 1024];
            while let Ok(n) = out.read(&mut buf).await {
                if n == 0 {
                    break;
                }
                parser.feed_bytes(&buf[..n]);
            }
            parser.feed("\n");
        }));
    }
    if let Some(mut err) = child.stderr.take() {
        let push = push.clone();
        readers.push(tokio::spawn(async move {
            let mut parser = LogParser::new(move |l: LogLine| push(LogLine { level: if l.level == "info" { "warn" } else { l.level }, ..l }));
            let mut buf = vec![0u8; 16 * 1024];
            while let Ok(n) = err.read(&mut buf).await {
                if n == 0 {
                    break;
                }
                parser.feed_bytes(&buf[..n]);
            }
            parser.feed("\n");
        }));
    }
    if let Some(mut stdin) = child.stdin.take() {
        tokio::spawn(async move {
            while let Some(line) = stdin_rx.recv().await {
                if stdin.write_all(format!("{line}\n").as_bytes()).await.is_err() || stdin.flush().await.is_err() {
                    break;
                }
            }
        });
    }
    let ticker = {
        let flush = flush.clone();
        tokio::spawn(async move {
            let mut iv = tokio::time::interval(Duration::from_millis(120));
            loop {
                iv.tick().await;
                flush();
            }
        })
    };

    if !bedrock {
        tokio::spawn(watch_players(id.to_string(), run, meta.port));
    }
    // Its CPU limit, and its CPU and storage use for the page (server/limits.rs).
    if let Some(pid) = pid {
        tokio::spawn(super::limits::watch(id.to_string(), run, pid, meta.clone()));
    }
    let id = id.to_string();
    let port = meta.port;
    let modded = meta.kind.modded();
    tokio::spawn(async move {
        let mut killed = false;
        let status = loop {
            tokio::select! {
                s = child.wait() => break s,
                Some(()) = kill_rx.recv(), if !killed => {
                    killed = true;
                    let _ = child.start_kill();
                }
            }
        };
        for r in readers {
            let _ = tokio::time::timeout(Duration::from_secs(5), r).await;
        }
        let code = status.as_ref().ok().and_then(|s| s.code());
        let stopping = with(|w| w.procs.get(&id).map(|p| p.stopping).unwrap_or(false));
        let crashed = !killed && !stopping && code != Some(0);
        // A modded server that crashed while starting because a mod reached for the game client: turn those mods
        // off and start again (each round turns off at least one jar, so this ends). Until then they stay on.
        let mut retry = false;
        if crashed && modded && with(|w| w.procs.get(&id).map(|p| p.state == "starting").unwrap_or(false)) {
            let log: Vec<String> = with(|w| w.logs.get(&id).map(|l| l.iter().map(|x| x.text.clone()).collect()).unwrap_or_default());
            let dir = store::dir(&id).ok();
            if let Some(dir) = dir {
                let mut notes = Vec::new();
                for jar in super::clientmods::culprits(&dir, &log, started_at) {
                    let name = jar.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                    if super::clientmods::disable_crashed(&dir, &jar).await {
                        notes.push(format!("Turned off {name}: it crashed the server reaching for the game client"));
                    }
                }
                // The crash shows a reach for the game client but names no jar: turn off the mods known to be
                // client-only instead (Modrinth, the bundled list, the jars' own markers).
                if notes.is_empty() && super::clientmods::client_crash(&log) {
                    for title in super::clientmods::sweep(&dir).await {
                        notes.push(format!("Turned off {title}: it only runs on the game client and the server crashed reaching for it"));
                    }
                }
                if !notes.is_empty() {
                    notes.iter().for_each(|text| push(LogLine { text: text.clone(), level: "warn" }));
                    push(LogLine { text: "Starting again without them…".into(), level: "info" });
                    add_notes(&id, notes);
                    retry = true;
                }
            }
        }
        // Without the files its author only allows from their website, a pack's other mods can fail on it.
        if crashed && !retry {
            if let Ok(m) = store::get(&id).await {
                if !m.pending_downloads.is_empty() {
                    let names: Vec<&str> = m.pending_downloads.iter().map(|p| p.file_name.as_str()).collect();
                    push(LogLine { text: format!("The server is still missing files you need to download yourself: {}. Get them from the list above the console.", names.join(", ")), level: "warn" });
                }
            }
        }
        close_internet(&id, port).await;
        // Swap in plugin/mod changes that waited for the server to let go of its jars.
        match super::plugins::apply_pending(&id).await {
            Ok(lines) => lines.into_iter().for_each(|text| push(LogLine { text, level: "info" })),
            Err(e) => push(LogLine { text: format!("Couldn't apply queued plugin changes: {e}"), level: "warn" }),
        }
        let shown = if killed { "killed".to_string() } else { code.map(|c| c.to_string()).unwrap_or_else(|| "unknown".into()) };
        push(LogLine { text: format!("Server exited ({shown})"), level: if crashed { "error" } else { "info" } });
        flush();
        ticker.abort();
        with(|w| {
            w.procs.remove(&id);
            w.last.insert(id.clone(), if crashed { "crashed" } else { "stopped" });
        });
        emit_state(&id, code);
        if retry {
            tokio::spawn(start_again(id));
        }
    });
    Ok(())
}

/// How often a running Java server is asked who's online.
const PLAYER_POLL: Duration = Duration::from_secs(5);

/// Asks the running server who's online every few seconds (the server-list ping, as the game's server list does), so
/// the list stays right when join lines are missed or a modpack changes them. Ends with the run.
async fn watch_players(id: String, run: u64, port: u16) {
    let addr = format!("127.0.0.1:{port}");
    loop {
        tokio::time::sleep(PLAYER_POLL).await;
        match with(|w| w.procs.get(&id).map(|p| (p.run == run, p.state))) {
            Some((true, "running")) => {}
            Some((true, _)) => continue,
            _ => return,
        }
        let Ok(status) = crate::player::servers::ping_server(&addr, Duration::from_secs(3)).await else { continue };
        let changed = with(|w| match w.procs.get_mut(&id) {
            Some(p) if p.run == run => merge_players(&mut p.players, &mut p.online, status.players.online, &status.players.sample),
            _ => false,
        });
        if changed {
            emit_state(&id, None);
        }
    }
}

/// Folds a ping's answer into the names read from the console: a full list replaces them, nobody online clears them,
/// and a partial list (names hidden, or more than the 12 a ping carries) only adds names. Returns whether anything
/// changed.
fn merge_players(players: &mut BTreeSet<String>, count: &mut Option<i64>, online: i64, sample: &[String]) -> bool {
    let before = (players.clone(), *count);
    let names: BTreeSet<String> = sample.iter().filter(|n| patterns().player_name.is_match(n)).cloned().collect();
    if online <= 0 {
        players.clear();
    } else if names.len() as i64 == online {
        *players = names;
    } else {
        players.extend(names);
    }
    *count = Some(online.max(0));
    (players.clone(), *count) != before
}

/// Starts a server again after client-only mods were moved out of a crashed start (boxed: start spawns this).
fn start_again(id: String) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send>> {
    Box::pin(async move {
        if let Err(e) = start(&id).await {
            eprintln!("[server] couldn't start {id} again: {e:#}");
        }
    })
}

/// Console lines to show at the top of a server's next run (the run's own log is cleared when it starts).
fn notes() -> &'static Mutex<HashMap<String, Vec<String>>> {
    static N: OnceLock<Mutex<HashMap<String, Vec<String>>>> = OnceLock::new();
    N.get_or_init(Default::default)
}

fn add_notes(id: &str, lines: Vec<String>) {
    notes().lock().unwrap().entry(id.to_string()).or_default().extend(lines);
}

fn take_notes(id: &str) -> Vec<String> {
    notes().lock().unwrap().remove(id).unwrap_or_default()
}

/// The folder the server runs in. Paperclip (Paper, Purpur, Folia) and Spigot refuse paths containing '!' or '+'
/// (Java jar URLs use "!/" as a separator), so such folders are reached through a link at a clean location.
async fn launch_dir(id: &str, dir: &std::path::Path) -> PathBuf {
    let bad = |p: &std::path::Path| p.to_string_lossy().contains(['!', '+']);
    if !bad(dir) {
        return dir.to_path_buf();
    }
    for root in link_roots(dir).into_iter().filter(|r| !bad(r)) {
        let link = root.join(id);
        let (link2, target) = (link.clone(), dir.to_path_buf());
        let made = tokio::task::spawn_blocking(move || -> std::io::Result<()> {
            std::fs::create_dir_all(link2.parent().unwrap_or(&link2))?;
            // Removing a junction/symlink removes only the link, never the server files.
            if std::fs::symlink_metadata(&link2).is_ok() {
                std::fs::remove_dir(&link2).or_else(|_| std::fs::remove_file(&link2))?;
            }
            make_link(&link2, &target)
        })
        .await;
        if matches!(made, Ok(Ok(()))) && link.join("server.json").is_file() {
            return link;
        }
    }
    dir.to_path_buf()
}

/// Where '!'-free links to server folders go.
fn link_roots(dir: &std::path::Path) -> Vec<PathBuf> {
    // Same drive first, so paths between the link and the real folder stay comparable.
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Some(drive) = dir.ancestors().last() {
        roots.push(drive.join(".resincraft-server-links"));
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        roots.push(PathBuf::from(local).join("ResinCraft").join("server-links"));
    }
    roots.push(std::env::temp_dir().join("resincraft-server-links"));
    roots.retain(|r| !r.to_string_lossy().contains('!'));
    roots
}

/// Removes the link made by `launch_dir` (only the link; the server folder is untouched).
pub fn forget_link(id: &str) {
    let Ok(dir) = store::dir(id) else { return };
    for root in link_roots(&dir) {
        let link = root.join(id);
        if std::fs::symlink_metadata(&link).is_ok() {
            let _ = std::fs::remove_dir(&link).or_else(|_| std::fs::remove_file(&link));
        }
    }
}

#[cfg(windows)]
fn make_link(link: &std::path::Path, target: &std::path::Path) -> std::io::Result<()> {
    // A directory junction needs no admin rights or developer mode (unlike a symlink).
    use std::os::windows::process::CommandExt;
    let status = std::process::Command::new("cmd")
        .arg("/C")
        .arg("mklink")
        .arg("/J")
        .arg(link)
        .arg(target)
        .creation_flags(crate::game::java::CREATE_NO_WINDOW)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()?;
    if status.success() {
        Ok(())
    } else {
        Err(std::io::Error::other("mklink failed"))
    }
}

#[cfg(not(windows))]
fn make_link(link: &std::path::Path, target: &std::path::Path) -> std::io::Result<()> {
    std::os::unix::fs::symlink(target, link)
}

fn net_state(state: &'static str, address: Option<String>, error: Option<String>, via: Option<&'static str>) -> ServerNet {
    ServerNet {
        state,
        address,
        error,
        via,
        error_text: None,
        claim_url: None,
        domain_ok: None,
        playit_hint: false,
        resin: None,
        resin_hint: false,
        bedrock_address: None,
    }
}

/// Why ResinCraft Relay wasn't used, for the card (out of data: it offers a top-up).
fn resin_failed(e: &anyhow::Error) -> ResinNet {
    let error = text_of(e).cloned().unwrap_or_else(|| Text::plain(e.to_string()));
    let data = (error.key == "hostRelay.overQuota").then_some("out");
    ResinNet { error: Some(error), data, banned: relay::is_banned(e), ..ResinNet::default() }
}

/// What the account's data looks like now: used, its cap, top-ups, and whether it's low or out.
fn apply_usage(resin: &mut ResinNet, usage: &resincraft_relay::proto::Usage) {
    resin.used_bytes = usage.bytes;
    // Relays before protocol 4 don't send the account's cap; the one from going online stays.
    if usage.cap_bytes > 0 || usage.unlimited {
        resin.limit_bytes = usage.cap_bytes;
    }
    resin.unlimited = usage.unlimited;
    resin.topup_bytes = usage.topup_bytes;
    resin.topups_left = usage.topups_left;
    resin.can_top_up = usage.can_top_up();
    let left = (resin.limit_bytes > 0 && !usage.unlimited).then(|| resin.limit_bytes.saturating_sub(usage.bytes));
    resin.data = match left {
        Some(0) => Some("out"),
        Some(l) if l < usage.low_bytes => Some("low"),
        _ => None,
    };
    if usage.unlimited {
        resin.ends_at = None;
        resin.warning = None;
        resin.soon = false;
    }
}

/// Brings the server online through ResinCraft Relay (`<name>.rscraft.resincore.tech`). Ok also when the server
/// stopped meanwhile: nothing more to do then.
async fn open_resin(id: &str) -> Result<()> {
    let Ok(meta) = store::get(id).await else { return Ok(()) };
    let status_id = id.to_string();
    // A Java server with Geyser asks the relay for a port for its Bedrock players too.
    let geyser = if meta.kind.bedrock() { None } else { geyser_port(id).await };
    let opened = relay::open(id, meta.port, meta.tunnel == TunnelMode::Resin, meta.kind.bedrock(), geyser, move |s| on_resin_status(&status_id, s)).await?;
    if !is_running(id) || net(id).is_none() {
        opened.task.abort();
        return Ok(());
    }
    with(|w| {
        if let Some(old) = w.tunnels.insert(id.to_string(), opened.task) {
            old.abort();
        }
    });
    let mut resin = ResinNet {
        name: Some(opened.name),
        limit_bytes: opened.limits.monthly_bytes,
        continue_secs: relay::continue_window(&opened.limits),
        paused: opened.paused.as_ref().map(|(_, m)| m.clone().unwrap_or_default()),
        off: opened.paused.as_ref().is_some_and(|(off, _)| *off),
        ..ResinNet::default()
    };
    apply_usage(&mut resin, &opened.usage);
    resin.ends_at = opened.secs_left.map(ends_at);
    if let Some(address) = opened.geyser_address.clone() {
        set_geyser_address(id, address);
    }
    if resin.data.is_some() {
        attention();
    }
    set_net(id, Some(ServerNet { resin: Some(resin), ..net_state("open", Some(opened.address), None, Some("resin")) }));
    Ok(())
}

/// Flashes the launcher in the taskbar (when it isn't in front) so the host sees a relay warning.
fn attention() {
    use tauri::Manager;
    if let Some(w) = crate::core::ctx::app().and_then(|a| a.get_webview_window("main")) {
        let _ = w.request_user_attention(Some(tauri::UserAttentionType::Critical));
    }
}

/// Another full ResinCraft Relay session (the Continue button, or `continue` typed in the console).
pub fn relay_continue(id: &str) -> Result<()> {
    relay::continue_session(id)
}

/// More relay data this month (the "Get 30 GB more" button). After the data ran out and the tunnel couldn't
/// start, sharing starts again with the new data. Returns the bytes added.
pub async fn relay_top_up(id: &str) -> Result<u64> {
    let added = relay::top_up(id).await?;
    let stopped = net(id).is_some_and(|n| n.via != Some("resin") && n.resin.as_ref().is_some_and(|r| r.data == Some("out")));
    if stopped && is_running(id) {
        refresh_internet(id).await;
    }
    Ok(added)
}

/// Starts sharing again after the relay session ended (the "Start again" button).
pub async fn relay_restart(id: &str) {
    refresh_internet(id).await;
}

/// Local Unix ms when a relay session with `secs_left` ends.
fn ends_at(secs_left: u64) -> i64 {
    crate::core::fsutil::now_ms() + secs_left as i64 * 1000
}

/// Updates from a running ResinCraft Relay tunnel: traffic, reconnecting, back online, or given up.
fn on_resin_status(id: &str, status: relay::Status) {
    let Some(mut n) = net(id).filter(|n| n.via == Some("resin")) else { return };
    let before = n.clone();
    let resin = n.resin.get_or_insert_with(ResinNet::default);
    let data_before = resin.data;
    match status {
        relay::Status::Usage(u) => apply_usage(resin, &u),
        relay::Status::TopUp { added_bytes, by_admin, usage } => {
            apply_usage(resin, &usage);
            if by_admin {
                resin.admin_added_bytes += added_bytes;
            }
        }
        relay::Status::ContinueSoon { secs_left } => {
            resin.soon = true;
            resin.ends_at = Some(ends_at(secs_left));
            attention();
        }
        relay::Status::Reconnecting => {
            if resin.reconnecting {
                return;
            }
            resin.reconnecting = true;
        }
        relay::Status::Online { address, geyser_address, limits, usage, secs_left } => {
            if let Some(g) = geyser_address {
                set_geyser_address(id, g);
            }
            resin.reconnecting = false;
            resin.limit_bytes = limits.monthly_bytes;
            resin.continue_secs = relay::continue_window(&limits);
            apply_usage(resin, &usage);
            resin.ends_at = secs_left.map(ends_at);
            resin.soon = false;
            resin.warning = None;
            resin.paused = None;
            resin.off = false;
            n.address = Some(address);
        }
        relay::Status::Warning { secs_left } => {
            let first = resin.warning.is_none();
            let minutes = secs_left.div_ceil(60).max(1);
            resin.warning = Some(minutes as u32);
            resin.ends_at = Some(ends_at(secs_left));
            if first {
                // Players can't be shown a disconnect reason through the relay, so warn them in chat now.
                let plural = if minutes == 1 { "" } else { "s" };
                if let Ok(tx) = sender(id) {
                    let _ = tx.send(format!("say ResinCraft Relay closes in {minutes} minute{plural} unless the host continues."));
                }
                attention();
            }
        }
        relay::Status::Extended { secs_left, continues } => {
            resin.warning = None;
            resin.soon = false;
            resin.ends_at = Some(ends_at(secs_left));
            resin.continues = continues;
        }
        relay::Status::Paused { message, off, .. } => {
            resin.paused = Some(message.unwrap_or_default());
            resin.off = off;
        }
        relay::Status::Resumed => {
            resin.paused = None;
            resin.off = false;
        }
        relay::Status::SessionEnded => {
            let name = resin.name.clone();
            let e = crate::err_tr!("hostRelay.sessionEnded", "The ResinCraft Relay session ended.");
            n = ServerNet {
                error_text: text_of(&e).cloned(),
                resin: Some(ResinNet { name, ended: true, ..ResinNet::default() }),
                ..net_state("failed", None, Some(e.to_string()), None)
            };
        }
        relay::Status::Failed(e) => {
            eprintln!("[server] ResinCraft Relay stopped: {e:#}");
            // Banned: the card and the banner say until when and why (and nothing reconnects).
            let resin = relay::is_banned(&e).then(|| ResinNet { name: resin.name.clone(), ..resin_failed(&e) });
            if resin.is_some() {
                attention();
            }
            n = ServerNet { error_text: text_of(&e).cloned(), resin, ..net_state("failed", None, Some(e.to_string()), None) };
        }
    }
    // Running low or out of data: flash the taskbar once per step (the app shows a notification too).
    if n.resin.as_ref().is_some_and(|r| r.data.is_some() && r.data != data_before) {
        attention();
    }
    if n == before {
        return;
    }
    set_net(id, Some(n));
}

/// Makes a running server reachable from the internet the way its settings say (TunnelMode): the router
/// (UPnP, a direct connection; the lease is renewed while it runs), ResinCraft Relay (a stable name, needs a
/// Microsoft account), playit.gg (a stable address), or the bore relay (no setup at all), which is also the
/// fallback when the others fail. Automatic and playit.gg try ResinCraft Relay first when a Microsoft account is
/// signed in; then Automatic tries playit.gg if this launcher is already linked to it (never a claim page there),
/// then the router, then bore.
async fn open_internet(id: String) {
    let Ok(meta) = store::get(&id).await else { return };
    if meta.kind.bedrock() {
        return open_bedrock(id, meta).await;
    }
    tokio::spawn(open_geyser(id.clone(), meta.name.clone()));
    open_java(id, meta).await
}

/// Keeps a router mapping alive (it has a lease) while the server runs and still uses it.
async fn renew_mapping(id: &str, udp: bool, port: u16, name: &str, in_use: impl Fn() -> bool) {
    loop {
        tokio::time::sleep(Duration::from_secs(network::LEASE_SECS as u64 / 2)).await;
        if !is_running(id) || !in_use() {
            break;
        }
        let _ = if udp { network::open_udp(port, name.to_string()).await } else { network::open_port(port, name.to_string()).await };
    }
}

/// How trying ResinCraft Relay first went.
enum ResinFirst {
    /// Online through it (or the server stopped meanwhile): nothing more to do.
    Done,
    Failed(ResinNet),
    /// The relay could be used, but no Microsoft account is signed in.
    NoAccount,
    /// This build has no relay.
    Unavailable,
}

/// Tries ResinCraft Relay before the other ways.
async fn resin_first(id: &str, meta: &ServerMeta) -> ResinFirst {
    if !relay::usable(meta).await {
        return if relay::settings().is_some() { ResinFirst::NoAccount } else { ResinFirst::Unavailable };
    }
    match open_resin(id).await {
        Ok(()) => ResinFirst::Done,
        Err(_) if !is_running(id) || net(id).is_none() => ResinFirst::Done,
        Err(e) => {
            eprintln!("[server] ResinCraft Relay didn't work, trying the next way: {e:#}");
            ResinFirst::Failed(resin_failed(&e))
        }
    }
}

/// Bedrock servers talk UDP, which bore can't carry: the router (UPnP), then playit.gg (when linked, or chosen),
/// then ResinCraft Relay (a port of its own on the relay). Set to ResinCraft Relay, only the relay is used.
async fn open_bedrock(id: String, meta: ServerMeta) {
    let port = meta.port;
    set_net(&id, Some(net_state("opening", None, None, None)));
    if meta.tunnel == TunnelMode::Manual {
        match network::public_ipv4().await {
            Ok(ip) if is_running(&id) => set_net(&id, Some(net_state("open", Some(format!("{ip}:{port}")), None, Some("manual")))),
            Ok(_) => {}
            Err(e) => set_net(&id, Some(net_state("failed", None, Some(format!("{e}.")), None))),
        }
        return;
    }
    if meta.tunnel == TunnelMode::Resin {
        if let Err(e) = open_resin(&id).await {
            if is_running(&id) && net(&id).is_some() {
                let resin = resin_failed(&e);
                set_net(&id, Some(ServerNet { error_text: resin.error.clone(), resin: Some(resin), ..net_state("failed", None, Some(format!("{e}")), None) }));
            }
        }
        return;
    }
    // ResinCraft Relay first whenever it can be used, then playit.gg, then the router.
    let mut resin_note = None;
    let mut resin_hint = false;
    if matches!(meta.tunnel, TunnelMode::Auto | TunnelMode::Playit) {
        match resin_first(&id, &meta).await {
            ResinFirst::Done => return,
            ResinFirst::Failed(note) => resin_note = Some(note),
            ResinFirst::NoAccount => resin_hint = true,
            ResinFirst::Unavailable => {}
        }
    }
    let mut first_err = None;
    let linked = playit::linked().await;
    if meta.tunnel != TunnelMode::Playit && !linked {
        match network::open_udp(port, meta.name.clone()).await {
            Ok(address) => {
                if !is_running(&id) {
                    network::close_udp(port).await;
                    return;
                }
                set_net(&id, Some(net_state("open", Some(address), None, Some("router"))));
                let check = id.clone();
                renew_mapping(&id, true, port, &meta.name, move || net(&check).map(|n| n.via) == Some(Some("router"))).await;
                return;
            }
            Err(e) => first_err = Some(e),
        }
    }
    if meta.tunnel == TunnelMode::Playit || linked {
        let (claim_id, wanted_id) = (id.clone(), id.clone());
        let opened = playit::open(
            &id,
            port,
            &meta.name,
            true,
            move |url| set_net(&claim_id, Some(ServerNet { claim_url: Some(url), ..net_state("opening", None, None, None) })),
            move || is_running(&wanted_id) && net(&wanted_id).is_some_and(|n| n.state == "opening"),
        )
        .await;
        match opened {
            Ok(address) if is_running(&id) => {
                set_net(&id, Some(net_state("open", Some(address), None, Some("playit"))));
                return;
            }
            Ok(_) => {
                playit::close(&id).await;
                return;
            }
            Err(_) if !is_running(&id) || net(&id).is_none() => return,
            Err(e) => first_err = Some(first_err.map(|f| anyhow!("{f} {e}")).unwrap_or(e)),
        }
    }
    // Linked to playit.gg but it didn't work: the router as the last way.
    if meta.tunnel != TunnelMode::Playit && linked && first_err.is_some() {
        if let Ok(address) = network::open_udp(port, meta.name.clone()).await {
            if !is_running(&id) {
                network::close_udp(port).await;
                return;
            }
            set_net(&id, Some(net_state("open", Some(address), None, Some("router"))));
            let check = id.clone();
            renew_mapping(&id, true, port, &meta.name, move || net(&check).map(|n| n.via) == Some(Some("router"))).await;
            return;
        }
    }
    let msg = first_err.map(|e| format!("{e}.")).unwrap_or_default();
    set_net(&id, Some(ServerNet { playit_hint: !playit::linked().await, resin: resin_note, resin_hint, ..net_state("failed", None, Some(msg), None) }));
}

/// Geyser next to a Java server: opens its UDP port for Bedrock players (the router, else playit.gg once
/// linked). Nothing to do when Geyser isn't installed.
/// Geyser's local UDP port when this Java server has Geyser installed.
async fn geyser_port(id: &str) -> Option<u16> {
    let status = super::plugins::bedrock_status(id).await.ok()?;
    if status.get("geyser").and_then(serde_json::Value::as_bool) != Some(true) {
        return None;
    }
    Some(status.get("port").and_then(serde_json::Value::as_u64).and_then(|p| u16::try_from(p).ok()).unwrap_or(19132))
}

/// Where Bedrock players join this Java server through ResinCraft Relay (Geyser's port there).
fn set_geyser_address(id: &str, address: String) {
    with(|w| {
        if let Some(p) = w.procs.get_mut(id) {
            p.bedrock = Some(address);
            // Not a router mapping: nothing to close on the router later.
            p.bedrock_port = None;
        }
    });
    emit_state(id, None);
}

async fn open_geyser(id: String, name: String) {
    let Some(port) = geyser_port(&id).await else { return };
    // ResinCraft Relay carries Geyser along with the Java server when it can: wait until sharing has settled, and
    // use the router or playit.gg only if the relay didn't give Bedrock players an address.
    for _ in 0..120 {
        if !is_running(&id) {
            return;
        }
        if net(&id).is_none_or(|n| n.state != "opening") {
            break;
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
    if with(|w| w.procs.get(&id).is_some_and(|p| p.bedrock.is_some())) {
        return;
    }
    let set = |address: Option<String>, mapped: Option<u16>| {
        with(|w| {
            if let Some(p) = w.procs.get_mut(&id) {
                p.bedrock = address;
                p.bedrock_port = mapped;
            }
        });
        emit_state(&id, None);
    };
    match network::open_udp(port, format!("{name} (Bedrock)")).await {
        Ok(address) if is_running(&id) => {
            set(Some(address), Some(port));
            let check = id.clone();
            renew_mapping(&id, true, port, &format!("{name} (Bedrock)"), move || with(|w| w.procs.get(&check).is_some_and(|p| p.bedrock_port == Some(port)))).await;
        }
        Ok(_) => network::close_udp(port).await,
        Err(_) if playit::linked().await => {
            let key = format!("{id}#bedrock");
            let wanted = id.clone();
            match playit::open(&key, port, &format!("{name} Bedrock"), true, |_| {}, move || is_running(&wanted)).await {
                Ok(address) if is_running(&id) => set(Some(address), None),
                Ok(_) => playit::close(&key).await,
                Err(e) => eprintln!("[server] Geyser's port couldn't be shared through playit.gg: {e:#}"),
            }
        }
        Err(e) => eprintln!("[server] Geyser's port couldn't be opened on the router: {e:#}"),
    }
}

/// Java servers: the router, playit.gg, ResinCraft Relay or the bore relay, as the server is set up.
async fn open_java(id: String, meta: ServerMeta) {
    let port = meta.port;
    set_net(&id, Some(net_state("opening", None, None, None)));
    // Automatic only: playit.gg isn't linked, so the relay's card suggests linking it.
    let mut playit_hint = false;
    // Automatic only: no Microsoft account for ResinCraft Relay, so the card suggests signing in.
    let mut resin_hint = false;
    // Why ResinCraft Relay wasn't used, when it was tried.
    let mut resin_note: Option<ResinNet> = None;
    // ResinCraft Relay first whenever it can be used (a Microsoft account is signed in), then playit.gg.
    if matches!(meta.tunnel, TunnelMode::Auto | TunnelMode::Playit) {
        match resin_first(&id, &meta).await {
            ResinFirst::Done => return,
            ResinFirst::Failed(note) => resin_note = Some(note),
            ResinFirst::NoAccount => resin_hint = true,
            ResinFirst::Unavailable => {}
        }
    }
    let earlier_err = match meta.tunnel {
        // The player forwarded the port themselves: share the public IP with that port.
        TunnelMode::Manual => {
            match network::public_ipv4().await {
                Ok(ip) if is_running(&id) => set_net(&id, Some(net_state("open", Some(format!("{ip}:{port}")), None, Some("manual")))),
                Ok(_) => {}
                Err(e) => set_net(&id, Some(net_state("failed", None, Some(format!("{e}.")), None))),
            }
            return;
        }
        TunnelMode::Auto => {
            // playit.gg second (ResinCraft Relay was tried above), when linked already, so no claim page. If playit.gg
            // asks to link again (the agent was removed there), give up on it at once and move on.
            if playit::linked().await {
                let needs_claim = Arc::new(std::sync::atomic::AtomicBool::new(false));
                let (flag, wanted_id) = (needs_claim.clone(), id.clone());
                let wanted_flag = needs_claim.clone();
                let opened = playit::open(
                    &id,
                    port,
                    &meta.name,
                    false,
                    move |_| flag.store(true, std::sync::atomic::Ordering::Relaxed),
                    move || {
                        !wanted_flag.load(std::sync::atomic::Ordering::Relaxed) && is_running(&wanted_id) && net(&wanted_id).is_some_and(|n| n.state == "opening")
                    },
                )
                .await;
                match opened {
                    Ok(address) if is_running(&id) => {
                        set_net(&id, Some(net_state("open", Some(address), None, Some("playit"))));
                        return;
                    }
                    Ok(_) => {
                        playit::close(&id).await;
                        return;
                    }
                    Err(_) if !is_running(&id) || net(&id).is_none() => return,
                    Err(e) => {
                        eprintln!("[server] playit.gg didn't work, trying the next way: {e:#}");
                        playit_hint = needs_claim.load(std::sync::atomic::Ordering::Relaxed);
                    }
                }
            } else {
                playit_hint = true;
            }
            // Then the router (UPnP).
            match network::open_port(port, meta.name.clone()).await {
                Ok(address) => {
                    if !is_running(&id) {
                        network::close_port(port).await;
                        return;
                    }
                    set_net(&id, Some(net_state("open", Some(address), None, Some("router"))));
                    loop {
                        tokio::time::sleep(Duration::from_secs(network::LEASE_SECS as u64 / 2)).await;
                        if !is_running(&id) || net(&id).map(|n| n.via) != Some(Some("router")) {
                            break;
                        }
                        let _ = network::open_port(port, meta.name.clone()).await;
                    }
                    return;
                }
                Err(router_err) => Some(router_err),
            }
        }
        TunnelMode::Playit => {
            let (claim_id, wanted_id) = (id.clone(), id.clone());
            let opened = playit::open(
                &id,
                port,
                &meta.name,
                false,
                // First time: show the page where the player links the launcher to playit.gg.
                move |url| set_net(&claim_id, Some(ServerNet { claim_url: Some(url), ..net_state("opening", None, None, None) })),
                move || is_running(&wanted_id) && net(&wanted_id).is_some_and(|n| n.state == "opening"),
            )
            .await;
            match opened {
                Ok(address) => {
                    if !is_running(&id) {
                        playit::close(&id).await;
                    } else {
                        set_net(&id, Some(net_state("open", Some(address), None, Some("playit"))));
                    }
                    return;
                }
                // Stopped, or internet access was turned off meanwhile.
                Err(_) if !is_running(&id) || net(&id).is_none() => return,
                Err(e) => Some(e),
            }
        }
        TunnelMode::Resin => match open_resin(&id).await {
            Ok(()) => return,
            Err(_) if !is_running(&id) || net(&id).is_none() => return,
            Err(e) => {
                resin_note = Some(resin_failed(&e));
                Some(e)
            }
        },
        TunnelMode::Relay => None,
    };
    let relay = tunnel::Relay::for_server(&meta);
    let closed_id = id.clone();
    match tunnel::open(relay, port, move || {
        // The relay went away while the server still runs: say so instead of showing a dead address.
        if net(&closed_id).is_some_and(|n| n.via == Some("relay")) {
            set_net(&closed_id, Some(net_state("failed", None, Some("The relay connection was lost. Restart the server to get a new address.".into()), None)));
        }
    })
    .await
    {
        Ok(t) => {
            if !is_running(&id) {
                t.task.abort();
                return;
            }
            with(|w| {
                if let Some(old) = w.tunnels.insert(id.clone(), t.task) {
                    old.abort();
                }
            });
            // When playit.gg was chosen, say why the relay is used instead.
            let why = earlier_err.filter(|_| meta.tunnel == TunnelMode::Playit).map(|e| format!("{e}."));
            set_net(&id, Some(ServerNet { playit_hint, resin_hint, resin: resin_note, ..net_state("open", Some(t.address), why, Some("relay")) }));
        }
        Err(e) => {
            let msg = match earlier_err {
                Some(first) => format!("{first} {e}."),
                None => format!("{e}."),
            };
            // With ResinCraft Relay chosen, its (translated) reason is the one to show.
            let error_text = resin_note.as_ref().filter(|_| meta.tunnel == TunnelMode::Resin).and_then(|r| r.error.clone());
            set_net(&id, Some(ServerNet { error_text, resin: resin_note, ..net_state("failed", None, Some(msg), None) }));
        }
    }
}

/// Closes whatever made the server reachable from the internet.
async fn close_internet(id: &str, port: u16) {
    let current = net(id);
    if let Some(t) = with(|w| w.tunnels.remove(id)) {
        t.abort();
    }
    playit::close(id).await;
    playit::close(&format!("{id}#bedrock")).await;
    let bedrock = store::get(id).await.is_ok_and(|m| m.kind.bedrock());
    if current.as_ref().is_some_and(|n| n.state == "open" && n.via == Some("router")) {
        if bedrock {
            network::close_udp(port).await;
        } else {
            network::close_port(port).await;
        }
    }
    // Geyser's port.
    let geyser = with(|w| {
        w.procs.get_mut(id).and_then(|p| {
            p.bedrock = None;
            p.bedrock_port.take()
        })
    });
    if let Some(p) = geyser {
        network::close_udp(p).await;
    }
}

/// Opens (or closes) internet access for a running server right away, e.g. after the player flipped the switch.
pub async fn set_public(id: &str, public: bool) {
    let Some(state) = with(|w| w.procs.get(id).map(|p| p.state)) else { return };
    let current = net(id).map(|n| n.state);
    let Ok(meta) = store::get(id).await else { return };
    if public && state == "running" && !matches!(current, Some("open" | "opening")) {
        tokio::spawn(open_internet(id.to_string()));
    } else if !public && current.is_some() {
        close_internet(id, meta.port).await;
        set_net(id, None);
    }
}

/// Re-opens internet access after the way of sharing changed (playit.gg, relay…) while the server runs.
pub async fn refresh_internet(id: &str) {
    let Ok(meta) = store::get(id).await else { return };
    if !meta.public || with(|w| w.procs.get(id).map(|p| p.state)) != Some("running") {
        return;
    }
    close_internet(id, meta.port).await;
    set_net(id, None);
    tokio::spawn(open_internet(id.to_string()));
}

fn sender(id: &str) -> Result<mpsc::UnboundedSender<String>> {
    with(|w| w.procs.get(id).map(|p| p.stdin.clone())).ok_or_else(|| anyhow!("The server isn't running"))
}

/// Types a command into the server console.
pub fn command(id: &str, cmd: &str) -> Result<()> {
    let cmd = cmd.trim().trim_start_matches('/');
    if cmd.is_empty() {
        return Ok(());
    }
    if cmd.contains(['\n', '\r']) {
        bail!("A command must be a single line");
    }
    let warned = net(id).and_then(|n| n.resin).is_some_and(|r| r.warning.is_some());
    if warned && cmd.eq_ignore_ascii_case("continue") {
        relay::continue_session(id)?;
        let note = LogLine { text: "> continue  (sent to ResinCraft Relay: the session goes on, it wasn't typed into the server)".into(), level: "info" };
        with(|w| w.logs.entry(id.to_string()).or_default().push_back(note.clone()));
        emit("serverLog", ServerLogEvent { server_id: id.to_string(), lines: vec![note] });
        return Ok(());
    }
    sender(id)?.send(cmd.to_string()).map_err(|_| anyhow!("The server isn't accepting commands"))?;
    let echo = LogLine { text: format!("> {cmd}"), level: "debug" };
    with(|w| w.logs.entry(id.to_string()).or_default().push_back(echo.clone()));
    emit("serverLog", ServerLogEvent { server_id: id.to_string(), lines: vec![echo] });
    Ok(())
}

/// Asks the server to save and stop; it's killed if it hasn't exited after STOP_TIMEOUT.
pub fn stop(id: &str) -> Result<()> {
    let tx = sender(id)?;
    let run = with(|w| {
        let p = w.procs.get_mut(id)?;
        p.stopping = true;
        p.state = "stopping";
        Some((p.run, p.stop_command))
    });
    let (run, command) = (run.map(|r| r.0), run.map_or("stop", |r| r.1));
    emit_state(id, None);
    let _ = tx.send(command.into());
    let id = id.to_string();
    tokio::spawn(async move {
        tokio::time::sleep(STOP_TIMEOUT).await;
        if run.is_some() && with(|w| w.procs.get(&id).map(|p| p.run)) == run {
            kill(&id);
        }
    });
    Ok(())
}

/// Ends the server process right away (unsaved progress is lost).
pub fn kill(id: &str) {
    with(|w| {
        if let Some(p) = w.procs.get_mut(id) {
            p.stopping = true;
            let _ = p.kill.send(());
        }
    });
}

/// Waits until a console line matches `re`; returns the line.
pub async fn wait_line(id: &str, re: &Regex, timeout: Duration) -> Result<String> {
    let mut rx = with(|w| w.procs.get(id).map(|p| p.lines.subscribe())).ok_or_else(|| anyhow!("The server isn't running"))?;
    tokio::time::timeout(timeout, async {
        loop {
            match rx.recv().await {
                Ok(line) if re.is_match(&line) => return Ok(line),
                Ok(_) | Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => bail!("The server stopped"),
            }
        }
    })
    .await
    .map_err(|_| anyhow!("Timed out waiting for the server"))?
}

/// Waits until the server reaches one of `states` ("running", "stopped"…).
pub async fn wait_state(id: &str, states: &[&str], timeout: Duration) -> Result<&'static str> {
    let deadline = tokio::time::Instant::now() + timeout;
    loop {
        let s = state(id);
        if states.contains(&s) {
            return Ok(s);
        }
        if tokio::time::Instant::now() > deadline {
            bail!("Timed out: the server is still {s}");
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

/// The servers running before an update, started again after it (a file next to the data, read once).
fn resume_file() -> PathBuf {
    crate::core::paths::root().join("resume-servers.json")
}

fn unix_now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Before an update stops them: which servers were running.
pub fn remember_for_update() {
    let ids = running_ids();
    if ids.is_empty() {
        return;
    }
    let body = serde_json::json!({ "at": unix_now(), "servers": ids });
    let _ = std::fs::write(resume_file(), body.to_string());
}

/// After an update: starts the servers that were running before it (if it happened in the last half hour).
pub async fn resume_after_update() {
    let path = resume_file();
    let Ok(text) = tokio::fs::read_to_string(&path).await else { return };
    let _ = tokio::fs::remove_file(&path).await;
    let v: serde_json::Value = serde_json::from_str(&text).unwrap_or_default();
    let at = v.get("at").and_then(serde_json::Value::as_u64).unwrap_or(0);
    if unix_now().saturating_sub(at) > 30 * 60 {
        return;
    }
    let ids: Vec<String> = v.get("servers").and_then(serde_json::Value::as_array).into_iter().flatten().filter_map(|i| i.as_str().map(str::to_string)).collect();
    // Give the relay connection a moment after the start.
    tokio::time::sleep(Duration::from_secs(4)).await;
    for id in ids {
        if let Err(e) = start(&id).await {
            eprintln!("[servers] couldn't start {id} again after the update: {e:#}");
        }
    }
}

/// Stops every running server (used when the launcher quits): `stop` first, then kill whatever is left.
pub async fn shutdown_all(grace: Duration) {
    let ids = running_ids();
    if ids.is_empty() {
        return;
    }
    for id in &ids {
        let _ = stop(id);
    }
    let deadline = tokio::time::Instant::now() + grace;
    while !running_ids().is_empty() && tokio::time::Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    for id in running_ids() {
        kill(&id);
    }
    let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
    while !running_ids().is_empty() && tokio::time::Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

// ---------- Backups ----------

/// Zips the world (and Bukkit-style _nether/_the_end folders) into `<server>/backups`. A running server
/// is told to flush and pause saving while the zip is written.
pub async fn backup(id: &str) -> Result<String> {
    backup_as(id, "").await
}

/// `backup` with `suffix` after the world's name in the zip's name ("_auto" for auto backups, which autobackup.rs prunes).
pub async fn backup_as(id: &str, suffix: &str) -> Result<String> {
    let meta = store::get(id).await?;
    let dir = store::dir(id)?;
    let level = properties::get_value(&dir, "level-name").await.filter(|l| !l.trim().is_empty()).unwrap_or_else(|| "world".into());
    let level = crate::content::index::safe_name(level.trim())?.to_string();
    if meta.kind.bedrock() {
        if is_running(id) {
            bail!("Stop {} first: a Bedrock world is backed up while the server is off.", meta.name);
        }
        let world = format!("worlds/{level}");
        if !dir.join(&world).is_dir() {
            bail!("{} has no world yet. Start the server once to create it.", meta.name);
        }
        let backups = dir.join("backups");
        tokio::fs::create_dir_all(&backups).await?;
        let stamp = chrono::Local::now().format("%Y-%m-%d_%H-%M-%S").to_string();
        let target = backups.join(unique_name(&backups, &format!("{stamp}_{level}{suffix}"), ".zip").await);
        let t2 = target.clone();
        Task::run_to_end(format!("Backing up {}", meta.name), Some(id.to_string()), |t| async move {
            t.update("Compressing the world…", None);
            zip_worlds(dir, vec![world], t2).await
        })
        .await?;
        return Ok(target.to_string_lossy().into_owned());
    }
    // Flush first: a running server may not have written its world files yet.
    let running = state(id) == "running";
    if running {
        command(id, "save-off")?;
        let saved = Regex::new(r"(?i)saved the game|all chunks are saved|saving is already turned off")?;
        let waiter = wait_line(id, &saved, Duration::from_secs(60));
        command(id, "save-all flush")?;
        let _ = waiter.await;
    }
    let worlds: Vec<String> = [level.clone(), format!("{level}_nether"), format!("{level}_the_end")].into_iter().filter(|w| dir.join(w).is_dir()).collect();
    if worlds.is_empty() {
        if running {
            let _ = command(id, "save-on");
        }
        bail!("{} has no world yet. Start the server once to create it.", meta.name);
    }
    let backups = dir.join("backups");
    tokio::fs::create_dir_all(&backups).await?;
    let stamp = chrono::Local::now().format("%Y-%m-%d_%H-%M-%S").to_string();
    let target = backups.join(unique_name(&backups, &format!("{stamp}_{level}{suffix}"), ".zip").await);

    let result = Task::run_to_end(format!("Backing up {}", meta.name), Some(id.to_string()), |t| {
        let (dir, target) = (dir.clone(), target.clone());
        async move {
            t.update("Compressing the world…", None);
            zip_worlds(dir, worlds, target.clone()).await?;
            Ok(target.to_string_lossy().into_owned())
        }
    })
    .await;
    if running && is_running(id) {
        let _ = command(id, "save-on");
    }
    result
}

async fn zip_worlds(dir: PathBuf, worlds: Vec<String>, target: PathBuf) -> Result<()> {
    let tmp = PathBuf::from(format!("{}.part", target.display()));
    let tmp2 = tmp.clone();
    let res = tokio::task::spawn_blocking(move || -> Result<()> {
        let mut zip = zip::ZipWriter::new(std::fs::File::create(&tmp2)?);
        for w in &worlds {
            crate::player::worlds::zip_folder(&mut zip, &dir.join(w), w)?;
        }
        zip.finish()?;
        Ok(())
    })
    .await
    .map_err(anyhow::Error::from)
    .and_then(|r| r);
    if let Err(e) = res {
        let _ = tokio::fs::remove_file(&tmp).await;
        return Err(e);
    }
    tokio::fs::rename(&tmp, &target).await?;
    Ok(())
}


#[cfg(test)]
mod heap_tests {
    use super::heap_flags;

    #[test]
    fn the_heap_starts_at_a_gigabyte_at_most() {
        assert_eq!(heap_flags(4096), ["-Xmx4096M", "-Xms1024M"]);
        assert_eq!(heap_flags(768), ["-Xmx768M", "-Xms768M"]);
    }
}

#[cfg(test)]
mod restore_tests {
    use super::{port_in_bungee_config, port_in_cuberite_settings, port_in_nanolimbo_settings, port_in_pumpkin_config, port_in_waterdog_config, restore_target};

    #[test]
    fn nanolimbo_listens_everywhere_on_the_server_port() {
        let text = "# Server's host address and port\nbind:\n  ip: \"localhost\"\n  port: 65535\n\nmaxPlayers: 100\nother:\n  port: 7\n";
        assert_eq!(
            port_in_nanolimbo_settings(text, 25570),
            "# Server's host address and port\nbind:\n  ip: \"0.0.0.0\"\n  port: 25570\n\nmaxPlayers: 100\nother:\n  port: 7\n"
        );
    }

    #[test]
    fn waterdog_port_goes_in_its_listener() {
        assert_eq!(port_in_waterdog_config("", 19140), "listener:\n  host: 0.0.0.0:19140\n");
        assert_eq!(port_in_waterdog_config("listener:\n  host: 0.0.0.0:19132\n", 19140), "listener:\n  host: 0.0.0.0:19140\n");
    }

    #[test]
    fn pumpkin_port_goes_in_the_java_section() {
        assert_eq!(port_in_pumpkin_config("", 25570), "[networking.java]\naddress = \"0.0.0.0:25570\"\n");
        let text = "[networking.query]\naddress = \"0.0.0.0:25565\"\n[networking.java]\nenabled = true\naddress = \"0.0.0.0:25565\"\n";
        assert_eq!(port_in_pumpkin_config(text, 25570), "[networking.query]\naddress = \"0.0.0.0:25565\"\n[networking.java]\nenabled = true\naddress = \"0.0.0.0:25570\"\n");
    }

    #[test]
    fn writes_the_port_of_software_without_server_properties() {
        assert_eq!(port_in_bungee_config("", 25577), "listeners:
- host: 0.0.0.0:25577
");
        assert_eq!(port_in_bungee_config("a: 1
listeners:
- query_port: 1
  host: 0.0.0.0:25577
  motd: x
", 30000), "a: 1
listeners:
- query_port: 1
  host: 0.0.0.0:30000
  motd: x
");
        assert_eq!(port_in_cuberite_settings("[Server]
Ports=25565
MaxPlayers=10
", 25570), "[Server]
Ports=25570
MaxPlayers=10
");
    }

    #[test]
    fn backups_go_back_under_the_level_name_now() {
        assert_eq!(restore_target("world/region/r.0.0.mca", "world", "world", false).as_deref(), Some("world/region/r.0.0.mca"));
        assert_eq!(restore_target("old/level.dat", "old", "smp", false).as_deref(), Some("smp/level.dat"));
        assert_eq!(restore_target("old_nether/DIM-1/x", "old", "smp", false).as_deref(), Some("smp_nether/DIM-1/x"));
        assert_eq!(restore_target("old_the_end/DIM1/x", "old", "smp", false).as_deref(), Some("smp_the_end/DIM1/x"));
        // Nothing outside the world, and never the lock file.
        assert_eq!(restore_target("server.properties", "world", "world", false), None);
        assert_eq!(restore_target("plugins/x.jar", "world", "world", false), None);
        assert_eq!(restore_target("world/session.lock", "world", "world", false), None);
        assert_eq!(restore_target("worlds/Bedrock level/db/1.ldb", "Bedrock level", "level", true).as_deref(), Some("worlds/level/db/1.ldb"));
        assert_eq!(restore_target("other/x", "Bedrock level", "level", true), None);
    }
}

#[cfg(test)]
mod player_tests {
    use super::*;

    fn set(names: &[&str]) -> BTreeSet<String> {
        names.iter().map(|s| s.to_string()).collect()
    }
    fn names(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn a_full_list_replaces_what_the_console_said() {
        let (mut p, mut c) = (set(&["Gone"]), None);
        assert!(merge_players(&mut p, &mut c, 2, &names(&["Alex", "Steve"])));
        assert_eq!((p.clone(), c), (set(&["Alex", "Steve"]), Some(2)));
        // The same answer again changes nothing.
        assert!(!merge_players(&mut p, &mut c, 2, &names(&["Alex", "Steve"])));
    }

    #[test]
    fn nobody_online_clears_the_list() {
        let (mut p, mut c) = (set(&["Alex"]), Some(1));
        assert!(merge_players(&mut p, &mut c, 0, &[]));
        assert!(p.is_empty());
    }

    #[test]
    fn hidden_or_partial_lists_only_add_names() {
        // Names hidden: the console's names stay, the count comes from the server.
        let (mut p, mut c) = (set(&["Alex"]), None);
        merge_players(&mut p, &mut c, 3, &names(&["Anonymous Player", "Anonymous Player", "Anonymous Player"]));
        assert_eq!((p.clone(), c), (set(&["Alex"]), Some(3)));
        // More than a ping carries: known names are added.
        merge_players(&mut p, &mut c, 20, &names(&["Steve", ".PuirkleBE"]));
        assert_eq!(p, set(&["Alex", "Steve", ".PuirkleBE"]));
    }
}

#[cfg(test)]
mod pack_flag_tests {
    use super::*;

    #[test]
    fn proxies_and_purpur_get_birdflops_flags() {
        let meta = |kind: &str, mc: &str| -> ServerMeta {
            serde_json::from_value(serde_json::json!({
                "id": "s", "name": "S", "type": kind, "mcVersion": mc, "memoryMb": 2048, "port": 25565, "createdAt": 1,
                "optimizedFlags": true, "launch": { "jar": "server.jar" },
            }))
            .unwrap()
        };
        let velocity = launch_args(&meta("velocity", "3.4.0")).unwrap();
        assert!(velocity.iter().any(|f| f == "-XX:G1HeapRegionSize=4M") && velocity.iter().any(|f| f == "-XX:MaxInlineLevel=15"));
        assert!(!velocity.iter().any(|f| f.starts_with("-XX:G1NewSizePercent")), "{velocity:?}");
        let vector = "--add-modules=jdk.incubator.vector";
        assert!(launch_args(&meta("purpur", "1.21.4")).unwrap().iter().any(|f| f == vector));
        assert!(launch_args(&meta("purpur", "26.1")).unwrap().iter().any(|f| f == vector));
        assert!(!launch_args(&meta("purpur", "1.16.5")).unwrap().iter().any(|f| f == vector), "Java 8/11 has no vector module");
        let paper = launch_args(&meta("paper", "1.21.4")).unwrap();
        assert!(!paper.iter().any(|f| f == vector) && paper.iter().any(|f| f == "-XX:G1HeapRegionSize=8M"));
    }

    #[test]
    fn reads_the_flags_a_server_pack_sets() {
        let dir = std::env::temp_dir().join(format!("resin-packflags-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // Forge's untouched file sets nothing.
        std::fs::write(dir.join("user_jvm_args.txt"), "# A good default for a modded server is 4GB.\n# -Xmx4G\n").unwrap();
        assert!(pack_flags(&dir).is_empty());
        std::fs::write(dir.join("user_jvm_args.txt"), "# memory\n-Xmx6G -Xms6G\n-XX:+UseZGC\n").unwrap();
        std::fs::write(dir.join("variables.txt"), "MINECRAFT_VERSION=1.20.1\nJAVA_ARGS=\"-Xmx10G -XX:+UseG1GC -Dfml.readTimeout=180\"\n").unwrap();
        std::fs::write(dir.join("start.sh"), "#!/bin/sh\njava -Xss4M -Xmx$RAM -jar server.jar nogui\n").unwrap();
        let flags = pack_flags(&dir);
        let _ = std::fs::remove_dir_all(&dir);
        // user_jvm_args.txt wins over variables.txt; a script's $RAM can't be read.
        assert_eq!(flags, ["-Xmx6G", "-Xms6G", "-XX:+UseZGC", "-XX:+UseG1GC", "-Dfml.readTimeout=180", "-Xss4M"]);
    }
}

/// Server → Settings → Regenerate world: the world (and Bukkit-style _nether/_the_end folders, or a Bedrock world)
/// goes to the Recycle Bin, after a backup when `backup` is on, and a new one is made on the next start. `seed`:
/// None keeps `level-seed`, Some("") picks a random one, Some(s) uses s. Only while the server is stopped.
/// The server's backups (manual and auto), newest first.
pub async fn list_backups(id: &str) -> Result<Vec<crate::core::backupfiles::BackupFile>> {
    Ok(crate::core::backupfiles::list(&store::dir(id)?.join("backups")).await)
}

pub async fn delete_backup(id: &str, file: &str) -> Result<()> {
    crate::core::backupfiles::delete(&store::dir(id)?.join("backups"), file).await
}

/// Where a zip entry goes when restoring: the backup's world folders are put back under the server's level name
/// now (the zip may name another, if `level-name` changed since). None for anything that isn't the world.
fn restore_target(entry: &str, zip_level: &str, level: &str, bedrock: bool) -> Option<String> {
    let entry = entry.replace('\\', "/");
    if bedrock {
        let rest = entry.strip_prefix(&format!("worlds/{zip_level}/"))?;
        return Some(format!("worlds/{level}/{rest}"));
    }
    let (top, rest) = entry.split_once('/')?;
    let folder = if top == zip_level {
        level.to_string()
    } else if top == format!("{zip_level}_nether") {
        format!("{level}_nether")
    } else if top == format!("{zip_level}_the_end") {
        format!("{level}_the_end")
    } else {
        return None;
    };
    (!rest.is_empty() && rest.rsplit('/').next() != Some("session.lock")).then(|| format!("{folder}/{rest}"))
}

/// Puts a backup back while the server is off: its current world goes to the Recycle Bin (so the restore can be
/// undone), then the backup's world folders are unpacked in its place.
pub async fn restore_backup(id: &str, file: &str) -> Result<()> {
    let meta = store::get(id).await?;
    if state(id) != "stopped" {
        bail!("Stop {} first: its world can only be replaced while it's off.", meta.name);
    }
    let dir = store::dir(id)?;
    let zip_path = crate::core::backupfiles::path_of(&dir.join("backups"), file)?;
    let level = properties::get_value(&dir, "level-name").await.filter(|l| !l.trim().is_empty()).unwrap_or_else(|| "world".into());
    let level = crate::content::index::safe_name(level.trim())?.to_string();
    let bedrock = meta.kind.bedrock();
    // Which world the zip holds: the folder with the shallowest level.dat.
    let zp = zip_path.clone();
    let names: Vec<String> = tokio::task::spawn_blocking(move || -> Result<Vec<String>> {
        let zip = zip::ZipArchive::new(std::fs::File::open(&zp)?).map_err(|_| anyhow::anyhow!("That backup isn't a valid zip."))?;
        Ok(zip.file_names().map(str::to_string).collect())
    })
    .await??;
    let zip_level = names
        .iter()
        .map(|n| n.replace('\\', "/"))
        .filter_map(|n| n.strip_suffix("/level.dat").map(str::to_string))
        .filter_map(|p| if bedrock { p.strip_prefix("worlds/").filter(|l| !l.contains('/')).map(str::to_string) } else { (!p.contains('/')).then_some(p) })
        .find(|l| !l.ends_with("_nether") && !l.ends_with("_the_end"));
    let Some(zip_level) = zip_level else { bail!("That backup doesn't hold a {} world.", meta.name) };

    let current: Vec<PathBuf> = if bedrock {
        vec![dir.join("worlds").join(&level)]
    } else {
        [level.clone(), format!("{level}_nether"), format!("{level}_the_end")].into_iter().map(|f| dir.join(f)).collect()
    };
    for folder in current.iter().filter(|p| p.is_dir()) {
        crate::core::shell::trash(folder).await?;
    }
    let (d, lv) = (dir.clone(), level.clone());
    Task::run_to_end(format!("Restoring {}", meta.name), Some(id.to_string()), |t| async move {
        let res = tokio::task::spawn_blocking(move || -> Result<()> {
            let mut zip = zip::ZipArchive::new(std::fs::File::open(&zip_path)?)?;
            let n = zip.len();
            for i in 0..n {
                let mut entry = zip.by_index(i)?;
                if entry.is_dir() {
                    continue;
                }
                let Some(rel) = restore_target(entry.name(), &zip_level, &lv, bedrock) else { continue };
                let out = crate::core::fsutil::safe_join(&d, &rel)?;
                if let Some(parent) = out.parent() {
                    std::fs::create_dir_all(parent)?;
                }
                std::io::copy(&mut entry, &mut std::fs::File::create(&out)?)?;
                if i % 64 == 0 {
                    t.update(format!("Unpacking the world ({}/{n})", i + 1), Some((i + 1) as f64 / n as f64));
                }
            }
            Ok(())
        })
        .await
        .map_err(anyhow::Error::from)
        .and_then(|r| r);
        if let Err(e) = res {
            // Only what this restore unpacked; the world before it is in the Recycle Bin.
            for folder in &current {
                let _ = tokio::fs::remove_dir_all(folder).await;
            }
            return Err(e.context("The restore didn't finish; the world from before it is in the Recycle Bin"));
        }
        Ok(())
    })
    .await
}

pub async fn regenerate_world(id: &str, backup_first: bool, seed: Option<String>) -> Result<usize> {
    let meta = store::get(id).await?;
    if state(id) != "stopped" {
        bail!("Stop {} first: its world can only be replaced while it's off.", meta.name);
    }
    let dir = store::dir(id)?;
    let level = properties::get_value(&dir, "level-name").await.filter(|l| !l.trim().is_empty()).unwrap_or_else(|| "world".into());
    let level = crate::content::index::safe_name(level.trim())?.to_string();
    let folders: Vec<std::path::PathBuf> = if meta.kind.bedrock() {
        vec![dir.join("worlds").join(&level)]
    } else {
        [level.clone(), format!("{level}_nether"), format!("{level}_the_end")].into_iter().map(|f| dir.join(f)).collect()
    };
    let existing: Vec<_> = folders.into_iter().filter(|p| p.is_dir()).collect();
    if backup_first && !existing.is_empty() {
        backup(id).await?;
    }
    for folder in &existing {
        crate::core::shell::trash(folder).await?;
    }
    if let Some(seed) = seed {
        let seed = seed.trim().to_string();
        if seed.len() > 64 || seed.contains(['\n', '\r']) {
            bail!("That seed is too long.");
        }
        properties::set_values(&dir, &[("level-seed", seed)]).await?;
    }
    Ok(existing.len())
}