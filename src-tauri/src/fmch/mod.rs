//! FreeMcHosting (FMCH) in the launcher: link an FMCH account to the ResinCraft account, list, create and delete FMCH
//! servers, start, stop, restart and kill them, their console and commands, their files (browse, read and write text,
//! upload and download through a file on this PC, new folders, renames) and the credit balance. Behind the
//! `fmch` setting (on by default). What FMCH doesn't offer yet (deleting files, a signed-in earn-credits link,
//! accounts made for Microsoft players) stays off (the relay's `features`; the UI greys them out).
//!
//! Every call goes through ResinCraft Relay (`RelayClient`, relay.rs): the relay is FMCH's OAuth client and holds the
//! partner key and players' FMCH tokens, so this open-source launcher never has any of them. The relay knows the
//! player by their relay session, so FMCH needs an account that can use the relay: a Microsoft account (which can
//! also have an FMCH account made for it) or a Resin Account. When the relay doesn't have FMCH, FMCH shows as
//! unavailable. `MockClient` stands in only in dev builds without a relay, or with `RESIN_FMCH_MOCK` set.
//!
//! `fmch-links.json` keeps only which FMCH account is linked to which account (id, name, when), to show while the
//! relay can't be reached; never a token. Credits are earned on FMCH's own site (its dashboard).

pub mod addons;
pub mod client;
pub mod mock;
pub mod relay;
pub mod remote;
pub mod host;
pub mod wake;

use std::collections::{BTreeMap, HashMap};
use std::sync::{Mutex, OnceLock};

use anyhow::{anyhow, bail, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json as jv, Value};

use crate::core::fsutil::{now_ms, read_json, write_json};
use crate::core::paths;
use crate::core::router::{done, json, Args};
use crate::player::accounts;

use client::{CreateServer, Features, FmchAccount, FmchClient, FmchError, FmchServer, PowerAction, PER_PAGE_MAX, TEXT_MAX, UPLOAD_MAX};
use mock::MockClient;
use relay::RelayClient;

const LINKS_FILE: &str = "fmch-links.json";

/// Which FMCH account is linked to an account here. Older files also had a sealed `token`: it's dropped (see
/// [`scrub_old_tokens`]).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredLink {
    account: FmchAccount,
    linked_at: i64,
}

fn mock() -> &'static MockClient {
    static MOCK: OnceLock<MockClient> = OnceLock::new();
    MOCK.get_or_init(MockClient::default)
}

/// The stand-in's handles for its pretend accounts, by owner key: in memory only, like the stand-in itself.
fn mock_tokens() -> &'static Mutex<HashMap<String, String>> {
    static TOKENS: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    TOKENS.get_or_init(Default::default)
}

async fn enabled() -> bool {
    crate::core::settings::get().await.fmch
}

/// Who answers: the relay, the stand-in, or nobody.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Mode {
    Relay,
    Mock,
    /// A build without a relay (and not a dev build): FMCH is unavailable.
    Off,
}

fn pick_mode(mock_env: bool, relay_built_in: bool, dev_build: bool) -> Mode {
    if mock_env {
        Mode::Mock
    } else if relay_built_in {
        Mode::Relay
    } else if dev_build {
        Mode::Mock
    } else {
        Mode::Off
    }
}

fn mode() -> Mode {
    pick_mode(std::env::var_os("RESIN_FMCH_MOCK").is_some(), crate::server::relay::settings().is_some(), cfg!(debug_assertions))
}

/// The account in use, which the link belongs to.
struct Owner {
    /// The key in `fmch-links.json`: a relay account's UUID (no dashes), else (stand-in only) `other:<account id>`.
    key: String,
    /// A Microsoft account: FMCH can make an account for it (`create_account`).
    microsoft: bool,
    /// The UUID for a Microsoft account.
    uuid: String,
    name: String,
}

async fn owner(mode: Mode) -> Result<Owner> {
    if let Some(ms) = accounts::active_microsoft_account().await {
        let uuid = ms.uuid.replace('-', "").to_ascii_lowercase();
        // With the relay a Resin Account can link too (it has a relay session), but FMCH can't make it an account.
        if mode == Mode::Relay || !ms.resin {
            return Ok(Owner { key: uuid.clone(), microsoft: !ms.resin, uuid, name: ms.username });
        }
    }
    if mode == Mode::Relay {
        return Err(FmchError::NeedsAccount.into());
    }
    let list = accounts::list_accounts().await?;
    let acc = list.iter().find(|a| a.active).or_else(|| list.first()).ok_or_else(|| anyhow!("fmch:signIn"))?;
    Ok(Owner { key: format!("other:{}", acc.id), microsoft: false, uuid: String::new(), name: acc.username.clone() })
}

async fn links() -> BTreeMap<String, StoredLink> {
    read_json(&paths::root().join(LINKS_FILE)).await.unwrap_or_default()
}

async fn save_links(map: &BTreeMap<String, StoredLink>) -> Result<()> {
    write_json(&paths::root().join(LINKS_FILE), map).await
}

async fn stored(owner: &str) -> Option<StoredLink> {
    links().await.remove(owner)
}

/// fmch-links.json from before the relay held FMCH's tokens had a sealed token per link: rewritten once without it.
async fn scrub_old_tokens() {
    static DONE: OnceLock<()> = OnceLock::new();
    if DONE.set(()).is_err() {
        return;
    }
    let path = paths::root().join(LINKS_FILE);
    let Ok(raw) = tokio::fs::read_to_string(&path).await else { return };
    if raw.contains("\"token\"") {
        let _ = save_links(&links().await).await;
    }
}

/// The owner's link and the stand-in's handle for it (empty with the relay, which knows the player by their session).
async fn token(mode: Mode) -> Result<(String, String)> {
    let owner = owner(mode).await?.key;
    if mode == Mode::Relay {
        return Ok((owner, String::new()));
    }
    let tok = mock_tokens().lock().unwrap_or_else(|e| e.into_inner()).get(&owner).cloned().ok_or(FmchError::NotLinked)?;
    Ok((owner, tok))
}

async fn keep(owner: &str, token: &str, account: &FmchAccount) -> Result<()> {
    if !token.is_empty() {
        mock_tokens().lock().unwrap_or_else(|e| e.into_inner()).insert(owner.to_string(), token.to_string());
    }
    let mut map = links().await;
    if map.get(owner).is_some_and(|l| &l.account == account) {
        return Ok(());
    }
    map.insert(owner.to_string(), StoredLink { account: account.clone(), linked_at: now_ms() });
    save_links(&map).await
}

async fn forget(owner: &str) -> Result<()> {
    mock_tokens().lock().unwrap_or_else(|e| e.into_inner()).remove(owner);
    let mut map = links().await;
    if map.remove(owner).is_some() {
        save_links(&map).await?;
    }
    Ok(())
}

/// FMCH's error as the UI's `fmch:<code>`; a link FMCH no longer accepts is forgotten here too.
async fn fail(owner: &str, e: FmchError) -> anyhow::Error {
    if e == FmchError::NotLinked {
        let _ = forget(owner).await;
    }
    e.into()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerView {
    #[serde(flatten)]
    server: FmchServer,
    join_address: Option<String>,
}

fn view(server: FmchServer) -> ServerView {
    ServerView { join_address: server.join_address(), server }
}

pub async fn handle(channel: &str, args: Args) -> Result<Value> {
    if !enabled().await {
        if channel == "fmch:status" {
            return json(jv!({ "enabled": false }));
        }
        bail!("fmch:disabled");
    }
    scrub_old_tokens().await;
    match mode() {
        Mode::Relay => run(&RelayClient, Mode::Relay, channel, args).await,
        Mode::Mock => run(mock(), Mode::Mock, channel, args).await,
        Mode::Off if channel == "fmch:status" => json(jv!({ "enabled": true, "mock": false, "available": false })),
        Mode::Off => Err(FmchError::Unavailable.into()),
    }
}

/// How long `fmch:status` waits for the relay before showing the last known link.
const STATUS_WAIT: std::time::Duration = std::time::Duration::from_secs(15);

/// `fmch:status` with the relay: whether it has FMCH, and this account's link there (kept here to show offline).
async fn relay_status() -> Result<Value> {
    let Ok(owner) = owner(Mode::Relay).await else {
        return json(jv!({ "enabled": true, "mock": false, "available": true, "addons": false, "signedIn": false, "canCreate": false, "linked": null, "features": Features::FMCH_NOW }));
    };
    // Capped, so the Servers page isn't left waiting on a slow relay: past that it counts as unreachable for now.
    let answer = match tokio::time::timeout(STATUS_WAIT, RelayClient.status()).await {
        Ok(r) => r,
        Err(_) => Err(FmchError::Unreachable),
    };
    let (available, can_create, linked, features) = match answer {
        Ok(st) => {
            // Remembering the link here is only for showing it offline: failing to save it doesn't fail the status.
            let saved = match &st.account {
                Some(a) => keep(&owner.key, "", a).await,
                None => forget(&owner.key).await,
            };
            if let Err(e) = saved {
                eprintln!("[fmch] couldn't save the link locally: {e:#}");
            }
            (st.configured, st.can_create, st.account, st.features)
        }
        Err(FmchError::Unavailable) => (false, false, None, Features::FMCH_NOW),
        // The relay can't be reached now: what was linked last, and the calls will say what's wrong.
        Err(_) => (true, false, stored(&owner.key).await.map(|l| l.account), Features::FMCH_NOW),
    };
    json(jv!({
        "enabled": true,
        "mock": false,
        "available": available,
        // Mods and plugins: the launcher downloads them and uploads them through the relay (remote.rs), so they work
        // wherever FMCH's file access does.
        "addons": features.files,
        "signedIn": true,
        "canCreate": available && can_create && features.create_account && owner.microsoft,
        "linked": linked,
        "features": features
    }))
}

async fn run<C: FmchClient>(c: &C, mode: Mode, channel: &str, args: Args) -> Result<Value> {
    match channel {
        "fmch:status" if mode == Mode::Relay => relay_status().await,
        "fmch:status" => {
            let owner = owner(mode).await.ok();
            let linked = match &owner {
                Some(o) if mock_tokens().lock().unwrap_or_else(|e| e.into_inner()).contains_key(&o.key) => stored(&o.key).await.map(|l| l.account),
                _ => None,
            };
            json(jv!({
                "enabled": true,
                "mock": true,
                "available": true,
                "addons": true,
                "signedIn": owner.is_some(),
                "canCreate": Features::FMCH_NOW.create_account && owner.as_ref().is_some_and(|o| o.microsoft),
                "linked": linked,
                "features": Features::FMCH_NOW
            }))
        }
        "fmch:createAccount" => {
            let owner = owner(mode).await?;
            if !owner.microsoft {
                return Err(FmchError::NeedsMicrosoft.into());
            }
            let linked = c.create_account(&owner.uuid, &owner.name).await?;
            keep(&owner.key, &linked.token, &linked.account).await?;
            json(linked.account)
        }
        "fmch:linkStart" => {
            owner(mode).await?;
            json(c.start_link().await?)
        }
        // With the relay: one check whether the player approved the link in the browser (`fmch:pending` until then;
        // the UI asks again every few seconds, for 10 minutes at most).
        "fmch:linkFinish" => {
            let owner = owner(mode).await?;
            let given: String = args.get(0)?;
            let linked = c.finish_link(&given).await?;
            keep(&owner.key, &linked.token, &linked.account).await?;
            json(linked.account)
        }
        "fmch:unlink" => {
            let owner = owner(mode).await?.key;
            let tok = token(mode).await.map(|(_, t)| t).unwrap_or_default();
            // Forgotten here even when FMCH or the relay can't be told (unreachable, already unlinked).
            let _ = c.unlink(&tok).await;
            forget(&owner).await?;
            done()
        }
        "fmch:servers" => {
            let (owner, tok) = token(mode).await?;
            match c.servers(&tok).await {
                Ok(mut list) => {
                    if mode == Mode::Relay {
                        remote::fill(c, &tok, &mut list).await;
                    }
                    json(list.into_iter().map(view).collect::<Vec<_>>())
                }
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:create" => {
            let (owner, tok) = token(mode).await?;
            let req: CreateServer = args.get(0)?;
            match c.create_server(&tok, &req).await {
                Ok(s) => json(view(s)),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:options" => {
            let (owner, tok) = token(mode).await?;
            let pool: Option<String> = args.get(0)?;
            match c.options(&tok, pool.as_deref().unwrap_or("free")).await {
                Ok(o) => json(o),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:delete" => {
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            let confirm_name: String = args.get(1)?;
            match c.delete_server(&tok, &id, &confirm_name).await {
                Ok(()) => done(),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:power" | "fmch:start" | "fmch:stop" => {
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            let action = match channel {
                "fmch:start" => PowerAction::Start,
                "fmch:stop" => PowerAction::Stop,
                _ => args.get(1)?,
            };
            match c.power(&tok, &id, action).await {
                Ok(()) => done(),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:console" => {
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            let after: Option<u64> = args.get(1)?;
            match c.console(&tok, &id, after.unwrap_or(0)).await {
                Ok(reply) => json(reply),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:command" => {
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            let command: String = args.get(1)?;
            // One line, as the relay takes it.
            let command = command.lines().next().unwrap_or_default().trim().to_string();
            if command.is_empty() {
                return done();
            }
            if command.chars().count() > 512 {
                return Err(FmchError::TooLarge.into());
            }
            match c.command(&tok, &id, &command).await {
                Ok(()) => done(),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:files" => {
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            let dir: Option<String> = args.get(1)?;
            let page: Option<u32> = args.get(2)?;
            let per_page: Option<u32> = args.get(3)?;
            match c.files(&tok, &id, dir.as_deref().unwrap_or("/"), page.unwrap_or(1), per_page.unwrap_or(100).min(PER_PAGE_MAX)).await {
                Ok(list) => json(list),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:readFile" => {
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            let path: String = args.get(1)?;
            match c.read_file(&tok, &id, &path).await {
                Ok(f) => json(f),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:writeFile" => {
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            let path: String = args.get(1)?;
            let content: String = args.get(2)?;
            if content.len() > TEXT_MAX {
                return Err(FmchError::TooLarge.into());
            }
            match c.write_file(&tok, &id, &path, &content).await {
                Ok(()) => done(),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:mkdir" => {
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            let root: String = args.get(1)?;
            let name: String = args.get(2)?;
            match c.mkdir(&tok, &id, &root, &name).await {
                Ok(()) => done(),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:rename" => {
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            let root: String = args.get(1)?;
            let from: String = args.get(2)?;
            let to: String = args.get(3)?;
            match c.rename(&tok, &id, &root, &from, &to).await {
                Ok(()) => done(),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:deleteFiles" => {
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            let root: String = args.get(1)?;
            let files: Vec<String> = args.get(2)?;
            match c.delete_files(&tok, &id, &root, &files).await {
                Ok(()) => done(),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        // A file from this PC (the player picks it; `title` is the dialog's title in the player's language, `jars`
        // offers only .jar files) into a folder on the server. Null when the player cancels.
        "fmch:upload" => {
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            let dir: String = args.get(1)?;
            let title: Option<String> = args.get(2)?;
            let jars: Option<bool> = args.get(3)?;
            let filters: &[crate::core::shell::Filter] = if jars == Some(true) { &[("Java archive", &["jar"])] } else { &[] };
            let Some(local) = crate::core::shell::pick_file(title.as_deref().unwrap_or("Upload a file"), filters).await? else {
                return json(Value::Null);
            };
            // Over the relay's limit: refused here, before anything is sent.
            if tokio::fs::metadata(&local).await?.len() > UPLOAD_MAX {
                return Err(FmchError::TooLarge.into());
            }
            let name = local.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let name = client::file_name(&name)?;
            match c.upload(&tok, &id, &dir, &name, &local).await {
                Ok(up) => json(jv!({ "name": name, "bytes": up.bytes, "sha256": up.sha256 })),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        // A file on the server to where the player picks on this PC (`title` as for uploads). Where it went, or null.
        "fmch:download" => {
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            let path: String = args.get(1)?;
            let title: Option<String> = args.get(2)?;
            let path = client::server_path(&path)?;
            let name = path.rsplit('/').next().filter(|n| !n.is_empty()).unwrap_or("download");
            let default = crate::core::shell::downloads_dir().join(name);
            let Some(dest) = crate::core::shell::save_file(title.as_deref().unwrap_or("Save the file"), &default, &[]).await? else {
                return json(Value::Null);
            };
            match c.download(&tok, &id, &path, &dest).await {
                Ok(_) => json(dest.display().to_string()),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        // What the server runs, when FMCH doesn't say and its files don't tell: the player picks it.
        "fmch:setSoftware" => {
            let id: String = args.get(0)?;
            let software: String = args.get(1)?;
            let version: Option<String> = args.get(2)?;
            remote::pick(&id, &software, version.as_deref().unwrap_or("")).await?;
            done()
        }
        // A ResinCraft Relay name for the server: players who join it are sent straight to the server's FMCH address.
        // The instance a server was hosted from (Sync uploads it again with `fmch:host`), or null.
        "fmch:hostedFrom" => {
            let id: String = args.get(0)?;
            json(jv!({ "instanceId": host::hosted_from(&id).await }))
        }
        // Host this instance: its server files built here and uploaded to FMCH server `id` (host.rs). Waits until done.
        "fmch:host" => {
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            let instance: String = args.get(1)?;
            match host::host(c, &tok, &id, &instance).await {
                Ok(h) => json(h),
                Err(e) => match host::fmch_error(e) {
                    Ok(fe) => Err(fail(&owner, fe).await),
                    Err(e) => Err(e),
                },
            }
        }
        // Switches the server's software (host.rs): the jar built here and uploaded over server.jar, as FMCH's own
        // dashboard does. Waits until done.
        "fmch:changeSoftware" => {
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            let software: String = args.get(1)?;
            let version: String = args.get(2)?;
            match host::change_software(c, &tok, &id, &software, &version).await {
                Ok(s) => json(s),
                Err(e) => match host::fmch_error(e) {
                    Ok(fe) => Err(fail(&owner, fe).await),
                    Err(e) => Err(e),
                },
            }
        }
        "fmch:relayName" | "fmch:setRelayName" | "fmch:clearRelayName" if mode == Mode::Relay => {
            let (owner, _) = token(mode).await?;
            let id: String = args.get(0)?;
            let r = match channel {
                "fmch:relayName" => RelayClient.relay_name(&id).await,
                "fmch:setRelayName" => {
                    let name: String = args.get(1)?;
                    RelayClient.set_relay_name(&id, &name).await
                }
                _ => RelayClient.clear_relay_name(&id).await,
            };
            match r {
                // `wake` only from relay 2.1.5 on (who may start the server by joining it); the UI hides it without.
                Ok(v) => json(jv!({ "name": v.get("name").cloned().unwrap_or(Value::Null), "address": v.get("address").cloned().unwrap_or(Value::Null), "baseDomain": v.get("baseDomain").cloned().unwrap_or(Value::Null), "wake": v.get("wake").cloned().unwrap_or(Value::Null) })),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:relayName" | "fmch:setRelayName" | "fmch:clearRelayName" => json(jv!({ "name": Value::Null })),
        // Find servers (relay 2.1.9): the server's listing in ResinCraft's server list (`fm-<id>`), the same one
        // FreeMcHosting's own "List in Find servers" writes. The relay takes the address from FMCH (or the server's
        // relay name), so only the listing's own fields are sent.
        "fmch:listing" | "fmch:setListing" | "fmch:clearListing" if mode == Mode::Relay => {
            let (owner, _) = token(mode).await?;
            let id: String = args.get(0)?;
            let r = match channel {
                "fmch:listing" => RelayClient.listing(&id).await,
                "fmch:setListing" => {
                    let given: Value = args.get(1)?;
                    let mut body = serde_json::Map::new();
                    for k in ["title", "description", "tags", "language", "region", "website", "discord"] {
                        if let Some(v) = given.get(k).filter(|v| !v.is_null()) {
                            body.insert(k.to_string(), v.clone());
                        }
                    }
                    RelayClient.set_listing(&id, Value::Object(body)).await
                }
                _ => RelayClient.clear_listing(&id).await,
            };
            match r {
                Ok(v) => json(v),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:listing" | "fmch:setListing" | "fmch:clearListing" => json(jv!({ "id": format!("fm-{}", args.get::<String>(0)?), "state": "off" })),
        // Who may start the server by joining it through its relay name while it's asleep (wake.rs): off, friends
        // (and the whitelist) or anyone. Each start uses the owner's FMCH credits.
        "fmch:setWake" => {
            let id: String = args.get(0)?;
            let who: String = args.get(1)?;
            if !matches!(who.as_str(), "off" | "friends" | "anyone") {
                bail!("Unknown wake setting: {who}");
            }
            if mode != Mode::Relay {
                return json(jv!({ "wake": who }));
            }
            let (owner, _) = token(mode).await?;
            match RelayClient.set_wake(&id, &who).await {
                Ok(v) => json(jv!({ "wake": v.get("wake").cloned().unwrap_or_else(|| jv!(who)) })),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:credits" => {
            let (owner, tok) = token(mode).await?;
            match c.credits(&tok).await {
                Ok(cr) => json(cr),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:earn" => {
            let (owner, tok) = token(mode).await?;
            match c.earn_link(&tok).await {
                Ok(url) => json(url),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        // Mods and plugins with the relay: the launcher picks them on Modrinth, downloads each file, uploads it into the
        // server's folder through the relay and deletes its copy (remote.rs).
        "fmch:addons" | "fmch:addonSearch" | "fmch:plan" | "fmch:install" | "fmch:job" if mode == Mode::Relay => {
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            if channel == "fmch:job" {
                return match remote::job(&id) {
                    Ok(j) => json(j),
                    Err(e) => Err(fail(&owner, e).await),
                };
            }
            let server = match one_server(c, &tok, &id).await {
                Ok(s) => s,
                Err(e) => return Err(fail(&owner, e).await),
            };
            let r = match channel {
                "fmch:addons" => remote::addons(c, &tok, &server).await.map(|v| jv!(v)),
                "fmch:addonSearch" => {
                    let q: Option<String> = args.get(1)?;
                    remote::search(&server, &q.unwrap_or_default()).await.map(|v| jv!(v))
                }
                _ => {
                    let add: Option<Vec<String>> = args.get(1)?;
                    let remove: Option<Vec<String>> = args.get(2)?;
                    let (add, remove) = (add.unwrap_or_default(), remove.unwrap_or_default());
                    if channel == "fmch:plan" {
                        remote::plan(&server, &add, &remove).await.map(|v| jv!(v))
                    } else {
                        remote::install(RelayClient, tok, server, add, remove).await.map(|v| jv!(v))
                    }
                }
            };
            match r {
                Ok(v) => Ok(v),
                Err(e) => match e.downcast::<FmchError>() {
                    Ok(fe) => Err(fail(&owner, fe).await),
                    Err(e) => Err(e),
                },
            }
        }
        // The stand-in answers these itself.
        "fmch:addons" | "fmch:addonSearch" | "fmch:plan" | "fmch:install" | "fmch:job" => {
            if mode != Mode::Mock {
                return Err(FmchError::Unavailable.into());
            }
            let (owner, tok) = token(mode).await?;
            let id: String = args.get(0)?;
            let r = match channel {
                "fmch:addons" => mock().addons(&tok, &id).and_then(|v| Ok(jv!(v))),
                "fmch:addonSearch" => {
                    let q: Option<String> = args.get(1)?;
                    mock().addon_search(&tok, &id, &q.unwrap_or_default()).map(|v| jv!(v))
                }
                "fmch:job" => mock().job(&tok, &id).map(|v| jv!(v)),
                _ => {
                    let add: Option<Vec<String>> = args.get(1)?;
                    let remove: Option<Vec<String>> = args.get(2)?;
                    let (add, remove) = (add.unwrap_or_default(), remove.unwrap_or_default());
                    if channel == "fmch:plan" {
                        mock().plan(&tok, &id, &add, &remove).map(|v| jv!(v))
                    } else {
                        mock().install(&tok, &id, &add, &remove).map(|v| jv!(v))
                    }
                }
            };
            match r {
                Ok(v) => Ok(v),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        _ => bail!("Unknown request: {channel}"),
    }
}

/// One server, with what it runs filled in when FMCH doesn't say (remote.rs).
async fn one_server<C: FmchClient>(c: &C, tok: &str, id: &str) -> Result<FmchServer, FmchError> {
    let mut list = c.servers(tok).await?;
    remote::fill(c, tok, &mut list).await;
    list.into_iter().find(|s| s.id == id).ok_or(FmchError::NotFound)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_relay_answers_unless_the_stand_in_is_asked_for() {
        assert_eq!(pick_mode(false, true, false), Mode::Relay, "a real build with a relay");
        assert_eq!(pick_mode(false, true, true), Mode::Relay, "a dev build with a relay");
        assert_eq!(pick_mode(true, true, false), Mode::Mock, "RESIN_FMCH_MOCK");
        assert_eq!(pick_mode(false, false, true), Mode::Mock, "a dev build without a relay");
        assert_eq!(pick_mode(false, false, false), Mode::Off, "a real build without a relay: unavailable, never pretend");
    }

    #[test]
    fn a_stored_link_has_no_token() {
        let link = StoredLink { account: FmchAccount { id: "fm-1".into(), name: "PuirkleFM".into() }, linked_at: 5 };
        let text = serde_json::to_string(&link).unwrap();
        assert!(!text.contains("token"), "{text}");
        // An older file with a sealed token still reads (the token is dropped when it's written again).
        let old: StoredLink = serde_json::from_str(r#"{"token":"sealed","account":{"id":"a","name":"b"},"linkedAt":1}"#).unwrap();
        assert!(!serde_json::to_string(&old).unwrap().contains("sealed"));
        assert_eq!(FmchError::Pending.to_string(), "fmch:pending");
        assert_eq!(FmchError::NeedsMicrosoft.to_string(), "fmch:signIn");
        assert_eq!(FmchError::Unavailable.to_string(), "fmch:unavailable");
    }
}
