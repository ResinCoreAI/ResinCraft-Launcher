//! One test per rule, from short crash report and log samples in testdata/ (written for these tests, in the shape
//! Minecraft, the loaders and Java write them).

use std::io::Write;

use super::*;

fn inst(mc: &str, loader: &str) -> Instance {
    serde_json::from_value(json!({ "id": "x", "name": "X", "mcVersion": mc, "loader": loader, "loaderVersion": "1", "color": "#fff", "createdAt": 0 })).unwrap()
}

/// A temp game folder with a mods folder.
struct Game(PathBuf);

impl Game {
    fn new(name: &str) -> Game {
        let dir = std::env::temp_dir().join(format!("rc-crashfix-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("mods")).unwrap();
        Game(dir)
    }
    fn mods(&self) -> PathBuf {
        self.0.join("mods")
    }
    /// A Fabric mod jar.
    fn fabric(&self, file: &str, id: &str, name: &str, version: &str) {
        let mut z = zip::ZipWriter::new(std::fs::File::create(self.mods().join(file)).unwrap());
        z.start_file("fabric.mod.json", zip::write::SimpleFileOptions::default()).unwrap();
        write!(z, r#"{{"schemaVersion":1,"id":"{id}","name":"{name}","version":"{version}"}}"#).unwrap();
        z.start_file(format!("{id}.mixins.json"), zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(b"{}").unwrap();
        z.finish().unwrap();
    }
    /// A Forge mod jar.
    fn forge(&self, file: &str, id: &str, name: &str) {
        let mut z = zip::ZipWriter::new(std::fs::File::create(self.mods().join(file)).unwrap());
        z.start_file("META-INF/mods.toml", zip::write::SimpleFileOptions::default()).unwrap();
        write!(z, "modLoader=\"javafml\"\n[[mods]]\nmodId=\"{id}\"\nversion=\"1.0\"\ndisplayName=\"{name}\"\n").unwrap();
        z.finish().unwrap();
    }
    fn write(&self, rel: &str, text: &[u8]) {
        let p = self.0.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, text).unwrap();
    }
}

impl Drop for Game {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn sample(name: &str) -> String {
    std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/game/crashfix/testdata").join(name)).unwrap()
}

/// What the rules find. `report` and `hs_err` are a crash report and Java's crash file, also part of the text.
async fn run(inst: &Instance, game: &Game, text: &str, report: Option<&str>, hs_err: Option<&str>, exit: Option<i32>, env: Env) -> Vec<Problem> {
    let jars = scan::scan(&game.mods());
    let mut all = text.to_string();
    for t in [report, hs_err].into_iter().flatten() {
        all.push('\n');
        all.push_str(t);
    }
    let all = plain_text(&all);
    let env = Env { mc_java: if env.mc_java == 0 { java_by_version(&inst.mc_version) } else { env.mc_java }, ..env };
    problems(&Facts { inst, text: &all, report, hs_err, exit, jars: &jars, game: &game.0, env }).await
}

async fn log(inst: &Instance, game: &Game, name: &str) -> Vec<Problem> {
    run(inst, game, &sample(name), None, None, None, Env::default()).await
}

fn keys(problems: &[Problem]) -> Vec<&str> {
    problems.iter().map(|p| p.title.key.as_str()).collect()
}

fn fixes(problems: &[Problem]) -> Vec<Fix> {
    problems.iter().filter_map(|p| p.fix.clone()).collect()
}

// ---- Java ----

#[tokio::test]
async fn a_mod_for_a_newer_java_gets_that_java() {
    let g = Game::new("java");
    let p = log(&inst("1.20.1", "fabric"), &g, "java_class_version.log").await;
    assert_eq!(keys(&p), ["crash.java"]);
    assert_eq!(p[0].title.text, "This needs Java 21 or newer");
    assert_eq!(p[0].detail.as_ref().unwrap().key, "crash.javaHint");
    assert_eq!(fixes(&p), [Fix::Java { major: 21 }]);
    assert_eq!(serde_json::to_value(Fix::Java { major: 21 }).unwrap(), json!({ "kind": "java", "major": 21 }));
}

#[tokio::test]
async fn old_forge_on_a_new_java_goes_back_to_java_8() {
    let g = Game::new("javanew");
    let p = run(&inst("1.12.2", "forge"), &g, &sample("java_too_new.log"), None, None, Some(1), Env { own_java: true, ..Default::default() }).await;
    assert_eq!(keys(&p), ["crashfix.javaTooNew"]);
    assert_eq!(fixes(&p), [Fix::Java { major: 8 }]);
    // ASM in an old loader can't read a newer Java's classes: Minecraft's own Java.
    let p = log(&inst("1.18.2", "forge"), &g, "java_too_new.log").await;
    assert_eq!(fixes(&p), [Fix::Java { major: 8 }]);
    let asm = run(&inst("1.18.2", "forge"), &g, "java.lang.IllegalArgumentException: Unsupported class file major version 65", None, None, None, Env::default()).await;
    assert_eq!(fixes(&asm), [Fix::Java { major: 17 }]);
}

#[tokio::test]
async fn java_arguments_java_refuses_are_taken_away() {
    let g = Game::new("jvm");
    let mut i = inst("1.20.1", "vanilla");
    i.jvm_args = Some("-XX:+UseZGCC -Xss2m".into());
    let p = log(&i, &g, "jvm_args.log").await;
    assert_eq!(keys(&p), ["crashfix.jvmArgs"]);
    assert_eq!(fixes(&p), [Fix::ClearJvmArgs]);
    // Not in the instance's own arguments: an option this Java is too old for.
    let p = run(&inst("1.20.1", "vanilla"), &g, "Unrecognized option: --add-opens\nError: Could not create the Java Virtual Machine.", None, None, None, Env::default()).await;
    assert_eq!(keys(&p), ["crashfix.javaTooOld"]);
    assert_eq!(fixes(&p), [Fix::Java { major: 17 }]);
}

// ---- Memory ----

#[tokio::test]
async fn out_of_memory_gives_more_memory_or_lighter_settings() {
    let g = Game::new("oom");
    let p = run(&inst("1.20.1", "forge"), &g, &sample("oom.log"), None, None, Some(-1), Env { now_mb: 2048, total_mb: 16384, ..Default::default() }).await;
    assert_eq!(keys(&p), ["crash.memory"]);
    assert_eq!(fixes(&p), [Fix::Memory { mb: 3072 }]);
    // Already the most this PC can give.
    let p = run(&inst("1.20.1", "forge"), &g, &sample("oom.log"), None, None, Some(-1), Env { now_mb: 4096, total_mb: 4096, ..Default::default() }).await;
    assert_eq!(fixes(&p), [Fix::LowEnd]);
}

#[tokio::test]
async fn a_heap_too_small_to_start_gets_more() {
    let g = Game::new("tinyheap");
    let p = run(&inst("1.20.1", "vanilla"), &g, "SurvivorRatio (32) must be less than or equal to ergonomic SurvivorRatio maximum (8)
Error: Could not create the Java Virtual Machine.", None, None, Some(1), Env { now_mb: 64, total_mb: 16384, ..Default::default() }).await;
    assert_eq!(keys(&p), ["crash.memory"]);
    assert!(matches!(fixes(&p)[..], [Fix::Memory { mb }] if mb >= 1024), "{:?}", fixes(&p));
}

#[tokio::test]
async fn no_room_for_the_heap_gives_less_memory() {
    let g = Game::new("noroom");
    let p = run(&inst("1.20.1", "forge"), &g, &sample("no_room.log"), None, None, Some(1), Env { now_mb: 8192, total_mb: 8192, free_mb: 2000, ..Default::default() }).await;
    assert_eq!(keys(&p), ["crash.noRoom"]);
    assert!(matches!(fixes(&p)[..], [Fix::Memory { mb }] if mb < 8192), "{:?}", fixes(&p));
    // A Java picked by hand may be 32-bit: back to the right one.
    let p = run(&inst("1.20.1", "forge"), &g, &sample("no_room.log"), None, None, Some(1), Env { now_mb: 8192, total_mb: 8192, own_java: true, ..Default::default() }).await;
    assert_eq!(fixes(&p), [Fix::Java { major: 17 }]);
}

// ---- Mods ----

#[tokio::test]
async fn fabric_missing_mods_are_installed_by_name() {
    let g = Game::new("fabmissing");
    g.fabric("sodium-extra.jar", "sodium-extra", "Sodium Extra", "0.5.1");
    let p = log(&inst("1.20.1", "fabric"), &g, "fabric_missing.log").await;
    assert_eq!(keys(&p), ["crash.missingMod", "crash.missingMod", "crash.missingMod"]);
    assert_eq!(p[1].title.text, "Zoomify needs Fabric API, which isn't installed");
    assert_eq!(
        fixes(&p),
        [
            Fix::InstallMod { project_id: "mr-sodium".into(), name: "sodium".into() },
            Fix::InstallMod { project_id: "mr-fabric-api".into(), name: "Fabric API".into() },
            // Fabric Loader 0.20 names the missing mod by id alone.
            Fix::InstallMod { project_id: "mr-cloth-config".into(), name: "cloth-config".into() },
        ]
    );
}

#[tokio::test]
async fn forge_missing_and_too_old_dependencies() {
    let g = Game::new("forgemissing");
    g.forge("mowzies.jar", "mowziesmobs", "Mowzie's Mobs");
    g.forge("curios.jar", "curios", "Curios API");
    let p = log(&inst("1.20.1", "forge"), &g, "forge_missing.log").await;
    assert_eq!(keys(&p), ["crash.missingMod", "crash.modTooOld"]);
    assert_eq!(p[0].title.text, "Mowzie's Mobs needs geckolib, which isn't installed");
    assert_eq!(p[1].title.text, "Mowzie's Mobs needs Curios API [5.4,), and this instance has 5.1.0");
    assert_eq!(fixes(&p), [Fix::InstallMod { project_id: "mr-geckolib".into(), name: "geckolib".into() }]);
}

#[tokio::test]
async fn neoforge_and_old_forge_missing_dependencies() {
    let g = Game::new("neomissing");
    let p = log(&inst("1.21.1", "neoforge"), &g, "neoforge_missing.log").await;
    assert_eq!(keys(&p), ["crash.missingMod"]);
    assert_eq!(p[0].title.text, "Create needs ponder, which isn't installed");
    let p = log(&inst("1.12.2", "forge"), &g, "legacy_missing.log").await;
    assert_eq!(fixes(&p), [Fix::InstallMod { project_id: "mr-jei".into(), name: "jei".into() }]);
}

#[tokio::test]
async fn a_mod_for_another_minecraft_version_goes_off() {
    let g = Game::new("wrongmc");
    g.fabric("btp-1.9.0.jar", "betterthirdperson", "Better Third Person", "1.9.0");
    let p = log(&inst("1.21.1", "fabric"), &g, "fabric_wrong_minecraft.log").await;
    assert_eq!(keys(&p), ["crashfix.wrongMinecraft"]);
    assert_eq!(fixes(&p), [Fix::DisableMod { file: "btp-1.9.0.jar".into() }]);
}

#[tokio::test]
async fn a_mod_that_needs_a_newer_forge_updates_it() {
    let g = Game::new("forgever");
    g.forge("create.jar", "create", "Create");
    let p = log(&inst("1.20.1", "forge"), &g, "forge_loader_version.log").await;
    assert_eq!(p[0].title.text, "Create needs Forge [47.2.6,), and this instance has 47.1.0");
    assert_eq!(fixes(&p), [Fix::UpdateLoader { loader: "Forge".into(), needs: "[47.2.6,)".into() }]);
}

#[tokio::test]
async fn two_mods_that_clash_turn_one_off() {
    let g = Game::new("clash");
    g.fabric("iris.jar", "iris", "Iris", "1.7.0");
    let p = log(&inst("1.20.1", "fabric"), &g, "fabric_incompatible.log").await;
    assert_eq!(keys(&p), ["crash.incompatible"]);
    assert_eq!(fixes(&p), [Fix::DisableMod { file: "iris.jar".into() }]);
}

#[tokio::test]
async fn a_failed_mixin_is_traced_to_its_mod_by_config() {
    let g = Game::new("mixin");
    g.fabric("better-clouds.jar", "betterclouds", "Better Clouds", "1.3");
    g.fabric("sodium.jar", "sodium", "Sodium", "0.5.11");
    let p = log(&inst("1.20.1", "fabric"), &g, "mixin_unknown.log").await;
    assert_eq!(keys(&p), ["crashfix.mixin"]);
    assert_eq!(p[0].title.text, "Better Clouds couldn't change Minecraft's code (a mixin failed)");
    assert_eq!(fixes(&p), [Fix::DisableMod { file: "better-clouds.jar".into() }]);
}

#[tokio::test]
async fn duplicate_mods_keep_the_newest() {
    let g = Game::new("dup");
    g.fabric("sodium-0.5.8.jar", "sodium", "Sodium", "0.5.8");
    g.fabric("sodium-0.5.11.jar", "sodium", "Sodium", "0.5.11");
    let p = run(&inst("1.20.1", "fabric"), &g, "Mod resolution failed\n\t - Mod sodium is provided by multiple files", None, None, Some(1), Env::default()).await;
    assert_eq!(keys(&p), ["crashfix.duplicate"]);
    assert_eq!(fixes(&p), [Fix::DisableMod { file: "sodium-0.5.8.jar".into() }]);
}

#[tokio::test]
async fn a_mod_for_another_loader_goes_off_unless_connector_runs_it() {
    let g = Game::new("loaderjar");
    g.forge("jei-forge.jar", "jei", "Just Enough Items");
    g.fabric("sodium.jar", "sodium", "Sodium", "0.5.11");
    let p = run(&inst("1.20.1", "fabric"), &g, "", None, None, Some(1), Env::default()).await;
    assert_eq!(keys(&p), ["crashfix.wrongLoader"]);
    assert_eq!(p[0].title.text, "Just Enough Items is a Forge mod, and this instance uses Fabric");
    assert_eq!(fixes(&p), [Fix::DisableMod { file: "jei-forge.jar".into() }]);
    // NeoForge with Sinytra Connector runs Fabric mods.
    let g = Game::new("connector");
    g.fabric("sodium.jar", "sodium", "Sodium", "0.5.11");
    g.forge("connector.jar", "connector", "Connector");
    assert!(run(&inst("1.20.1", "neoforge"), &g, "", None, None, Some(1), Env::default()).await.is_empty());
}

#[tokio::test]
async fn optifine_with_sodium_turns_optifine_off() {
    let g = Game::new("optifine");
    g.fabric("sodium.jar", "sodium", "Sodium", "0.5.11");
    let mut z = zip::ZipWriter::new(std::fs::File::create(g.mods().join("OptiFine_1.20.1_HD_U_I6.jar")).unwrap());
    z.start_file("net/optifine/Config.class", zip::write::SimpleFileOptions::default()).unwrap();
    z.finish().unwrap();
    let p = run(&inst("1.20.1", "fabric"), &g, "", None, None, Some(1), Env::default()).await;
    assert_eq!(keys(&p), ["crashfix.optifine"]);
    assert_eq!(fixes(&p), [Fix::DisableMod { file: "OptiFine_1.20.1_HD_U_I6.jar".into() }]);
}

#[tokio::test]
async fn a_damaged_mod_file_goes_off() {
    let g = Game::new("brokenmod");
    let p = log(&inst("1.20.1", "forge"), &g, "corrupt_mod.log").await;
    assert_eq!(keys(&p), ["crashfix.brokenMod"]);
    assert_eq!(fixes(&p), [Fix::DisableMod { file: "create-1.20.1-0.5.1.f.jar".into() }]);
}

#[tokio::test]
async fn the_crash_reports_suspected_mod_is_named_when_nothing_else_is() {
    let g = Game::new("suspected");
    g.forge("fancyhud.jar", "fancyhud", "Fancy HUD");
    let report = sample("suspected_mods.txt");
    let p = run(&inst("1.20.1", "forge"), &g, "", Some(&report), None, Some(-1), Env::default()).await;
    assert_eq!(keys(&p), ["crashfix.suspected"]);
    assert_eq!(fixes(&p), [Fix::DisableMod { file: "fancyhud.jar".into() }]);
}

// ---- Files ----

#[tokio::test]
async fn a_broken_config_file_is_moved_aside() {
    let g = Game::new("config");
    g.forge("jei.jar", "jei", "Just Enough Items");
    g.write("config/jei/jei-client.toml", &[0; 64]);
    let p = log(&inst("1.20.1", "forge"), &g, "config_forge.log").await;
    assert_eq!(keys(&p), ["crashfix.configOf"]);
    assert_eq!(p[0].title.text, "Just Enough Items's settings file jei-client.toml is broken");
    assert_eq!(fixes(&p), [Fix::ResetFile { path: "config/jei/jei-client.toml".into() }]);
    // Zero-byte files found by looking, when the log only says a TOML file couldn't be read.
    let zeroed = zeroed_files(&g.0);
    assert_eq!(zeroed, ["config/jei/jei-client.toml"]);
    let p = run(&inst("1.20.1", "forge"), &g, "ParsingException: Not enough data available", None, None, Some(1), Env { zeroed, ..Default::default() }).await;
    assert_eq!(fixes(&p), [Fix::ResetFile { path: "config/jei/jei-client.toml".into() }]);
    // Only settings files may be moved.
    assert!(resettable("config/jei/jei-client.toml") && resettable("options.txt") && resettable("saves/W/serverconfig/forge-server.toml"));
    assert!(!resettable("mods/a.jar") && !resettable("../x.toml") && !resettable("C:/x/config/a.toml") && !resettable("saves/W/level.dat"));
}

#[tokio::test]
async fn damaged_game_files_are_checked_again() {
    let g = Game::new("files");
    let p = log(&inst("1.20.1", "fabric"), &g, "corrupt_library.log").await;
    assert_eq!(keys(&p), ["crashfix.brokenFiles"]);
    assert_eq!(fixes(&p), [Fix::Reverify]);
    let p = run(&inst("1.20.1", "fabric"), &g, "Error: Could not find or load main class net.minecraft.client.main.Main", None, None, Some(1), Env::default()).await;
    assert_eq!(fixes(&p), [Fix::Reverify]);
    let p = run(&inst("1.20.1", "vanilla"), &g, "java.io.FileNotFoundException: C:\\ResinCraft\\assets\\indexes\\5.json (The system cannot find the file specified)", None, None, Some(1), Env::default()).await;
    assert_eq!(fixes(&p), [Fix::Reverify]);
}

// ---- Graphics ----

#[tokio::test]
async fn a_shader_pack_that_crashes_turns_shaders_off() {
    let g = Game::new("shaders");
    g.write("config/iris.properties", b"shaderPack=Complementary.zip\nenableShaders=true\n");
    let on = shaders_on(&g.0);
    assert_eq!(on, ["config/iris.properties"]);
    let p = run(&inst("1.20.1", "fabric"), &g, &sample("shader_iris.log"), None, None, Some(-1), Env { shaders_on: on, ..Default::default() }).await;
    assert_eq!(keys(&p), ["crashfix.shaders"]);
    assert_eq!(fixes(&p), [Fix::ShadersOff]);
    // Shaders already off: not the cause.
    assert!(run(&inst("1.20.1", "fabric"), &g, &sample("shader_iris.log"), None, None, Some(-1), Env::default()).await.is_empty());
}

#[tokio::test]
async fn lwjgls_start_crash_is_unpacked_again() {
    let g = Game::new("lwjgl");
    // Java's crash file points at lwjgl.dll.
    let hs = sample("hs_err_lwjgl.log");
    let p = run(&inst("1.18.2", "forge"), &g, "", None, Some(&hs), Some(-1073741819), Env::default()).await;
    assert_eq!(keys(&p), ["crashfix.lwjgl"]);
    assert_eq!(fixes(&p), [Fix::Natives]);
    // No crash file and no report, only the exit code: the same crash on 1.13–1.21.x.
    let p = run(&inst("1.20.1", "forge"), &g, "[main/INFO]: Loading 212 mods", None, None, Some(-1073741819), Env { natives_unfixed: true, ..Default::default() }).await;
    assert_eq!((keys(&p), p[0].detail.as_ref().unwrap().key.as_str()), (vec!["crashfix.lwjgl"], "crashfix.lwjglHint"));
    // Not on 1.12.2, which has LWJGL 2: the exit code is explained instead.
    assert!(run(&inst("1.12.2", "forge"), &g, "", None, None, Some(-1073741819), Env::default()).await.is_empty());
    assert_eq!(explain_exit(Some(-1073741819), false).unwrap().key, "crashfix.exitAccess");
}

#[tokio::test]
async fn graphics_driver_crashes_offer_lighter_settings() {
    let g = Game::new("driver");
    let hs = sample("hs_err_nvidia.log");
    let p = run(&inst("1.20.1", "fabric"), &g, "", None, Some(&hs), Some(-1073741819), Env::default()).await;
    assert_eq!(keys(&p), ["crash.driver"]);
    assert_eq!(fixes(&p), [Fix::LowEnd]);
    // With shaders on, shaders go off instead.
    let p = run(&inst("1.20.1", "fabric"), &g, "", None, Some(&hs), Some(-1073741819), Env { shaders_on: vec!["optionsshaders.txt".into()], ..Default::default() }).await;
    assert_eq!(fixes(&p), [Fix::ShadersOff]);
    // A driver without OpenGL 3.2: explained, nothing to switch.
    let p = log(&inst("1.20.1", "vanilla"), &g, "glfw_no_opengl.log").await;
    assert_eq!(keys(&p), ["crashfix.noOpenGl"]);
}

#[tokio::test]
async fn an_intel_driver_crash_offers_lighter_settings_and_reads_java_crash_files() {
    let g = Game::new("intel");
    let since = SystemTime::now() - std::time::Duration::from_secs(5);
    g.write("hs_err_pid4242.log", b"#  EXCEPTION_ACCESS_VIOLATION (0xc0000005)\n# Problematic frame:\n# C  [ig9icd64.dll+0x2c3d4e]\n");
    let text = java_error_file(&g.0, since).unwrap();
    let p = run(&inst("1.12.2", "forge"), &g, "", None, Some(&text), None, Env::default()).await;
    assert_eq!(keys(&p), ["crash.intelDriver"]);
    assert_eq!(fixes(&p), [Fix::LowEnd]);
    assert_eq!(serde_json::to_value(Fix::LowEnd).unwrap(), json!({ "kind": "lowEnd" }));
    // An older crash file is someone else's.
    assert!(java_error_file(&g.0, SystemTime::now() + std::time::Duration::from_secs(60)).is_none());
}

// ---- In the world ----

#[tokio::test]
async fn a_crash_in_the_world_names_the_mod_behind_it() {
    let g = Game::new("ticking");
    g.forge("alexsmobs.jar", "alexsmobs", "Alex's Mobs");
    let report = sample("ticking_entity.txt");
    let p = run(&inst("1.20.1", "forge"), &g, "", Some(&report), None, Some(-1), Env::default()).await;
    assert_eq!(keys(&p), ["crashfix.ticking"]);
    assert_eq!(p[0].title.text, "alexsmobs:crow in your world crashes the game");
    assert!(p[0].detail.as_ref().unwrap().text.contains("Alex's Mobs"));
    // Turning a mod with things in the world off isn't offered: it would take them out of the world.
    assert!(fixes(&p).is_empty());
}

// ---- Older rules, kept ----

#[test]
fn reads_a_mod_that_needs_a_newer_loader() {
    let p = patterns();
    let fabric = "\t - Mod 'Controlify' (controlify) 3.0.1+lts+1.21.1-fabric requires version 0.18.0 or later of mod 'Fabric Loader' (fabricloader), but only the wrong version is present: 0.16.5!
\t - Mod 'YetAnotherConfigLib' (yet_another_config_lib_v3) 3.8.2+1.21.1-fabric requires version 0.17.0 or later of mod 'Fabric Loader' (fabricloader), but only the wrong version is present: 0.16.5!
\t - Mod 'Iris' (iris) 1.8.0 requires version 0.6.0 or later of mod 'Sodium' (sodium), but only the wrong version is present: 0.5.11!";
    let found: Vec<(String, String, String, String)> = p.fabric_wrong_version.captures_iter(fabric).map(|c| (c["who"].to_string(), c["id"].to_string(), c["want"].to_string(), c["have"].to_string())).collect();
    assert_eq!(
        found,
        [
            ("Controlify".into(), "fabricloader".into(), "0.18.0 or later".into(), "0.16.5".into()),
            ("YetAnotherConfigLib".into(), "fabricloader".into(), "0.17.0 or later".into(), "0.16.5".into()),
            ("Iris".into(), "sodium".into(), "0.6.0 or later".into(), "0.5.11".into()),
        ]
    );
    // Not mistaken for a missing mod.
    assert!(p.fabric_missing.captures(fabric).is_none());
    assert!(loader_gave_up("Incompatible mods found!"));
}

#[tokio::test]
async fn a_newer_loader_is_offered_once_and_other_mods_get_a_hint() {
    let g = Game::new("loader");
    let console = [
        "Incompatible mods found!",
        "\t - Mod 'Controlify' (controlify) 3.0.1+lts+1.21.1-fabric requires version 0.18.0 or later of mod 'Fabric Loader' (fabricloader), but only the wrong version is present: 0.16.5!",
        "\t - Mod 'YetAnotherConfigLib' (yet_another_config_lib_v3) 3.8.2+1.21.1-fabric requires version 0.17.0 or later of mod 'Fabric Loader' (fabricloader), but only the wrong version is present: 0.16.5!",
    ];
    let p = run(&inst("1.21.1", "fabric"), &g, &console.join("\n"), None, None, None, Env::default()).await;
    assert_eq!(fixes(&p), [Fix::UpdateLoader { loader: "Fabric Loader".into(), needs: "0.18.0 or later".into() }]);
    assert_eq!(serde_json::to_value(&fixes(&p)[0]).unwrap()["kind"], "updateLoader");
}

#[test]
fn reads_low_end_crashes() {
    let p = patterns();
    for t in ["java.lang.OutOfMemoryError: Java heap space", "Exception in thread \"Server thread\" java.lang.OutOfMemoryError: GC overhead limit exceeded"] {
        assert!(p.out_of_memory.is_match(t), "{t}");
    }
    for t in [
        "Error occurred during initialization of VM\nCould not reserve enough space for 4194304KB object heap",
        "Could not reserve enough space for object heap",
        "# There is insufficient memory for the Java Runtime Environment to continue.\n# Native memory allocation (mmap) failed to map 5767168000 bytes for committing reserved memory.",
        "# Native memory allocation (malloc) failed to allocate 32744 bytes for ChunkPool::allocate",
    ] {
        assert!(p.no_room.is_match(t), "{t}");
    }
    assert!(!p.no_room.is_match("java.lang.OutOfMemoryError: Java heap space"));
    for dll in ["ig75icd64.dll", "ig7icd32.dll", "igxelpicd64.dll", "IG4ICD64.DLL"] {
        assert!(p.intel_driver.is_match(&format!("C  [{dll}+0x1]")), "{dll}");
    }
    assert!(!p.intel_driver.is_match("C  [nvoglv64.dll+0x1]"));
}

#[test]
fn reads_fabric_and_forge_messages() {
    let p = patterns();
    let java = "java.lang.UnsupportedClassVersionError: net/fabricmc/x has been compiled by a more recent version of the Java Runtime (class file version 65.0), this version of the Java Runtime only recognizes class file versions up to 61.0";
    assert_eq!(&p.class_version.captures(java).unwrap()["v"], "65");
    let mixin = "org.spongepowered.asm.mixin.transformer.throwables.MixinTransformerError: An unexpected critical error was encountered\nCaused by: org.spongepowered.asm.mixin.throwables.MixinApplyError: Mixin [sodium.mixins.json:core.MixinWindow] from mod sodium failed";
    let c = p.mixin_mod.captures(mixin).unwrap();
    assert_eq!(c.name("b").or(c.name("d")).unwrap().as_str(), "sodium");
    let entry = "java.lang.RuntimeException: Could not execute entrypoint stage 'preLaunch' due to errors, provided by 'sodium' at 'net.caffeinemc.mods.sodium.fabric.SodiumPreLaunch'!";
    assert_eq!(&p.entrypoint.captures(entry).unwrap()["id"], "sodium");
    let entry2 = "Caused by: net.fabricmc.loader.api.EntrypointException: Exception while loading entries for entrypoint 'preLaunch' provided by 'sodium'";
    assert_eq!(&p.entrypoint.captures(entry2).unwrap()["id"], "sodium");
    let ranged = "\t - Mod 'Sodium' (sodium) 0.9.4-beta.2+mc26.3 is incompatible with version 1.12.0 or earlier of mod 'Iris' (iris), yet a conflicting version is present: 1.11.7+mc26.3!";
    let c = p.fabric_incompatible.captures(ranged).unwrap();
    assert_eq!((&c["whoid"], &c["whover"], &c["range"], c["other"].trim()), ("sodium", "0.9.4-beta.2+mc26.3", "1.12.0 or earlier", "Iris"));
}

#[test]
fn versions_are_shown_plain() {
    assert_eq!(plain_version("mc26.3-0.9.3-fabric"), "0.9.3");
    assert_eq!(plain_version("0.9.4-beta.2+mc26.3"), "0.9.4-beta.2");
    assert_eq!(plain_version("mc26.3-0.9.4-beta.2-fabric"), "0.9.4-beta.2");
    assert_eq!(plain_version("1.11.7-mc26.3"), "1.11.7");
    assert_eq!(plain_version("3.0.10"), "3.0.10");
    assert_eq!(plain_version("fabric"), "fabric");
}

#[test]
fn the_version_before_is_picked() {
    let v = |n: &str, kind: &str| crate::core::types::ProjectVersion {
        id: n.into(),
        name: n.into(),
        version_number: n.into(),
        game_versions: vec![],
        loaders: vec![],
        kind: kind.into(),
        published: String::new(),
        downloads: 0,
    };
    let list = [v("mc26.3-0.9.4-beta.2-fabric", "beta"), v("mc26.3-0.9.4-beta.1-fabric", "beta"), v("mc26.3-0.9.3-fabric", "release"), v("mc26.3-0.9.3-beta.5-fabric", "beta")];
    assert_eq!(before(&list, "0.9.4-beta.2+mc26.3").unwrap().version_number, "mc26.3-0.9.3-fabric");
    assert_eq!(before(&list[..2], "0.9.4-beta.2+mc26.3").unwrap().version_number, "mc26.3-0.9.4-beta.1-fabric");
    let plain = [v("1.2.0", "release"), v("1.1.9", "release")];
    assert_eq!(before(&plain, "1.2.0").unwrap().version_number, "1.1.9");
    assert_eq!(before(&list, "0.9.3+mc26.3").unwrap().version_number, "mc26.3-0.9.3-beta.5-fabric");
    assert!(before(&list, "0.8.0").is_none());
    assert!(before(&plain, "1.1.9").is_none());
}

#[test]
fn java_versions_by_minecraft() {
    assert_eq!([java_by_version("1.12.2"), java_by_version("1.16.5"), java_by_version("1.17.1"), java_by_version("1.18.2"), java_by_version("1.20.4"), java_by_version("1.20.5"), java_by_version("1.21.1")], [8, 8, 16, 17, 17, 21, 21]);
}

#[test]
fn the_version_another_mod_wants_is_picked() {
    use crate::core::types::ProjectVersion;
    let v = |id: &str, number: &str, kind: &str| ProjectVersion {
        id: id.into(),
        name: number.into(),
        version_number: number.into(),
        game_versions: vec![],
        loaders: vec![],
        kind: kind.into(),
        published: String::new(),
        downloads: 0,
    };
    // Newest first, as Modrinth lists them; Modrinth's numbers wrap the mod's own.
    let list = vec![v("a", "mc1.20.1-0.6.0-beta.1-fabric", "beta"), v("b", "mc1.20.1-0.5.11-fabric", "release"), v("c", "mc1.20.1-0.5.8-fabric", "release"), v("d", "0.4.10+mc1.20.1", "release")];
    // Too new for the mod that needs it: back to the newest 0.5.
    let r = range::Range::parse("0.5.x").unwrap();
    assert_eq!(fitting(&list, &r, "0.6.0-beta.1").map(|v| v.id.as_str()), Some("b"));
    // Too old: up to the newest release that fits, not the beta.
    let r = range::Range::parse("[0.5,)").unwrap();
    assert_eq!(fitting(&list, &r, "0.4.10").map(|v| v.id.as_str()), Some("b"));
    // Only a beta fits.
    let r = range::Range::parse("0.6.0-beta.1 or later").unwrap();
    assert_eq!(fitting(&list, &r, "0.5.11").map(|v| v.id.as_str()), Some("a"));
    // Nothing fits but what's there.
    let r = range::Range::parse("0.4.10").unwrap();
    assert!(fitting(&list, &r, "0.4.10+mc1.20.1").is_none());
}
