//! Content and modpacks: Modrinth, CurseForge, FTB, ATLauncher, Technic, GitHub and Horizon's registry, plus modpack
//! import & export.
//! Handles every `content:*` channel (argument order as in `ResinApi` in src/shared/types.ts).

pub mod atlauncher;
pub mod autodeps;
pub mod boost;
pub mod clash;
pub mod community;
pub mod cosmetics;
pub mod curseforge;
pub mod details;
pub mod devmods;
pub mod dupes;
pub mod fileinfo;
pub mod export;
pub mod fit;
pub mod ftb;
pub mod github;
pub mod held;
pub mod horizon;
pub mod index;
pub mod jarmeta;
pub mod links;
pub mod lists;
pub mod manual;
pub mod modconfig;
pub mod moddeps;
pub mod modrinth;
pub mod multicore;
pub mod packswitch;
pub mod packupdates;
pub mod rtxlook;
pub mod rtxpack;
pub mod rtxremix;
pub mod classread;
pub mod scan;
pub mod send;
pub mod sources;
pub mod relaycache;
pub mod technic;

use std::path::PathBuf;

use anyhow::{bail, Result};
use serde_json::Value;

use crate::core::router::{done, json};
use crate::core::{gamelib, shell};
use crate::core::types::{ContentKind, ExportOptions, SearchQuery};
use crate::core::Args;

/// A modpack instance just installed, as the UI gets it; its game files (Minecraft, the mod loader, assets) start
/// arriving in the background now instead of at the first Play.
fn ready(inst: crate::core::types::Instance) -> Result<Value> {
    crate::game::launch::get_ready(&inst.id);
    scan::after_install(&inst.id);
    autodeps::after_install(&inst.id);
    dupes::pack_result(inst)
}

/// How long one site gets to answer a search.
const SEARCH_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(20);

pub async fn handle(channel: &str, args: Args) -> Result<Value> {
    match channel {
        // A site that hangs fails after a while, so Discover shows the others and says which one is missing.
        "content:search" => match tokio::time::timeout(SEARCH_TIMEOUT, sources::search(&args.get::<SearchQuery>(0)?)).await {
            Ok(r) => json(r?),
            Err(_) => Err(crate::err_tr!("content.searchTimeout", "The site didn't answer in time. Try again in a moment.")),
        },
        "content:versions" => {
            let instance: Option<String> = args.get(1)?;
            json(sources::versions(&args.get::<String>(0)?, instance.as_deref()).await?)
        }
        "content:details" => json(details::details(&args.get::<String>(0)?).await?),
        "content:versionInfo" => json(details::version_info(&args.get::<String>(0)?, &args.get::<String>(1)?).await?),
        // The mods in a modpack version: [projectId, versionId] → PackMod[].
        "content:packMods" => json(details::pack_mods(&args.get::<String>(0)?, &args.get::<String>(1)?).await?),
        "content:install" => {
            let id: String = args.get(0)?;
            let kind = args.get::<ContentKind>(2)?;
            sources::install(&id, &args.get::<String>(1)?, kind, args.get(3)?).await?;
            scan::after_install(&id);
            if kind == ContentKind::Mod {
                autodeps::after_install(&id);
            }
            done()
        }
        // The mod scanner (scan.rs): Settings → Protection, and what the player decides in the threat dialog.
        "content:scanAll" => json(scan::scan_all().await?),
        "content:scanInstance" => json(scan::scan_instance(&args.get::<String>(0)?).await?.0),
        // A mod's "Scan for malware": [instanceId, ["mods/x.jar", …]].
        "content:scanFiles" => json(scan::scan_files(&crate::core::instances::get(&args.get::<String>(0)?).await?, &args.get::<Vec<String>>(1)?).await?),
        "content:quarantine" => {
            scan::quarantine(&args.get::<String>(0)?, args.get(1)?).await?;
            done()
        }
        "content:allowFiles" => {
            scan::allow(&args.get::<String>(0)?, args.get(1)?).await?;
            done()
        }
        "content:quarantined" => json(scan::quarantined().await),
        "content:restoreQuarantined" => {
            scan::restore(&args.get::<String>(0)?).await?;
            done()
        }
        "content:deleteQuarantined" => {
            scan::forget(&args.get::<String>(0)?).await?;
            done()
        }
        "content:openQuarantine" => {
            scan::open_quarantine()?;
            done()
        }
        "content:threatNotify" => json(scan::notify(&args.get::<String>(0)?, &args.get::<String>(1)?)),
        // The one-click multi-core setup: [id] → what it would do, and doing or undoing it → the same, afterwards.
        "content:multicorePlan" => json(multicore::instance_plan(&args.get::<String>(0)?).await?),
        "content:multicoreApply" => json(multicore::instance_apply(&args.get::<String>(0)?).await?),
        "content:multicoreUndo" => json(multicore::instance_undo(&args.get::<String>(0)?).await?),
        "content:rtxRemixCheck" => json(rtxremix::check().await),
        "content:rtxRemixCreate" => json(rtxremix::create(args.get::<String>(0)?).await?),
        "content:rtxRemixInstall" => json(rtxremix::install(&args.get::<String>(0)?, args.get::<Option<rtxpack::RtxOptions>>(1)?.unwrap_or_default()).await?),
        "content:rtxLookState" => json(rtxlook::state(&args.get::<String>(0)?).await?),
        "content:rtxLookInstall" => json(rtxlook::install(&args.get::<String>(0)?, args.get(1)?).await?),
        "content:rtxLookSet" => json(rtxlook::set_on(&args.get::<String>(0)?, args.get::<bool>(1)?).await?),
        "content:rtxRemixState" => json(rtxremix::state(&args.get::<String>(0)?).await?),
        "content:rtxRemixSet" => json(rtxremix::set_on(&args.get::<String>(0)?, args.get::<bool>(1)?).await?),
        "content:rtxPackPickOwn" => json(shell::pick_file("Choose a LabPBR texture pack", &[("Resource pack", &["zip"])]).await?.map(|p| p.to_string_lossy().into_owned())),
        "content:exportList" => json(lists::export_list(&args.get::<String>(0)?, args.get::<ContentKind>(1)?).await?),
        "content:importList" => json(lists::import_list(&args.get::<String>(0)?, args.get::<ContentKind>(1)?, args.get(2)?).await?),
        "content:installFromLink" => {
            let id: String = args.get(0)?;
            let kind = args.get::<ContentKind>(2)?;
            links::install_link(&id, &args.get::<String>(1)?, kind).await?;
            scan::after_install(&id);
            if kind == ContentKind::Mod {
                autodeps::after_install(&id);
            }
            done()
        }
        "content:duplicates" => json(dupes::check(&args.get::<String>(0)?, args.get(1)?).await?),
        // Resin Boost: [instanceId, groups] → what it adds and skips; install; remove what it added.
        "content:boostGroups" => json(boost::groups()),
        "content:boostPlan" => json(boost::plan(&args.get::<String>(0)?, &args.get::<Vec<String>>(1)?).await?),
        "content:boostInstall" => {
            let id: String = args.get(0)?;
            let out = boost::install(&id, &args.get::<Vec<String>>(1)?).await?;
            scan::after_install(&id);
            autodeps::after_install(&id);
            json(out)
        }
        "content:boostRemove" => json(boost::remove(&args.get::<String>(0)?).await?),
        "content:installMany" => {
            let id: String = args.get(0)?;
            let out = dupes::install_many(&id, args.get(1)?, args.get::<Option<_>>(2)?.unwrap_or_default()).await?;
            scan::after_install(&id);
            autodeps::after_install(&id);
            json(out)
        }
        // A mod held back for a newer loader (the modDeps event's needsLoader): [instanceId, ranges, picks] → the
        // loader updated to the newest version inside every range, then the picks installed (content/fit.rs).
        "content:fitLoader" => {
            let id: String = args.get(0)?;
            let out = fit::update_loader_and_install(&id, args.get(1)?, args.get::<Option<_>>(2)?.unwrap_or_default()).await?;
            scan::after_install(&id);
            autodeps::after_install(&id);
            json(out)
        }
        // A map from Discover's Worlds: [instanceId, projectId, versionId?] → the new world.
        "content:installWorld" => json(curseforge::install_world(&args.get::<String>(0)?, &args.get::<String>(1)?, args.get(2)?).await?),
        "content:list" => json(sources::list_content(&args.get::<String>(0)?, args.get(1)?).await?),
        "content:toggle" => {
            modrinth::toggle_content(&args.get::<String>(0)?, args.get(1)?, &args.get::<String>(2)?).await?;
            done()
        }
        // [instanceId, filenames, on] → the other mod files to turn on or off with them (moddeps.rs).
        // [instanceId] → installs what the instance's mods need and don't have (autodeps.rs).
        "content:missingDeps" => json(autodeps::fill_now(&args.get::<String>(0)?).await?),
        "content:related" => json(moddeps::related_files(&args.get::<String>(0)?, args.get(1)?, args.get(2)?).await?),
        // Mod settings: [instanceId] → the mods with config files, and the config files no mod matched (modconfig.rs).
        "content:modConfigs" => json(modconfig::mod_configs(&args.get::<String>(0)?).await?),
        "content:remove" => {
            // Recycle Bin, not a permanent delete.
            modrinth::remove_content(&args.get::<String>(0)?, args.get(1)?, &args.get::<String>(2)?).await?;
            done()
        }
        "content:checkUpdates" => json(sources::check_updates(&args.get::<String>(0)?).await?),
        "content:updateMany" => json(sources::update_many(&args.get::<String>(0)?, &args.get::<Option<Vec<String>>>(1)?.unwrap_or_default()).await?),
        "content:update" => {
            sources::update_content(&args.get::<String>(0)?, &args.get::<String>(1)?).await?;
            done()
        }
        "content:changeVersion" => {
            sources::change_version(&args.get::<String>(0)?, args.get(1)?, &args.get::<String>(2)?, &args.get::<String>(3)?).await?;
            done()
        }
        "content:packUpdates" => json(packupdates::check(args.get::<Option<bool>>(0)?.unwrap_or(false)).await?),
        // Puts a modpack instance's own files back as its current version has them (Instance → Reinstall modpack).
        "content:reinstallPack" => json(packswitch::reinstall_pack(&args.get::<String>(0)?).await?),
        "content:switchPack" => json(packswitch::switch_version(&args.get::<String>(0)?, &args.get::<String>(1)?).await?),
        // The last argument of these three: the game library to make the instance in ("Install to"; None: the default).
        "content:installModpack" => {
            let lib = args.get::<Option<String>>(2)?;
            ready(gamelib::install_to(lib, sources::install_modpack(&args.get::<String>(0)?, args.get(1)?)).await?)
        }
        "content:importModpack" => {
            let picked = shell::pick_file("Import a modpack", &[("Modrinth or CurseForge modpack", &["mrpack", "zip"])]).await?;
            match picked {
                Some(file) => ready(gamelib::install_to(args.get::<Option<String>>(0)?, sources::import_modpack_file(&file)).await?),
                None => done(),
            }
        }
        "content:importModpackFile" => {
            let lib = args.get::<Option<String>>(1)?;
            ready(gamelib::install_to(lib, sources::import_modpack_file(&PathBuf::from(args.get::<String>(0)?))).await?)
        }
        "content:exportPreview" => json(export::export_preview(&args.get::<String>(0)?).await?),
        "content:exportModpack" => {
            let id: String = args.get(0)?;
            let opts: ExportOptions = args.get(1)?;
            let (ext, filter_name) = match opts.format.as_str() {
                "mrpack" => ("mrpack", "Modrinth modpack"),
                "resinpack" => ("resinpack", "ResinCraft instance"),
                _ => ("zip", "CurseForge modpack"),
            };
            let default = shell::downloads_dir().join(export::pack_file_name(&opts));
            match shell::save_file("Export modpack", &default, &[(filter_name, &[ext])]).await? {
                Some(dest) => json(export::export_modpack(&id, opts, &dest).await?),
                None => done(),
            }
        }
        // Exporting several instances at once (Library selection): one folder, a file per instance.
        "content:pickExportFolder" => json(shell::pick_folder("Choose a folder for the modpacks").await?.map(|p| p.to_string_lossy().into_owned())),
        "content:exportModpackTo" => {
            let id: String = args.get(0)?;
            let opts: ExportOptions = args.get(1)?;
            let dest = export::free_path(&PathBuf::from(args.get::<String>(2)?), &export::pack_file_name(&opts));
            json(export::export_modpack(&id, opts, &dest).await?)
        }
        _ => bail!("Unknown request: {channel}"),
    }
}
