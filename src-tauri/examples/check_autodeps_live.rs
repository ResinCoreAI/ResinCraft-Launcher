//! Required mods end to end, with real (muted) games: a mod jar is put in a throwaway instance's mods/ by hand (no
//! index entry, as a dropped file), without the mods it needs. Starting the game must install them first
//! (content/autodeps.rs), tell the UI (`modDeps`), and the game must reach the title screen.
//!   RESIN_DATA_DIR=C:\ResinCraftBuild\live-data cargo run --example check_autodeps_live -- [fabric] [forge]
//! Cases:
//!   fabric  Fabric 1.20.1 with Zoomify alone (needs Fabric API, YACL and Fabric Language Kotlin).
//!   forge   Forge 1.20.1 with Mowzie's Mobs alone (needs GeckoLib).
//!   neo     NeoForge 1.21.1 with Create alone (bundles Ponder and Flywheel; must start without a download).
// The main future is deeper than the compiler's default query limit.
#![recursion_limit = "256"]

use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use resincraft_lib::core::types::{LoaderType, NewInstance};
use resincraft_lib::core::{ctx, events, instances, paths, settings};
use resincraft_lib::game::{self, launch};
use resincraft_lib::player::accounts;
use serde_json::{json, Value};

#[derive(Default)]
struct Seen {
    crashes: Vec<Value>,
    ready: Vec<String>,
    deps: Vec<Value>,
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
                "modDeps" => s.deps.push(payload.clone()),
                "task" => {
                    let d = payload["detail"]["text"].as_str().or(payload["detail"].as_str()).unwrap_or_default();
                    if !d.is_empty() && (d.contains("Looking") || d.contains("Installing")) {
                        println!("    [task] {d}");
                    }
                }
                "log" => {
                    for l in payload["lines"].as_array().into_iter().flatten() {
                        let t = l["text"].as_str().unwrap_or_default();
                        if t.contains("requires") || t.contains("missing") || t.contains("Missing") || t.contains("exited") {
                            println!("    [game] {}", t.chars().take(300).collect::<String>());
                        }
                    }
                }
                _ => {}
            }
        });
    }
    settings::set(json!({ "autoJava": true, "onLaunch": "keep", "liveMods": false })).await.unwrap();
    let account = accounts::add_offline_account("ResinTester").await.unwrap();
    let mut cases: Vec<String> = std::env::args().skip(1).collect();
    if cases.is_empty() {
        cases = vec!["fabric".into(), "forge".into()];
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
    }
    println!("{}", if all { "PASS" } else { "FAIL" });
    std::process::exit(if all { 0 } else { 1 });
}

fn muted(game: &Path) {
    std::fs::create_dir_all(game).unwrap();
    std::fs::write(game.join("options.txt"), "onboardAccessibility:false\nsoundCategory_master:0.0\n").unwrap();
}

/// Downloads `slug`'s newest file for this game and loader straight into mods/, as a player dropping it in would.
async fn drop_in(mods: &Path, slug: &str, mc: &str, loader: &str) -> anyhow::Result<String> {
    let url = format!(
        "https://api.modrinth.com/v2/project/{slug}/version?game_versions={}&loaders={}",
        urlencoding::encode(&format!("[\"{mc}\"]")),
        urlencoding::encode(&format!("[\"{loader}\"]"))
    );
    let versions: Vec<Value> = resincraft_lib::core::net::fetch_json(&url).await?;
    let v = versions.first().ok_or_else(|| anyhow::anyhow!("{slug} has no {loader} {mc} version"))?;
    let files = v["files"].as_array().cloned().unwrap_or_default();
    let f = files.iter().find(|f| f["primary"] == true).or(files.first()).ok_or_else(|| anyhow::anyhow!("no file"))?;
    let name = f["filename"].as_str().unwrap_or("mod.jar").to_string();
    let bytes = reqwest::get(f["url"].as_str().unwrap_or_default()).await?.error_for_status()?.bytes().await?;
    std::fs::create_dir_all(mods)?;
    std::fs::write(mods.join(&name), &bytes)?;
    Ok(name)
}

async fn run(seen: &Shared, account: &str, case: &str) -> anyhow::Result<bool> {
    let (mc, loader, slug, loader_name) = match case {
        "fabric" => ("1.20.1", LoaderType::Fabric, "zoomify", "fabric"),
        "forge" => ("1.20.1", LoaderType::Forge, "mowzies-mobs", "forge"),
        "neo" => ("1.21.1", LoaderType::Neoforge, "create", "neoforge"),
        other => anyhow::bail!("unknown case {other}"),
    };
    let inst = instances::create(NewInstance { name: format!("Required mods {case}"), mc_version: mc.into(), loader, loader_version: None, color: None, group: None, library: None }, |_| {}).await?;
    let id = inst.id.clone();
    let game = paths::game_dir(&id);
    muted(&game);
    let mods = game.join("mods");
    let file = drop_in(&mods, slug, mc, loader_name).await?;
    println!("    dropped in {file}");
    let mut ok = true;

    {
        let mut s = seen.lock().unwrap();
        s.crashes.clear();
        s.ready.clear();
        s.deps.clear();
    }
    let started = Instant::now();
    game::launch_as(&id, Some(account), None).await?;
    let got = wait(420, || {
        let s = seen.lock().unwrap();
        if let Some(c) = s.crashes.iter().find(|c| c["instanceId"] == id) {
            return Some(Err(c.clone()));
        }
        s.ready.iter().any(|r| *r == id).then_some(Ok(()))
    })
    .await;
    let jars: Vec<String> = std::fs::read_dir(&mods)?.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    println!("    mods now: {}", jars.join(", "));
    let deps = seen.lock().unwrap().deps.clone();
    for d in &deps {
        println!("    modDeps: added {}  notFound {}", d["added"], d["notFound"]);
    }
    let added: Vec<String> = deps.iter().flat_map(|d| d["added"].as_array().cloned().unwrap_or_default()).filter_map(|a| a["id"].as_str().map(str::to_string)).collect();
    match case {
        "fabric" => {
            for want in ["fabric-api", "yet_another_config_lib_v3", "fabric-language-kotlin"] {
                ok &= check(added.iter().any(|a| a == want), &format!("{want} was installed before the launch"));
            }
        }
        "forge" => ok &= check(added.iter().any(|a| a == "geckolib"), "geckolib was installed before the launch"),
        _ => ok &= check(added.is_empty(), "nothing was downloaded: what it needs is bundled in it"),
    }
    ok &= check(deps.iter().all(|d| d["notFound"].as_array().is_none_or(|n| n.is_empty())), "nothing it needs was missing");
    match got {
        Some(Ok(())) => ok &= check(true, &format!("the game reached the title screen ({} s)", started.elapsed().as_secs())),
        Some(Err(c)) => ok &= check(false, &format!("the game crashed: {}", c["problems"])),
        None => ok &= check(false, "the game neither crashed nor reached the title screen in 7 minutes"),
    }
    // Only this run's game: other sessions' test games stay.
    if launch::running_instances().iter().any(|r| r == &id) {
        launch::kill_instance(&id, None);
        wait(30, || (!launch::running_instances().iter().any(|r| r == &id)).then_some(())).await;
    }
    // A second launch check with the folder unchanged does nothing (no task, nothing online).
    let t = Instant::now();
    resincraft_lib::content::autodeps::before_launch(&id).await;
    ok &= check(t.elapsed() < Duration::from_secs(2), &format!("the next launch's check was skipped ({} ms)", t.elapsed().as_millis()));
    Ok(ok)
}
