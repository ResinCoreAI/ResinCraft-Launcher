//! In-game check of live mixin mods (beta; opens a Minecraft window):
//!   cargo run --example check_livemixins -- <fabric-api jar for 1.21.1> <livemixin-1.0.0.jar>
//! java/live-mods/ingame/build.sh makes livemixin-1.0.0.jar (given Fabric's sponge-mixin jar): a mixin into
//! MinecraftClient.tick() that prints "LIVEMIXIN tick N" every 40 ticks and adds a field to the class.
//! Uses a throwaway Fabric 1.21.1 instance and an offline profile in RESIN_DATA_DIR (use a folder outside AppData).
//! Downloads JetBrains Runtime 21 the first time (about 93 MB).
//!   1. Live mods and live mixin mods on: the game starts on JetBrains Runtime, with enhanced class redefinition.
//!   2. livemixin is dropped into the mods folder: its mixin is applied to the already loaded MinecraftClient, and runs.
//!   3. The game keeps running (its own tick events still fire).
//!   4. It's turned off: that can't happen live, so the restart card's state comes.
// The main future is deeper than the compiler's default query limit.
#![recursion_limit = "256"]

use std::path::PathBuf;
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
    tasks: Vec<String>,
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

#[tokio::main]
async fn main() {
    let argv: Vec<PathBuf> = std::env::args().skip(1).map(PathBuf::from).collect();
    let [api, mixin_jar] = argv.as_slice() else {
        eprintln!("usage: check_livemixins <fabric-api.jar> <livemixin-1.0.0.jar>");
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
                        if text.contains("LIVEMIXIN") || text.contains("live mods") || text.contains("ERROR") || text.contains("Exception") || text.contains("mixin") {
                            println!("    [game] {}", text.chars().take(260).collect::<String>());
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
                "task" => {
                    let text = payload["detail"].as_str().or(payload["title"].as_str()).unwrap_or_default().to_string();
                    if text.contains("JetBrains") && s.tasks.last() != Some(&text) {
                        println!("    [task] {text}");
                        s.tasks.push(text);
                    }
                }
                _ => {}
            }
        });
    }

    let code = match run(&seen, api, mixin_jar).await {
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

async fn run(seen: &Shared, api: &PathBuf, mixin_jar: &PathBuf) -> anyhow::Result<bool> {
    settings::set(json!({ "liveMods": true, "liveMixins": true, "autoJava": true, "onLaunch": "keep" })).await?;
    let account = accounts::add_offline_account("ResinTester").await?;
    let inst = instances::create(
        NewInstance { name: "Live mixins check".into(), mc_version: "1.21.1".into(), loader: LoaderType::Fabric, loader_version: None, color: None, group: None, library: None },
        |_| {},
    )
    .await?;
    println!("instance {} (1.21.1 fabric {})", inst.id, inst.loader_version.clone().unwrap_or_default());
    let mods = paths::game_dir(&inst.id).join("mods");
    std::fs::create_dir_all(&mods)?;
    std::fs::copy(api, mods.join("fabric-api.jar"))?;
    std::fs::write(paths::game_dir(&inst.id).join("options.txt"), "onboardAccessibility:false\n")?;
    let mut ok = true;

    println!("1. start with live mods and live mixin mods");
    game::launch_as(&inst.id, Some(&account.id), None).await?;
    ok &= wait(seen, "the agent is listening", 600, |s| s.lines.iter().any(|l| l.contains("[ResinCraft] live mods on port"))).await;
    let jbr = paths::java().with_file_name("jbr");
    let on_jbr = std::fs::read_dir(&jbr).map(|mut d| d.next().is_some()).unwrap_or(false);
    println!("  {} a JetBrains Runtime is in {}", if on_jbr { "ok  " } else { "FAIL" }, jbr.display());
    ok &= on_jbr;
    // The game is ready once its sound engine started (the title screen); it ticks there too.
    ok &= wait(seen, "the game reached the title screen", 600, |s| s.lines.iter().any(|l| l.contains("Sound engine started"))).await;
    tokio::time::sleep(Duration::from_secs(5)).await;

    println!("2. add livemixin while it runs");
    let n = seen.lock().unwrap().live.len();
    std::fs::copy(mixin_jar, mods.join("livemixin.jar"))?;
    ok &= wait(seen, "liveMods says it was added", 30, move |s| s.live.len() > n).await;
    ok &= wait(seen, "the agent applied its mixins", 5, |s| s.lines.iter().any(|l| l.contains("live mods: mixins of livemixin applied"))).await;
    ok &= wait(seen, "the mixin runs in MinecraftClient.tick (LIVEMIXIN tick)", 15, |s| s.lines.iter().any(|l| l.contains("LIVEMIXIN tick"))).await;
    ok &= wait(seen, "no restart card", 1, |s| s.restart.is_empty()).await;

    println!("3. the game keeps running");
    let before = seen.lock().unwrap().lines.iter().filter(|l| l.contains("LIVEMIXIN tick")).count();
    tokio::time::sleep(Duration::from_secs(6)).await;
    let after = seen.lock().unwrap().lines.iter().filter(|l| l.contains("LIVEMIXIN tick")).count();
    let alive = launch::running_instances().contains(&inst.id) && after > before;
    println!("  {} still running, {} more ticks", if alive { "ok  " } else { "FAIL" }, after - before);
    ok &= alive;

    println!("4. turn it off (needs a restart)");
    std::fs::rename(mods.join("livemixin.jar"), mods.join("livemixin.jar.disabled"))?;
    ok &= wait(seen, "the restart card's state comes", 20, |s| s.restart.iter().any(|e| e["modsChanged"] == true)).await;

    println!("{}", if ok { "LIVE MIXINS CHECK PASSED" } else { "LIVE MIXINS CHECK FAILED" });
    Ok(ok)
}
