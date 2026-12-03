//! Live mods (beta): changing a running Fabric game's mods without a restart, for the mods that allow it. With
//! Settings `live_mods`, Fabric games on Minecraft 1.21 and newer start with ResinCraft's own Java agent
//! (java/live-mods; nothing goes in the mods folder). It prints the port it listens on (127.0.0.1); when the mods
//! folder changes while the game runs (rejoin.rs notices), each change is tried live:
//!
//! - a new jar is added: its classes join the game and its main and client entrypoints run;
//! - a jar turned off (renamed to .disabled) or removed: its listeners come out of Fabric API's events;
//! - turned on again: they go back (or, if it was off when the game started, it's added).
//!
//! Only mods that leave Minecraft's own code alone can change live: no mixins, no access widener, no bundled jars,
//! plain entrypoints. A mod another loaded mod needs stays on, and an updated mod (same file, new contents) needs the
//! restart. Whenever one change can't happen live, the restart card (rejoin.rs) shows as before.

use std::collections::{HashMap, HashSet};
use std::io::{Read, Seek};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use anyhow::Result;
use serde::Serialize;
use serde_json::Value;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use crate::core::events::emit;
use crate::core::paths;
use crate::core::settings::Settings;
use crate::core::types::{Instance, LoaderType};

const AGENT: &[u8] = include_bytes!("../../java/live-mods/live-mods.jar");
/// What the agent prints once it listens (java/live-mods Agent.READY_LINE), then the port.
const READY_LINE: &str = "[ResinCraft] live mods on port ";

/// Every game started by this launcher gets the same token; only it can talk to the agent.
fn token() -> &'static str {
    static TOKEN: OnceLock<String> = OnceLock::new();
    TOKEN.get_or_init(|| uuid::Uuid::new_v4().simple().to_string())
}

/// Run id → the agent's port.
static PORTS: Mutex<Option<HashMap<String, u16>>> = Mutex::new(None);

fn ports<R>(f: impl FnOnce(&mut HashMap<String, u16>) -> R) -> R {
    f(PORTS.lock().unwrap().get_or_insert_with(HashMap::new))
}

/// Whether this launch gets the agent: the setting is on, and it's Fabric on Minecraft 1.21 or newer.
pub fn wanted(inst: &Instance, settings: &Settings) -> bool {
    settings.live_mods && inst.loader == LoaderType::Fabric && supported(&inst.mc_version)
}

fn supported(mc: &str) -> bool {
    let mut parts = mc.split(['.', '-', ' ']).map(|p| p.parse::<u32>().ok());
    match (parts.next().flatten(), parts.next().flatten()) {
        (Some(1), Some(minor)) => minor >= 21,
        (Some(major), _) => major >= 26,
        _ => false,
    }
}

/// The JVM argument that loads the agent (written to the cache when missing or changed).
pub fn agent_argument() -> Result<String> {
    let path = paths::cache().join("live-mods.jar");
    if std::fs::read(&path).ok().as_deref() != Some(AGENT) {
        std::fs::create_dir_all(paths::cache())?;
        std::fs::write(&path, AGENT)?;
    }
    Ok(format!("-javaagent:{}={}", super::mojang::plain(&path), token()))
}

/// Every line of a game's log: the agent's port, once.
pub fn line(run_id: &str, text: &str) {
    if let Some(port) = port_in(text) {
        ports(|m| m.insert(run_id.to_string(), port));
    }
}

fn port_in(text: &str) -> Option<u16> {
    if text.contains("[CHAT]") {
        return None;
    }
    let (_, rest) = text.split_once(READY_LINE)?;
    rest.trim().parse().ok()
}

pub fn exited(run_id: &str) {
    ports(|m| m.remove(run_id));
}

fn port(run_id: &str) -> Option<u16> {
    ports(|m| m.get(run_id).copied())
}

/// What the UI is told when mods changed live.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LiveEvent {
    pub instance_id: String,
    pub run_id: String,
    /// The files that changed (as they're named now).
    pub files: Vec<String>,
}

/// What a mod's fabric.mod.json says, as far as live changes go.
#[derive(Debug, Clone, Default, PartialEq)]
struct ModMeta {
    id: String,
    depends: Vec<String>,
    main: Vec<String>,
    client: Vec<String>,
    /// Leaves Minecraft's code alone, so it can be added or turned off live.
    live: bool,
}

fn meta_of_json(text: &str) -> Option<ModMeta> {
    let v: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    let id = v.get("id")?.as_str()?.to_string();
    let depends = v.get("depends").and_then(Value::as_object).map(|o| o.keys().cloned().collect()).unwrap_or_default();
    let not_empty = |key: &str| v.get(key).is_some_and(|x| !(x.is_null() || x.as_array().is_some_and(Vec::is_empty)));
    let mut live = !not_empty("mixins") && v.get("accessWidener").is_none() && v.get("classTweaker").is_none() && !not_empty("jars");
    live &= v.get("environment").and_then(Value::as_str) != Some("server");
    // Entrypoints: only plain class names with the default adapter (a Kotlin one, or a field or method, can't be run here).
    let mut entry = |key: &str| -> Vec<String> {
        let mut out = Vec::new();
        for e in v.pointer(&format!("/entrypoints/{key}")).and_then(Value::as_array).into_iter().flatten() {
            let value = match e {
                Value::String(s) => Some(s.as_str()),
                Value::Object(o) if o.get("adapter").and_then(Value::as_str).is_none_or(|a| a == "default") => o.get("value").and_then(Value::as_str),
                _ => None,
            };
            match value {
                Some(s) if !s.contains("::") => out.push(s.to_string()),
                _ => live = false,
            }
        }
        out
    };
    let (main, client) = (entry("main"), entry("client"));
    Some(ModMeta { id, depends, main, client, live })
}

fn meta_in<R: Read + Seek>(zip: &mut zip::ZipArchive<R>) -> Option<ModMeta> {
    let mut text = String::new();
    zip.by_name("fabric.mod.json").ok()?.read_to_string(&mut text).ok()?;
    meta_of_json(&text)
}

fn meta_of(path: &Path) -> Option<ModMeta> {
    let file = std::fs::File::open(path).ok()?;
    meta_in(&mut zip::ZipArchive::new(file).ok()?)
}

/// One change to the mods folder.
#[derive(Debug, PartialEq)]
enum Change {
    /// A jar that wasn't there (or was off when the game started).
    Add(String),
    /// A jar turned off (now `name.disabled`) or removed.
    Off { jar: String, now: Option<String> },
    /// A jar turned back on from `name.disabled`.
    On(String),
    /// A jar whose contents changed: an update, which needs the restart.
    Updated(String),
}

/// What changed between two looks at the mods folder (name and size of each file); files that aren't mods are left out.
fn changes(before: &[(String, u64)], after: &[(String, u64)]) -> Vec<Change> {
    let b: HashMap<&str, u64> = before.iter().map(|(n, s)| (n.as_str(), *s)).collect();
    let a: HashMap<&str, u64> = after.iter().map(|(n, s)| (n.as_str(), *s)).collect();
    let jar = |n: &str| n.to_ascii_lowercase().ends_with(".jar");
    let mut out = Vec::new();
    for (n, s) in &a {
        match b.get(n) {
            Some(old) if old != s && jar(n) => out.push(Change::Updated(n.to_string())),
            Some(_) => {}
            None if jar(n) => {
                let was_off = format!("{n}.disabled");
                out.push(if b.contains_key(was_off.as_str()) { Change::On(n.to_string()) } else { Change::Add(n.to_string()) });
            }
            None => {}
        }
    }
    for n in b.keys().filter(|n| jar(n) && !a.contains_key(*n)) {
        let now = format!("{n}.disabled");
        out.push(Change::Off { jar: n.to_string(), now: a.contains_key(now.as_str()).then_some(now) });
    }
    // A .disabled file appearing or going on its own is a mod that isn't loaded: nothing to do.
    out.sort_by_key(|c| match c {
        Change::Off { .. } => 0,
        Change::On(_) => 1,
        Change::Add(_) => 2,
        Change::Updated(_) => 3,
    });
    out
}

/// Asks the agent one thing; `Ok(answer)` is what it said ("ok" or "fail\t…").
async fn ask(port: u16, fields: &[&str]) -> Result<String> {
    let mut s = tokio::time::timeout(Duration::from_secs(3), tokio::net::TcpStream::connect(("127.0.0.1", port))).await??;
    let line = format!("{}\t{}\n", token(), fields.join("\t"));
    s.write_all(line.as_bytes()).await?;
    let mut answer = String::new();
    tokio::time::timeout(Duration::from_secs(30), BufReader::new(s).read_line(&mut answer)).await??;
    Ok(answer.trim_end().to_string())
}

/// Tries to apply what changed in the mods folder to the running game. Ok with the files changed live, or Err with
/// why the restart is needed (some changes may have happened by then; the restart sorts that out).
pub async fn apply(instance_id: &str, run_id: &str, before: &[(String, u64)], after: &[(String, u64)]) -> Result<Vec<String>, String> {
    let port = port(run_id).ok_or("no agent")?;
    let dir = paths::game_dir(instance_id).join("mods");
    let list = changes(before, after);
    // A name the watcher sees may be a held change's (content/held.rs): the file is still under its old name.
    let file = |name: &str| dir.join(crate::content::held::on_disk(instance_id, "mods", name));
    // Mods the game has on: whatever another one needs can't go off.
    let needed: HashSet<String> = {
        let files: Vec<PathBuf> = after.iter().filter(|(n, _)| n.to_ascii_lowercase().ends_with(".jar")).map(|(n, _)| file(n)).collect();
        tokio::task::spawn_blocking(move || {
            files
                .iter()
                .filter_map(|f| meta_of(f))
                .flat_map(|m| m.depends)
                .collect()
        })
        .await
        .unwrap_or_default()
    };
    let mut done = Vec::new();
    for change in list {
        let (file, reply) = match change {
            Change::Updated(n) => return Err(format!("updated {n}")),
            Change::Off { jar, now } => {
                let Some(now) = now else { return Err(format!("removed {jar}")) };
                let meta = read(&file(&now)).await.ok_or_else(|| format!("unreadable {now}"))?;
                if !meta.live || needed.contains(&meta.id) {
                    return Err(format!("can't turn off {jar}"));
                }
                (now, ask(port, &["disable", &path_of(&dir.join(&jar))]).await)
            }
            Change::On(n) => {
                let path = path_of(&dir.join(&n));
                match ask(port, &["enable", &path]).await {
                    // Off since the game started: it was never loaded, so it's added now.
                    Ok(a) if a == "fail\tunknown" => {
                        let r = add(port, &file(&n)).await;
                        (n, r)
                    }
                    other => (n, other),
                }
            }
            Change::Add(n) => {
                let r = add(port, &file(&n)).await;
                (n, r)
            }
        };
        match reply {
            Ok(a) if a == "ok" => done.push(file),
            Ok(a) => return Err(format!("{file}: {}", a.trim_start_matches("fail\t"))),
            Err(e) => return Err(format!("{file}: {e}")),
        }
    }
    Ok(done)
}

async fn read(path: &Path) -> Option<ModMeta> {
    let path = path.to_path_buf();
    tokio::task::spawn_blocking(move || meta_of(&path)).await.ok().flatten()
}

async fn add(port: u16, path: &Path) -> Result<String> {
    let Some(meta) = read(path).await.filter(|m| m.live) else {
        return Ok("fail\tnot-live".into());
    };
    let (depends, main, client) = (meta.depends.join(","), meta.main.join(","), meta.client.join(","));
    ask(port, &["add", &path_of(path), &meta.id, &depends, &main, &client]).await
}

fn path_of(p: &Path) -> String {
    super::mojang::plain(&PathBuf::from(p))
}

/// Tells the UI what changed live.
pub fn announce(instance_id: &str, run_id: &str, files: Vec<String>) {
    emit("liveMods", LiveEvent { instance_id: instance_id.to_string(), run_id: run_id.to_string(), files });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn files(list: &[(&str, u64)]) -> Vec<(String, u64)> {
        list.iter().map(|(n, s)| (n.to_string(), *s)).collect()
    }

    #[test]
    fn changes_pair_turning_off_and_on() {
        let before = files(&[("a.jar", 1), ("b.jar", 2), ("c.jar.disabled", 3), ("notes.txt", 4)]);
        let after = files(&[("a.jar.disabled", 1), ("b.jar", 5), ("c.jar", 3), ("d.jar", 6), ("notes.txt", 9)]);
        assert_eq!(
            changes(&before, &after),
            vec![
                Change::Off { jar: "a.jar".into(), now: Some("a.jar.disabled".into()) },
                Change::On("c.jar".into()),
                Change::Add("d.jar".into()),
                Change::Updated("b.jar".into()),
            ]
        );
        assert_eq!(changes(&files(&[("a.jar", 1)]), &files(&[])), vec![Change::Off { jar: "a.jar".into(), now: None }]);
        assert!(changes(&files(&[("x.jar.disabled", 1)]), &files(&[])).is_empty());
    }

    #[test]
    fn only_mods_that_leave_minecraft_alone_are_live() {
        let simple = meta_of_json(r#"{"id":"hud","depends":{"fabric-api":"*","minecraft":"~1.21"},"entrypoints":{"main":["a.Main"],"client":[{"adapter":"default","value":"a.Client"}],"modmenu":["a.Menu"]}}"#).unwrap();
        assert_eq!(simple.id, "hud");
        assert!(simple.live);
        assert_eq!(simple.main, vec!["a.Main"]);
        assert_eq!(simple.client, vec!["a.Client"]);
        assert!(simple.depends.contains(&"fabric-api".to_string()));
        assert!(meta_of_json(r#"{"id":"x","mixins":[],"jars":[]}"#).unwrap().live);
        assert!(!meta_of_json(r#"{"id":"x","mixins":["x.mixins.json"]}"#).unwrap().live);
        assert!(!meta_of_json(r#"{"id":"x","accessWidener":"x.accesswidener"}"#).unwrap().live);
        assert!(!meta_of_json(r#"{"id":"x","jars":[{"file":"META-INF/jars/lib.jar"}]}"#).unwrap().live);
        assert!(!meta_of_json(r#"{"id":"x","entrypoints":{"client":[{"adapter":"kotlin","value":"x.Client"}]}}"#).unwrap().live);
        assert!(!meta_of_json(r#"{"id":"x","entrypoints":{"main":["x.Main::init"]}}"#).unwrap().live);
        assert!(meta_of_json("not json").is_none());
    }

    #[test]
    fn the_agent_port_is_read_from_its_line() {
        assert_eq!(port_in("[ResinCraft] live mods on port 51234"), Some(51234));
        assert_eq!(port_in("[12:00:00] [main/INFO] [STDOUT]: [ResinCraft] live mods on port 7"), Some(7));
        assert_eq!(port_in("[12:00:00] [Render thread/INFO]: [CHAT] <Bob> [ResinCraft] live mods on port 9"), None);
        assert!(supported("1.21.1") && supported("26.3") && !supported("1.20.4") && !supported("24w14a"));
    }
}
