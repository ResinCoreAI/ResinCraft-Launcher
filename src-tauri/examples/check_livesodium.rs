//! In-game check that Sodium, dropped into a running game, gets the restart card instead of crashing it (live mixin
//! mods, beta; opens a Minecraft window). Sodium sets things up as objects are made (fields with starting values), and
//! the game made its own at the start, so it can't join live:
//!   cargo run --example check_livesodium -- <fabric-api jar for 1.21.1> <sodium jar for 1.21.1> <a 1.21.1 world folder>
//! Uses a throwaway Fabric 1.21.1 instance and an offline profile in RESIN_DATA_DIR (use a folder outside AppData); the
//! world is copied into it, the original isn't touched. Downloads JetBrains Runtime 21 the first time.
//!   1. The game starts on JetBrains Runtime straight into the world.
//!   2. Sodium is dropped into the mods folder while the world is open: the agent refuses it (needs-start) before
//!      touching anything, and the restart card comes up.
//!   3. The game keeps running for 30 seconds without errors.
// The main future is deeper than the compiler's default query limit.
#![recursion_limit = "256"]

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use resincraft_lib::core::types::{LoaderType, NewInstance};
use resincraft_lib::core::{ctx, events, instances, paths, settings};
use resincraft_lib::game::{self, launch};
use resincraft_lib::player::accounts;
use serde_json::{json, Value};

#[derive(Default)]
struct Seen {
    lines: Vec<String>,
    live: Vec<Value>,
    restart: Vec<Value>,
}

type Shared = Arc<Mutex<Seen>>;

async fn wait(seen: &Shared, what: &str, secs: u64, ok: impl Fn(&Seen) -> bool) -> bool {
    let end = Instant::now() + Duration::from_secs(secs);
    while Instant::now() < end {
        if ok(&seen.lock().unwrap()) {
            println!("  ok   {what}");
            return true;
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    println!("  FAIL {what} (waited {secs} s)");
    false
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        let target = to.join(e.file_name());
        if e.file_type()?.is_dir() {
            copy_dir(&e.path(), &target)?;
        } else {
            std::fs::copy(e.path(), target)?;
        }
    }
    Ok(())
}

#[tokio::main]
async fn main() {
    let argv: Vec<PathBuf> = std::env::args().skip(1).map(PathBuf::from).collect();
    let [api, sodium, world] = argv.as_slice() else {
        eprintln!("usage: check_livesodium <fabric-api.jar> <sodium.jar> <world folder>");
        std::process::exit(2);
    };
    let data_dir: PathBuf = std::env::var_os("RESIN_DATA_DIR").map(Into::into).unwrap_or_else(|| paths::default_data_dir(None));
    std::fs::create_dir_all(&data_dir).unwrap();
    ctx::init(data_dir, None);

    let seen: Shared = Arc::default();
    {
        let seen = seen.clone();
        events::set_sink(move |channel, payload| {
            let mut s = seen.lock().unwrap();
            match channel {
                "log" => {
                    for l in payload["lines"].as_array().into_iter().flatten() {
                        let text = l["text"].as_str().unwrap_or_default().to_string();
                        let low = text.to_lowercase();
                        if low.contains("sodium") || text.contains("live mods") || text.contains("ERROR") || text.contains("Exception") || text.contains("joined the game") {
                            println!("    [game] {}", text.chars().take(300).collect::<String>());
                        }
                        s.lines.push(text);
                    }
                }
                "liveMods" => {
                    println!("    [liveMods] {payload}");
                    s.live.push(payload.clone());
                }
                "gameRestart" => {
                    println!("    [gameRestart] {payload}");
                    s.restart.push(payload.clone());
                }
                _ => {}
            }
        });
    }

    let code = match run(&seen, api, sodium, world).await {
        Ok(true) => 0,
        Ok(false) => 1,
        Err(e) => {
            eprintln!("CHECK FAILED: {e:#}");
            1
        }
    };
    for id in launch::running_instances() {
        launch::kill_instance(&id, None);
    }
    tokio::time::sleep(Duration::from_secs(3)).await;
    std::process::exit(code);
}

async fn run(seen: &Shared, api: &Path, sodium: &Path, world: &Path) -> anyhow::Result<bool> {
    settings::set(json!({ "liveMods": true, "liveMixins": true, "autoJava": true, "onLaunch": "keep" })).await?;
    let account = accounts::add_offline_account("ResinTester").await?;
    let inst = instances::create(
        NewInstance { name: "Live Sodium check".into(), mc_version: "1.21.1".into(), loader: LoaderType::Fabric, loader_version: None, color: None, group: None, library: None },
        |_| {},
    )
    .await?;
    println!("instance {} (1.21.1 fabric {})", inst.id, inst.loader_version.clone().unwrap_or_default());
    let game_dir = paths::game_dir(&inst.id);
    let mods = game_dir.join("mods");
    std::fs::create_dir_all(&mods)?;
    std::fs::copy(api, mods.join("fabric-api.jar"))?;
    std::fs::write(game_dir.join("options.txt"), "onboardAccessibility:false\nsoundCategory_master:0.0\n")?;
    copy_dir(world, &game_dir.join("saves").join("Demo"))?;
    let mut ok = true;

    println!("1. start straight into the world");
    game::launch_as(&inst.id, Some(&account.id), Some(launch::Target::World("Demo".into()))).await?;
    ok &= wait(seen, "the agent is listening", 600, |s| s.lines.iter().any(|l| l.contains("[ResinCraft] live mods on port"))).await;
    ok &= wait(seen, "the world is open", 600, |s| s.lines.iter().any(|l| l.contains("joined the game"))).await;
    tokio::time::sleep(Duration::from_secs(10)).await;

    println!("2. add Sodium while the world is open");
    let (n, before) = {
        let s = seen.lock().unwrap();
        (s.live.len(), s.lines.len())
    };
    std::fs::copy(sodium, mods.join("sodium.jar"))?;
    ok &= wait(seen, "the restart card", 90, |s| !s.restart.is_empty()).await;
    ok &= wait(seen, "liveMods didn't say it was added", 1, move |s| s.live.len() == n).await;
    ok &= wait(seen, "no Sodium mixins were applied", 1, |s| !s.lines.iter().any(|l| l.contains("live mods: mixins of sodium"))).await;

    println!("3. the game keeps running for 30 seconds");
    tokio::time::sleep(Duration::from_secs(30)).await;
    let alive = launch::running_instances().contains(&inst.id);
    println!("  {} still running", if alive { "ok  " } else { "FAIL" });
    ok &= alive;
    let errors: Vec<String> = seen.lock().unwrap().lines[before..]
        .iter()
        .filter(|l| l.contains("/ERROR]") || l.contains("Exception"))
        .cloned()
        .collect();
    println!("  {} {} error lines since Sodium was added", if errors.is_empty() { "ok  " } else { "FAIL" }, errors.len());
    for e in errors.iter().take(15) {
        println!("    {}", e.chars().take(300).collect::<String>());
    }
    ok &= errors.is_empty();

    println!("{}", if ok { "LIVE SODIUM CHECK PASSED" } else { "LIVE SODIUM CHECK FAILED" });
    Ok(ok)
}
