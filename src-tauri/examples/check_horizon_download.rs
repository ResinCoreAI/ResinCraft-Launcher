//! Checks that Horizon downloads from its own site (network: playhorizon.dev, about 80 MB):
//!   cargo run --example check_horizon_download
//! Horizon's GitHub account is gone, so builds come from dl.playhorizon.dev. This reads the newest build and the
//! Minecraft version it plays, downloads and unpacks this computer's archive (checked against SHA256SUMS), and asks
//! for the newest Horizon launcher the way the Horizon page does. It doesn't prepare the build (Mojang's part).
// The main future is deeper than the compiler's default query limit.
#![recursion_limit = "256"]

use resincraft_lib::core::ctx;
use resincraft_lib::core::events::Task;
use resincraft_lib::core::router::Args;
use resincraft_lib::game::horizon;

#[tokio::main]
async fn main() {
    let dir = std::env::temp_dir().join(format!("resin-horizon-dl-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    ctx::init(dir.clone(), None);
    let mut ok = true;

    let (release, id) = horizon::latest().await.expect("newest build");
    println!("newest build: {id} (Minecraft {})", release.mc);
    let mc = horizon::minecraft().await.expect("Minecraft version");
    println!("a new Horizon instance gets Minecraft {mc}");
    ok &= mc == release.mc;

    let name = horizon::client_archive(std::env::consts::OS, std::env::consts::ARCH).expect("archive for this computer");
    let task = Task::new("Horizon download check", None);
    let unpacked = dir.join("build");
    match horizon::fetch(&release, name, &unpacked, &task).await {
        Ok(()) => {
            let mut found = Vec::new();
            for e in walk(&unpacked) {
                let n = e.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                if ["research-lock.json", "horizon-client.exe", "horizon-client", "horizon-prepare.exe", "horizon-prepare"].contains(&n.as_str()) {
                    found.push(n);
                }
            }
            found.sort();
            println!("downloaded and unpacked {name}: {found:?}");
            ok &= found.iter().any(|n| n == "research-lock.json") && found.iter().any(|n| n.starts_with("horizon-client")) && found.iter().any(|n| n.starts_with("horizon-prepare"));
        }
        Err(e) => {
            println!("download failed: {e:#}");
            ok = false;
        }
    }

    match resincraft_lib::player::horizon::handle("horizon:status", Args::new(vec![])).await {
        Ok(status) => {
            println!("Horizon page status: {status}");
            ok &= status.get("latest").and_then(|v| v.as_str()).is_some_and(|v| !v.is_empty());
        }
        Err(e) => {
            println!("status failed: {e:#}");
            ok = false;
        }
    }

    let _ = std::fs::remove_dir_all(&dir);
    println!("{}", if ok { "PASS" } else { "FAIL" });
    std::process::exit(if ok { 0 } else { 1 });
}

fn walk(dir: &std::path::Path) -> Vec<std::path::PathBuf> {
    let mut out = Vec::new();
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                if out.len() < 10_000 {
                    out.extend(walk(&p));
                }
            } else {
                out.push(p);
            }
        }
    }
    out
}
