//! Safety Mode's sandbox end to end, with real (muted) games: a throwaway instance starts with the sandbox on, must
//! reach the title screen, and its Java must be inside an AppContainer (asked of Windows from outside).
//!   RESIN_DATA_DIR=C:\ResinCraftBuild\live-data cargo run --example check_sandbox_live -- [vanilla] [fabric] [forge]
//! Cases:
//!   vanilla  Minecraft 1.20.1.
//!   fabric   Fabric 1.20.1 with Fabric API, Sodium and Mod Menu from Modrinth.
//!   forge    Forge 1.20.1 with Jade from Modrinth.
//! Each game is closed by this run (its own instance only) and the instance removed afterwards.
// The main future is deeper than the compiler's default query limit.
#![recursion_limit = "256"]

// The sandbox is Windows-only; elsewhere this example only says so.
#[cfg(not(windows))]
fn main() {
    eprintln!("check_sandbox_live only runs on Windows");
}

#[cfg(windows)]
fn main() {
    live::main()
}

#[cfg(windows)]
mod live {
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
        blocked: Vec<Value>,
        lines: Vec<String>,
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

    /// Whether the process is still running (an ended one can still be opened while someone holds a handle to it).
    fn alive(pid: u32) -> bool {
        use windows::Win32::Foundation::CloseHandle;
        use windows::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
        // Safety: a plain query on a handle closed below.
        unsafe {
            let Ok(p) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return false };
            let mut code = 0u32;
            let r = GetExitCodeProcess(p, &mut code);
            let _ = CloseHandle(p);
            r.is_ok() && code == 259
        }
    }

    /// Whether Windows says this process runs in an AppContainer.
    fn in_app_container(pid: u32) -> Option<bool> {
        use windows::Win32::Foundation::{CloseHandle, HANDLE};
        use windows::Win32::Security::{GetTokenInformation, TokenIsAppContainer, TOKEN_QUERY};
        use windows::Win32::System::Threading::{OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION};
        // Safety: plain Win32 queries on handles closed below.
        unsafe {
            let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut token = HANDLE::default();
            let opened = OpenProcessToken(p, TOKEN_QUERY, &mut token);
            let _ = CloseHandle(p);
            opened.ok()?;
            let mut value = 0u32;
            let mut len = 0u32;
            let r = GetTokenInformation(token, TokenIsAppContainer, Some(&mut value as *mut u32 as *mut _), 4, &mut len);
            let _ = CloseHandle(token);
            r.ok()?;
            Some(value != 0)
        }
    }

    #[tokio::main]
    pub async fn main() {
        // The one-time admin step runs the program that asked for it, elevated (game/sandbox/windows.rs `setup`).
        let args: Vec<String> = std::env::args().collect();
        if let Some(i) = args.iter().position(|a| a == "--safety-setup") {
            std::process::exit(resincraft_lib::game::sandbox::windows::elevated_setup(&args[i + 1..]));
        }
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
                    "sandboxBlocked" => s.blocked.push(payload.clone()),
                    "log" => {
                        for l in payload["lines"].as_array().into_iter().flatten() {
                            let t = l["text"].as_str().unwrap_or_default().to_string();
                            if t.contains("Safety Mode") || t.contains("Exception") || t.contains("exited") || t.contains("denied") {
                                println!("    [game] {}", t.chars().take(300).collect::<String>());
                            }
                            s.lines.push(t);
                        }
                    }
                    _ => {}
                }
            });
        }
        settings::set(json!({ "autoJava": true, "onLaunch": "keep", "liveMods": false, "safetySandbox": true, "discordPresence": false })).await.unwrap();
        let account = accounts::add_offline_account("ResinTester").await.unwrap();
        let mut cases: Vec<String> = std::env::args().skip(1).collect();
        if cases.is_empty() {
            cases = vec!["vanilla".into(), "fabric".into(), "forge".into()];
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
        let (loader, mods_wanted, loader_name): (LoaderType, &[&str], &str) = match case {
            "vanilla" => (LoaderType::Vanilla, &[], ""),
            "fabric" => (LoaderType::Fabric, &["fabric-api", "sodium", "modmenu"], "fabric"),
            "forge" => (LoaderType::Forge, &["jade"], "forge"),
            other => anyhow::bail!("unknown case {other}"),
        };
        let mc = "1.20.1";
        let inst = instances::create(NewInstance { name: format!("Sandbox {case}"), mc_version: mc.into(), loader, loader_version: None, color: None, group: None, library: None }, |_| {}).await?;
        let id = inst.id.clone();
        let game = paths::game_dir(&id);
        muted(&game);
        for slug in mods_wanted {
            println!("    added {}", drop_in(&game.join("mods"), slug, mc, loader_name).await?);
        }
        {
            let mut s = seen.lock().unwrap();
            *s = Seen::default();
        }
        let mut ok = true;
        let started = Instant::now();
        game::launch_as(&id, Some(account), None).await?;
        // Asked of Windows as soon as the game's process is there.
        let pid = wait(120, || launch::game_processes().into_iter().find(|p| p.instance_id == id).map(|p| p.pid)).await;
        match pid.and_then(in_app_container) {
            Some(true) => ok &= check(true, "the game's Java runs in an AppContainer"),
            Some(false) => ok &= check(false, "the game's Java is NOT in an AppContainer"),
            None => ok &= check(false, "couldn't ask Windows about the game's process"),
        }
        let got = wait(420, || {
            let s = seen.lock().unwrap();
            if let Some(c) = s.crashes.iter().find(|c| c["instanceId"] == id) {
                return Some(Err(c.clone()));
            }
            s.ready.iter().any(|r| *r == id).then_some(Ok(()))
        })
        .await;
        match got {
            Some(Ok(())) => ok &= check(true, &format!("the game reached the title screen ({} s)", started.elapsed().as_secs())),
            Some(Err(c)) => ok &= check(false, &format!("the game crashed: {}", c["problems"])),
            None => ok &= check(false, "the game neither crashed nor reached the title screen in 7 minutes"),
        }
        {
            let s = seen.lock().unwrap();
            ok &= check(s.lines.iter().any(|l| l.starts_with("Safety Mode: the game runs in a sandbox")), "the log says the game runs in the sandbox");
            for b in &s.blocked {
                println!("    sandboxBlocked: {b}");
            }
        }
        // The game's home is the sandbox's: Minecraft wrote nothing to the real profile's .minecraft for it.
        ok &= check(game.join(".sandbox").join("home").is_dir(), "the sandbox's home folder was made");
        // Only this run's game: other sessions' test games stay.
        if launch::running_instances().iter().any(|r| r == &id) {
            launch::kill_instance(&id, None);
            let gone = wait(30, || (!launch::running_instances().iter().any(|r| r == &id)).then_some(())).await;
            ok &= check(gone.is_some(), "Stop closed the game (its job)");
        }
        if let Some(pid) = pid {
            let left = wait(10, || (!alive(pid)).then_some(())).await;
            ok &= check(left.is_some(), "nothing of the game is left running");
        }
        // A failed run keeps its instance, and its whole log goes to RESIN_SANDBOX_LOG when set.
        if let Some(out) = std::env::var_os("RESIN_SANDBOX_LOG") {
            let lines = seen.lock().unwrap().lines.join("\n");
            let _ = std::fs::write(std::path::PathBuf::from(out).join(format!("{case}.log")), lines);
        }
        if ok {
            let _ = tokio::fs::remove_dir_all(paths::instance_dir(&id)).await;
        } else {
            println!("    kept the instance: {}", paths::instance_dir(&id).display());
        }
        Ok(ok)
    }
}
