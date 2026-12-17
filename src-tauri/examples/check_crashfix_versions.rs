//! Asks Modrinth what the crash fixer offers for a new mod version that refuses another mod's older version:
//!   cargo run --example check_crashfix_versions
//! Fabric's own words from a real crash (Sodium 0.9.4-beta.2 refusing Iris 1.11.7 on Minecraft 26.3); the fix should
//! put Sodium's version before it back (0.9.3), not turn Sodium off (Iris needs it).
// The main future is deeper than the compiler's default query limit.
#![recursion_limit = "256"]

use resincraft_lib::core::{ctx, types::Instance};
use resincraft_lib::game::crashfix;
use serde_json::json;

#[tokio::main]
async fn main() {
    let dir = std::env::temp_dir().join(format!("resin-crashfix-versions-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(dir.join("mods")).unwrap();
    ctx::init(dir.join("data"), None);
    // A jar that says it's Sodium, so the fix knows which file it is.
    let jar = std::fs::File::create(dir.join("mods/sodium-fabric-0.9.4-beta.2+mc26.3.jar")).unwrap();
    let mut z = zip::ZipWriter::new(jar);
    z.start_file("fabric.mod.json", zip::write::SimpleFileOptions::default()).unwrap();
    std::io::Write::write_all(&mut z, br#"{"schemaVersion":1,"id":"sodium","version":"0.9.4-beta.2+mc26.3"}"#).unwrap();
    z.finish().unwrap();
    let inst: Instance = serde_json::from_value(json!({ "id": "x", "name": "X", "mcVersion": "26.3", "loader": "fabric", "color": "#fff", "createdAt": 0 })).unwrap();
    let text = "Incompatible mods found!\n\t - Replace mod 'Sodium' (sodium) 0.9.4-beta.2+mc26.3 with any 0.9.x version that is compatible with:\n\t\t - iris 1.11.7+mc26.3\n\t - Mod 'Sodium' (sodium) 0.9.4-beta.2+mc26.3 is incompatible with version 1.12.0 or earlier of mod 'Iris' (iris), yet a conflicting version is present: 1.11.7+mc26.3!";
    let found = crashfix::diagnose_output(&inst, &dir.join("mods"), text).await;
    let _ = std::fs::remove_dir_all(&dir);
    println!("{}", serde_json::to_string_pretty(&found).unwrap());
    let ok = matches!(found.first().and_then(|p| p.fix.as_ref()), Some(crashfix::Fix::ReplaceMod { version, .. }) if version.contains("0.9.3"));
    println!("{}", if ok { "CRASHFIX VERSIONS CHECK PASSED" } else { "CRASHFIX VERSIONS CHECK FAILED" });
    std::process::exit(if ok { 0 } else { 1 });
}
