//! Limits for this PC's servers, and what a server uses right now.
//!
//! - CPU limit: on Windows the server's process goes into a Job Object with a hard CPU rate cap (a share of the
//!   whole PC) when it starts, or when the limit changes while it runs. Elsewhere it isn't enforced (the page says).
//! - Storage limit: the server folder's size is measured now and then (while it runs, and when its page or the
//!   server list asks); past the limit the launcher only warns. Nothing is ever deleted or blocked.
//! - Usage: the server process's CPU use (% of the whole PC, from sysinfo) and the folder's size (`server:usage`).

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use anyhow::Result;
use serde::Serialize;

use crate::core::types::ServerMeta;

use super::{runtime, store};

const MB: u64 = 1024 * 1024;
/// How often a running server's CPU use is read.
const CPU_EVERY: Duration = Duration::from_secs(2);
/// How often a running server's folder is measured.
const SIZE_EVERY: Duration = Duration::from_secs(60);
/// A measured size this old is measured again when the page or the list asks.
const SIZE_FRESH: Duration = Duration::from_secs(30);

/// A CPU limit from the UI or an old file, kept to 1-100 % of the whole PC.
pub fn clamp_cpu(percent: u64) -> u8 {
    percent.clamp(1, 100) as u8
}

/// The size of everything under `dir` (bytes). Links (symlinks, Windows junctions) are neither followed nor counted,
/// so a linked folder elsewhere doesn't make the server look bigger. A folder that can't be read counts as empty.
pub fn folder_size(dir: &Path) -> u64 {
    let mut total = 0u64;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&d) else { continue };
        for e in entries.flatten() {
            let path = e.path();
            let Ok(md) = std::fs::symlink_metadata(&path) else { continue };
            if md.file_type().is_symlink() {
                continue;
            }
            if md.is_dir() {
                stack.push(path);
            } else {
                total = total.saturating_add(md.len());
            }
        }
    }
    total
}

/// Over the storage limit (none: never).
pub fn over_limit(bytes: u64, limit_mb: Option<u32>) -> bool {
    limit_mb.is_some_and(|mb| bytes > mb as u64 * MB)
}

struct Measured {
    bytes: u64,
    at: Instant,
    over: bool,
}

static SIZES: LazyLock<Mutex<HashMap<String, Measured>>> = LazyLock::new(Default::default);
static MEASURING: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Default::default);

/// CPU use while it runs: % of the whole PC, and whether the CPU limit is in force (None: no limit set).
#[derive(Clone, Copy, Default)]
struct CpuNow {
    percent: Option<f32>,
    capped: Option<bool>,
}
static CPU: LazyLock<Mutex<HashMap<String, CpuNow>>> = LazyLock::new(Default::default);

/// The size last measured, for `ServerInfo` (the list's warning). A server with a storage limit whose size is old
/// or unknown is measured in the background; when it crosses its limit the server list is told to reload.
pub fn storage_bytes(meta: &ServerMeta) -> Option<u64> {
    let (bytes, stale) = {
        let sizes = SIZES.lock().unwrap();
        match sizes.get(&meta.id) {
            Some(m) => (Some(m.bytes), m.at.elapsed() > SIZE_FRESH),
            None => (None, true),
        }
    };
    if stale && meta.storage_limit_mb.is_some() {
        if let Ok(rt) = tokio::runtime::Handle::try_current() {
            let (id, limit) = (meta.id.clone(), meta.storage_limit_mb);
            rt.spawn(async move {
                let _ = measure(&id, limit).await;
            });
        }
    }
    bytes
}

/// Measures the server folder now (one measure per server at a time) and remembers it.
async fn measure(id: &str, limit_mb: Option<u32>) -> Result<u64> {
    if !MEASURING.lock().unwrap().insert(id.to_string()) {
        // Another measure is on its way: the last size will do.
        return Ok(SIZES.lock().unwrap().get(id).map(|m| m.bytes).unwrap_or(0));
    }
    let dir = store::dir(id);
    let bytes = match dir {
        Ok(dir) => tokio::task::spawn_blocking(move || folder_size(&dir)).await.unwrap_or(0),
        Err(e) => {
            MEASURING.lock().unwrap().remove(id);
            return Err(e);
        }
    };
    MEASURING.lock().unwrap().remove(id);
    let over = over_limit(bytes, limit_mb);
    let was = SIZES.lock().unwrap().insert(id.to_string(), Measured { bytes, at: Instant::now(), over }).map(|m| m.over);
    // Newly over (or back under): the server list shows it.
    if was.unwrap_or(false) != over {
        crate::core::events::list_changed("servers");
    }
    Ok(bytes)
}

/// The size, measured again when it's older than `SIZE_FRESH`.
async fn fresh_size(meta: &ServerMeta) -> Result<u64> {
    let cached = SIZES.lock().unwrap().get(&meta.id).filter(|m| m.at.elapsed() <= SIZE_FRESH).map(|m| m.bytes);
    match cached {
        Some(b) => Ok(b),
        None => measure(&meta.id, meta.storage_limit_mb).await,
    }
}

/// What this PC has, for the New server window's limits (`server:machine`).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Machine {
    pub ram_mb: u64,
    pub cores: u32,
    /// Free and total bytes on the drive holding the servers folder; None where it can't be read.
    pub storage_free: Option<u64>,
    pub storage_total: Option<u64>,
}

pub fn machine() -> Machine {
    let space = crate::core::storage::space(&crate::core::paths::servers());
    Machine {
        ram_mb: crate::core::settings::total_memory_mb(),
        cores: std::thread::available_parallelism().map(|n| n.get() as u32).unwrap_or(1),
        storage_free: space.map(|s| s.0),
        storage_total: space.map(|s| s.1),
    }
}

/// What a server uses (`server:usage`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerUsage {
    /// CPU use in % of the whole PC, while it runs.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cpu_percent: Option<f32>,
    /// While it runs with a CPU limit: whether the limit is in force (false: it couldn't be applied, or this
    /// system doesn't support it).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cpu_capped: Option<bool>,
    /// The server folder's size (bytes).
    pub storage_bytes: u64,
    pub storage_limit_mb: Option<u32>,
    pub cpu_limit_percent: Option<u8>,
    pub storage_over: bool,
}

pub async fn usage(id: &str) -> Result<ServerUsage> {
    let meta = store::get(id).await?;
    let storage_bytes = fresh_size(&meta).await?;
    let cpu = if runtime::is_running(id) { CPU.lock().unwrap().get(id).copied().unwrap_or_default() } else { CpuNow::default() };
    Ok(ServerUsage {
        cpu_percent: cpu.percent,
        cpu_capped: cpu.capped,
        storage_bytes,
        storage_limit_mb: meta.storage_limit_mb,
        cpu_limit_percent: meta.cpu_limit_percent,
        storage_over: over_limit(storage_bytes, meta.storage_limit_mb),
    })
}

/// Follows one run of a server: applies its CPU limit, reads its CPU use every `CPU_EVERY` and measures its folder
/// every `SIZE_EVERY`, until that run has ended.
pub async fn watch(id: String, run: u64, pid: u32, meta: ServerMeta) {
    let capped = meta.cpu_limit_percent.map(|p| cpu_cap::set(&id, pid, Some(p)));
    CPU.lock().unwrap().insert(id.clone(), CpuNow { percent: None, capped });
    let mut sys = sysinfo::System::new_with_specifics(sysinfo::RefreshKind::nothing().with_cpu(sysinfo::CpuRefreshKind::nothing()));
    let cpus = sys.cpus().len().max(std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1)).max(1) as f32;
    let spid = sysinfo::Pid::from_u32(pid);
    let mut next_size = Instant::now();
    while runtime::current_run(&id) == Some(run) {
        if Instant::now() >= next_size {
            next_size = Instant::now() + SIZE_EVERY;
            let limit = store::get(&id).await.ok().and_then(|m| m.storage_limit_mb);
            let _ = measure(&id, limit).await;
        }
        sys.refresh_processes_specifics(sysinfo::ProcessesToUpdate::Some(&[spid]), true, sysinfo::ProcessRefreshKind::nothing().with_cpu());
        let percent = sys.process(spid).map(|p| (p.cpu_usage() / cpus).clamp(0.0, 100.0));
        if let Some(c) = CPU.lock().unwrap().get_mut(&id) {
            c.percent = percent;
        }
        tokio::time::sleep(CPU_EVERY).await;
    }
    // Only this run's numbers go: a new run may already have begun.
    if runtime::current_run(&id).is_none() {
        CPU.lock().unwrap().remove(&id);
    }
    cpu_cap::forget(&id, pid);
}

/// The CPU limit was changed in the server's settings: applied at once while it runs.
pub fn limit_changed(id: &str, percent: Option<u8>) {
    let Some(pid) = runtime::server_processes().into_iter().find(|(s, _, _)| s == id).map(|(_, pid, _)| pid) else { return };
    let capped = match percent {
        Some(p) => Some(cpu_cap::set(id, pid, Some(p))),
        None => {
            cpu_cap::set(id, pid, None);
            None
        }
    };
    if let Some(c) = CPU.lock().unwrap().get_mut(id) {
        c.capped = capped;
    }
}

#[cfg(windows)]
mod cpu_cap {
    //! A Job Object per running server, holding its process, with a hard CPU rate cap.
    use std::collections::HashMap;
    use std::ffi::c_void;
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle, RawHandle};
    use std::sync::{LazyLock, Mutex};

    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectCpuRateControlInformation, SetInformationJobObject, JOBOBJECT_CPU_RATE_CONTROL_INFORMATION,
        JOBOBJECT_CPU_RATE_CONTROL_INFORMATION_0, JOB_OBJECT_CPU_RATE_CONTROL, JOB_OBJECT_CPU_RATE_CONTROL_ENABLE, JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP,
    };
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE};

    /// server id → (the process in it, the job).
    static JOBS: LazyLock<Mutex<HashMap<String, (u32, OwnedHandle)>>> = LazyLock::new(Default::default);

    fn handle(h: &OwnedHandle) -> HANDLE {
        HANDLE(h.as_raw_handle())
    }

    /// Sets the job's cap: `percent` of the whole PC, or none.
    fn rate(job: &OwnedHandle, percent: Option<u8>) -> windows::core::Result<()> {
        let info = match percent {
            // CpuRate is in 1/100 of a percent of all the PC's processors together.
            Some(p) => JOBOBJECT_CPU_RATE_CONTROL_INFORMATION {
                ControlFlags: JOB_OBJECT_CPU_RATE_CONTROL(JOB_OBJECT_CPU_RATE_CONTROL_ENABLE.0 | JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP.0),
                Anonymous: JOBOBJECT_CPU_RATE_CONTROL_INFORMATION_0 { CpuRate: super::clamp_cpu(p as u64) as u32 * 100 },
            },
            None => JOBOBJECT_CPU_RATE_CONTROL_INFORMATION { ControlFlags: JOB_OBJECT_CPU_RATE_CONTROL(0), Anonymous: JOBOBJECT_CPU_RATE_CONTROL_INFORMATION_0 { CpuRate: 0 } },
        };
        // Safety: `info` lives for the call and the size given is its own.
        unsafe {
            SetInformationJobObject(
                handle(job),
                JobObjectCpuRateControlInformation,
                &info as *const _ as *const c_void,
                std::mem::size_of::<JOBOBJECT_CPU_RATE_CONTROL_INFORMATION>() as u32,
            )
        }
    }

    /// A new job holding `pid`. The job has no kill-on-close: closing it never stops the server.
    fn new_job(pid: u32) -> windows::core::Result<OwnedHandle> {
        // Safety: every handle made here is owned (OwnedHandle) or closed before returning.
        unsafe {
            let job = CreateJobObjectW(None, PCWSTR::null())?;
            let job = OwnedHandle::from_raw_handle(job.0 as RawHandle);
            let process = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, false, pid)?;
            let assigned = AssignProcessToJobObject(handle(&job), process);
            let _ = CloseHandle(process);
            assigned?;
            Ok(job)
        }
    }

    /// Caps (or uncaps) the server's process; true when the cap is in force.
    pub fn set(id: &str, pid: u32, percent: Option<u8>) -> bool {
        let mut jobs = JOBS.lock().unwrap();
        if let Some((p, job)) = jobs.get(id) {
            if *p == pid {
                return rate(job, percent).is_ok() && percent.is_some();
            }
        }
        let Some(p) = percent else { return false };
        let job = match new_job(pid) {
            Ok(j) => j,
            Err(e) => {
                eprintln!("[server {id}] couldn't put its process in a job for the CPU limit: {e}");
                return false;
            }
        };
        let ok = match rate(&job, Some(p)) {
            Ok(()) => true,
            Err(e) => {
                eprintln!("[server {id}] couldn't set the CPU limit: {e}");
                false
            }
        };
        jobs.insert(id.to_string(), (pid, job));
        ok
    }

    /// The run with `pid` ended: its job is closed (the process has already gone).
    pub fn forget(id: &str, pid: u32) {
        let mut jobs = JOBS.lock().unwrap();
        if jobs.get(id).is_some_and(|(p, _)| *p == pid) {
            jobs.remove(id);
        }
    }
}

#[cfg(not(windows))]
mod cpu_cap {
    //! Not enforced off Windows (the settings say so).
    pub fn set(_id: &str, _pid: u32, _percent: Option<u8>) -> bool {
        false
    }
    pub fn forget(_id: &str, _pid: u32) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cpu_limit_is_kept_to_1_to_100() {
        assert_eq!(clamp_cpu(0), 1);
        assert_eq!(clamp_cpu(1), 1);
        assert_eq!(clamp_cpu(55), 55);
        assert_eq!(clamp_cpu(100), 100);
        assert_eq!(clamp_cpu(250), 100);
        assert_eq!(clamp_cpu(u64::MAX), 100);
    }

    #[test]
    fn old_servers_have_no_limits() {
        let meta: ServerMeta = serde_json::from_value(serde_json::json!({
            "id": "s", "name": "S", "type": "paper", "mcVersion": "1.21.4", "memoryMb": 2048, "port": 25565, "createdAt": 1,
        }))
        .unwrap();
        assert_eq!(meta.storage_limit_mb, None);
        assert_eq!(meta.cpu_limit_percent, None);
        // And unlimited stays out of the file.
        let back = serde_json::to_value(&meta).unwrap();
        assert!(back.get("storageLimitMb").is_none() && back.get("cpuLimitPercent").is_none());
        let limited: ServerMeta = serde_json::from_value(serde_json::json!({
            "id": "s", "name": "S", "type": "paper", "mcVersion": "1.21.4", "memoryMb": 2048, "port": 25565, "createdAt": 1,
            "storageLimitMb": 10240, "cpuLimitPercent": 50,
        }))
        .unwrap();
        assert_eq!((limited.storage_limit_mb, limited.cpu_limit_percent), (Some(10240), Some(50)));
    }

    #[test]
    fn folder_size_counts_files_in_subfolders() {
        let dir = std::env::temp_dir().join(format!("rc-limits-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(dir.join("world/region")).unwrap();
        std::fs::write(dir.join("server.jar"), vec![0u8; 1000]).unwrap();
        std::fs::write(dir.join("world/level.dat"), vec![0u8; 200]).unwrap();
        std::fs::write(dir.join("world/region/r.0.0.mca"), vec![0u8; 4096]).unwrap();
        assert_eq!(folder_size(&dir), 1000 + 200 + 4096);
        assert_eq!(folder_size(&dir.join("missing")), 0);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn over_the_limit_only_past_it() {
        assert!(!over_limit(5 * MB, None));
        assert!(!over_limit(10 * MB, Some(10)));
        assert!(over_limit(10 * MB + 1, Some(10)));
    }
}
