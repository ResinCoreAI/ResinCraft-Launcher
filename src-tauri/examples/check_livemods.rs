//! In-game check of live mods and of "apply mods and rejoin" (opens a Minecraft window):
//!   cargo run --example check_livemods -- <fabric-api jar for 1.21.1> <livetest-1.0.0.jar> <livetest-1.0.1.jar>
//! java/live-mods/ingame/build.sh makes the livetest jars; each prints "LIVETEST tick N" every 40 client ticks.
//! Uses a throwaway Fabric 1.21.1 instance and an offline profile in RESIN_DATA_DIR (use a folder outside AppData).
//!   1. Live mods on, the game joins 127.0.0.1:25599 (nothing listens there; the log still says where it went).
//!   2. livetest-1.0.0 is dropped into the mods folder: it loads in the running game and starts ticking.
//!   3. It is turned off (.disabled): the ticks stop. Turned on again: they come back.
//!   5. It is replaced by 1.0.1, which only changes a method body: its code is swapped live ("tick2"), no restart card.
//!      Then by 1.0.2, which adds a field: the JVM can't swap that, so the restart card's state comes, with the server.
//!   6. Restart: the game closes the normal way and starts again on the same server, with 1.0.2 loaded at start.
//!   7. livetest2 is added to the restarted game: one live change, no restart card (one watcher per start).
//!      Then livetest3, which throws from its 100th tick on: the crash guard takes it out, the game keeps running, the
//!      launcher turns its file off and says why (liveModFailed).
//!   8. livetest (loaded at start, so Windows won't let its file be renamed) is turned off from the content list: the
//!      change is held, the list shows it off, and the game turns it off live. On again cancels it; off again holds it.
//!   9. The game closes: the held change is done on disk.
//! livetest-1.0.2.jar, livetest2-1.0.0.jar and livetest3-1.0.0.jar are read from beside livetest-1.0.0.jar.
// The main future is deeper than the compiler's default query limit.
#![recursion_limit = "256"]

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use resincraft_lib::content::{held, modrinth};
use resincraft_lib::core::types::{ContentKind, LoaderType, NewInstance};
use resincraft_lib::core::{ctx, events, instances, paths, settings};
use resincraft_lib::game::{self, launch, rejoin};
use resincraft_lib::player::accounts;
use serde_json::{json, Value};

const SERVER: &str = "127.0.0.1:25599";

#[derive(Default)]
struct Seen {
    /// Game output, in order.
    lines: Vec<String>,
    live: Vec<Value>,
    failed: Vec<Value>,
    restart: Vec<Value>,
    game: Vec<String>,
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

fn count(seen: &Shared, needle: &str) -> usize {
    seen.lock().unwrap().lines.iter().filter(|l| l.contains(needle)).count()
}

#[tokio::main]
async fn main() {
    let argv: Vec<PathBuf> = std::env::args().skip(1).map(PathBuf::from).collect();
    let [api, v100, v101] = argv.as_slice() else {
        eprintln!("usage: check_livemods <fabric-api.jar> <livetest-1.0.0.jar> <livetest-1.0.1.jar>");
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
                        if text.contains("LIVETEST") || text.contains("live mods") || text.contains("Connecting to") || text.contains("ERROR") || text.contains("Exception") {
                            println!("    [game] {}", text.chars().take(220).collect::<String>());
                        }
                        s.lines.push(text);
                    }
                }
                "liveMods" => {
                    println!("    [liveMods] {payload}");
                    s.live.push(payload.clone());
                }
                "liveModFailed" => {
                    println!("    [liveModFailed] {payload}");
                    s.failed.push(payload.clone());
                }
                "gameRestart" => {
                    println!("    [gameRestart] {payload}");
                    s.restart.push(payload.clone());
                }
                "game" => {
                    let state = payload["state"].as_str().unwrap_or_default().to_string();
                    println!("    [game state] {state}");
                    s.game.push(state);
                }
                _ => {}
            }
        });
    }

    let code = match run(&seen, api, v100, v101).await {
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

async fn run(seen: &Shared, api: &PathBuf, v100: &PathBuf, v101: &PathBuf) -> anyhow::Result<bool> {
    settings::set(json!({ "liveMods": true, "onLaunch": "keep" })).await?;
    let account = accounts::add_offline_account("ResinTester").await?;
    let inst = instances::create(
        NewInstance { name: "Live mods check".into(), mc_version: "1.21.1".into(), loader: LoaderType::Fabric, loader_version: None, color: None, group: None, library: None },
        |_| {},
    )
    .await?;
    println!("instance {} (1.21.1 fabric {})", inst.id, inst.loader_version.clone().unwrap_or_default());
    let mods = paths::game_dir(&inst.id).join("mods");
    std::fs::create_dir_all(&mods)?;
    std::fs::copy(api, mods.join("fabric-api.jar"))?;
    // A new instance's first start shows Minecraft's accessibility screen, and quick play waits behind it.
    std::fs::write(paths::game_dir(&inst.id).join("options.txt"), "onboardAccessibility:false\n")?;
    let live_jar = mods.join("livetest.jar");
    let mut ok = true;

    println!("1. start with live mods, joining {SERVER}");
    game::launch_as(&inst.id, Some(&account.id), Some(launch::Target::Server(SERVER.into()))).await?;
    ok &= wait(seen, "the agent is listening", 180, |s| s.lines.iter().any(|l| l.contains("[ResinCraft] live mods on port"))).await;
    ok &= wait(seen, "the game went to the server", 180, |s| s.lines.iter().any(|l| l.contains("Connecting to 127.0.0.1, 25599"))).await;
    let run_id = launch::runs().into_iter().find(|r| r.instance_id == inst.id).map(|r| r.run_id).unwrap_or_default();
    println!("  run {run_id}");
    tokio::time::sleep(Duration::from_secs(3)).await;

    println!("2. add livetest 1.0.0 while it runs");
    std::fs::copy(v100, &live_jar)?;
    ok &= wait(seen, "liveMods says it was added", 20, |s| s.live.iter().any(|e| e["files"].to_string().contains("livetest.jar"))).await;
    ok &= wait(seen, "its main and client entrypoints ran", 10, |s| s.lines.iter().any(|l| l.contains("LIVETEST client init"))).await;
    ok &= wait(seen, "it ticks", 10, |s| s.lines.iter().any(|l| l.contains("LIVETEST tick"))).await;
    ok &= wait(seen, "no restart card", 1, |s| s.restart.is_empty()).await;

    println!("3. turn it off");
    let off = mods.join("livetest.jar.disabled");
    std::fs::rename(&live_jar, &off)?;
    let n = seen.lock().unwrap().live.len();
    ok &= wait(seen, "liveMods says it was turned off", 20, |s| s.live.len() > n).await;
    tokio::time::sleep(Duration::from_secs(1)).await;
    let before = count(seen, "LIVETEST tick");
    tokio::time::sleep(Duration::from_secs(8)).await;
    let after = count(seen, "LIVETEST tick");
    println!("  {} ticks in 8 s while off", after - before);
    if after != before {
        println!("  FAIL it still ticks");
        ok = false;
    } else {
        println!("  ok   the ticks stopped");
    }

    println!("4. turn it on again");
    std::fs::rename(&off, &live_jar)?;
    let n = seen.lock().unwrap().live.len();
    ok &= wait(seen, "liveMods says it was turned on", 20, |s| s.live.len() > n).await;
    let before = count(seen, "LIVETEST tick");
    ok &= wait(seen, "it ticks again", 10, move |s| s.lines.iter().filter(|l| l.contains("LIVETEST tick")).count() > before).await;
    let inits = count(seen, "LIVETEST client init");
    println!("  client init ran {inits} time(s) (1 = turned on again, not loaded twice)");
    ok &= wait(seen, "no restart card", 1, |s| s.restart.is_empty()).await;

    println!("5. update it to 1.0.1 (only a method body changes: swapped live)");
    let n = seen.lock().unwrap().live.len();
    std::fs::copy(v101, &live_jar)?;
    ok &= wait(seen, "liveMods says it was updated", 20, move |s| s.live.len() > n).await;
    ok &= wait(seen, "the agent swapped its classes", 5, |s| s.lines.iter().any(|l| l.contains("live mods: updated livetest"))).await;
    ok &= wait(seen, "the new code runs (tick2)", 10, |s| s.lines.iter().any(|l| l.contains("LIVETEST tick2"))).await;
    ok &= wait(seen, "no restart card", 1, |s| s.restart.is_empty()).await;

    println!("   then to 1.0.2 (adds a field: needs a restart)");
    std::fs::copy(v100.with_file_name("livetest-1.0.2.jar"), &live_jar)?;
    ok &= wait(seen, "the restart card's state comes, with the server", 20, |s| {
        s.restart.iter().any(|e| e["modsChanged"] == true && e["placeKind"] == "server" && e["place"] == SERVER)
    })
    .await;

    // Not a pass/fail step: whether Windows lets a mod that was there at start be renamed while the game runs.
    let api_jar = mods.join("fabric-api.jar");
    let api_off = mods.join("fabric-api.jar.disabled");
    match std::fs::rename(&api_jar, &api_off) {
        Ok(()) => {
            std::fs::rename(&api_off, &api_jar)?;
            println!("  note: a mod loaded at start can be renamed while the game runs");
        }
        Err(e) => println!("  note: a mod loaded at start can't be renamed while the game runs: {e}"),
    }

    println!("6. restart and rejoin");
    let lines_before = seen.lock().unwrap().lines.len();
    rejoin::restart(&inst.id, &run_id).await?;
    let second = launch::runs().into_iter().find(|r| r.instance_id == inst.id).map(|r| r.run_id).unwrap_or_default();
    println!("  new run {second}");
    ok &= wait(seen, "the first game closed and a second one runs", 5, |s| s.game.iter().filter(|g| *g == "running").count() >= 2).await;
    ok &= wait(seen, "the second game went back to the server", 180, move |s| {
        s.lines[lines_before..].iter().any(|l| l.contains("Connecting to 127.0.0.1, 25599"))
    })
    .await;
    ok &= wait(seen, "1.0.2 loaded at start and ticks", 60, move |s| {
        let new = &s.lines[lines_before..];
        new.iter().any(|l| l.contains("LIVETEST client init")) && new.iter().any(|l| l.contains("LIVETEST tick"))
    })
    .await;
    println!("  run id {} (an instance's run id comes back when it starts again)", if run_id == second { "is the same" } else { "changed" });

    println!("7. add livetest2 in the restarted game (only the new start's watcher acts)");
    tokio::time::sleep(Duration::from_secs(4)).await;
    let (n, cards) = {
        let s = seen.lock().unwrap();
        (s.live.len(), s.restart.len())
    };
    std::fs::copy(v100.with_file_name("livetest2-1.0.0.jar"), mods.join("livetest2.jar"))?;
    ok &= wait(seen, "liveMods says it was added", 20, |s| s.live.len() > n).await;
    ok &= wait(seen, "it ticks", 10, |s| s.lines.iter().any(|l| l.contains("LIVETEST2 tick"))).await;
    tokio::time::sleep(Duration::from_secs(7)).await;
    let (events, new_cards) = {
        let s = seen.lock().unwrap();
        (s.live.len() - n, s.restart.len() - cards)
    };
    let single = events == 1 && new_cards == 0;
    println!("  {} {events} liveMods event(s), {new_cards} restart card change(s)", if single { "ok  " } else { "FAIL" });
    ok &= single;

    println!("   add livetest3, which throws from its 100th tick on");
    let n = seen.lock().unwrap().live.len();
    let boom = mods.join("livetest3.jar");
    std::fs::copy(v100.with_file_name("livetest3-1.0.0.jar"), &boom)?;
    ok &= wait(seen, "liveMods says it was added", 20, move |s| s.live.len() > n).await;
    ok &= wait(seen, "it ticks", 10, |s| s.lines.iter().any(|l| l.contains("LIVETEST3 tick"))).await;
    ok &= wait(seen, "it threw, and the guard turned it off", 15, |s| s.failed.iter().any(|e| e["file"] == "livetest3.jar")).await;
    let reason = seen.lock().unwrap().failed.first().map(|e| e["reason"].to_string()).unwrap_or_default();
    println!("  reason: {reason}");
    ok &= wait(seen, "its file is turned off", 10, |_| mods.join("livetest3.jar.disabled").exists() && !boom.exists()).await;
    let alive = launch::running_instances().contains(&inst.id);
    let before = count(seen, "LIVETEST2 tick");
    tokio::time::sleep(Duration::from_secs(5)).await;
    let still = alive && count(seen, "LIVETEST2 tick") > before;
    println!("  {} the game kept running (livetest2 still ticks)", if still { "ok  " } else { "FAIL" });
    ok &= still;
    let crashed = seen.lock().unwrap().lines.iter().any(|l| l.contains("This crash report has been saved") || l.contains("Game crashed"));
    println!("  {} no crash report", if crashed { "FAIL" } else { "ok  " });
    ok &= !crashed;

    println!("8. turn off livetest, which the restarted game loaded at start");
    let locked = held::in_use(&live_jar);
    println!("  {} the game has its file open: {locked}", if locked || !cfg!(windows) { "ok  " } else { "FAIL" });
    ok &= locked || !cfg!(windows);
    let row = |list: &[resincraft_lib::core::types::ContentItem]| {
        list.iter().find(|i| i.filename.starts_with("livetest.jar")).map(|i| (i.filename.clone(), i.enabled, i.held))
    };
    let n = seen.lock().unwrap().live.len();
    let ticks = |seen: &Shared| count(seen, "LIVETEST tick");
    modrinth::toggle_content(&inst.id, ContentKind::Mod, "livetest.jar").await?;
    let listed = row(&modrinth::list_content(&inst.id, ContentKind::Mod).await?);
    println!("  listed as {listed:?}");
    let as_held = listed == Some(("livetest.jar.disabled".into(), false, true));
    println!("  {} the list shows it off, held", if as_held { "ok  " } else { "FAIL" });
    ok &= as_held;
    ok &= wait(seen, "liveMods says it was turned off", 20, move |s| s.live.len() > n).await;
    tokio::time::sleep(Duration::from_secs(1)).await;
    let before = ticks(seen);
    tokio::time::sleep(Duration::from_secs(6)).await;
    let stopped = ticks(seen) == before;
    println!("  {} its ticks stopped", if stopped { "ok  " } else { "FAIL" });
    ok &= stopped;

    println!("  on again (cancels the held change), then off again");
    let n = seen.lock().unwrap().live.len();
    modrinth::toggle_content(&inst.id, ContentKind::Mod, "livetest.jar.disabled").await?;
    let listed = row(&modrinth::list_content(&inst.id, ContentKind::Mod).await?);
    let back = listed == Some(("livetest.jar".into(), true, false));
    println!("  {} listed as {listed:?}", if back { "ok  " } else { "FAIL" });
    ok &= back;
    ok &= wait(seen, "liveMods says it was turned on", 20, move |s| s.live.len() > n).await;
    let before = ticks(seen);
    ok &= wait(seen, "it ticks again", 10, move |s| s.lines.iter().filter(|l| l.contains("LIVETEST tick")).count() > before).await;
    let n = seen.lock().unwrap().live.len();
    modrinth::toggle_content(&inst.id, ContentKind::Mod, "livetest.jar").await?;
    ok &= wait(seen, "liveMods says it was turned off", 20, move |s| s.live.len() > n).await;
    ok &= wait(seen, "no restart card", 1, |s| s.restart.iter().filter(|e| e["modsChanged"] == true).count() == 1).await;

    println!("9. close the game: the held change is done");
    let stops = seen.lock().unwrap().game.iter().filter(|g| *g == "stopped").count();
    launch::kill_instance(&inst.id, None);
    ok &= wait(seen, "the game ended", 60, move |s| s.game.iter().filter(|g| *g == "stopped").count() > stops).await;
    let on_disk = mods.join("livetest.jar.disabled").exists() && !live_jar.exists();
    println!("  {} livetest.jar.disabled is on disk", if on_disk { "ok  " } else { "FAIL" });
    ok &= on_disk;
    let cleared = !paths::instance_dir(&inst.id).join("held-files.json").exists();
    println!("  {} nothing is held any more", if cleared { "ok  " } else { "FAIL" });
    ok &= cleared;

    println!("{}", if ok { "LIVE MODS CHECK PASSED" } else { "LIVE MODS CHECK FAILED" });
    Ok(ok)
}
