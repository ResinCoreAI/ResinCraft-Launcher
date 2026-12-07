//! Apply mods and rejoin. Minecraft's mod loaders read the mods folder once, while the game starts, so a mod added
//! (or removed, or turned off) while it runs only counts after a restart. While a game runs, its mods folder is looked
//! at every few seconds; once it differs from what the game started with, `gameRestart` tells the UI, which offers to
//! restart. The game's log says where the player is (a server it connected to, or a singleplayer world), so the
//! restart goes straight back there: the game is asked to close the normal way (it saves the world), started again
//! with the same account, and sent to that place with quick play (`launch::Target`).

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use anyhow::Result;
use serde::Serialize;

use crate::core::events::emit;
use crate::core::paths;

use super::launch::{self, Target};

/// How often a running game's mods folder is looked at.
const POLL: Duration = Duration::from_secs(3);
/// How long the game gets to save and close before the restart gives up.
const CLOSE_WAIT: Duration = Duration::from_secs(120);

/// Where the player is, as far as the log says.
#[derive(Debug, Clone, PartialEq)]
enum Place {
    /// "host:port" (":25565" left off).
    Server(String),
    /// A singleplayer world opened at this time; which folder is found when restarting (its session.lock).
    World(SystemTime),
}

struct Watch {
    instance_id: String,
    /// The mods folder when the game started: file name and size.
    mods: Vec<(String, u64)>,
    changed: bool,
    place: Option<Place>,
    /// A change couldn't happen live (livemods.rs): from then on every change waits for the restart.
    live_failed: bool,
    /// The resourcepacks folder at the last look, and the packs the game has been told about (by size: a pack whose
    /// file changes counts as new again). A new pack is switched on live once it stays the same for a look.
    packs: Vec<(String, u64)>,
    packs_known: HashMap<String, u64>,
    /// Which start this is: a run id comes back when its instance starts again, and the last start's look at the
    /// mods folder (asleep when the game ended) must stop rather than look on for the new one.
    start: u64,
}

static STARTS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

static WATCHES: Mutex<Option<HashMap<String, Watch>>> = Mutex::new(None);

fn watches<R>(f: impl FnOnce(&mut HashMap<String, Watch>) -> R) -> R {
    f(WATCHES.lock().unwrap().get_or_insert_with(HashMap::new))
}

/// Instances a content install is putting files into, and how many installs: their games' mods folders aren't looked
/// at meanwhile, so a jar the install takes back out (content/clash.rs) is never added to the running game.
static HELD: Mutex<Option<HashMap<String, usize>>> = Mutex::new(None);

/// Holds the mods folder of `instance_id` still for live mods until dropped.
pub struct Hold(String);

pub fn hold(instance_id: &str) -> Hold {
    *HELD.lock().unwrap().get_or_insert_with(HashMap::new).entry(instance_id.to_string()).or_default() += 1;
    Hold(instance_id.to_string())
}

impl Drop for Hold {
    fn drop(&mut self) {
        let mut held = HELD.lock().unwrap();
        let map = held.get_or_insert_with(HashMap::new);
        if let Some(n) = map.get_mut(&self.0) {
            *n -= 1;
            if *n == 0 {
                map.remove(&self.0);
            }
        }
    }
}

fn held(instance_id: &str) -> bool {
    HELD.lock().unwrap().as_ref().is_some_and(|m| m.contains_key(instance_id))
}

/// What the UI shows for a run: whether its mods changed, and where a restart goes back to.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RestartState {
    pub instance_id: String,
    pub run_id: String,
    pub mods_changed: bool,
    /// "server" or "world".
    pub place_kind: Option<&'static str>,
    /// The server's address, or "a world" until the restart finds its folder.
    pub place: Option<String>,
}

fn state_of(run_id: &str, w: &Watch) -> RestartState {
    let (kind, place) = match &w.place {
        Some(Place::Server(addr)) => (Some("server"), Some(addr.clone())),
        Some(Place::World(since)) => (Some("world"), newest_world(&w.instance_id, *since)),
        None => (None, None),
    };
    // A world whose folder can't be found isn't offered: the restart would go to the title screen.
    let kind = if kind == Some("world") && place.is_none() { None } else { kind };
    RestartState { instance_id: w.instance_id.clone(), run_id: run_id.to_string(), mods_changed: w.changed, place_kind: kind, place }
}

/// The mods folder's files (not folders: loaders read only the top level), sorted. Files the game has open that were
/// turned off or removed meanwhile count as they will be once it closes (content/held.rs).
fn mods_of(instance_id: &str) -> Vec<(String, u64)> {
    let files: Vec<(String, u64)> = std::fs::read_dir(paths::game_dir(instance_id).join("mods"))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let meta = e.metadata().ok()?;
            meta.is_file().then(|| (e.file_name().to_string_lossy().into_owned(), meta.len()))
        })
        .collect();
    let sizes: std::collections::HashMap<String, u64> = files.iter().cloned().collect();
    let shown = crate::content::held::shown(instance_id, "mods", files.into_iter().map(|(n, _)| n).collect());
    let mut out: Vec<(String, u64)> = shown.into_iter().map(|(name, file, _)| (name, sizes.get(&file).copied().unwrap_or(0))).collect();
    out.sort();
    out
}

/// The resourcepacks folder's packs: zip files and folders, with the zip's size (a folder: how many files at its top).
fn packs_of(instance_id: &str) -> Vec<(String, u64)> {
    let mut out: Vec<(String, u64)> = std::fs::read_dir(paths::game_dir(instance_id).join("resourcepacks"))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let meta = e.metadata().ok()?;
            if meta.is_dir() {
                Some((name, std::fs::read_dir(e.path()).map(|d| d.count() as u64).unwrap_or(0)))
            } else {
                (meta.is_file() && name.to_ascii_lowercase().ends_with(".zip")).then(|| (name, meta.len()))
            }
        })
        .collect();
    out.sort();
    out
}

/// Packs that came since the game was told last and stayed the same for a look (a download in progress grows).
fn new_packs(last: &[(String, u64)], now: &[(String, u64)], known: &HashMap<String, u64>) -> Vec<String> {
    now.iter().filter(|(n, size)| known.get(n) != Some(size) && last.iter().any(|(l, s)| l == n && s == size)).map(|(n, _)| n.clone()).collect()
}

/// A game started: remembers its mods and looks at them until it ends.
pub fn started(run_id: &str, instance_id: &str) {
    let mods = mods_of(instance_id);
    let packs = packs_of(instance_id);
    let packs_known = packs.iter().cloned().collect();
    let start = STARTS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    watches(|m| {
        m.insert(run_id.to_string(), Watch { instance_id: instance_id.to_string(), mods, changed: false, place: None, live_failed: false, packs, packs_known, start })
    });
    let run_id = run_id.to_string();
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(POLL).await;
            let Some((instance_id, before, was, live_failed)) =
                watches(|m| m.get(&run_id).filter(|w| w.start == start).map(|w| (w.instance_id.clone(), w.mods.clone(), w.changed, w.live_failed)))
            else {
                return;
            };
            if held(&instance_id) {
                continue;
            }
            let (now, packs_now) = {
                let instance_id = instance_id.clone();
                tokio::task::spawn_blocking(move || (mods_of(&instance_id), packs_of(&instance_id))).await.unwrap_or_default()
            };
            let (packs, coming) = watches(|m| {
                let w = m.get_mut(&run_id).filter(|w| w.start == start)?;
                let new = new_packs(&w.packs, &packs_now, &w.packs_known);
                let coming = packs_now.iter().any(|(n, size)| w.packs_known.get(n) != Some(size) && !new.contains(n));
                w.packs = packs_now.clone();
                Some((new, coming))
            })
            .unwrap_or_default();
            // A pack still arriving: the mods that came with it wait for it, so they all reload once.
            if coming {
                continue;
            }
            // Live mods (beta): what can change in the running game does, and the game carries on from there. Mods
            // and resource packs that came together reload the game's resources once, after all of them.
            let live = now != before && !was && !live_failed;
            if live || !packs.is_empty() {
                let held = super::livemods::hold(&run_id).await;
                let mut files = Vec::new();
                let mut outcome = Ok(());
                if live {
                    match super::livemods::apply(&instance_id, &run_id, &before, &now).await {
                        Ok(f) => {
                            watches(|m| m.get_mut(&run_id).filter(|w| w.start == start).map(|w| w.mods = now.clone()));
                            files.extend(f);
                        }
                        Err(why) => outcome = Err(why),
                    }
                }
                if !packs.is_empty() {
                    match super::livemods::packs(&run_id, &packs).await {
                        Ok(on) => {
                            watches(|m| {
                                m.get_mut(&run_id).filter(|w| w.start == start).map(|w| {
                                    for (n, size) in packs_now.iter().filter(|(n, _)| packs.contains(n)) {
                                        w.packs_known.insert(n.clone(), *size);
                                    }
                                })
                            });
                            files.extend(on);
                        }
                        Err(why) if why != "no agent" => eprintln!("[live mods] {run_id}: resource packs not switched on: {why}"),
                        Err(_) => {}
                    }
                }
                if held {
                    super::livemods::flush(&run_id).await;
                }
                if !files.is_empty() && watches(|m| m.get(&run_id).is_some_and(|w| w.start == start)) {
                    super::livemods::announce(&instance_id, &run_id, files);
                }
                match outcome {
                    Ok(()) if live => continue,
                    Ok(()) => {}
                    Err(why) => {
                        if why != "no agent" {
                            eprintln!("[live mods] {run_id}: restart needed: {why}");
                        }
                        watches(|m| m.get_mut(&run_id).filter(|w| w.start == start).map(|w| w.live_failed = true));
                    }
                }
            }
            let changed = now != before;
            if changed != was {
                let state = watches(|m| {
                    let w = m.get_mut(&run_id).filter(|w| w.start == start)?;
                    w.changed = changed;
                    Some(state_of(&run_id, w))
                });
                if let Some(s) = state {
                    emit("gameRestart", s);
                }
            }
        }
    });
}

/// Every line of the game's log: notes where the player goes.
pub fn line(run_id: &str, text: &str) {
    let Some(next) = place_in(text) else { return };
    let state = watches(|m| {
        let w = m.get_mut(run_id)?;
        let next = next.into_place();
        if w.place == next {
            return None;
        }
        w.place = next;
        w.changed.then(|| state_of(run_id, w))
    });
    if let Some(s) = state {
        emit("gameRestart", s);
    }
}

/// The game ended: nothing to watch.
pub fn exited(run_id: &str) {
    let was = watches(|m| m.remove(run_id));
    if let Some(w) = was.filter(|w| w.changed) {
        emit("gameRestart", RestartState { instance_id: w.instance_id, run_id: run_id.to_string(), mods_changed: false, place_kind: None, place: None });
    }
}

/// Runs whose mods changed, for a UI that was reloaded.
pub fn states() -> Vec<RestartState> {
    watches(|m| m.iter().filter(|(_, w)| w.changed).map(|(id, w)| state_of(id, w)).collect())
}

/// What a log line says about where the player went (friends' activity reads it too, activity.rs).
pub(crate) enum Seen {
    Server(String),
    World,
    Left,
}

impl Seen {
    fn into_place(self) -> Option<Place> {
        match self {
            Seen::Server(a) => Some(Place::Server(a)),
            Seen::World => Some(Place::World(SystemTime::now())),
            Seen::Left => None,
        }
    }
}

/// What a log line says about where the player is. Every version from 1.7 on logs "Connecting to host, port" when
/// joining a server and "Starting integrated minecraft server version …" when opening a world; leaving a world logs
/// "Stopping server". Chat lines are skipped, so nobody can fake one.
pub(crate) fn place_in(text: &str) -> Option<Seen> {
    if text.contains("[CHAT]") {
        return None;
    }
    let line = text.trim_end();
    if let Some((_, rest)) = line.split_once("Connecting to ") {
        let (host, port) = rest.rsplit_once(", ")?;
        let host = host.trim();
        if host.is_empty() || host.contains(' ') || port.is_empty() || !port.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        let host = if host.contains(':') { format!("[{host}]") } else { host.to_string() };
        return Some(Seen::Server(if port == "25565" { host } else { format!("{host}:{port}") }));
    }
    if line.contains("Starting integrated minecraft server version") {
        return Some(Seen::World);
    }
    if line.ends_with(": Stopping server") || line.ends_with("]: Stopping singleplayer server as player logged out") {
        return Some(Seen::Left);
    }
    None
}

/// The world folder the game opened at `since`: the one whose session.lock (written as a world opens) is newest
/// and not older than that.
fn newest_world(instance_id: &str, since: SystemTime) -> Option<String> {
    let saves = paths::game_dir(instance_id).join("saves");
    let early = since.checked_sub(Duration::from_secs(10)).unwrap_or(since);
    std::fs::read_dir(&saves)
        .ok()?
        .flatten()
        .filter_map(|e| {
            let at = lock_time(&e.path())?;
            (at >= early).then(|| (at, e.file_name().to_string_lossy().into_owned()))
        })
        .max()
        .map(|(_, name)| name)
}

fn lock_time(world: &Path) -> Option<SystemTime> {
    std::fs::metadata(world.join("session.lock")).and_then(|m| m.modified()).ok()
}

/// Whether Minecraft `mc` opens a world from the command line (quick play, 1.20 and newer).
fn opens_worlds(mc: &str) -> bool {
    let mut parts = mc.split(['.', '-', ' ']).map(|p| p.parse::<u32>().ok());
    match (parts.next().flatten(), parts.next().flatten()) {
        (Some(1), Some(minor)) => minor >= 20,
        (Some(major), _) => major >= 2,
        _ => false,
    }
}

/// Closes the run the normal way (the game saves), waits for it to end, and starts it again with the same account,
/// back on the server or in the world it was in.
pub async fn restart(instance_id: &str, run_id: &str) -> Result<()> {
    let run = launch::runs().into_iter().find(|r| r.run_id == run_id && r.instance_id == instance_id);
    let Some(run) = run else {
        crate::bail_tr!("rejoin.notRunning", "That game isn't running any more. Press Play to start it.");
    };
    let inst = crate::core::instances::get(instance_id).await?;
    let place = watches(|m| m.get(run_id).and_then(|w| w.place.clone()));
    let target = match place {
        Some(Place::Server(addr)) => Some(Target::Server(addr)),
        Some(Place::World(since)) if opens_worlds(&inst.mc_version) => newest_world(instance_id, since).map(Target::World),
        _ => None,
    };
    if !launch::ask_to_close(instance_id, run_id) {
        crate::bail_tr!("rejoin.cantClose", "Couldn't ask Minecraft to close. Close it yourself, then press Play.");
    }
    let start = std::time::Instant::now();
    while launch::runs().iter().any(|r| r.run_id == run_id) {
        if start.elapsed() > CLOSE_WAIT {
            crate::bail_tr!("rejoin.stillOpen", "Minecraft is still open. Close it yourself, then press Play.");
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
    }
    super::launch_as(instance_id, Some(&run.account_id), target).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn server(line: &str) -> Option<String> {
        match place_in(line) {
            Some(Seen::Server(a)) => Some(a),
            _ => None,
        }
    }

    #[test]
    fn servers_are_read_from_the_connecting_line() {
        assert_eq!(server("[12:00:00] [Render thread/INFO]: Connecting to play.example.net, 25565").as_deref(), Some("play.example.net"));
        assert_eq!(server("[12:00:00] [Render thread/INFO] (Minecraft) Connecting to 10.0.0.5, 25570").as_deref(), Some("10.0.0.5:25570"));
        assert_eq!(server("[12:00:00] [Server Connector #1/INFO]: Connecting to ::1, 25565").as_deref(), Some("[::1]"));
        assert_eq!(server("[12:00:00] [Render thread/INFO]: [CHAT] <Bob> Connecting to evil.net, 25565"), None);
        assert_eq!(server("[12:00:00] [main/INFO]: Connecting to the database"), None);
    }

    #[test]
    fn worlds_open_and_close() {
        assert!(matches!(place_in("[12:00:00] [Server thread/INFO]: Starting integrated minecraft server version 1.21.1"), Some(Seen::World)));
        assert!(matches!(place_in("[12:05:00] [Server thread/INFO]: Stopping server"), Some(Seen::Left)));
        assert!(place_in("[12:05:00] [Render thread/INFO]: [CHAT] <Bob> : Stopping server").is_none());
        assert!(place_in("[12:00:00] [Render thread/INFO]: Stopping!").is_none());
    }

    #[test]
    fn quick_play_worlds_need_1_20() {
        assert!(opens_worlds("1.20.1"));
        assert!(opens_worlds("1.21.11"));
        assert!(opens_worlds("26.3"));
        assert!(!opens_worlds("1.19.4"));
        assert!(!opens_worlds("1.12.2"));
        assert!(!opens_worlds("24w14a"));
    }

    #[test]
    fn a_pack_is_new_once_it_stops_growing() {
        let known: HashMap<String, u64> = [("old.zip".to_string(), 5)].into();
        let last = vec![("a.zip".to_string(), 10), ("b.zip".to_string(), 3), ("old.zip".to_string(), 5)];
        let now = vec![("a.zip".to_string(), 10), ("b.zip".to_string(), 7), ("c".to_string(), 2), ("old.zip".to_string(), 5)];
        // a.zip stayed the same; b.zip is still growing; c just came; old.zip the game has.
        assert_eq!(new_packs(&last, &now, &known), vec!["a.zip".to_string()]);
        // A pack the game has that was replaced counts again.
        let known: HashMap<String, u64> = [("a.zip".to_string(), 4)].into();
        assert_eq!(new_packs(&now, &now, &known), vec!["a.zip".to_string(), "b.zip".to_string(), "c".to_string(), "old.zip".to_string()]);
    }
}
