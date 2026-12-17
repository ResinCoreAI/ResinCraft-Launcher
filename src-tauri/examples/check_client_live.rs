//! In-game check of the Client page (ResinCraft Client: Resin HUD and Resin Tweaks) on a real game:
//!   cargo run --example check_client_live -- <mc version> <fabric|forge|neoforge|quilt> <ResinHUD jar> <ResinTweaks jar>
//! Uses a throwaway instance and an offline profile in RESIN_DATA_DIR (use a folder outside AppData). The game is muted
//! and its window is hidden as soon as it shows (Windows). Until the mods have GitHub releases, the jars are put in the
//! instance as the client would (same project ids in the content index), so the install from GitHub isn't covered here.
//!   1. Settings on the Client page before the first start reach the game's config files, and the game starts with
//!      both mods loaded and no errors from them.
//!   2. Resin HUD re-reads its file while the game runs (a broken file is ignored, a good one is read again).
//!   3. A change on the Client page while the game runs is written into the running game's files.
//!   4. A change made in game (written to the mod's file, as its settings screen does) comes back to the Client page
//!      when the game closes.
// The main future is deeper than the compiler's default query limit.
#![recursion_limit = "256"]

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use resincraft_lib::client;
use resincraft_lib::content::index::{load_index, save_index, IndexEntry};
use resincraft_lib::core::router::Args;
use resincraft_lib::core::types::{LoaderType, NewInstance};
use resincraft_lib::core::{ctx, events, instances, paths, settings};
use resincraft_lib::game::{self, launch};
use resincraft_lib::player::accounts;
use serde_json::{json, Value};

type Lines = Arc<Mutex<Vec<String>>>;

async fn wait(lines: &Lines, what: &str, secs: u64, ok: impl Fn(&[String]) -> bool) -> bool {
    let end = Instant::now() + Duration::from_secs(secs);
    while Instant::now() < end {
        if ok(&lines.lock().unwrap()) {
            println!("  ok   {what}");
            return true;
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    println!("  FAIL {what} (waited {secs} s)");
    false
}

fn has(lines: &[String], needle: &str) -> bool {
    lines.iter().any(|l| l.contains(needle))
}

/// Hides the game's window whenever it shows (it starts visible; GLFW has no "start hidden" for the game).
fn hide_windows_of(pid: u32) {
    let script = format!(
        "Add-Type -Name W -Namespace R -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int c);'; \
         while ($true) {{ $p = Get-Process -Id {pid} -ErrorAction SilentlyContinue; if (-not $p) {{ break }}; \
         $h = $p.MainWindowHandle; if ($h -ne 0) {{ [R.W]::ShowWindow($h, 0) | Out-Null }}; Start-Sleep -Milliseconds 50 }}"
    );
    let _ = std::process::Command::new("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", &script]).spawn();
}

fn put_jar(game_dir: &Path, jar: &Path) -> anyhow::Result<String> {
    let name = jar.file_name().unwrap().to_string_lossy().into_owned();
    std::fs::create_dir_all(game_dir.join("mods"))?;
    std::fs::copy(jar, game_dir.join("mods").join(&name))?;
    Ok(name)
}

async fn set(patch: Value) -> anyhow::Result<Value> {
    client::handle("client:set", Args::new(vec![patch])).await
}

fn main() {
    // A debug build's launch future is deeper than the main thread's stack.
    let t = std::thread::Builder::new().stack_size(256 << 20).spawn(|| tokio::runtime::Builder::new_multi_thread().thread_stack_size(64 << 20).enable_all().build().unwrap().block_on(real_main())).unwrap();
    t.join().unwrap();
}

async fn real_main() {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    let [mc, loader, hud, tweaks] = argv.as_slice() else {
        eprintln!("usage: check_client_live <mc version> <loader> <ResinHUD jar> <ResinTweaks jar>");
        std::process::exit(2);
    };
    let data_dir: PathBuf = std::env::var_os("RESIN_DATA_DIR").map(Into::into).expect("set RESIN_DATA_DIR to a test folder");
    std::fs::create_dir_all(&data_dir).unwrap();
    ctx::init(data_dir, None);

    let lines: Lines = Arc::default();
    {
        let lines = lines.clone();
        events::set_sink(move |channel, payload| match channel {
            "log" => {
                let mut all = lines.lock().unwrap();
                for l in payload["lines"].as_array().into_iter().flatten() {
                    let text = l["text"].as_str().unwrap_or_default().to_string();
                    let low = text.to_lowercase();
                    if low.contains("resin") || text.contains("Exception") || text.contains("/ERROR]") || text.contains("Sound engine started") {
                        println!("    [game] {}", text.chars().take(240).collect::<String>());
                    }
                    all.push(text);
                }
            }
            "game" => println!("    [game state] {}", payload["state"].as_str().unwrap_or_default()),
            _ => {}
        });
    }

    let code = match run(&lines, mc, loader, Path::new(hud), Path::new(tweaks)).await {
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

async fn run(lines: &Lines, mc: &str, loader: &str, hud: &Path, tweaks: &Path) -> anyhow::Result<bool> {
    let loader: LoaderType = serde_json::from_value(json!(loader))?;
    settings::set(json!({ "onLaunch": "keep", "liveMods": false })).await?;
    let account = accounts::add_offline_account("ResinTester").await?;
    let inst = instances::create(
        NewInstance { name: format!("Client check {mc}"), mc_version: mc.into(), loader, loader_version: None, color: None, group: None, library: None },
        |_| {},
    )
    .await?;
    println!("instance {} ({mc} {} {})", inst.id, inst.loader.as_str(), inst.loader_version.clone().unwrap_or_default());
    // The Fabric/Forge error window must not pop up and wait on a test run.
    instances::update(&inst.id, json!({ "jvmArgs": "-Djava.awt.headless=true" })).await?;
    let game_dir = paths::game_dir(&inst.id);
    std::fs::create_dir_all(&game_dir)?;
    std::fs::write(game_dir.join("options.txt"), "onboardAccessibility:false\nsoundCategory_master:0.0\npauseOnLostFocus:false\n")?;

    // As the client puts them in: the jars and their content index entries under the mods' project ids.
    let mut idx = load_index(&inst.id).await;
    for (jar, project, title) in [(hud, client::HUD, "Resin HUD"), (tweaks, client::TWEAKS, "Resin Tweaks")] {
        let name = put_jar(&game_dir, jar)?;
        idx.insert(format!("mod/{name}"), IndexEntry { project_id: project.into(), version_id: "0.2.0".into(), version_number: "0.2.0".into(), title: title.into(), icon_url: None, sha1: String::new() });
    }
    save_index(&inst.id, &idx).await?;
    let hud_file = game_dir.join("config/resinhud.json");
    let tweaks_file = game_dir.join("config/resintweaks.json");
    let mut ok = true;

    println!("1. Client page settings before the first start, then start");
    set(json!({ "enabled": true, "hud": { "elements.fps.anchor": "bottom_left" }, "tweaks": { "zoom.level": 6.0 } })).await?;
    game::launch_as(&inst.id, Some(&account.id), None).await?;
    let started = Instant::now();
    let pid = loop {
        if let Some(p) = launch::game_processes().into_iter().find(|p| p.instance_id == inst.id) {
            break p.pid;
        }
        if started.elapsed() > Duration::from_secs(900) {
            anyhow::bail!("the game didn't start");
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    };
    hide_windows_of(pid);
    println!("  game pid {pid}");
    let hud_text = std::fs::read_to_string(&hud_file).unwrap_or_default();
    let tweaks_text = std::fs::read_to_string(&tweaks_file).unwrap_or_default();
    let read = |t: &str, k: &str| client::jsonc::read_paths(t).get(k).cloned();
    ok &= check("the HUD file has the page's anchor", read(&hud_text, "elements.fps.anchor") == Some(json!("bottom_left")));
    ok &= check("the Tweaks file has the page's zoom", read(&tweaks_text, "zoom.level") == Some(json!(6.0)));
    ok &= wait(lines, "the title screen loaded (sound engine)", 600, |l| has(l, "Sound engine started")).await;
    ok &= wait(lines, "Resin HUD started", 30, |l| has(l, "[Resin HUD] Started") || has(l, "Started, config")).await;
    tokio::time::sleep(Duration::from_secs(5)).await;
    {
        let l = lines.lock().unwrap();
        let tweaks_seen = l.iter().any(|x| x.to_lowercase().contains("resintweaks") || x.contains("Resin Tweaks"));
        ok &= check("Resin Tweaks is in the game's mod list", tweaks_seen);
        let bad: Vec<&String> = l.iter().filter(|x| (x.contains("Exception") || x.contains("/ERROR]") || x.contains("WARN")) && x.to_lowercase().contains("resin")).collect();
        for b in &bad {
            println!("    problem: {}", b.chars().take(300).collect::<String>());
        }
        ok &= check("no errors or warnings from the mods", bad.is_empty());
    }
    let hud_after = std::fs::read_to_string(&hud_file).unwrap_or_default();
    ok &= check("the mod kept the page's anchor", read(&hud_after, "elements.fps.anchor") == Some(json!("bottom_left")));

    println!("2. Resin HUD re-reads its file while the game runs");
    let good = std::fs::read_to_string(&hud_file)?;
    std::fs::write(&hud_file, "{ \"broken\": ")?;
    ok &= wait(lines, "a broken file is ignored", 10, |l| has(l, "Config not valid JSON")).await;
    std::fs::write(&hud_file, &good)?;
    ok &= wait(lines, "the good file is read again", 10, |l| has(l, "Config readable again")).await;

    println!("3. A change on the Client page while the game runs");
    let t = Instant::now();
    set(json!({ "hud": { "elements.fps.x": 7 }, "tweaks": { "zoom.level": 3.0 } })).await?;
    let hud_now = std::fs::read_to_string(&hud_file)?;
    let tweaks_now = std::fs::read_to_string(&tweaks_file)?;
    ok &= check(&format!("written into the running game's files ({} ms)", t.elapsed().as_millis()), read(&hud_now, "elements.fps.x") == Some(json!(7)) && read(&tweaks_now, "zoom.level") == Some(json!(3.0)));
    ok &= check("the rest of the HUD file is kept", read(&hud_now, "elements.fps.anchor") == Some(json!("bottom_left")) && hud_now.len() + 40 >= good.len());
    tokio::time::sleep(Duration::from_secs(3)).await;
    let n = lines.lock().unwrap().len();
    let new_problems = lines.lock().unwrap()[..n].iter().filter(|x| x.contains("Config not valid JSON")).count();
    ok &= check("the mod read it without complaint", new_problems == 1);

    println!("4. A change made in game comes back when the game closes");
    let edited = client::jsonc::set_paths(&std::fs::read_to_string(&hud_file)?, &[("elements.fps.y".into(), json!(9))])?;
    std::fs::write(&hud_file, edited)?;
    tokio::time::sleep(Duration::from_secs(2)).await;
    launch::kill_instance(&inst.id, None);
    let end = Instant::now() + Duration::from_secs(30);
    let mut back = false;
    while Instant::now() < end {
        if client::profile().await.hud.get("elements.fps.y") == Some(&json!(9)) {
            back = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
    }
    ok &= check("the Client page has the in-game change", back);
    let p = client::profile().await;
    ok &= check("and still has its own", p.hud.get("elements.fps.x") == Some(&json!(7)) && p.tweaks.get("zoom.level") == Some(&json!(3.0)));

    println!("{}", if ok { "ALL PASSED" } else { "SOME CHECKS FAILED" });
    Ok(ok)
}

fn check(what: &str, ok: bool) -> bool {
    println!("  {} {what}", if ok { "ok  " } else { "FAIL" });
    ok
}
