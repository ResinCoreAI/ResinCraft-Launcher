//! The crash fixer end to end, with real (muted) games: each case breaks a throwaway instance, starts it, waits for the
//! crash, checks what the crash fixer says, applies its fix, starts the game again until it reaches the title screen,
//! closes it, and undoes the fix.
//!   RESIN_DATA_DIR=C:\ResinCraftBuild\live-data cargo run --example check_crashfix_live -- [java] [missing] [memory]
//! Cases:
//!   java     Minecraft 1.20.1 set to a Java 8 (RESIN_TEST_JAVA8, else Temurin 8's usual folder): the fix is Java 17.
//!   missing  Fabric 1.20.1 with a mod that needs Fabric API: the fix installs Fabric API from Modrinth.
//!   memory   Minecraft 1.20.1 with 96 MB of memory and plain GC flags (RESIN_TEST_MB; it runs out while loading): the fix gives it more.
//!   tinyheap Minecraft 1.20.1 with 64 MB, too little for Java to start with its GC flags: the fix gives it more.
// The main future (every case awaited in turn) is deeper than the compiler's default query limit.
#![recursion_limit = "256"]

use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use resincraft_lib::core::types::{LoaderType, NewInstance};
use resincraft_lib::core::{ctx, events, instances, paths, settings};
use resincraft_lib::game::crashfix::{apply, undo_fix, Fix};
use resincraft_lib::game::{self, launch};
use resincraft_lib::player::accounts;
use serde_json::{json, Value};

#[derive(Default)]
struct Seen {
    crashes: Vec<Value>,
    ready: Vec<String>,
    states: Vec<(String, String)>,
}

type Shared = Arc<Mutex<Seen>>;

async fn wait<T>(secs: u64, mut f: impl FnMut() -> Option<T>) -> Option<T> {
    let end = Instant::now() + Duration::from_secs(secs);
    while Instant::now() < end {
        if let Some(v) = f() {
            return Some(v);
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    None
}

fn check(ok: bool, what: &str) -> bool {
    println!("  {}  {what}", if ok { "ok  " } else { "FAIL" });
    ok
}

#[tokio::main]
async fn main() {
    let data_dir = std::env::var_os("RESIN_DATA_DIR").map(std::path::PathBuf::from).expect("set RESIN_DATA_DIR");
    ctx::init(data_dir, None);
    let seen: Shared = Arc::default();
    {
        let seen = seen.clone();
        events::set_sink(move |channel, payload| {
            let mut s = seen.lock().unwrap();
            match channel {
                "gameCrash" => s.crashes.push(payload.clone()),
                "gameReady" => s.ready.push(payload["instanceId"].as_str().unwrap_or_default().to_string()),
                "log" => {
                    for l in payload["lines"].as_array().into_iter().flatten() {
                        let t = l["text"].as_str().unwrap_or_default();
                        if std::env::var_os("RESIN_TEST_ALL").is_some() || t.contains("Error") || t.contains("Exception") || t.contains("missing") || t.contains("exited") || t.contains("memory") {
                            println!("    [game] {}", t.chars().take(300).collect::<String>());
                        }
                    }
                }
                "game" => s.states.push((payload["instanceId"].as_str().unwrap_or_default().to_string(), payload["state"].as_str().unwrap_or_default().to_string())),
                _ => {}
            }
        });
    }
    settings::set(json!({ "autoJava": true, "onLaunch": "keep", "liveMods": false })).await.unwrap();
    let account = accounts::add_offline_account("ResinTester").await.unwrap();
    let mut cases: Vec<String> = std::env::args().skip(1).collect();
    if cases.is_empty() {
        cases = vec!["java".into(), "missing".into(), "memory".into()];
    }
    let mut all = true;
    for case in &cases {
        println!("== {case}");
        let ok = match run(&seen, &account.id, case).await {
            Ok(ok) => ok,
            Err(e) => {
                println!("  FAIL {e:#}");
                false
            }
        };
        all &= ok;
        for id in launch::running_instances() {
            launch::kill_instance(&id, None);
        }
        tokio::time::sleep(Duration::from_secs(3)).await;
    }
    println!("{}", if all { "PASS" } else { "FAIL" });
    std::process::exit(if all { 0 } else { 1 });
}

/// Starts the instance and waits for it to crash (the crash fixer's event) or reach the title screen.
async fn start(seen: &Shared, account: &str, id: &str) -> anyhow::Result<Option<Value>> {
    {
        let mut s = seen.lock().unwrap();
        s.crashes.clear();
        s.ready.clear();
        s.states.clear();
    }
    game::launch_as(id, Some(account), None).await?;
    let got = wait(240, || {
        let s = seen.lock().unwrap();
        if let Some(c) = s.crashes.iter().find(|c| c["instanceId"] == id) {
            return Some(Some(c.clone()));
        }
        s.ready.iter().any(|r| r == id).then_some(None)
    })
    .await;
    got.ok_or_else(|| anyhow::anyhow!("the game neither crashed nor reached the title screen in 4 minutes"))
}

/// Closes the game (the loader's error window keeps it open), as the crash window does before fixing.
async fn close(seen: &Shared, id: &str) {
    if launch::running_instances().iter().any(|r| r == id) {
        launch::kill_instance(id, None);
        wait(30, || (!launch::running_instances().iter().any(|r| r == id)).then_some(())).await;
    }
    let _ = seen;
}

fn muted(game: &Path) {
    std::fs::create_dir_all(game).unwrap();
    std::fs::write(game.join("options.txt"), "onboardAccessibility:false\nsoundCategory_master:0.0\n").unwrap();
}

async fn run(seen: &Shared, account: &str, case: &str) -> anyhow::Result<bool> {
    let loader = if case == "missing" { LoaderType::Fabric } else { LoaderType::Vanilla };
    let inst = instances::create(NewInstance { name: format!("Crash fixer {case}"), mc_version: "1.20.1".into(), loader, loader_version: None, color: None, group: None, library: None }, |_| {}).await?;
    let id = inst.id.clone();
    let game = paths::game_dir(&id);
    muted(&game);
    let mut ok = true;
    let before = instances::get(&id).await?;
    match case {
        "java" => {
            let java8 = std::env::var("RESIN_TEST_JAVA8").unwrap_or_else(|_| r"C:\Program Files\Eclipse Adoptium\jdk-8.0.504.1-hotspot\bin\javaw.exe".into());
            instances::update(&id, json!({ "javaPath": java8 })).await?;
        }
        "missing" => {
            std::fs::create_dir_all(game.join("mods"))?;
            let mut z = zip::ZipWriter::new(std::fs::File::create(game.join("mods/crashtest-1.0.jar"))?);
            z.start_file("fabric.mod.json", zip::write::SimpleFileOptions::default())?;
            std::io::Write::write_all(&mut z, br#"{"schemaVersion":1,"id":"crashtest","name":"Crash Test","version":"1.0","depends":{"fabric-api":"*"}}"#)?;
            z.finish()?;
            // The launch would install Fabric API itself first (content/autodeps.rs): this case is about the crash fixer.
            resincraft_lib::content::autodeps::mark_checked(&id)?;
        }
        "memory" | "tinyheap" => {
            let mb = if case == "tinyheap" { 64 } else { std::env::var("RESIN_TEST_MB").ok().and_then(|m| m.parse().ok()).unwrap_or(96) };
            // Without ResinCraft's G1 flags, so a small heap starts and then runs out while the game loads.
            instances::update(&id, json!({ "memoryMb": mb, "memoryWarningOff": true, "optimizedFlags": case == "tinyheap" })).await?;
        }
        other => anyhow::bail!("unknown case {other}"),
    }

    let before_mb = instances::get(&id).await?.memory_mb;
    // 1. It crashes, and the crash fixer names the cause with a fix.
    let crash = start(seen, account, &id).await?;
    let Some(crash) = crash else {
        check(false, "the broken instance crashed");
        return Ok(false);
    };
    let problems = crash["problems"].as_array().cloned().unwrap_or_default();
    println!("    explanation: {}", crash["explanation"]);
    for p in &problems {
        println!("    found: {}  ->  {}", p["title"]["text"], p["fix"]);
    }
    let fix: Option<Fix> = problems.iter().find_map(|p| serde_json::from_value(p["fix"].clone()).ok());
    let expected = match (case, &fix) {
        ("java", Some(Fix::Java { major: 17 })) => true,
        ("missing", Some(Fix::InstallMod { name, .. })) => name == "Fabric API" || name == "fabric-api",
        ("memory", Some(Fix::Memory { mb })) => Some(*mb) > before_mb,
        ("tinyheap", Some(Fix::Memory { mb })) => *mb > 64,
        _ => false,
    };
    ok &= check(expected, &format!("the crash fixer found the cause and offers {fix:?}"));
    let Some(fix) = fix else { return Ok(false) };

    // 2. The fix makes the game start.
    close(seen, &id).await;
    let undo = apply(&id, &fix).await?;
    ok &= check(undo.is_some(), "the fix can be undone");
    match start(seen, account, &id).await? {
        None => ok &= check(true, "after the fix the game reached the title screen"),
        Some(c) => ok &= check(false, &format!("after the fix it crashed again: {}", c["problems"])),
    }
    close(seen, &id).await;

    // 3. Undo puts it back as it was.
    if let Some(u) = undo {
        undo_fix(&id, u).await?;
        let after = instances::get(&id).await?;
        let back = match case {
            "java" => after.java_path != before.java_path && after.java_path.as_deref().is_some_and(|j| j.contains("jdk-8")),
            "missing" => !std::fs::read_dir(game.join("mods"))?.flatten().any(|e| e.file_name().to_string_lossy().starts_with("fabric-api")),
            _ => after.memory_mb == before_mb,
        };
        ok &= check(back, "undo put the instance back as it was before the fix");
    }
    Ok(ok)
}
