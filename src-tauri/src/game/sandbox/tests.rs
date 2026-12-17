use super::*;

fn plan_with(rw: &[&str], ro: &[&str]) -> Plan {
    Plan {
        container: "ResinCraft.Game.Test".into(),
        read_write: rw.iter().map(PathBuf::from).collect(),
        read_only: ro.iter().map(PathBuf::from).collect(),
        home: PathBuf::from("C:\\games\\inst\\minecraft\\.sandbox"),
    }
}

#[test]
fn a_plan_allows_its_folders_and_what_is_inside_only() {
    let p = plan_with(&["C:\\Games\\inst\\minecraft"], &["C:\\Games\\libraries"]);
    assert!(p.allows(Path::new("C:\\Games\\inst\\minecraft")));
    assert!(p.allows(Path::new("c:/games/inst/minecraft/mods/x.jar")));
    assert!(p.allows(Path::new("\\\\?\\C:\\Games\\libraries\\org\\a.jar")));
    assert!(!p.allows(Path::new("C:\\Games\\inst\\minecraft2\\x")));
    assert!(!p.allows(Path::new("C:\\Users\\me\\AppData\\Roaming\\discord\\Local Storage")));
}

#[test]
fn reads_what_the_sandbox_stopped_from_the_log() {
    assert_eq!(
        classify("java.nio.file.AccessDeniedException: C:\\Users\\me\\Documents\\schematics\\a.litematic"),
        Some(("file", Some("C:\\Users\\me\\Documents\\schematics\\a.litematic".into())))
    );
    assert_eq!(
        classify("[12:00:00] [Render thread/WARN]: java.io.FileNotFoundException: C:\\Users\\me\\x.json (Access is denied)"),
        Some(("file", Some("C:\\Users\\me\\x.json".into())))
    );
    assert_eq!(classify("java.nio.file.AccessDeniedException: C:\\a -> C:\\b").unwrap().1.as_deref(), Some("C:\\a"));
    assert_eq!(classify("java.io.IOException: Cannot run program \"cmd\": CreateProcess error=5, Access is denied").unwrap().0, "program");
    assert_eq!(classify("java.net.ConnectException: Connection refused: /127.0.0.1:25565").unwrap().0, "localhost");
    assert_eq!(classify("[Render thread/INFO]: Loaded 16 particles"), None);
    assert_eq!(classify("java.net.ConnectException: Connection refused: mc.example.com/1.2.3.4:25565"), None);
}

#[test]
fn finds_whose_code_it_was() {
    assert_eq!(mod_package("\tat com.example.schem.io.Loader.read(Loader.java:42)").as_deref(), Some("com.example.schem"));
    assert_eq!(mod_package("\tat TRANSFORMER/mymod@1.0/dev.someone.mymod.Thing.run(Thing.java:1)").as_deref(), Some("dev.someone.mymod"));
    assert_eq!(mod_package("\tat java.base/java.nio.file.Files.readAllBytes(Files.java:3288)"), None);
    assert_eq!(mod_package("\tat net.minecraft.client.Minecraft.run(Minecraft.java:1)"), None);
    assert_eq!(mod_package("not a frame"), None);
}

// Windows paths throughout, and the sandbox only runs on Windows.
#[cfg(windows)]
#[test]
fn the_watcher_names_the_mod_once_and_leaves_allowed_folders_alone() {
    let plan = plan_with(&["C:\\Games\\inst\\minecraft"], &[]);
    let mut w = Watcher::new(plan, "inst", "inst#1", false);
    assert_eq!(w.line("java.nio.file.AccessDeniedException: C:\\Games\\inst\\minecraft\\config\\x.toml"), None);
    assert_eq!(w.line("\tat com.example.mod.Thing.run(Thing.java:1)"), None, "an ordinary error inside the instance");
    assert_eq!(w.line("java.nio.file.AccessDeniedException: C:\\Users\\me\\Documents\\a.txt"), None);
    assert_eq!(w.line("\tat java.base/sun.nio.fs.WindowsException.translateToIOException(WindowsException.java:89)"), None);
    let b = w.line("\tat com.example.schem.Loader.read(Loader.java:42)").expect("told after the mod's frame");
    assert_eq!(b.kind, "file");
    assert_eq!(b.mod_name.as_deref(), Some("com.example.schem"));
    assert_eq!(b.path.as_deref(), Some("C:\\Users\\me\\Documents\\a.txt"));
    // The same folder again in this run: not told twice.
    w.line("java.nio.file.AccessDeniedException: C:\\Users\\me\\Documents\\a.txt");
    assert_eq!(w.line("\tat com.example.schem.Loader.read(Loader.java:42)"), None);
    // A program, then an ordinary line: told without a mod.
    assert_eq!(w.line("java.io.IOException: Cannot run program \"x\": CreateProcess error=5, Access is denied"), None);
    let b = w.line("[12:00:00] [Render thread/INFO]: Next").expect("told at the next ordinary line");
    assert_eq!(b.kind, "program");
    assert!(log_text(&b).contains("starting a program"));
}

#[test]
fn localhost_is_only_told_without_the_exemption() {
    let mut with = Watcher::new(plan_with(&[], &[]), "i", "i#1", true);
    with.line("java.net.ConnectException: Connection refused: localhost/127.0.0.1:25565");
    assert_eq!(with.flush(), None);
    let mut without = Watcher::new(plan_with(&[], &[]), "i", "i#1", false);
    without.line("java.net.ConnectException: Connection refused: localhost/127.0.0.1:25565");
    assert_eq!(without.flush().map(|b| b.kind), Some("localhost"));
}

#[test]
fn reads_the_files_a_command_line_names() {
    let dir = std::env::temp_dir().join(format!("rc-sandbox-args-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let a = dir.join("a.jar");
    let agent = dir.join("agent.jar");
    std::fs::write(&a, b"x").unwrap();
    std::fs::write(&agent, b"x").unwrap();
    let args = vec![
        "-Xmx2G".to_string(),
        format!("-javaagent:{}=token", agent.display()),
        format!("-Djava.library.path={}", dir.display()),
        "-cp".into(),
        format!("{};C:\\does\\not\\exist.jar", a.display()),
        "net.minecraft.client.main.Main".into(),
        "--username".into(),
        "Steve".into(),
    ];
    let found = named_paths(&args);
    assert!(found.contains(&agent));
    assert!(found.contains(&a));
    assert!(found.contains(&dir));
    assert!(!found.iter().any(|p| p.to_string_lossy().contains("does")));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn the_game_gets_its_own_home() {
    let plan = plan_with(&[], &[]);
    let env = env(&plan);
    assert!(env.contains(&("RESINCRAFT_SANDBOX".into(), "1".into())));
    let appdata = &env.iter().find(|(k, _)| k == "APPDATA").unwrap().1;
    assert!(appdata.starts_with(&*plan.home.to_string_lossy()));
    assert!(jvm_args(&plan)[0].starts_with("-Duser.home="));
}

#[test]
fn pool_names_and_hash_slots_stay_in_range() {
    assert_eq!(slot_name(3), "ResinCraft.Game.03");
    for id in ["a", "my-instance", "x".repeat(200).as_str()] {
        let s = hash_slot(id);
        assert!((1..=SLOTS).contains(&s));
        assert_eq!(s, hash_slot(id));
    }
}

#[test]
fn the_sign_in_relay_only_goes_to_mojang() {
    use token::*;
    assert_eq!(target("/session/session/minecraft/join").as_deref(), Some("https://sessionserver.mojang.com/session/minecraft/join"));
    assert_eq!(target("/services/player/certificates").as_deref(), Some("https://api.minecraftservices.com/player/certificates"));
    assert_eq!(target("/services"), Some("https://api.minecraftservices.com/".into()));
    assert_eq!(target("/evil/x"), None);
    assert_eq!(target("/session/https://evil.example/x"), None);
    assert_eq!(target("/session//evil.example/x"), None);
    assert_eq!(target("/session/@evil.example"), None);
    assert_eq!(target("session/x"), None);
}

#[test]
fn the_relay_swaps_tokens_both_ways() {
    use token::*;
    let body = br#"{"accessToken":"FAKE","selectedProfile":"x","serverId":"y"}"#;
    assert_eq!(swap_bytes(body, b"FAKE", b"REAL123"), br#"{"accessToken":"REAL123","selectedProfile":"x","serverId":"y"}"#.to_vec());
    assert_eq!(swap_bytes(b"no token", b"FAKE", b"REAL"), b"no token".to_vec());
    assert_eq!(swap_bytes(b"FAKEFAKE", b"FAKE", b"R"), b"RR".to_vec());
    let req = parse_head("POST /session/session/minecraft/join HTTP/1.1\r\nHost: 127.0.0.1:1\r\nContent-Type: application/json\r\nContent-Length: 10").unwrap();
    assert_eq!(req.method, "POST");
    assert_eq!(req.path, "/session/session/minecraft/join");
    assert!(req.headers.iter().any(|(k, v)| k == "Content-Type" && v == "application/json"));
    assert!(parse_head("garbage").is_none());
}

#[test]
fn the_stand_in_token_is_random_and_only_for_new_microsoft_games() {
    use token::*;
    let (a, b) = (stand_in(), stand_in());
    assert_ne!(a, b);
    assert!(a.len() > 150 && a.split('.').count() == 3);
    assert!(possible("msa", "1.20.1"));
    assert!(possible("msa", "26.1"));
    assert!(!possible("msa", "1.18.2"));
    assert!(!possible("legacy", "1.21"));
    assert!(!possible("msa", "24w14a"));
}

#[tokio::test]
async fn the_relay_answers_on_this_pc_and_refuses_other_servers() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let relay = token::start("FAKE".into(), "REAL".into()).await.unwrap();
    assert!(relay.jvm_args().iter().any(|a| a == &format!("-Dminecraft.api.session.host=http://127.0.0.1:{}/session", relay.port)));
    let mut s = tokio::net::TcpStream::connect(("127.0.0.1", relay.port)).await.unwrap();
    s.write_all(b"GET /evil/x HTTP/1.1\r\nHost: x\r\n\r\n").await.unwrap();
    let mut out = String::new();
    s.read_to_string(&mut out).await.unwrap();
    assert!(out.starts_with("HTTP/1.1 404"), "{out}");
}

#[cfg(windows)]
mod windows_only {
    use super::super::windows::*;

    #[test]
    fn quotes_arguments_like_the_c_runtime() {
        assert_eq!(quote("simple"), "simple");
        assert_eq!(quote(""), "\"\"");
        assert_eq!(quote("C:\\Program Files\\Java\\bin\\javaw.exe"), "\"C:\\Program Files\\Java\\bin\\javaw.exe\"");
        assert_eq!(quote("a\"b"), "\"a\\\"b\"");
        assert_eq!(quote("trail\\ space\\"), "\"trail\\ space\\\\\"");
        assert_eq!(quote("C:\\no\\spaces\\"), "C:\\no\\spaces\\");
    }

    #[test]
    fn the_environment_block_is_sorted_with_ours_on_top() {
        let block = env_block(&[("RESINCRAFT_SANDBOX".into(), "1".into()), ("Path".into(), "C:\\only".into())]);
        assert_eq!(&block[block.len() - 2..], &[0, 0]);
        let text = String::from_utf16_lossy(&block);
        let vars: Vec<&str> = text.split('\0').filter(|s| !s.is_empty()).collect();
        assert!(vars.contains(&"RESINCRAFT_SANDBOX=1"));
        assert_eq!(vars.iter().filter(|v| v.to_uppercase().starts_with("PATH=")).count(), 1);
        assert!(vars.contains(&"Path=C:\\only"));
        let mut sorted = vars.clone();
        sorted.sort_by_key(|v| v.split('=').next().unwrap_or("").to_uppercase());
        assert_eq!(vars, sorted);
    }

    /// Starts a windowless `cmd.exe` in a test container: it reads the folder it was allowed and not a file elsewhere
    /// in the profile, and can't write to the profile either. Makes (and removes) the profile "ResinCraft.Game.Test".
    /// `cargo test --lib sandbox -- --ignored`.
    #[test]
    #[ignore]
    fn a_sandboxed_program_reads_only_what_it_was_allowed() {
        use std::io::Read;
        let base = std::env::temp_dir().join(format!("rc-sandbox-test-{}", std::process::id()));
        let allowed = base.join("allowed");
        std::fs::create_dir_all(&allowed).unwrap();
        std::fs::write(allowed.join("open.txt"), "OPEN-TEXT").unwrap();
        // %TEMP% is in the profile: an AppContainer can't read it unless it's allowed.
        std::fs::write(base.join("secret.txt"), "SECRET-TEXT").unwrap();
        let plan = super::super::Plan {
            container: "ResinCraft.Game.Test".into(),
            read_write: vec![allowed.clone()],
            read_only: vec![],
            home: allowed.join(".sandbox"),
        };
        prepare(&plan).unwrap();
        let cmd = std::env::var("ComSpec").unwrap_or_else(|_| "C:\\Windows\\System32\\cmd.exe".into());
        // cmd.exe has its own quoting, so the paths go in bare (the temp folder has no spaces); Java, which the game
        // runs, reads its command line as `quote` writes it.
        let script = format!(
            "type {} & type {} & echo x> {} & echo y> {} & echo done",
            allowed.join("open.txt").display(),
            base.join("secret.txt").display(),
            base.join("written.txt").display(),
            allowed.join("mine.txt").display()
        );
        let mut child = spawn(&plan, &cmd, &["/d".into(), "/c".into(), script], &[], &allowed).unwrap();
        let rt = tokio::runtime::Runtime::new().unwrap();
        let code = rt.block_on(child.wait()).unwrap();
        let (mut out, mut err) = (String::new(), String::new());
        child.stdout.take().unwrap().read_to_string(&mut out).unwrap();
        child.stderr.take().unwrap().read_to_string(&mut err).unwrap();
        let wrote = base.join("written.txt").exists();
        let wrote_allowed = allowed.join("mine.txt").exists();
        let _ = std::fs::remove_dir_all(&base);
        let _ = delete_profile("ResinCraft.Game.Test");
        assert!(out.contains("OPEN-TEXT"), "the allowed folder: out={out} err={err} code={code}");
        assert!(!out.contains("SECRET-TEXT"), "a file elsewhere in the profile: out={out}");
        assert!(out.contains("done"), "out={out} err={err}");
        assert!(!wrote, "wrote into the profile");
        assert!(wrote_allowed, "couldn't write in its own folder: err={err}");
    }

    /// Java in a container: a single-file program (JDK 11+ runs .java directly) reads the allowed folder and not a
    /// file elsewhere in the profile, with the sandbox's own home and temp folder. Needs a JDK in Program Files;
    /// skipped without one. `cargo test --lib sandbox -- --ignored`.
    #[test]
    #[ignore]
    fn java_runs_in_a_container_and_sees_only_what_it_was_allowed() {
        use std::io::Read;
        let roots = ["C:\\Program Files\\Eclipse Adoptium", "C:\\Program Files\\Java", "C:\\Program Files\\Microsoft"];
        let java = roots
            .iter()
            .filter_map(|r| std::fs::read_dir(r).ok())
            .flatten()
            .flatten()
            .map(|e| e.path().join("bin").join("java.exe"))
            .find(|p| p.is_file() && p.parent().is_some_and(|b| b.join("javac.exe").is_file()));
        let Some(java) = java else {
            eprintln!("no JDK in Program Files: skipped");
            return;
        };
        // Outside the profile unless the one-time admin step was done (Java lists every folder above a path).
        let root = std::env::var_os("RESIN_SANDBOX_TEST_DIR").map(std::path::PathBuf::from).unwrap_or_else(std::env::temp_dir);
        let base = root.join(format!("rc-sandbox-java-{}", std::process::id()));
        let allowed = base.join("allowed");
        std::fs::create_dir_all(&allowed).unwrap();
        std::fs::write(allowed.join("open.txt"), "OPEN-TEXT").unwrap();
        std::fs::write(base.join("secret.txt"), "SECRET-TEXT").unwrap();
        let program = format!(
            r#"public class Probe {{ public static void main(String[] a) {{
                for (String f : a) {{ try {{ System.out.println(f + "=" + new String(java.nio.file.Files.readAllBytes(java.nio.file.Path.of(f)))); }}
                catch (Exception e) {{ System.out.println(f + "=DENIED " + e); }} }}
                try {{ java.nio.file.Path t = java.nio.file.Files.createTempFile(java.nio.file.Path.of(System.getProperty("java.io.tmpdir")), "x", ".tmp"); System.out.println("temp=ok"); }}
                catch (Exception e) {{ System.out.println("temp=FAILED " + e); }}
                try {{ System.out.println("real=" + java.nio.file.Path.of(a[0]).toRealPath()); }} catch (Exception e) {{ System.out.println("real=FAILED " + e); }}
                System.out.println("home=" + System.getProperty("user.home"));
            }} }}"#
        );
        std::fs::write(allowed.join("Probe.java"), program).unwrap();
        let plan = super::super::Plan {
            container: "ResinCraft.Game.TestJava".into(),
            read_write: vec![allowed.clone()],
            read_only: vec![],
            home: allowed.join(".sandbox"),
        };
        // Folders above it only an administrator can open (a drive's root, C:\Users): real names aren't checked then.
        let (_, needs) = prepare(&plan).unwrap();
        let real_names = needs.is_empty();
        let mut args = super::super::jvm_args(&plan);
        args.extend([
            allowed.join("Probe.java").display().to_string(),
            allowed.join("open.txt").display().to_string(),
            base.join("secret.txt").display().to_string(),
        ]);
        let mut child = spawn(&plan, &java.display().to_string(), &args, &super::super::env(&plan), &allowed).unwrap();
        let rt = tokio::runtime::Runtime::new().unwrap();
        let code = rt.block_on(child.wait()).unwrap();
        let (mut out, mut err) = (String::new(), String::new());
        child.stdout.take().unwrap().read_to_string(&mut out).unwrap();
        child.stderr.take().unwrap().read_to_string(&mut err).unwrap();
        let _ = std::fs::remove_dir_all(&base);
        let _ = delete_profile("ResinCraft.Game.TestJava");
        assert_eq!(code, 0, "out={out} err={err}");
        assert!(out.contains("open.txt=OPEN-TEXT"), "out={out} err={err}");
        assert!(out.contains("secret.txt=DENIED"), "out={out}");
        assert!(!out.contains("SECRET-TEXT"), "out={out}");
        assert!(out.contains(".sandbox"), "user.home: out={out}");
        assert!(out.contains("temp=ok"), "a temporary file in its own temp folder: out={out}");
        if real_names {
            assert!(out.contains("real=") && !out.contains("real=FAILED"), "a path's real name: out={out}");
        } else {
            eprintln!("without the admin step for {needs:?}: a path's real name isn't checked");
        }
    }

    /// Reading the localhost exemption list (twice: the second answer is the cached one) must not harm the heap,
    /// as freeing it with the wrong call once did. Makes the pool's container profiles. `-- --ignored`.
    #[test]
    #[ignore]
    fn the_localhost_exemption_can_be_read_safely() {
        let first = loopback_ok();
        assert_eq!(loopback_ok(), first);
        let _ = setup_done(&[]);
        // Allocations after it still work.
        let v: Vec<Vec<u8>> = (0..1000).map(|i| vec![i as u8; 1024]).collect();
        assert_eq!(v.len(), 1000);
    }
}
