//! Settings → VR players on servers (server/plugins.rs `vr_set`), without starting them (no EULA is accepted):
//!   RESIN_DATA_DIR=<folder outside AppData> cargo run --example check_servervr -- [--mc 1.21.1] [fabric paper …]
//! Each server is created, VR players are switched on (a mod server must get Resin VR or Vivecraft in mods/, a plugin
//! server Vivecraft Spigot Extension in plugins/), then off again (the jar must be gone).
// The main future is deeper than the compiler's default query limit.
#![recursion_limit = "256"]

use anyhow::{anyhow, Result};
use resincraft_lib::core::types::{NewServer, ServerKind};
use resincraft_lib::core::ctx;
use resincraft_lib::server::{create, plugins, store};
use serde_json::Value;

#[tokio::main]
async fn main() {
    let code = match run().await {
        Ok(true) => {
            println!("CHECK PASSED");
            0
        }
        Ok(false) => {
            println!("CHECK FAILED");
            1
        }
        Err(e) => {
            eprintln!("CHECK FAILED: {e:#}");
            1
        }
    };
    std::process::exit(code);
}

fn jars(dir: &std::path::Path) -> Vec<String> {
    std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.ends_with(".jar") || n.ends_with(".jar.disabled"))
        .collect()
}

async fn run() -> Result<bool> {
    let data_dir = std::env::var_os("RESIN_DATA_DIR").map(Into::into).ok_or_else(|| anyhow!("set RESIN_DATA_DIR to a test folder"))?;
    std::fs::create_dir_all(&data_dir)?;
    ctx::init(data_dir, None);
    let mut argv: Vec<String> = std::env::args().skip(1).collect();
    let mut mc = "1.21.1".to_string();
    if let Some(i) = argv.iter().position(|a| a == "--mc") {
        mc = argv.get(i + 1).cloned().ok_or_else(|| anyhow!("--mc needs a version"))?;
        argv.drain(i..=i + 1);
    }
    if argv.is_empty() {
        argv = vec!["fabric".into(), "paper".into()];
    }
    let mut all = true;
    for kind in argv {
        let k: ServerKind = serde_json::from_value(Value::String(kind.clone()))?;
        println!("== {kind} {mc}");
        let made = create::create(NewServer { name: format!("VR check {kind}"), kind: Some(k), mc_version: Some(mc.clone()), loader_version: None, memory_mb: None, storage_limit_mb: None, cpu_limit_percent: None, port: None, source: None, library: None }).await?;
        let id = made.server.meta.id.clone();
        let dir = store::dir(&id)?;
        let folder = dir.join(if k.loader().is_some() { "mods" } else { "plugins" });
        let before = plugins::vr_status(&id).await?;
        println!("  status before: {before}");
        plugins::vr_set(&id, true).await?;
        let on = plugins::vr_status(&id).await?;
        let files = jars(&folder);
        println!("  status on: {on}");
        println!("  {}: {files:?}", folder.file_name().unwrap_or_default().to_string_lossy());
        let want: &[&str] = if k.loader().is_some() { &["resinvr", "vivecraft"] } else { &["vivecraft", "vse"] };
        let got = files.iter().any(|f| {
            let f = f.to_lowercase();
            want.iter().any(|w| f.contains(w))
        });
        let ok_on = on["enabled"] == true && got;
        println!("  {} VR players on: the jar is there", if ok_on { "ok  " } else { "FAIL" });
        plugins::vr_set(&id, false).await?;
        let off = plugins::vr_status(&id).await?;
        let left = jars(&folder);
        let ok_off = off["installed"] == false && !left.iter().any(|f| want.iter().any(|w| f.to_lowercase().contains(w)));
        println!("  {} VR players off: the jar is gone ({left:?})", if ok_off { "ok  " } else { "FAIL" });
        all &= ok_on && ok_off;
        let _ = std::fs::remove_dir_all(&dir);
    }
    Ok(all)
}
