//! Horizon (playhorizon.dev), a Rust rewrite of the Minecraft: Java Edition client. Its own launcher picks a Horizon
//! version, prepares it from the player's Minecraft files and starts it, so this only downloads that launcher from
//! Horizon's download site into the data folder and opens it. Its GitHub account (horizon-rust) was gone on
//! 2026-12-03; playhorizon.dev links each launcher build on dl.playhorizon.dev, with a SHA256SUMS beside it. It isn't an instance: the game runs outside ResinCraft.

use std::path::{Path, PathBuf};

use anyhow::{anyhow, bail, Result};
use serde::Serialize;
use serde_json::Value;

use crate::core::events::Task;
use crate::core::net::{download_all, fetch_text, DownloadItem, Hash};
use crate::core::paths;
use crate::core::router::{done, json};
use crate::core::Args;
use crate::server::installers::{make_executable, unpack_tar, unpack_zip};

/// The page that links the launcher downloads, and where they are.
const SITE: &str = "https://playhorizon.dev/releases";
const DL: &str = "https://dl.playhorizon.dev";
const TAG_PREFIX: &str = "launcher@";
const VERSION_FILE: &str = "version.txt";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    /// Horizon publishes a launcher for this computer.
    supported: bool,
    /// The Minecraft version Horizon plays now; a new Horizon instance gets it.
    minecraft: Option<String>,
    installed: Option<String>,
    /// None when the release list can't be read.
    latest: Option<String>,
}

fn folder() -> PathBuf {
    paths::root().join("horizon-launcher")
}

fn asset(os: &str, arch: &str) -> Option<&'static str> {
    match (os, arch) {
        ("windows", "x86_64") => Some("horizon-launcher-windows-x64.zip"),
        ("linux", "x86_64") => Some("horizon-launcher-linux-x86_64.tar.gz"),
        ("macos", "aarch64") => Some("horizon-launcher-macos-arm64.zip"),
        _ => None,
    }
}

fn this_computer() -> Option<&'static str> {
    asset(std::env::consts::OS, std::env::consts::ARCH)
}

/// The launcher versions a page links, each with the files linked for it: "launcher%400.2.109-mirror.3/x.exe".
fn linked_launchers(page: &str) -> Vec<(String, Vec<String>)> {
    let mut found: Vec<(String, Vec<String>)> = Vec::new();
    let page = page.replace("%40", "@");
    for part in page.split("dl.playhorizon.dev/").skip(1) {
        let Some(rest) = part.strip_prefix(TAG_PREFIX) else { continue };
        let end = rest.find(|c: char| !(c.is_ascii_alphanumeric() || "./-_".contains(c))).unwrap_or(rest.len());
        let Some((version, file)) = rest[..end].split_once('/') else { continue };
        let ok = !version.is_empty() && version.chars().next().is_some_and(|c| c.is_ascii_digit()) && !version.contains("..") && !file.is_empty() && !file.contains('/');
        if !ok {
            continue;
        }
        match found.iter_mut().find(|(v, _)| v == version) {
            Some((_, files)) if !files.iter().any(|f| f == file) => files.push(file.to_string()),
            Some(_) => {}
            None => found.push((version.to_string(), vec![file.to_string()])),
        }
    }
    found
}

/// "0.2.109-mirror.3" sorts as [0, 2, 109, 3]: a mirror build after the build it mirrors.
fn version_key(v: &str) -> Vec<u64> {
    v.split(|c: char| !c.is_ascii_digit()).filter(|p| !p.is_empty()).filter_map(|p| p.parse().ok()).collect()
}

/// The newest launcher with a download for this computer, and its version.
fn newest_for(page: &str, name: &str) -> Option<String> {
    linked_launchers(page).into_iter().filter(|(_, files)| files.iter().any(|f| f == name)).map(|(v, _)| v).max_by_key(|v| version_key(v))
}

/// The newest launcher version for this computer.
async fn latest() -> Result<String> {
    let name = this_computer().ok_or_else(|| anyhow!("Horizon has no launcher for this computer"))?;
    let page = fetch_text(SITE).await.map_err(|_| anyhow!("Horizon's site (playhorizon.dev) can't be reached"))?;
    newest_for(&page, name).ok_or_else(|| anyhow!("Horizon's site links no launcher for this computer"))
}

async fn status() -> Status {
    let installed = tokio::fs::read_to_string(folder().join(VERSION_FILE)).await.ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let latest = latest().await.ok();
    Status { supported: this_computer().is_some(), minecraft: crate::game::horizon::minecraft().await.ok(), installed, latest }
}

/// The newest Horizon launcher, replacing the one there. Returns its version.
async fn install() -> Result<String> {
    let name = this_computer().ok_or_else(|| anyhow!("Horizon has no launcher for this computer"))?;
    Task::run("Installing Horizon", Some("horizon".to_string()), |task| async move {
        task.update("Finding the Horizon launcher…", None);
        let version = latest().await?;
        let base = format!("{DL}/{TAG_PREFIX}{version}").replace('@', "%40");
        let sums = crate::game::horizon::parse_sums(&fetch_text(&format!("{base}/SHA256SUMS")).await?);
        let sha = sums.into_iter().find(|(n, _)| n == name).map(|(_, h)| h).ok_or_else(|| anyhow!("Horizon {version} has no checksum for {name}"))?;
        let archive = paths::cache().join(name);
        let item = DownloadItem::new(format!("{base}/{name}"), &archive).hash(Some(Hash::sha256(sha)));
        download_all(vec![item], 1, task.counter("Downloading Horizon")).await?;
        task.update("Unpacking Horizon…", None);
        let dir = folder();
        if dir.is_dir() {
            tokio::fs::remove_dir_all(&dir).await.map_err(|e| anyhow!("Close Horizon first ({e})"))?;
        }
        tokio::fs::create_dir_all(&dir).await?;
        if name.ends_with(".zip") {
            unpack_zip(&archive, &dir, "Horizon").await?;
        } else {
            unpack_tar(&archive, &dir).await?;
        }
        let _ = tokio::fs::remove_file(&archive).await;
        make_executable(&program(&dir)).await?;
        tokio::fs::write(dir.join(VERSION_FILE), &version).await?;
        Ok(version)
    })
    .await
}

fn program(dir: &Path) -> PathBuf {
    if cfg!(windows) {
        dir.join("horizon-launcher.exe")
    } else if cfg!(target_os = "macos") {
        dir.join("Horizon.app/Contents/MacOS/horizon-launcher")
    } else {
        dir.join("horizon-launcher")
    }
}

/// Horizon's launcher, when it is installed.
pub fn installed_program() -> Option<PathBuf> {
    let exe = program(&folder());
    (exe.is_file() && folder().join(VERSION_FILE).is_file()).then_some(exe)
}

/// Horizon's launcher, installed first if it isn't: native mods are built with it.
pub async fn ensure_program() -> Result<PathBuf> {
    if let Some(exe) = installed_program() {
        return Ok(exe);
    }
    install().await?;
    installed_program().ok_or_else(|| anyhow!("Horizon's launcher didn't install"))
}

/// Starts Horizon's launcher on its own: it stays open when ResinCraft closes.
fn open() -> Result<()> {
    let exe = program(&folder());
    if !exe.is_file() {
        bail!("Install Horizon first");
    }
    std::process::Command::new(&exe).current_dir(folder()).spawn().map_err(|e| anyhow!("Couldn't start Horizon: {e}"))?;
    Ok(())
}

pub async fn handle(channel: &str, args: Args) -> Result<Value> {
    match channel {
        "horizon:status" => json(status().await),
        "horizon:install" => json(install().await?),
        "horizon:builds" => json(crate::game::horizon::builds().await?),
        "horizon:open" => {
            open()?;
            done()
        }
        // Native mods (game/horizon_native.rs): [instance id].
        "horizon:nativeStatus" => {
            let inst = crate::core::instances::get(&args.get::<String>(0)?).await?;
            json(crate::game::horizon_native::status(&inst).await?)
        }
        // [instance id, trusted]: trusted is the player's answer to the red warning shown before every build.
        "horizon:nativeBuild" => json(crate::game::horizon_native::build(&args.get::<String>(0)?, args.get::<bool>(1)?, args.get::<Option<bool>>(2)?.unwrap_or(false)).await?),
        "horizon:nativeLog" => json(crate::game::horizon_native::log_tail(args.get::<Option<usize>>(0)?.unwrap_or(40).min(400)).await),
        // The instance's next start plays without its native mods.
        "horizon:nativeSkipOnce" => {
            crate::game::horizon_native::skip_once(&args.get::<String>(0)?);
            done()
        }
        "horizon:nativeCache" => json(crate::game::horizon_native::cache(false).await?),
        "horizon:nativeCacheClear" => json(crate::game::horizon_native::cache(true).await?),
        "horizon:nativeKeepCache" => json(crate::game::horizon_native::set_keep_cache(args.get::<bool>(0)?).await?),
        "horizon:nativeCacheLimit" => json(crate::game::horizon_native::set_cache_limit(args.get::<u64>(0)?).await?),
        _ => bail!("Unknown request: {channel}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn newest_linked_launcher_for_this_computer() {
        let page = r#"<a href="https://dl.playhorizon.dev/launcher%400.2.108/horizon-launcher-macos-arm64.zip">
            <a href="https://dl.playhorizon.dev/launcher%400.2.108/horizon-launcher-windows-x64.zip">
            <a href="https://dl.playhorizon.dev/launcher%400.2.109-mirror.3/horizon-launcher-windows-x64.zip">
            <a href="https://dl.playhorizon.dev/launcher%400.2.109-mirror.1/horizon-launcher-windows-x64.zip">
            <a href="https://dl.playhorizon.dev/nightly/horizon-windows-x64.zip">
            <a href="https://dl.playhorizon.dev/launcher%40../evil/horizon-launcher-windows-x64.zip">"#;
        assert_eq!(newest_for(page, "horizon-launcher-windows-x64.zip").as_deref(), Some("0.2.109-mirror.3"));
        assert_eq!(newest_for(page, "horizon-launcher-macos-arm64.zip").as_deref(), Some("0.2.108"));
        assert_eq!(newest_for(page, "horizon-launcher-linux-x86_64.tar.gz"), None);
    }

    #[test]
    fn launcher_builds_per_computer() {
        assert_eq!(asset("windows", "x86_64"), Some("horizon-launcher-windows-x64.zip"));
        assert_eq!(asset("linux", "x86_64"), Some("horizon-launcher-linux-x86_64.tar.gz"));
        assert_eq!(asset("macos", "aarch64"), Some("horizon-launcher-macos-arm64.zip"));
        assert_eq!(asset("linux", "aarch64"), None);
    }
}
