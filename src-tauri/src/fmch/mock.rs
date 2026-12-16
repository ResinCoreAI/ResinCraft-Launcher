//! A stand-in for FMCH (through the relay) in dev builds without a relay: the launcher's FMCH screens are built and
//! tested against this. State is kept in memory only (a restart starts fresh), servers move through their states on a
//! timer, and addresses use the reserved `.invalid` domain so nothing ever connects anywhere. Like FMCH's partner API,
//! it offers create options and deletes only servers made here (each account also has one "made on FMCH's dashboard"
//! that it refuses to delete). Like the relay today (`Features::FMCH_NOW`) it starts, stops, restarts and kills servers,
//! has a console (connecting for a moment when first polled, then lines, state and usage) and commands that change the
//! whitelist, operators and bans, and a small file tree per server (server.properties, the player lists, logs, a world
//! and a couple of mods or plugins) to list, read, write, upload to, download from, make folders in and rename in.
//! Deleting files answers `notAvailableYet`, as FMCH does.
//!
//! `RESIN_FMCH_MOCK` picks a case to try: `banned` (this IP is banned on FMCH's network), `token` (link with a
//! pasted token instead of an authorize page), `down` (FMCH unreachable), `sendfail` (a mod install fails while
//! ResinCraft Relay sends the files).
//!
//! It also stands in for ResinCraft Relay's mod and plugin installs (addons.rs) with a small catalog of real server
//! mods and plugins; versions and sizes are rough.

use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};

use super::addons::*;
use super::client::*;

const START_TIME: Duration = Duration::from_secs(3);
const STOP_TIME: Duration = Duration::from_secs(2);
const CREATE_TIME: Duration = Duration::from_secs(3);
const FREE_SERVERS: usize = 2;
const MAX_LINES: usize = 500;

struct Server {
    info: FmchServer,
    since: Instant,
    log: Vec<ConsoleLine>,
    /// Made on FMCH's dashboard, not in ResinCraft: FMCH won't let the launcher delete it.
    dashboard: bool,
    /// Its files by absolute path ("/" is the root folder).
    files: BTreeMap<String, Node>,
    /// The last console poll; the console "connects" again after a pause, like the relay's socket.
    polled: Option<Instant>,
    connected_at: Option<Instant>,
    /// The last made-up console line while it runs.
    chatter: Instant,
}

#[derive(Clone)]
struct Node {
    dir: bool,
    data: Vec<u8>,
    modified: i64,
}

impl Server {
    fn new(info: FmchServer, dashboard: bool) -> Self {
        let files = seed_files(&info);
        Server { info, since: Instant::now(), log: Vec::new(), dashboard, files, polled: None, connected_at: None, chatter: Instant::now() }
    }
}

fn unix_now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

const PROPERTIES: &str = "#Minecraft server properties
#Mon Dec 15 12:03:10 UTC 2026
accepts-transfers=false
allow-flight=false
allow-nether=true
broadcast-console-to-ops=true
difficulty=easy
enable-command-block=false
enable-rcon=false
enforce-whitelist=false
force-gamemode=false
gamemode=survival
generate-structures=true
hardcore=false
level-name=world
level-seed=
max-players={max}
motd=A Minecraft Server
online-mode=true
pvp=true
server-port=25565
simulation-distance=10
spawn-protection=16
view-distance=10
white-list=false
";

/// A new server's files: server.properties, the player lists, logs, a world, and mods or plugins for its software.
fn seed_files(info: &FmchServer) -> BTreeMap<String, Node> {
    let now = unix_now();
    let mut files = BTreeMap::new();
    let dir = |files: &mut BTreeMap<String, Node>, p: &str| {
        files.insert(p.to_string(), Node { dir: true, data: Vec::new(), modified: now - 3600 });
    };
    let file = |files: &mut BTreeMap<String, Node>, p: &str, data: Vec<u8>| {
        files.insert(p.to_string(), Node { dir: false, data, modified: now - 1800 });
    };
    dir(&mut files, "/");
    file(&mut files, "/server.properties", PROPERTIES.replace("{max}", &info.max_players.max(10).to_string()).into_bytes());
    file(&mut files, "/eula.txt", b"#By changing the setting below to TRUE you are indicating your agreement to our EULA.\neula=true\n".to_vec());
    file(&mut files, "/whitelist.json", b"[]".to_vec());
    file(&mut files, "/ops.json", serde_json::to_vec_pretty(&json!([{ "uuid": mock_uuid("Puirkle"), "name": "Puirkle", "level": 4, "bypassesPlayerLimit": false }])).unwrap_or_default());
    file(&mut files, "/banned-players.json", b"[]".to_vec());
    file(&mut files, "/banned-ips.json", b"[]".to_vec());
    dir(&mut files, "/logs");
    file(&mut files, "/logs/latest.log", b"[12:03:10] [Server thread/INFO]: Starting minecraft server\n[12:03:16] [Server thread/INFO]: Done (5.812s)! For help, type \"help\"\n".to_vec());
    dir(&mut files, "/world");
    file(&mut files, "/world/level.dat", vec![0x1f, 0x8b, 0x08, 0x00, 0xff, 0x00, 0x13, 0x37]);
    let (folder, jars): (&str, &[&str]) = match info.software.as_str() {
        "paper" => ("/plugins", &["EssentialsX-2.20.1.jar", "LuckPerms-Bukkit-5.4.141.jar"]),
        "vanilla" | "" => ("", &[]),
        _ => ("/mods", &["fabric-api-0.116.0.jar", "lithium-0.15.0.jar"]),
    };
    if !folder.is_empty() {
        dir(&mut files, folder);
        for jar in jars {
            file(&mut files, &format!("{folder}/{jar}"), b"PK\x03\x04 stand-in jar".to_vec());
        }
    }
    files
}

/// A made-up UUID from a name (the stand-in has no Mojang lookups).
fn mock_uuid(name: &str) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in name.to_ascii_lowercase().bytes() {
        h = (h ^ b as u64).wrapping_mul(0x0100_0000_01b3);
    }
    let x = format!("{h:016x}{:016x}", h.rotate_left(29) ^ 0x9e37_79b9_7f4a_7c15);
    format!("{}-{}-{}-{}-{}", &x[0..8], &x[8..12], &x[12..16], &x[16..20], &x[20..32])
}

/// Changes one of the server's player lists (a JSON array file).
fn edit_list(s: &mut Server, path: &str, f: impl FnOnce(&mut Vec<Value>)) {
    let mut list: Vec<Value> = s.files.get(path).and_then(|n| serde_json::from_slice(&n.data).ok()).unwrap_or_default();
    f(&mut list);
    let data = serde_json::to_vec_pretty(&list).unwrap_or_default();
    s.files.insert(path.to_string(), Node { dir: false, data, modified: unix_now() });
}

fn same_name(v: &Value, key: &str, name: &str) -> bool {
    v.get(key).and_then(Value::as_str).is_some_and(|n| n.eq_ignore_ascii_case(name))
}

/// What a command does to the stand-in's files, and what the server answers.
fn run_command(s: &mut Server, command: &str) -> String {
    let words: Vec<&str> = command.split_whitespace().collect();
    let name = words.get(1).copied().unwrap_or_default();
    let created = "2026-12-15 12:00:00 +0000";
    match words.first().copied().unwrap_or_default() {
        "list" => format!("There are {} of a max of {} players online: ", s.info.players_online, s.info.max_players),
        "whitelist" if words.get(1) == Some(&"on") || words.get(1) == Some(&"off") => {
            let on = words[1] == "on";
            let text = String::from_utf8_lossy(&s.files.get("/server.properties").map(|n| n.data.clone()).unwrap_or_default()).to_string();
            let text = text.lines().map(|l| if l.starts_with("white-list=") { format!("white-list={on}") } else { l.to_string() }).collect::<Vec<_>>().join("\n") + "\n";
            s.files.insert("/server.properties".into(), Node { dir: false, data: text.into_bytes(), modified: unix_now() });
            if on { "Whitelist is now turned on".into() } else { "Whitelist is now turned off".into() }
        }
        "whitelist" if words.len() >= 3 && (words[1] == "add" || words[1] == "remove") => {
            let who = words[2];
            let add = words[1] == "add";
            edit_list(s, "/whitelist.json", |l| {
                l.retain(|v| !same_name(v, "name", who));
                if add {
                    l.push(json!({ "uuid": mock_uuid(who), "name": who }));
                }
            });
            if add { format!("Added {who} to the whitelist") } else { format!("Removed {who} from the whitelist") }
        }
        "op" | "deop" if !name.is_empty() => {
            let op = words[0] == "op";
            edit_list(s, "/ops.json", |l| {
                l.retain(|v| !same_name(v, "name", name));
                if op {
                    l.push(json!({ "uuid": mock_uuid(name), "name": name, "level": 4, "bypassesPlayerLimit": false }));
                }
            });
            if op { format!("Made {name} a server operator") } else { format!("Made {name} no longer a server operator") }
        }
        "ban" | "pardon" if !name.is_empty() => {
            let ban = words[0] == "ban";
            let reason = if words.len() > 2 { words[2..].join(" ") } else { "Banned by an operator.".into() };
            edit_list(s, "/banned-players.json", |l| {
                l.retain(|v| !same_name(v, "name", name));
                if ban {
                    l.push(json!({ "uuid": mock_uuid(name), "name": name, "created": created, "source": "Server", "expires": "forever", "reason": reason }));
                }
            });
            if ban { format!("Banned {name}: {reason}") } else { format!("Unbanned {name}") }
        }
        "ban-ip" | "pardon-ip" if !name.is_empty() => {
            let ban = words[0] == "ban-ip";
            edit_list(s, "/banned-ips.json", |l| {
                l.retain(|v| !same_name(v, "ip", name));
                if ban {
                    l.push(json!({ "ip": name, "created": created, "source": "Server", "expires": "forever", "reason": "Banned by an operator." }));
                }
            });
            if ban { format!("Banned IP {name}") } else { format!("Unbanned IP {name}") }
        }
        "say" => format!("[Server] {}", words[1..].join(" ")),
        _ => format!("(stand-in) ran {}", command.trim()),
    }
}

/// The server's state as FMCH's console socket says it.
fn state_word(st: ServerStatus) -> Option<String> {
    match st {
        ServerStatus::Online => Some("online".into()),
        ServerStatus::Offline => Some("offline".into()),
        ServerStatus::Starting => Some("starting".into()),
        ServerStatus::Stopping => Some("stopping".into()),
        _ => None,
    }
}

fn mock_stats(s: &Server) -> Option<ServerStats> {
    let disk: u64 = s.files.values().map(|n| n.data.len() as u64).sum::<u64>() + 180 * 1024 * 1024;
    if s.info.status != ServerStatus::Online {
        return Some(ServerStats { disk_bytes: Some(disk), ..Default::default() });
    }
    let up = s.since.elapsed();
    let wobble = (up.as_millis() / 1500 % 7) as u64;
    let limit = s.info.memory_mb.unwrap_or(1024).max(256) as u64 * 1024 * 1024;
    Some(ServerStats {
        memory_bytes: Some(limit / 2 + wobble * 9 * 1024 * 1024),
        memory_limit_bytes: Some(limit),
        cpu_percent: Some(4.0 + wobble as f64 * 2.5),
        disk_bytes: Some(disk),
        uptime_ms: Some(up.as_millis() as u64),
        network_rx_bytes: Some(up.as_secs() * 2_400),
        network_tx_bytes: Some(up.as_secs() * 5_100),
    })
}

const CHATTER: &[&str] = &[
    "[Server thread/INFO]: Saving the game (this may take a moment!)",
    "[Server thread/INFO]: Saved the game",
    "[Server thread/INFO]: [Not Secure] [Server] Welcome to the server!",
    "[Server thread/WARN]: Can't keep up! Is the server overloaded? Running 2047ms or 40 ticks behind",
];

fn parent_of(path: &str) -> &str {
    match path.rfind('/') {
        Some(0) | None => "/",
        Some(i) => &path[..i],
    }
}

fn join_path(dir: &str, name: &str) -> String {
    if dir == "/" { format!("/{name}") } else { format!("{dir}/{name}") }
}

fn base_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

fn conflict(message: &str) -> FmchError {
    FmchError::Api { code: "badRequest".into(), message: message.into() }
}

#[derive(Default)]
struct State {
    /// Pending authorize states.
    pending: Vec<String>,
    /// token → account
    accounts: HashMap<String, FmchAccount>,
    /// account id → servers
    servers: HashMap<String, Vec<Server>>,
    /// server id → what ResinCraft installed there
    addons: HashMap<String, Vec<Addon>>,
    /// job id → install job
    jobs: HashMap<String, JobRun>,
    next: u64,
}

struct JobRun {
    job: Job,
    plan: Plan,
    account: String,
    since: Instant,
}

struct Item {
    id: &'static str,
    title: &'static str,
    description: &'static str,
    author: &'static str,
    downloads: u64,
    source: &'static str,
    version: &'static str,
    size: u64,
    needs: &'static [&'static str],
    client_only: bool,
}

const fn item(id: &'static str, title: &'static str, description: &'static str, author: &'static str, downloads: u64, source: &'static str, version: &'static str, size: u64, needs: &'static [&'static str]) -> Item {
    Item { id, title, description, author, downloads, source, version, size, needs, client_only: false }
}

const MODS: &[Item] = &[
    item("lithium", "Lithium", "Makes the server faster without changing how the game plays.", "CaffeineMC", 48_000_000, "modrinth", "0.15.0", 720_000, &["fabric-api"]),
    item("ferrite-core", "FerriteCore", "Uses less memory.", "malte0811", 52_000_000, "modrinth", "7.0.2", 120_000, &[]),
    item("chunky", "Chunky", "Pre-generates the world so players load it faster.", "pop4959", 9_800_000, "modrinth", "1.4.16", 380_000, &["fabric-api"]),
    item("spark", "spark", "Finds what is slowing the server down.", "lucko", 30_000_000, "modrinth", "1.10.109", 1_900_000, &[]),
    item("voicechat", "Simple Voice Chat", "Proximity voice chat.", "henkelmax", 40_000_000, "curseforge", "2.5.26", 2_900_000, &["fabric-api"]),
    item("fabric-api", "Fabric API", "The library most Fabric mods need.", "FabricMC", 120_000_000, "modrinth", "0.116.0", 2_300_000, &[]),
    Item { client_only: true, ..item("sodium", "Sodium", "Faster rendering for players.", "CaffeineMC", 90_000_000, "modrinth", "0.6.5", 1_100_000, &[]) },
];

const PLUGINS: &[Item] = &[
    item("essentialsx", "EssentialsX", "Homes, warps, kits and the basics.", "EssentialsX", 12_000_000, "modrinth", "2.20.1", 1_200_000, &[]),
    item("essentialsx-chat", "EssentialsX Chat", "Chat formatting for EssentialsX.", "EssentialsX", 6_000_000, "modrinth", "2.20.1", 400_000, &["essentialsx"]),
    item("luckperms", "LuckPerms", "Permissions and groups.", "Luck", 9_000_000, "modrinth", "5.4.141", 1_400_000, &[]),
    item("worldedit", "WorldEdit", "Builds and edits the world in bulk.", "EngineHub", 25_000_000, "curseforge", "7.3.9", 3_100_000, &[]),
    item("geyser", "Geyser", "Lets Bedrock players join.", "GeyserMC", 15_000_000, "geysermc", "2.6.0", 15_400_000, &[]),
    item("floodgate", "Floodgate", "Bedrock players join without a Java account.", "GeyserMC", 8_000_000, "geysermc", "2.2.4", 3_000_000, &["geyser"]),
];

/// Time a job waits, stops the server, removes old files and starts it again; files go at about 6 MB/s.
const JOB_QUEUE_MS: u64 = 600;
const JOB_STOP_MS: u64 = 1500;
const JOB_REMOVE_MS: u64 = 700;
const JOB_START_MS: u64 = 1500;
const SEND_BYTES_PER_MS: u64 = 6000;

fn file_ms(size: u64) -> u64 {
    (size / SEND_BYTES_PER_MS).max(350)
}

fn catalog(software: &str) -> FmchResult<&'static [Item]> {
    match software {
        "paper" => Ok(PLUGINS),
        "vanilla" => Err(FmchError::Api { code: "noAddons".into(), message: "A vanilla server takes no mods or plugins.".into() }),
        _ => Ok(MODS),
    }
}

fn plan_file(it: &Item, required_by: Vec<String>) -> PlanFile {
    PlanFile {
        project_id: it.id.into(),
        title: it.title.into(),
        version: it.version.into(),
        file: format!("{}-{}.jar", it.id, it.version),
        size: it.size,
        source: it.source.into(),
        required_by,
    }
}

/// What would change: chosen ones (client-only left out), what they need that isn't there yet, and on removal what
/// was only there for the removed ones.
fn make_plan(items: &[Item], have: &[Addon], restart: bool, add: &[String], remove: &[String]) -> Plan {
    let installed = |id: &str| have.iter().any(|a| a.project_id == id);
    let mut out: Vec<PlanFile> = Vec::new();
    let mut skipped = Vec::new();
    for pid in add {
        let Some(it) = items.iter().find(|i| i.id == pid) else {
            continue;
        };
        if it.client_only {
            skipped.push(Skipped { title: it.title.into(), reason: "clientOnly".into() });
            continue;
        }
        if !installed(it.id) && !out.iter().any(|o| o.project_id == it.id) {
            out.push(plan_file(it, Vec::new()));
        }
        for dep in it.needs {
            if installed(dep) || add.iter().any(|a| a == dep) {
                continue;
            }
            if let Some(seen) = out.iter_mut().find(|o| o.project_id == *dep) {
                seen.required_by.push(it.title.into());
            } else if let Some(d) = items.iter().find(|i| i.id == *dep) {
                out.push(plan_file(d, vec![it.title.into()]));
            }
        }
    }
    let mut gone: Vec<&Addon> = have.iter().filter(|a| remove.contains(&a.project_id)).collect();
    let titles: Vec<&str> = gone.iter().map(|a| a.title.as_str()).collect();
    for a in have {
        if !gone.iter().any(|g| g.project_id == a.project_id) && !a.required_by.is_empty() && a.required_by.iter().all(|r| titles.contains(&r.as_str())) {
            gone.push(a);
        }
    }
    let remove = gone
        .into_iter()
        .map(|a| PlanFile { project_id: a.project_id.clone(), title: a.title.clone(), version: a.version.clone(), file: a.file.clone(), size: 0, source: a.source.clone(), required_by: a.required_by.clone() })
        .collect();
    let bytes = out.iter().map(|f| f.size).sum();
    Plan { add: out, remove, skipped, bytes, restart }
}

pub struct MockClient {
    state: Mutex<State>,
    case: String,
}

impl Default for MockClient {
    fn default() -> Self {
        Self::with_case(&std::env::var("RESIN_FMCH_MOCK").unwrap_or_default())
    }
}

impl MockClient {
    pub fn with_case(case: &str) -> Self {
        MockClient { state: Mutex::new(State::default()), case: case.trim().to_ascii_lowercase() }
    }

    fn gate(&self) -> FmchResult<()> {
        match self.case.as_str() {
            "banned" => Err(FmchError::BannedIp),
            "down" => Err(FmchError::Unreachable),
            _ => Ok(()),
        }
    }

    fn with<T>(&self, token: &str, f: impl FnOnce(&mut State, &FmchAccount) -> FmchResult<T>) -> FmchResult<T> {
        self.gate()?;
        let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let acc = st.accounts.get(token).cloned().ok_or(FmchError::NotLinked)?;
        f(&mut st, &acc)
    }

    // ---- Stand-in for ResinCraft Relay's mod and plugin installs (addons.rs) ----

    fn server_of(st: &mut State, acc: &FmchAccount, id: &str) -> FmchResult<FmchServer> {
        Ok(find(st, acc, id)?.info.clone())
    }

    pub fn addons(&self, token: &str, server_id: &str) -> FmchResult<Vec<Addon>> {
        self.with(token, |st, acc| {
            Self::server_of(st, acc, server_id)?;
            Ok(st.addons.get(server_id).cloned().unwrap_or_default())
        })
    }

    pub fn addon_search(&self, token: &str, server_id: &str, query: &str) -> FmchResult<Vec<AddonHit>> {
        self.with(token, |st, acc| {
            let s = Self::server_of(st, acc, server_id)?;
            let q = query.trim().to_lowercase();
            Ok(catalog(&s.software)?
                .iter()
                .filter(|i| q.is_empty() || i.title.to_lowercase().contains(&q) || i.description.to_lowercase().contains(&q))
                .map(|i| AddonHit {
                    project_id: i.id.into(),
                    title: i.title.into(),
                    description: i.description.into(),
                    author: i.author.into(),
                    downloads: i.downloads,
                    source: i.source.into(),
                    icon_url: None,
                    url: format!("https://modrinth.com/project/{}", i.id),
                })
                .collect())
        })
    }

    pub fn plan(&self, token: &str, server_id: &str, add: &[String], remove: &[String]) -> FmchResult<Plan> {
        self.with(token, |st, acc| {
            let s = Self::server_of(st, acc, server_id)?;
            let have = st.addons.get(server_id).cloned().unwrap_or_default();
            Ok(make_plan(catalog(&s.software)?, &have, s.status != ServerStatus::Offline, add, remove))
        })
    }

    pub fn install(&self, token: &str, server_id: &str, add: &[String], remove: &[String]) -> FmchResult<Job> {
        self.with(token, |st, acc| {
            let s = Self::server_of(st, acc, server_id)?;
            if st.jobs.values().any(|j| j.job.server_id == server_id && !j.job.stage.finished()) {
                return Err(FmchError::Api { code: "busy".into(), message: "This server is already getting files.".into() });
            }
            let have = st.addons.get(server_id).cloned().unwrap_or_default();
            let plan = make_plan(catalog(&s.software)?, &have, s.status != ServerStatus::Offline, add, remove);
            st.next += 1;
            let job = Job {
                id: format!("job_mock{}", st.next),
                server_id: server_id.into(),
                stage: JobStage::Queued,
                done: 0,
                total: plan.add.len() as u32,
                removing: plan.remove.len() as u32,
                restart: plan.restart,
                bytes: 0,
                total_bytes: plan.bytes,
                current: None,
                error: None,
            };
            st.jobs.insert(job.id.clone(), JobRun { job: job.clone(), plan, account: acc.id.clone(), since: Instant::now() });
            Ok(job)
        })
    }

    pub fn job(&self, token: &str, job_id: &str) -> FmchResult<Job> {
        let fail_send = self.case == "sendfail";
        self.with(token, |st, acc| {
            let run = st.jobs.get(job_id).filter(|j| j.account == acc.id).ok_or(FmchError::NotFound)?;
            let (job, plan, elapsed) = (run.job.clone(), run.plan.clone(), run.since.elapsed().as_millis() as u64);
            let next = advance(job, &plan, elapsed, fail_send);
            // The job stops and starts the server; once done, the server has the new set.
            if let Some(s) = st.servers.get_mut(&acc.id).and_then(|v| v.iter_mut().find(|s| s.info.id == next.server_id)) {
                match next.stage {
                    JobStage::Sending | JobStage::Removing if next.restart && s.info.status != ServerStatus::Offline => {
                        s.info.status = ServerStatus::Offline;
                        push(s, "[FMCH] Server stopped for new files.");
                    }
                    JobStage::Starting if s.info.status == ServerStatus::Offline => {
                        s.info.status = ServerStatus::Starting;
                        // Online about when the job ends.
                        s.since = Instant::now() - START_TIME + Duration::from_millis(JOB_START_MS);
                        push(s, "[FMCH] Starting server…");
                    }
                    _ => {}
                }
            }
            let run = st.jobs.get_mut(job_id).expect("looked up above");
            if next.stage == JobStage::Done && run.job.stage != JobStage::Done {
                let removed: Vec<&str> = plan.remove.iter().map(|f| f.project_id.as_str()).collect();
                let list = st.addons.entry(next.server_id.clone()).or_default();
                list.retain(|a| !removed.contains(&a.project_id.as_str()));
                list.extend(plan.add.iter().map(|f| Addon {
                    project_id: f.project_id.clone(),
                    title: f.title.clone(),
                    version: f.version.clone(),
                    source: f.source.clone(),
                    file: f.file.clone(),
                    icon_url: None,
                    required_by: f.required_by.clone(),
                }));
            }
            let run = st.jobs.get_mut(job_id).expect("looked up above");
            run.job = next.clone();
            Ok(next)
        })
    }
}

/// Where a job is `elapsed` ms after it started. A finished job stays as it finished.
fn advance(mut job: Job, plan: &Plan, elapsed: u64, fail_send: bool) -> Job {
    if job.stage.finished() {
        return job;
    }
    let Some(mut t) = elapsed.checked_sub(JOB_QUEUE_MS) else {
        job.stage = JobStage::Queued;
        return job;
    };
    if job.restart {
        if t < JOB_STOP_MS {
            job.stage = JobStage::Stopping;
            return job;
        }
        t -= JOB_STOP_MS;
    }
    let mut bytes = 0;
    for (i, f) in plan.add.iter().enumerate() {
        let ms = file_ms(f.size);
        job.current = Some(f.file.clone());
        job.done = i as u32;
        if fail_send && i == 1 {
            job.stage = JobStage::Failed;
            job.bytes = bytes;
            job.error = Some("relaySend".into());
            return job;
        }
        if t < ms {
            job.stage = JobStage::Sending;
            job.bytes = bytes + f.size * t / ms;
            return job;
        }
        t -= ms;
        bytes += f.size;
    }
    job.done = plan.add.len() as u32;
    job.bytes = bytes;
    job.current = None;
    if !plan.remove.is_empty() {
        if t < JOB_REMOVE_MS {
            job.stage = JobStage::Removing;
            return job;
        }
        t -= JOB_REMOVE_MS;
    }
    if job.restart && t < JOB_START_MS {
        job.stage = JobStage::Starting;
        return job;
    }
    job.stage = JobStage::Done;
    job
}

fn push(s: &mut Server, text: &str) {
    let seq = s.log.last().map_or(1, |l| l.seq + 1);
    s.log.push(ConsoleLine { seq, text: text.to_string() });
    if s.log.len() > MAX_LINES {
        let cut = s.log.len() - MAX_LINES;
        s.log.drain(..cut);
    }
}

/// Moves a server on from a busy state once its time has passed, writing what a real server would print.
fn settle(s: &mut Server) {
    let after = s.since.elapsed();
    let (next, lines): (ServerStatus, &[&str]) = match s.info.status {
        ServerStatus::Creating if after >= CREATE_TIME => (ServerStatus::Offline, &["[FMCH] Server created."]),
        ServerStatus::Starting if after >= START_TIME => (
            ServerStatus::Online,
            &["[Server thread/INFO]: Preparing level \"world\"", "[Server thread/INFO]: Done (2.913s)! For help, type \"help\""],
        ),
        ServerStatus::Stopping if after >= STOP_TIME => (ServerStatus::Offline, &["[Server thread/INFO]: Saving worlds", "[FMCH] Server stopped."]),
        _ => return,
    };
    s.info.status = next;
    s.since = Instant::now();
    for l in lines {
        push(s, l);
    }
}

fn find<'a>(st: &'a mut State, acc: &FmchAccount, id: &str) -> FmchResult<&'a mut Server> {
    let s = st.servers.get_mut(&acc.id).and_then(|v| v.iter_mut().find(|s| s.info.id == id)).ok_or(FmchError::NotFound)?;
    settle(s);
    Ok(s)
}

/// An account's servers, starting with one "made on FMCH's dashboard" (which the launcher can't delete).
fn seeded<'a>(st: &'a mut State, account: &str) -> &'a mut Vec<Server> {
    st.servers.entry(account.to_string()).or_insert_with(|| {
        let info = FmchServer {
            id: "9001".into(),
            name: "Dashboard SMP".into(),
            status: ServerStatus::Unknown,
            status_label: Some("Ready".into()),
            address: Some("free.fmch.invalid".into()),
            port: Some(25601),
            minecraft_version: String::new(),
            software: String::new(),
            tier: "free".into(),
            players_online: 0,
            max_players: 0,
            memory_mb: Some(1024),
            disk_mb: Some(2048),
            cpu: Some(100),
        };
        vec![Server::new(info, true)]
    })
}

/// The stand-in's create options, shaped like the relay's reading of FMCH's `GET /servers/options`.
fn mock_options(pool: &str) -> CreateOptions {
    let r = |min, max, default, step, choices: &[i64]| OptionRange { min, max, default, step, choices: choices.to_vec() };
    CreateOptions {
        known: true,
        pool: pool.to_string(),
        pools: vec![Pool { id: "free".into(), name: "Free".into() }],
        name_max: 32,
        memory_mb: r(None, None, Some(1024), None, &[512, 1024, 2048]),
        disk_mb: r(Some(1024), Some(4096), Some(2048), Some(512), &[]),
        cpu: r(None, None, Some(100), None, &[50, 100]),
        databases: r(Some(0), Some(1), Some(0), Some(1), &[]),
        backups: r(Some(0), Some(1), Some(0), Some(1), &[]),
        can_create: true,
    }
}

impl FmchClient for MockClient {
    async fn create_account(&self, resincraft_id: &str, name: &str) -> FmchResult<Linked> {
        self.gate()?;
        let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let id = format!("acc_mock_{resincraft_id}");
        // The same ResinCraft identity always gets the same FMCH account.
        let account = FmchAccount { id, name: name.to_string() };
        let token = format!("mock-token-{resincraft_id}");
        st.accounts.insert(token.clone(), account.clone());
        Ok(Linked { token, account })
    }

    async fn start_link(&self) -> FmchResult<LinkStart> {
        self.gate()?;
        let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
        st.next += 1;
        if self.case == "token" {
            return Ok(LinkStart { method: LinkMethod::Token, url: "https://fmch.invalid/account/link".into(), state: String::new() });
        }
        let state = format!("mock-state-{}", st.next);
        st.pending.push(state.clone());
        Ok(LinkStart { method: LinkMethod::Authorize, url: format!("https://fmch.invalid/authorize?state={state}"), state })
    }

    async fn finish_link(&self, state_or_token: &str) -> FmchResult<Linked> {
        self.gate()?;
        let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let given = state_or_token.trim();
        let ok = if self.case == "token" { given.len() >= 6 } else { st.pending.iter().any(|p| p == given) };
        if !ok {
            return Err(FmchError::Api { code: "invalidLink".into(), message: "That link code isn't valid or has expired.".into() });
        }
        st.pending.retain(|p| p != given);
        st.next += 1;
        let account = FmchAccount { id: format!("acc_mock{}", st.next), name: "MockPlayer".into() };
        let token = format!("mock-token-{}", st.next);
        st.accounts.insert(token.clone(), account.clone());
        Ok(Linked { token, account })
    }

    async fn unlink(&self, token: &str) -> FmchResult<()> {
        self.gate()?;
        self.state.lock().unwrap_or_else(|e| e.into_inner()).accounts.remove(token);
        Ok(())
    }

    async fn account(&self, token: &str) -> FmchResult<FmchAccount> {
        self.with(token, |_, acc| Ok(acc.clone()))
    }

    async fn servers(&self, token: &str) -> FmchResult<Vec<FmchServer>> {
        self.with(token, |st, acc| {
            let list = seeded(st, &acc.id);
            Ok(list
                .iter_mut()
                .map(|s| {
                    settle(s);
                    s.info.clone()
                })
                .collect())
        })
    }

    async fn server(&self, token: &str, id: &str) -> FmchResult<FmchServer> {
        self.with(token, |st, acc| Ok(find(st, acc, id)?.info.clone()))
    }

    async fn options(&self, token: &str, pool: &str) -> FmchResult<CreateOptions> {
        self.with(token, |_, _| Ok(mock_options(pool)))
    }

    async fn create_server(&self, token: &str, req: &CreateServer) -> FmchResult<FmchServer> {
        self.with(token, |st, acc| {
            let name = req.name.trim();
            if name.is_empty() || name.len() > 32 {
                return Err(FmchError::Api { code: "invalidName".into(), message: "A server name is 1 to 32 characters.".into() });
            }
            let o = mock_options(&req.pool_type);
            let fits = |r: &OptionRange, v: i64| if r.choices.is_empty() { r.min.is_none_or(|m| v >= m) && r.max.is_none_or(|m| v <= m) } else { r.choices.contains(&v) };
            if req.pool_type != "free" || !(fits(&o.memory_mb, req.memory_mb) && fits(&o.disk_mb, req.disk_mb) && fits(&o.cpu, req.cpu) && fits(&o.databases, req.databases) && fits(&o.backups, req.backups)) {
                return Err(FmchError::Api { code: "badRequest".into(), message: "That isn't one of FreeMcHosting's choices.".into() });
            }
            if st.servers.get(&acc.id).map_or(0, |v| v.iter().filter(|s| !s.dashboard).count()) >= FREE_SERVERS {
                return Err(FmchError::NotEnoughCredits);
            }
            st.next += 1;
            let n = st.next;
            let info = FmchServer {
                id: format!("srv_mock{n}"),
                name: name.to_string(),
                status: ServerStatus::Creating,
                status_label: None,
                address: Some("free.fmch.invalid".into()),
                port: Some(25565 + (n % 100) as u16),
                // The stand-in's mod installs (addons.rs) need a loader: its servers are Fabric.
                minecraft_version: "1.21.1".into(),
                software: "fabric".into(),
                tier: req.pool_type.clone(),
                players_online: 0,
                max_players: 10,
                memory_mb: Some(req.memory_mb),
                disk_mb: Some(req.disk_mb),
                cpu: Some(req.cpu),
            };
            let mut s = Server::new(info.clone(), false);
            push(&mut s, "[FMCH] Creating server…");
            seeded(st, &acc.id).push(s);
            Ok(info)
        })
    }

    async fn delete_server(&self, token: &str, id: &str, confirm_name: &str) -> FmchResult<()> {
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            if s.info.name.trim() != confirm_name.trim() {
                return Err(FmchError::NameMismatch);
            }
            if s.dashboard {
                return Err(FmchError::NotOurs);
            }
            if let Some(list) = st.servers.get_mut(&acc.id) {
                list.retain(|s| s.info.id != id);
            }
            Ok(())
        })
    }

    async fn power(&self, token: &str, id: &str, action: PowerAction) -> FmchResult<()> {
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            let up = matches!(s.info.status, ServerStatus::Online | ServerStatus::Starting);
            match action {
                PowerAction::Start if s.info.status == ServerStatus::Offline => {
                    s.info.status = ServerStatus::Starting;
                    s.since = Instant::now();
                    push(s, "[FMCH] Starting server…");
                }
                PowerAction::Stop if up => {
                    s.info.status = ServerStatus::Stopping;
                    s.since = Instant::now();
                    push(s, "[Server thread/INFO]: Stopping the server");
                }
                PowerAction::Restart if up || s.info.status == ServerStatus::Offline => {
                    if up {
                        push(s, "[Server thread/INFO]: Stopping the server");
                    }
                    s.info.status = ServerStatus::Starting;
                    s.since = Instant::now();
                    push(s, "[FMCH] Restarting server…");
                }
                PowerAction::Kill if up || s.info.status == ServerStatus::Stopping => {
                    s.info.status = ServerStatus::Offline;
                    s.since = Instant::now();
                    push(s, "[FMCH] Server killed.");
                }
                _ => {}
            }
            Ok(())
        })
    }

    async fn console(&self, token: &str, id: &str, after: u64) -> FmchResult<ConsoleReply> {
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            // Like the relay: the console socket opens on the first poll (or after a pause) and takes a moment.
            let now = Instant::now();
            if s.polled.is_none_or(|p| now.duration_since(p) > Duration::from_secs(10)) {
                s.connected_at = Some(now + Duration::from_millis(1200));
            }
            s.polled = Some(now);
            if s.connected_at.is_some_and(|c| now < c) {
                return Ok(ConsoleReply { lines: Vec::new(), connected: false, state: None, stats: None });
            }
            if s.info.status == ServerStatus::Online && s.chatter.elapsed() > Duration::from_secs(5) {
                s.chatter = now;
                let line = CHATTER[(s.log.last().map_or(0, |l| l.seq) % CHATTER.len() as u64) as usize];
                push(s, line);
            }
            Ok(ConsoleReply { lines: s.log.iter().filter(|l| l.seq > after).cloned().collect(), connected: true, state: state_word(s.info.status), stats: mock_stats(s) })
        })
    }

    async fn command(&self, token: &str, id: &str, command: &str) -> FmchResult<()> {
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            if s.info.status != ServerStatus::Online {
                return Err(FmchError::Api { code: "offline".into(), message: "The server isn't running.".into() });
            }
            push(s, &format!("> {}", command.trim()));
            let answer = run_command(s, command);
            push(s, &format!("[Server thread/INFO]: {answer}"));
            Ok(())
        })
    }

    async fn files(&self, token: &str, id: &str, directory: &str, page: u32, per_page: u32) -> FmchResult<FileList> {
        let dir = server_path(directory)?;
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            if !s.files.get(&dir).is_some_and(|n| n.dir) {
                return Err(FmchError::NotFound);
            }
            let mut all: Vec<FileEntry> = s
                .files
                .iter()
                .filter(|(p, _)| p.as_str() != "/" && parent_of(p) == dir)
                .map(|(p, n)| FileEntry {
                    name: base_name(p).to_string(),
                    path: p.clone(),
                    dir: n.dir,
                    size: (!n.dir).then_some(n.data.len() as u64),
                    modified: Some(n.modified),
                    mime: (!n.dir).then(|| if p.ends_with(".jar") { "application/java-archive".to_string() } else { "text/plain".to_string() }),
                })
                .collect();
            all.sort_by(|a, b| b.dir.cmp(&a.dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
            let (page, per_page) = (page.max(1), per_page.clamp(1, PER_PAGE_MAX));
            let start = ((page - 1) * per_page) as usize;
            let total = all.len();
            let entries: Vec<FileEntry> = all.into_iter().skip(start).take(per_page as usize).collect();
            Ok(FileList { directory: dir.clone(), page, per_page, has_more: start + entries.len() < total, entries, total: Some(total as u64) })
        })
    }

    async fn read_file(&self, token: &str, id: &str, path: &str) -> FmchResult<FileText> {
        let path = server_path(path)?;
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            let n = s.files.get(&path).ok_or(FmchError::NotFound)?;
            if n.dir {
                return Err(conflict("That's a folder."));
            }
            if n.data.len() > TEXT_MAX {
                return Err(FmchError::TooLarge);
            }
            Ok(FileText { path: path.clone(), content: String::from_utf8_lossy(&n.data).into_owned(), size: n.data.len() as u64 })
        })
    }

    async fn write_file(&self, token: &str, id: &str, path: &str, content: &str) -> FmchResult<()> {
        let path = server_path(path)?;
        if content.len() > TEXT_MAX {
            return Err(FmchError::TooLarge);
        }
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            if !s.files.get(parent_of(&path)).is_some_and(|n| n.dir) || s.files.get(&path).is_some_and(|n| n.dir) || path == "/" {
                return Err(conflict("There's no such folder, or that's a folder."));
            }
            s.files.insert(path.clone(), Node { dir: false, data: content.as_bytes().to_vec(), modified: unix_now() });
            Ok(())
        })
    }

    async fn mkdir(&self, token: &str, id: &str, root: &str, name: &str) -> FmchResult<()> {
        let (root, name) = (server_path(root)?, file_name(name)?);
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            let path = join_path(&root, &name);
            if !s.files.get(&root).is_some_and(|n| n.dir) || s.files.contains_key(&path) {
                return Err(conflict("Something with that name is already there."));
            }
            s.files.insert(path, Node { dir: true, data: Vec::new(), modified: unix_now() });
            Ok(())
        })
    }

    async fn rename(&self, token: &str, id: &str, root: &str, from: &str, to: &str) -> FmchResult<()> {
        let (root, from, to) = (server_path(root)?, relative_path(from)?, relative_path(to)?);
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            let (a, b) = (server_path(&join_path(&root, &from))?, server_path(&join_path(&root, &to))?);
            if !s.files.contains_key(&a) {
                return Err(FmchError::NotFound);
            }
            if s.files.contains_key(&b) || !s.files.get(parent_of(&b)).is_some_and(|n| n.dir) || b.starts_with(&format!("{a}/")) {
                return Err(conflict("Something with that name is already there."));
            }
            let moved: Vec<String> = s.files.keys().filter(|p| **p == a || p.starts_with(&format!("{a}/"))).cloned().collect();
            for p in moved {
                if let Some(n) = s.files.remove(&p) {
                    s.files.insert(format!("{b}{}", &p[a.len()..]), n);
                }
            }
            Ok(())
        })
    }

    async fn delete_files(&self, token: &str, _id: &str, _root: &str, _files: &[String]) -> FmchResult<()> {
        self.with(token, |_, _| Err(FmchError::NotAvailableYet("fileDelete".into())))
    }

    async fn upload(&self, token: &str, id: &str, directory: &str, filename: &str, local: &Path) -> FmchResult<Uploaded> {
        use sha2::Digest;
        let (dir, name) = (server_path(directory)?, file_name(filename)?);
        let len = tokio::fs::metadata(local).await.map_err(|e| FmchError::Api { code: "localFile".into(), message: e.to_string() })?.len();
        if len > UPLOAD_MAX {
            return Err(FmchError::TooLarge);
        }
        let data = tokio::fs::read(local).await.map_err(|e| FmchError::Api { code: "localFile".into(), message: e.to_string() })?;
        let sha256 = hex::encode(sha2::Sha256::digest(&data));
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            if !s.files.get(&dir).is_some_and(|n| n.dir) {
                return Err(FmchError::NotFound);
            }
            let bytes = data.len() as u64;
            s.files.insert(join_path(&dir, &name), Node { dir: false, data, modified: unix_now() });
            Ok(Uploaded { bytes, sha256 })
        })
    }

    async fn download(&self, token: &str, id: &str, path: &str, dest: &Path) -> FmchResult<u64> {
        let path = server_path(path)?;
        let data = self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            match s.files.get(&path) {
                Some(n) if !n.dir => Ok(n.data.clone()),
                Some(_) => Err(conflict("That's a folder.")),
                None => Err(FmchError::NotFound),
            }
        })?;
        if data.len() as u64 > DOWNLOAD_MAX {
            return Err(FmchError::TooLarge);
        }
        tokio::fs::write(dest, &data).await.map_err(|e| FmchError::Api { code: "localFile".into(), message: e.to_string() })?;
        Ok(data.len() as u64)
    }

    async fn credits(&self, token: &str) -> FmchResult<Credits> {
        self.with(token, |_, _| Ok(Credits { balance: 120.0 }))
    }

    async fn earn_link(&self, token: &str) -> FmchResult<String> {
        self.with(token, |st, _| {
            st.next += 1;
            Ok(format!("https://fmch.invalid/rewards?login=mock-{}", st.next))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn req(name: &str) -> CreateServer {
        CreateServer { name: name.into(), pool_type: "free".into(), memory_mb: 1024, disk_mb: 2048, cpu: 100, databases: 0, backups: 0 }
    }

    #[tokio::test]
    async fn options_create_and_delete_like_fmch() {
        let c = MockClient::with_case("");
        let tok = linked(&c).await;
        let o = c.options(&tok, "free").await.unwrap();
        assert_eq!((o.memory_mb.choices.clone(), o.disk_mb.max), (vec![512, 1024, 2048], Some(4096)));
        assert!(c.create_server(&tok, &CreateServer { memory_mb: 1500, ..req("X") }).await.is_err(), "not one of the choices");
        let s = c.create_server(&tok, &req("Mine")).await.unwrap();
        assert_eq!(s.memory_mb, Some(1024));
        let dash = c.servers(&tok).await.unwrap().into_iter().find(|s| s.name == "Dashboard SMP").unwrap();
        assert_eq!(c.delete_server(&tok, &dash.id, "Dashboard SMP").await.unwrap_err(), FmchError::NotOurs);
        assert_eq!(c.delete_server(&tok, &s.id, "mine").await.unwrap_err(), FmchError::NameMismatch);
        c.delete_server(&tok, &s.id, "Mine").await.unwrap();
        assert_eq!(c.servers(&tok).await.unwrap().len(), 1, "only the dashboard's server is left");
    }

    async fn linked(c: &MockClient) -> String {
        let start = c.start_link().await.unwrap();
        c.finish_link(&start.state).await.unwrap().token
    }

    #[tokio::test]
    async fn link_create_start_and_stop() {
        let c = MockClient::with_case("");
        let tok = linked(&c).await;
        let s = c.create_server(&tok, &req("Test")).await.unwrap();
        assert_eq!(s.status, ServerStatus::Creating);
        assert!(s.join_address().unwrap().ends_with(".invalid") || s.join_address().unwrap().contains(".invalid:"));
        // Creating finishes on a timer: let it pass without sleeping by moving the clock back.
        {
            let mut st = c.state.lock().unwrap();
            for v in st.servers.values_mut() {
                for s in v {
                    s.since -= CREATE_TIME;
                }
            }
        }
        assert_eq!(c.server(&tok, &s.id).await.unwrap().status, ServerStatus::Offline);
        c.power(&tok, &s.id, PowerAction::Start).await.unwrap();
        assert_eq!(c.server(&tok, &s.id).await.unwrap().status, ServerStatus::Starting);
        // The first poll opens the console: connecting, no lines yet.
        let first = c.console(&tok, &s.id, 0).await.unwrap();
        assert!(!first.connected && first.lines.is_empty());
        c.state.lock().unwrap().servers.values_mut().flatten().for_each(|s| s.connected_at = Some(Instant::now() - Duration::from_secs(1)));
        let reply = c.console(&tok, &s.id, 0).await.unwrap();
        assert!(reply.connected && reply.state.as_deref() == Some("starting"));
        assert!(reply.lines.iter().any(|l| l.text.contains("Starting")));
        let last = reply.lines.last().unwrap().seq;
        assert!(c.console(&tok, &s.id, last).await.unwrap().lines.is_empty(), "only new lines after the cursor");
        c.power(&tok, &s.id, PowerAction::Stop).await.unwrap();
        assert_eq!(c.server(&tok, &s.id).await.unwrap().status, ServerStatus::Stopping);
        c.power(&tok, &s.id, PowerAction::Kill).await.unwrap();
        assert_eq!(c.server(&tok, &s.id).await.unwrap().status, ServerStatus::Offline, "kill stops at once");
        c.power(&tok, &s.id, PowerAction::Restart).await.unwrap();
        assert_eq!(c.server(&tok, &s.id).await.unwrap().status, ServerStatus::Starting);
    }

    #[tokio::test]
    async fn files_and_player_lists() {
        let c = MockClient::with_case("");
        let tok = linked(&c).await;
        let s = c.create_server(&tok, &req("Files")).await.unwrap();
        let root = c.files(&tok, &s.id, "/", 1, 100).await.unwrap();
        let names: Vec<&str> = root.entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(&names[..4], ["logs", "mods", "world", "banned-ips.json"], "folders first, then by name");
        assert!(!root.has_more);
        let paged = c.files(&tok, &s.id, "/", 2, 3).await.unwrap();
        assert_eq!((paged.entries.len(), paged.has_more), (3, true));
        let props = c.read_file(&tok, &s.id, "/server.properties").await.unwrap();
        assert!(props.content.contains("motd=A Minecraft Server"));
        c.write_file(&tok, &s.id, "/server.properties", &props.content.replace("pvp=true", "pvp=false")).await.unwrap();
        assert!(c.read_file(&tok, &s.id, "/server.properties").await.unwrap().content.contains("pvp=false"));
        assert_eq!(c.write_file(&tok, &s.id, "/big.txt", &"x".repeat(TEXT_MAX + 1)).await.unwrap_err(), FmchError::TooLarge);
        c.mkdir(&tok, &s.id, "/", "notes").await.unwrap();
        c.write_file(&tok, &s.id, "/notes/a.txt", "hi").await.unwrap();
        c.rename(&tok, &s.id, "/", "notes", "docs").await.unwrap();
        assert_eq!(c.read_file(&tok, &s.id, "/docs/a.txt").await.unwrap().content, "hi");
        assert!(c.read_file(&tok, &s.id, "/../etc/passwd").await.is_err());
        assert_eq!(c.delete_files(&tok, &s.id, "/", &["docs".into()]).await.unwrap_err(), FmchError::NotAvailableYet("fileDelete".into()));
        // Upload and download through files on this PC.
        let dir = std::env::temp_dir().join(format!("fmch-mock-test-{}", std::process::id()));
        tokio::fs::create_dir_all(&dir).await.unwrap();
        tokio::fs::write(dir.join("up.jar"), b"jar bytes").await.unwrap();
        let up = c.upload(&tok, &s.id, "/mods", "up.jar", &dir.join("up.jar")).await.unwrap();
        assert_eq!(up.bytes, 9);
        assert_eq!(c.download(&tok, &s.id, "/mods/up.jar", &dir.join("down.jar")).await.unwrap(), 9);
        assert_eq!(tokio::fs::read(dir.join("down.jar")).await.unwrap(), b"jar bytes");
        let _ = tokio::fs::remove_dir_all(&dir).await;
        // Commands change the player lists, as a real server does.
        {
            let mut st = c.state.lock().unwrap();
            let srv = st.servers.values_mut().flatten().find(|x| x.info.id == s.id).unwrap();
            srv.info.status = ServerStatus::Online;
            srv.since = Instant::now();
        }
        c.command(&tok, &s.id, "whitelist add Steve").await.unwrap();
        c.command(&tok, &s.id, "ban Griefer being rude").await.unwrap();
        c.command(&tok, &s.id, "deop Puirkle").await.unwrap();
        c.command(&tok, &s.id, "whitelist on").await.unwrap();
        let wl: Vec<Value> = serde_json::from_str(&c.read_file(&tok, &s.id, "/whitelist.json").await.unwrap().content).unwrap();
        assert_eq!(wl[0]["name"], "Steve");
        let bans: Vec<Value> = serde_json::from_str(&c.read_file(&tok, &s.id, "/banned-players.json").await.unwrap().content).unwrap();
        assert_eq!(bans[0]["reason"], "being rude");
        assert_eq!(c.read_file(&tok, &s.id, "/ops.json").await.unwrap().content.trim(), "[]");
        assert!(c.read_file(&tok, &s.id, "/server.properties").await.unwrap().content.contains("white-list=true"));
    }

    #[tokio::test]
    async fn free_servers_are_limited() {
        let c = MockClient::with_case("");
        let tok = linked(&c).await;
        let req = req("A");
        c.create_server(&tok, &req).await.unwrap();
        c.create_server(&tok, &req).await.unwrap();
        assert_eq!(c.create_server(&tok, &req).await.unwrap_err(), FmchError::NotEnoughCredits);
    }

    #[tokio::test]
    async fn a_banned_ip_gets_the_banned_error_everywhere() {
        let c = MockClient::with_case("banned");
        assert_eq!(c.start_link().await.unwrap_err(), FmchError::BannedIp);
        assert_eq!(c.servers("x").await.unwrap_err(), FmchError::BannedIp);
    }

    #[tokio::test]
    async fn a_microsoft_player_gets_one_account_made_for_them() {
        let c = MockClient::with_case("");
        let a = c.create_account("abc123", "Steve").await.unwrap();
        let b = c.create_account("abc123", "Steve").await.unwrap();
        assert_eq!(a.account, b.account, "made once, the same account after");
        assert!(c.earn_link(&a.token).await.unwrap().starts_with("https://fmch.invalid/"));
    }

    #[tokio::test]
    async fn a_mod_install_picks_dependencies_and_finishes() {
        let c = MockClient::with_case("");
        let tok = linked(&c).await;
        let s = c.create_server(&tok, &req("F")).await.unwrap();
        let add = vec!["chunky".to_string(), "sodium".to_string()];
        let plan = c.plan(&tok, &s.id, &add, &[]).unwrap();
        let ids: Vec<&str> = plan.add.iter().map(|f| f.project_id.as_str()).collect();
        assert_eq!(ids, ["chunky", "fabric-api"], "Fabric API comes along for Chunky");
        assert_eq!(plan.skipped[0].reason, "clientOnly", "Sodium is only for players' games");
        let job = c.install(&tok, &s.id, &add, &[]).unwrap();
        assert!(c.install(&tok, &s.id, &add, &[]).is_err(), "one job per server at a time");
        // Let the job's time pass without sleeping.
        c.state.lock().unwrap().jobs.get_mut(&job.id).unwrap().since -= Duration::from_secs(30);
        assert_eq!(c.job(&tok, &job.id).unwrap().stage, JobStage::Done);
        assert_eq!(c.addons(&tok, &s.id).unwrap().len(), 2);
        // Removing Chunky also removes Fabric API, which was only there for it.
        let plan = c.plan(&tok, &s.id, &[], &["chunky".to_string()]).unwrap();
        assert_eq!(plan.remove.len(), 2);
    }

    #[test]
    fn a_failed_send_stops_at_the_second_file() {
        let plan = make_plan(MODS, &[], false, &["chunky".to_string()], &[]);
        let job = Job { id: "j".into(), server_id: "s".into(), stage: JobStage::Queued, done: 0, total: 2, removing: 0, restart: false, bytes: 0, total_bytes: plan.bytes, current: None, error: None };
        let j = advance(job, &plan, 60_000, true);
        assert_eq!(j.stage, JobStage::Failed);
        assert_eq!(j.done, 1);
        assert_eq!(j.error.as_deref(), Some("relaySend"));
    }

    #[tokio::test]
    async fn token_linking_and_unlinking() {
        let c = MockClient::with_case("token");
        let start = c.start_link().await.unwrap();
        assert_eq!(start.method, LinkMethod::Token);
        assert!(c.finish_link("abc").await.is_err(), "too short to be a token");
        let linked = c.finish_link("ABCDEF12").await.unwrap();
        assert_eq!(c.credits(&linked.token).await.unwrap().balance, 120.0);
        c.unlink(&linked.token).await.unwrap();
        assert_eq!(c.servers(&linked.token).await.unwrap_err(), FmchError::NotLinked);
    }
}
