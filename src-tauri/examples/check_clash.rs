//! Checks that a mod which can't run with one already installed isn't added (network: Modrinth):
//!   cargo run --example check_clash
//! A Fabric 26.3 instance has Sodium 0.9.4-beta.2, which refuses Iris 1.12.0 or older. Installing Iris (the newest for
//! 26.3 is 1.11.7) must fail with "Iris … doesn't work with Sodium …" and leave no Iris jar behind.
// The main future is deeper than the compiler's default query limit.
#![recursion_limit = "256"]

use resincraft_lib::content::sources;
use resincraft_lib::core::types::{ContentKind, LoaderType, NewInstance};
use resincraft_lib::core::{ctx, instances, paths};

#[tokio::main]
async fn main() {
    let dir = std::env::temp_dir().join(format!("resin-clash-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    ctx::init(dir.clone(), None);
    let inst = instances::create(
        NewInstance { name: "Clash check".into(), mc_version: "26.3".into(), loader: LoaderType::Fabric, loader_version: None, color: None, group: None, library: None },
        |_| {},
    )
    .await
    .expect("instance");
    let mods = paths::game_dir(&inst.id).join("mods");
    std::fs::create_dir_all(&mods).unwrap();
    let mut z = zip::ZipWriter::new(std::fs::File::create(mods.join("sodium-fabric-0.9.4-beta.2+mc26.3.jar")).unwrap());
    z.start_file("fabric.mod.json", zip::write::SimpleFileOptions::default()).unwrap();
    std::io::Write::write_all(&mut z, br#"{"schemaVersion":1,"id":"sodium","name":"Sodium","version":"0.9.4-beta.2+mc26.3","breaks":{"iris":"<=1.12.0"}}"#).unwrap();
    z.finish().unwrap();

    let r = sources::install(&inst.id, "YL57xq9U", ContentKind::Mod, None).await;
    let left: Vec<String> = std::fs::read_dir(&mods).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    println!("install: {r:?}");
    println!("mods folder: {left:?}");
    let refused = r.as_ref().err().map(|e| e.to_string()).is_some_and(|e| e.contains("Iris") && e.contains("Sodium"));
    let no_iris = !left.iter().any(|f| f.to_lowercase().contains("iris"));
    let ok = refused && no_iris && left.len() == 1;
    let _ = std::fs::remove_dir_all(&dir);
    println!("{}", if ok { "CLASH CHECK PASSED" } else { "CLASH CHECK FAILED" });
    std::process::exit(if ok { 0 } else { 1 });
}
