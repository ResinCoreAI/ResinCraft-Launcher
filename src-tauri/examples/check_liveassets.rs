//! In-game check that a mod added live gets its resources (live mods, beta; opens a Minecraft window):
//!   cargo run --example check_liveassets -- <minecraft version> <fabric-api jar for it> <mod jar> <mod id>
//! e.g. 26.3, fabric-api-0.168.0+26.3.jar, appleskin-fabric-mc26.3-3.0.10.jar, appleskin. Uses a throwaway Fabric
//! instance and an offline profile in RESIN_DATA_DIR (use a folder outside AppData); live mixin mods are on, so the
//! game starts on JetBrains Runtime (downloaded the first time). The game starts muted.
//!   1. The game reaches the title screen.
//!   2. The mod is dropped into the mods folder: it's added live, it joins Fabric Loader's mod list, and the resources
//!      reload with the mod's own pack among them ("Reloading ResourceManager: …, <mod id>").
//!   3. The game keeps running for 20 seconds without errors.
//! RESIN_TEST_WORLD=<world folder>: the game starts straight into a copy of that world instead, and the mod is added
//! while it's open: a mod with data must get the world's data reloaded. RESIN_TEST_GIVE=<item id> then gives the
//! player that item from the mod (the command must say it gave it: the item is in the game).
//! RESIN_TEST_JEI=1: JEI must list the recipes again after the reload.
//! RESIN_TEST_GUARD=1: the mod's listener throws a few seconds after it's added (java/live-mods/ingame/forgelike, or
//! livetest3 on Fabric): the crash guard turns it off, the launcher turns its file off and says why, its ticks stop,
//! and the game keeps running. The mod's own exception is then expected in the log.
//! RESIN_TEST_PACK=1: a small resource pack goes into the resourcepacks folder with the mods: it's switched on live,
//! and the mods and the pack reload the game's resources once, together.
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
    failed: Vec<Value>,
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

/// Whether any of the jars has game data or is a recipe viewer (JEI, REI, EMI): the world's data reloads after those.
fn reloads_world(jars: &str) -> bool {
    jars.split(';').filter(|j| !j.is_empty()).any(|j| {
        let Ok(mut z) = std::fs::File::open(j).map_err(|_| ()).and_then(|f| zip::ZipArchive::new(f).map_err(|_| ())) else { return false };
        (0..z.len()).any(|i| {
            z.by_index(i).is_ok_and(|e| {
                let n = e.name();
                n.starts_with("data/") || n.starts_with("mezz/jei/") || n.starts_with("me/shedaniel/rei/") || n.starts_with("dev/emi/emi/")
            })
        })
    })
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
    let argv: Vec<String> = std::env::args().skip(1).collect();
    let [version, api, jar, id] = argv.as_slice() else {
        eprintln!("usage: check_liveassets <minecraft version> <fabric-api.jar, or - to start without it> <mod.jar> <mod id>");
        std::process::exit(2);
    };
    let data_dir: PathBuf = std::env::var_os("RESIN_DATA_DIR").map(Into::into).unwrap_or_else(|| paths::default_data_dir(None));
    std::fs::create_dir_all(&data_dir).unwrap();
    ctx::init(data_dir, None);

    let seen: Shared = Arc::default();
    {
        let seen = seen.clone();
        // RESIN_TEST_ALL=1: every line the game prints.
        let all_lines = std::env::var_os("RESIN_TEST_ALL").is_some();
        events::set_sink(move |channel, payload| {
            let mut s = seen.lock().unwrap();
            match channel {
                "log" => {
                    for l in payload["lines"].as_array().into_iter().flatten() {
                        let text = l["text"].as_str().unwrap_or_default().to_string();
                        if all_lines || text.contains("live mods") || text.contains("Reloading ResourceManager") || text.contains("ERROR") || text.contains("Exception") {
                            println!("    [game] {}", text.chars().take(400).collect::<String>());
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
                _ => {}
            }
        });
    }

    let code = match run(&seen, version, api, jar, id).await {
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

async fn run(seen: &Shared, version: &str, api: &str, jar: &str, id: &str) -> anyhow::Result<bool> {
    // RESIN_TEST_NO_JBR=1: live mods without live mixin mods (the game runs on its usual Java, not the JetBrains Runtime).
    let mixins = std::env::var_os("RESIN_TEST_NO_JBR").is_none();
    // RESIN_TEST_NO_AGENT=1: live mods off, only start to the title screen (is a crash the game's own?).
    let no_agent = std::env::var_os("RESIN_TEST_NO_AGENT").is_some();
    settings::set(json!({ "liveMods": !no_agent, "liveMixins": mixins, "autoJava": true, "onLaunch": "keep" })).await?;
    let account = accounts::add_offline_account("ResinTester").await?;
    // RESIN_TEST_LOADER=neoforge or forge: the same check on such a game (no Fabric API there: pass - for it).
    let wanted = std::env::var("RESIN_TEST_LOADER").unwrap_or_default().to_lowercase();
    let neo = wanted == "neoforge" || wanted == "forge";
    let loader = match wanted.as_str() {
        "neoforge" => LoaderType::Neoforge,
        "forge" => LoaderType::Forge,
        // Plain Minecraft: only with RESIN_TEST_NO_AGENT (does the game itself start?). With RESIN_TEST_VR=1 too, it
        // gets VR the way its Play in VR switch adds it, and must start with Fabric and the VR mod.
        "vanilla" => LoaderType::Vanilla,
        _ => LoaderType::Fabric,
    };
    let inst = instances::create(
        NewInstance { name: "Live assets check".into(), mc_version: version.into(), loader, loader_version: None, color: None, group: None, library: None },
        |_| {},
    )
    .await?;
    println!("instance {} ({version} {} {})", inst.id, loader.as_str(), inst.loader_version.clone().unwrap_or_default());
    let mods = paths::game_dir(&inst.id).join("mods");
    std::fs::create_dir_all(&mods)?;
    // "-": the instance starts with no mods, as a new one does; the launcher must put Fabric API in for live mods.
    if api != "-" {
        std::fs::copy(api, mods.join("fabric-api.jar"))?;
    }
    std::fs::write(paths::game_dir(&inst.id).join("options.txt"), "onboardAccessibility:false\nsoundCategory_master:0.0\n")?;
    let mut ok = true;
    // RESIN_TEST_PRE="a.jar;b.jar": mods in the folder from the start (a normal start to compare a live one with).
    if let Ok(pre) = std::env::var("RESIN_TEST_PRE") {
        for jar in pre.split(';').filter(|j| !j.is_empty()) {
            let name = Path::new(jar).file_name().map(|n| n.to_owned()).unwrap_or_default();
            std::fs::copy(jar, mods.join(name))?;
        }
    }
    let world = std::env::var_os("RESIN_TEST_WORLD").map(PathBuf::from);
    if let Some(w) = &world {
        copy_dir(w, &paths::game_dir(&inst.id).join("saves").join("LiveTest"))?;
        // The agent only runs commands for checks: the game gets this from the launcher's environment.
        std::env::set_var("RESIN_LIVEMODS_TEST", "1");
    }

    println!("1. start {}", if world.is_some() { "straight into the world" } else { "to the title screen" });
    let vr_test = no_agent && loader == LoaderType::Vanilla && std::env::var_os("RESIN_TEST_VR").is_some();
    if vr_test {
        println!("  VR mod added: {}", game::vr::install_vanilla(&inst.id).await?);
    }
    let target = world.as_ref().map(|_| launch::Target::World("LiveTest".into()));
    game::launch_as(&inst.id, Some(&account.id), target).await?;
    if no_agent {
        // A game that exits first (a crash) ends the wait at once.
        let up = |s: &Seen| s.lines.iter().any(|l| l.contains("Sound engine started"));
        wait(seen, "the game started or exited", 600, move |s| up(s) || s.lines.iter().any(|l| l.contains("Game exited with code"))).await;
        let mut ok = wait(seen, "the game reached the title screen", 1, up).await;
        if vr_test {
            ok &= wait(seen, "the vanilla game started with Fabric for VR", 1, |s| s.lines.iter().any(|l| l.contains("starts with Fabric"))).await;
            ok &= wait(seen, "Fabric loaded the VR mod", 1, |s| {
                s.lines.iter().any(|l| l.contains("Loading") && l.contains("mods")) && s.lines.iter().any(|l| {
                    let l = l.to_lowercase();
                    l.contains("- vivecraft") || l.contains("- resinvr")
                })
            })
            .await;
        }
        return Ok(ok);
    }
    ok &= wait(seen, "the agent is listening", 900, |s| s.lines.iter().any(|l| l.contains("[ResinCraft] live mods on port"))).await;
    ok &= wait(seen, "the game reached the title screen", 600, |s| s.lines.iter().any(|l| l.contains("Sound engine started"))).await;
    if world.is_some() {
        ok &= wait(seen, "the world is open", 600, |s| s.lines.iter().any(|l| l.contains("joined the game"))).await;
    }
    if api == "-" && !neo {
        ok &= wait(seen, "the launcher added Fabric API first", 1, |s| s.lines.iter().any(|l| l.contains("Live mods: Fabric API added"))).await;
    }
    // The first resource load ends after the sound engine starts: wait for it, so the next reload is the mod's.
    tokio::time::sleep(Duration::from_secs(15)).await;

    println!("2. add the mod while it runs");
    let (n, before) = {
        let s = seen.lock().unwrap();
        (s.live.len(), s.lines.len())
    };
    // "a.jar;b.jar": the mods it needs go in at the same moment, as the store adds a mod with its dependencies; the
    // last one is the mod checked.
    let with_pack = std::env::var_os("RESIN_TEST_PACK").is_some();
    if with_pack {
        write_pack(&paths::game_dir(&inst.id).join("resourcepacks").join("LiveTestPack.zip"), &inst.mc_version)?;
    }
    let mut jars: Vec<&str> = jar.split(';').collect();
    let main = jars.pop().unwrap_or_default();
    for extra in jars {
        let name = Path::new(extra).file_name().map(|n| n.to_owned()).unwrap_or_default();
        std::fs::copy(extra, mods.join(name))?;
    }
    std::fs::copy(main, mods.join(format!("{id}.jar")))?;
    ok &= wait(seen, "liveMods says it was added", 90, move |s| s.live.len() > n).await;
    ok &= wait(seen, "no restart card", 1, |s| s.restart.is_empty()).await;
    ok &= wait(seen, "the agent reloads the resources", 5, move |s| s.lines[before..].iter().any(|l| l.contains("live mods: resources reloading"))).await;
    if with_pack {
        ok &= wait(seen, "the resource pack is switched on", 30, move |s| s.lines[before..].iter().any(|l| l.contains("resource packs on") && l.contains("LiveTestPack.zip"))).await;
        tokio::time::sleep(Duration::from_secs(5)).await;
        let n = seen.lock().unwrap().lines[before..].iter().filter(|l| l.contains("live mods: resources reloading")).count();
        println!("  {}   the mods and the pack reloaded the resources once ({n})", if n == 1 { "ok" } else { "FAIL" });
        ok &= n == 1;
    }
    let pack = id.to_string();
    let forge_only = loader == LoaderType::Forge;
    // The launcher shortens long log lines (Fabric API's own pack names every one of its modules): the game's own log
    // has them whole.
    let log = paths::game_dir(&inst.id).join("logs").join("latest.log");
    ok &= wait(seen, "the mod's pack is in the reload", 60, move |s| {
        // NeoForge names a mod's pack "mod/<id>"; Fabric 1.20 lists the mods of its "fabric" pack in brackets.
        // Forge 1.20.1 only names "mod_resources", which holds every mod's: there the reload itself is the check.
        let names = |l: &str| l.split([':', ',', '(', ')']).any(|p| p.trim() == pack || p.trim().strip_prefix("mod/") == Some(pack.as_str()));
        let reloaded = s.lines[before..].iter().any(|l| l.contains("Reloading ResourceManager") && (forge_only || names(l)));
        reloaded
            || (s.lines[before..].iter().any(|l| l.contains("Reloading ResourceManager"))
                && std::fs::read_to_string(&log).is_ok_and(|text| text.lines().filter(|l| l.contains("Reloading ResourceManager")).last().is_some_and(|l| names(l))))
    })
    .await;

    if world.is_some() && reloads_world(jar) {
        ok &= wait(seen, "the world's data reloads", 30, move |s| s.lines[before..].iter().any(|l| l.contains("live mods: world data reloading"))).await;
        // The server says "Reloading!" as it starts, and logs the data packs it loaded once done.
        ok &= wait(seen, "the reload started", 60, move |s| s.lines[before..].iter().any(|l| l.contains("Reloading!"))).await;
        tokio::time::sleep(Duration::from_secs(15)).await;
        if std::env::var_os("RESIN_TEST_JEI").is_some() {
            // JEI starts (again) once the player has recipes and tags: after the reload, they're sent anew.
            ok &= wait(seen, "JEI started in the world", 60, move |s| s.lines[before..].iter().any(|l| l.contains("Starting JEI"))).await;
        }
        if let Ok(item) = std::env::var("RESIN_TEST_GIVE") {
            let n = seen.lock().unwrap().lines.len();
            let said = resincraft_lib::game::livemods::test_command(&format!("give @a {item}")).await;
            println!("  /give {item}: {said:?}");
            ok &= wait(seen, "the item from the mod was given", 20, move |s| s.lines[n..].iter().any(|l| l.contains("Gave 1"))).await;
        }
    }

    let guard = std::env::var_os("RESIN_TEST_GUARD").is_some();
    if guard {
        let file = format!("{id}.jar");
        ok &= wait(seen, "it threw, and the guard turned it off", 60, {
            let file = file.clone();
            move |s| s.failed.iter().any(|e| e["file"] == file.as_str())
        })
        .await;
        let disabled = mods.join(format!("{file}.disabled"));
        ok &= wait(seen, "its file is turned off", 10, |_| disabled.exists()).await;
    }
    println!("3. the game keeps running for 20 seconds");
    tokio::time::sleep(Duration::from_secs(20)).await;
    let alive = launch::running_instances().contains(&inst.id);
    println!("  {} still running", if alive { "ok  " } else { "FAIL" });
    ok &= alive;
    if guard {
        // Its ticks stop: no tick line in the last 10 seconds (it prints one every 2 seconds while it runs).
        let n = seen.lock().unwrap().lines.len();
        tokio::time::sleep(Duration::from_secs(10)).await;
        let ticking = seen.lock().unwrap().lines[n..].iter().any(|l| l.contains("CRASHTEST tick") || l.contains("LIVETEST3 tick"));
        println!("  {} its listener stopped", if ticking { "FAIL" } else { "ok  " });
        ok &= !ticking;
    }
    // RESIN_TEST_JEI_DUMP=<file>: JEI's whole ingredient list is written there (to compare a live add with a normal start).
    if let Ok(file) = std::env::var("RESIN_TEST_JEI_DUMP") {
        let said = resincraft_lib::game::livemods::test_command(&format!("jei-dump {file}")).await;
        println!("  JEI's ingredients to {file}: {said:?}");
    }
    // RESIN_TEST_PROBE="res ae2 models/item ae2:models/item/controller.json|…": the agent's test commands, answers printed.
    if let Ok(probes) = std::env::var("RESIN_TEST_PROBE") {
        for p in probes.split('|').filter(|p| !p.trim().is_empty()) {
            let said = resincraft_lib::game::livemods::test_command(p.trim()).await;
            println!("  probe {p}: {said:?}");
        }
    }
    let errors: Vec<String> = seen.lock().unwrap().lines[before..]
        .iter()
        // Mixin says each loaded target was "loaded too early" before the agent changes it anyway: that's expected. Warnings
        // (an optional mixin for a mod that isn't there) aren't errors.
        // Nor is Realms refusing the offline test profile.
        .filter(|l| (l.contains("/ERROR]") || l.contains("Exception")) && !l.contains("was loaded too early") && !l.contains("/WARN]") && !l.contains("Realms"))
        .cloned()
        .collect();
    let mark = if errors.is_empty() { "ok  " } else if guard { "ok  " } else { "FAIL" };
    println!("  {mark} {} error lines since the mod was added{}", errors.len(), if guard && !errors.is_empty() { " (the mod's own, expected)" } else { "" });
    for e in errors.iter().take(15) {
        println!("    {}", e.chars().take(300).collect::<String>());
    }
    // With the guard's case, the mod's own exception (and the guard's report of it) is expected.
    ok &= guard || errors.is_empty();

    println!("{}", if ok { "LIVE ASSETS CHECK PASSED" } else { "LIVE ASSETS CHECK FAILED" });
    Ok(ok)
}

/// A resource pack with only its pack.mcmeta (a pack format of this game's era; one that doesn't fit still lists).
fn write_pack(path: &Path, mc: &str) -> std::io::Result<()> {
    use std::io::Write;
    let format = if mc.starts_with("1.20") { 15 } else if mc.starts_with("1.21") { 34 } else { 80 };
    std::fs::create_dir_all(path.parent().unwrap())?;
    let mut zip = zip::ZipWriter::new(std::fs::File::create(path)?);
    zip.start_file("pack.mcmeta", zip::write::SimpleFileOptions::default())?;
    // From pack format 65 on (26.x), a pack also says the range it supports.
    let range = if format > 64 { format!(r#","min_format":{format},"max_format":{format}"#) } else { String::new() };
    zip.write_all(format!(r#"{{"pack":{{"pack_format":{format}{range},"description":"live test"}}}}"#).as_bytes())?;
    zip.finish()?;
    Ok(())
}
