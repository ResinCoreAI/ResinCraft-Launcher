//! A stand-in for FMCH (through the relay) in dev builds without a relay: the launcher's FMCH screens are built and
//! tested against this. State is kept in memory only (a restart starts fresh), servers move through their states on a
//! timer, and addresses use the reserved `.invalid` domain so nothing ever connects anywhere. Like FMCH's partner API,
//! it offers create options and deletes only servers made here (each account also has one "made on FMCH's dashboard"
//! that it refuses to delete); its console and start/stop still work, but the UI keeps them off as FMCH does
//! (`Features::FMCH_NOW`).
//!
//! `RESIN_FMCH_MOCK` picks a case to try: `banned` (this IP is banned on FMCH's network), `token` (link with a
//! pasted token instead of an authorize page), `down` (FMCH unreachable), `sendfail` (a mod install fails while
//! ResinCraft Relay sends the files).
//!
//! It also stands in for ResinCraft Relay's mod and plugin installs (addons.rs) with a small catalog of real server
//! mods and plugins; versions and sizes are rough.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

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
        vec![Server { info, since: Instant::now(), log: Vec::new(), dashboard: true }]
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
            let mut s = Server { info: info.clone(), since: Instant::now(), log: Vec::new(), dashboard: false };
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

    async fn start(&self, token: &str, id: &str) -> FmchResult<()> {
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            if s.info.status == ServerStatus::Offline {
                s.info.status = ServerStatus::Starting;
                s.since = Instant::now();
                push(s, "[FMCH] Starting server…");
            }
            Ok(())
        })
    }

    async fn stop(&self, token: &str, id: &str) -> FmchResult<()> {
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            if matches!(s.info.status, ServerStatus::Online | ServerStatus::Starting) {
                s.info.status = ServerStatus::Stopping;
                s.since = Instant::now();
                push(s, "[Server thread/INFO]: Stopping the server");
            }
            Ok(())
        })
    }

    async fn console(&self, token: &str, id: &str, after: u64) -> FmchResult<Vec<ConsoleLine>> {
        self.with(token, |st, acc| Ok(find(st, acc, id)?.log.iter().filter(|l| l.seq > after).cloned().collect()))
    }

    async fn command(&self, token: &str, id: &str, command: &str) -> FmchResult<()> {
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            if s.info.status != ServerStatus::Online {
                return Err(FmchError::Api { code: "offline".into(), message: "The server isn't running.".into() });
            }
            push(s, &format!("> {}", command.trim()));
            push(s, &format!("[Server thread/INFO]: (mock) ran {}", command.trim()));
            Ok(())
        })
    }

    async fn credits(&self, token: &str) -> FmchResult<Credits> {
        self.with(token, |_, _| Ok(Credits { balance: 120 }))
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
        c.start(&tok, &s.id).await.unwrap();
        assert_eq!(c.server(&tok, &s.id).await.unwrap().status, ServerStatus::Starting);
        let lines = c.console(&tok, &s.id, 0).await.unwrap();
        assert!(lines.iter().any(|l| l.text.contains("Starting")));
        let last = lines.last().unwrap().seq;
        assert!(c.console(&tok, &s.id, last).await.unwrap().is_empty(), "only new lines after the cursor");
        c.stop(&tok, &s.id).await.unwrap();
        assert_eq!(c.server(&tok, &s.id).await.unwrap().status, ServerStatus::Stopping);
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
        assert_eq!(c.credits(&linked.token).await.unwrap().balance, 120);
        c.unlink(&linked.token).await.unwrap();
        assert_eq!(c.servers(&linked.token).await.unwrap_err(), FmchError::NotLinked);
    }
}
