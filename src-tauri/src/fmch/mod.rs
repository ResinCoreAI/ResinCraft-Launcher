//! FreeMcHosting (FMCH) in the launcher: link an FMCH account to the ResinCraft account, list, create, start and stop
//! FMCH servers, see their console and the credit balance. Behind the `fmchPreview` setting (off by default) until
//! FMCH's API exists; until then every call goes to `MockClient`. The real client will implement `FmchClient` and
//! replace the mock in `run`.
//!
//! The link belongs to the account in use. A Microsoft account (its UUID, as for ResinCraft Relay) can have an FMCH
//! account made for it through the API; any other account (offline, no real Minecraft account) registers or signs in
//! on FMCH and links that. Credits are earned on FMCH's own site, opened already signed in (`fmch:earn`).
//! FMCH's token is sealed like the launcher's own sign-ins (Windows encrypts it for this user; see `accounts::seal`)
//! in `fmch-links.json`, never in settings.json and never sent anywhere but FMCH.

pub mod addons;
pub mod client;
pub mod mock;

use std::collections::BTreeMap;
use std::sync::OnceLock;

use anyhow::{anyhow, bail, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json as jv, Value};

use crate::core::fsutil::{now_ms, read_json, write_json};
use crate::core::paths;
use crate::core::router::{done, json, Args};
use crate::player::accounts;

use client::{CreateServer, FmchAccount, FmchClient, FmchError, FmchServer};
use mock::MockClient;

const LINKS_FILE: &str = "fmch-links.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredLink {
    /// Sealed (`accounts::seal`).
    token: String,
    account: FmchAccount,
    linked_at: i64,
}

fn mock() -> &'static MockClient {
    static MOCK: OnceLock<MockClient> = OnceLock::new();
    MOCK.get_or_init(MockClient::default)
}

async fn enabled() -> bool {
    crate::core::settings::get().await.fmch_preview
}

/// The account in use, which the link belongs to.
struct Owner {
    /// The key in `fmch-links.json`: a Microsoft account's UUID, else `other:<account id>`.
    key: String,
    /// A Microsoft account: FMCH can make an account for it (`create_account`).
    microsoft: bool,
    /// The UUID for a Microsoft account.
    uuid: String,
    name: String,
}

async fn owner() -> Result<Owner> {
    let list = accounts::list_accounts().await?;
    let acc = list.iter().find(|a| a.active).or_else(|| list.first()).ok_or_else(|| anyhow!("fmch:signIn"))?;
    if let Some(ms) = accounts::active_microsoft_account().await.filter(|a| !a.resin) {
        let uuid = ms.uuid.replace('-', "").to_ascii_lowercase();
        return Ok(Owner { key: uuid.clone(), microsoft: true, uuid, name: ms.username });
    }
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

/// FMCH's token for the account in use, or `fmch:notLinked`.
async fn token() -> Result<(String, String)> {
    let owner = owner().await?.key;
    let link = stored(&owner).await.ok_or(FmchError::NotLinked)?;
    let token = accounts::unseal(Some(&link.token)).map_err(|_| FmchError::NotLinked)?;
    if token.is_empty() {
        return Err(FmchError::NotLinked.into());
    }
    Ok((owner, token))
}

async fn keep(owner: &str, token: &str, account: &FmchAccount) -> Result<()> {
    let mut map = links().await;
    map.insert(owner.to_string(), StoredLink { token: accounts::seal(token), account: account.clone(), linked_at: now_ms() });
    save_links(&map).await
}

async fn forget(owner: &str) -> Result<()> {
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
    run(mock(), channel, args).await
}

async fn run<C: FmchClient>(c: &C, channel: &str, args: Args) -> Result<Value> {
    match channel {
        "fmch:status" => {
            let owner = owner().await.ok();
            let linked = match &owner {
                Some(o) => stored(&o.key).await.map(|l| l.account),
                None => None,
            };
            json(jv!({
                "enabled": true,
                "mock": true,
                "signedIn": owner.is_some(),
                "canCreate": owner.as_ref().is_some_and(|o| o.microsoft),
                "linked": linked
            }))
        }
        "fmch:createAccount" => {
            let owner = owner().await?;
            if !owner.microsoft {
                bail!("fmch:signIn");
            }
            let linked = c.create_account(&owner.uuid, &owner.name).await?;
            keep(&owner.key, &linked.token, &linked.account).await?;
            json(linked.account)
        }
        "fmch:linkStart" => {
            owner().await?;
            json(c.start_link().await?)
        }
        "fmch:linkFinish" => {
            let owner = owner().await?;
            let given: String = args.get(0)?;
            let linked = c.finish_link(&given).await?;
            keep(&owner.key, &linked.token, &linked.account).await?;
            json(linked.account)
        }
        "fmch:unlink" => {
            let owner = owner().await?.key;
            if let Ok((_, tok)) = token().await {
                // Forgotten here even when FMCH can't be told (unreachable, already unlinked).
                let _ = c.unlink(&tok).await;
            }
            forget(&owner).await?;
            done()
        }
        "fmch:servers" => {
            let (owner, tok) = token().await?;
            match c.servers(&tok).await {
                Ok(list) => json(list.into_iter().map(view).collect::<Vec<_>>()),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:create" => {
            let (owner, tok) = token().await?;
            let req: CreateServer = args.get(0)?;
            match c.create_server(&tok, &req).await {
                Ok(s) => json(view(s)),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:start" | "fmch:stop" => {
            let (owner, tok) = token().await?;
            let id: String = args.get(0)?;
            let r = if channel == "fmch:start" { c.start(&tok, &id).await } else { c.stop(&tok, &id).await };
            match r {
                Ok(()) => done(),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:console" => {
            let (owner, tok) = token().await?;
            let id: String = args.get(0)?;
            let after: Option<u64> = args.get(1)?;
            match c.console(&tok, &id, after.unwrap_or(0)).await {
                Ok(lines) => json(lines),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:command" => {
            let (owner, tok) = token().await?;
            let id: String = args.get(0)?;
            let command: String = args.get(1)?;
            if command.trim().is_empty() {
                return done();
            }
            match c.command(&tok, &id, &command).await {
                Ok(()) => done(),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:credits" => {
            let (owner, tok) = token().await?;
            match c.credits(&tok).await {
                Ok(cr) => json(cr),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        "fmch:earn" => {
            let (owner, tok) = token().await?;
            match c.earn_link(&tok).await {
                Ok(url) => json(url),
                Err(e) => Err(fail(&owner, e).await),
            }
        }
        // Mods and plugins go through ResinCraft Relay (it sends the files over SFTP and deletes its copy). The relay
        // side doesn't exist yet, so the stand-in answers.
        "fmch:addons" | "fmch:addonSearch" | "fmch:plan" | "fmch:install" | "fmch:job" => {
            let (owner, tok) = token().await?;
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
