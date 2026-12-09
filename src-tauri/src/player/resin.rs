//! Resin Accounts: ResinCraft Relay's own accounts, for players who don't own Minecraft (yet). One gives the
//! launcher's online features (friends and chat, shared instances, the servers list, the inbox, Discover's community
//! projects) under a name, an ID and a friend code from the relay, and signs in again on another PC with its name and
//! password. It can't start Minecraft (`accounts::launch_auth_for` refuses it).
//!
//! When the player later signs in with a Microsoft account that owns Minecraft, the launcher asks whether to link the
//! two: linking merges the Resin Account into the Minecraft account on the relay (its friends, chats, shares and roles
//! move to the Minecraft UUID) and removes the Resin Account from this PC. Keeping them apart is remembered per
//! Minecraft account (`kept_apart`). Settings → Resin Accounts links or merges later.
//!
//! The relay's routes (relay-server resinacc.rs), all under `/api/chat/resin/`: `GET info`, `POST create {name,
//! password}` and `signin {name, password}` (both answer `{uuid, name, code, session}`), `POST password {old, new}`
//! and `POST merge {from: <the Resin Account's session>}` or `{name, password}`, with the target account's session.
//! A Resin Account's ID is a UUID with version nibble 8, which Mojang never hands out.

use anyhow::{bail, Result};
use serde::Serialize;
use serde_json::{json, Value};

use super::accounts;
use crate::core::types::AccountView;
use crate::server::relay;
use crate::{bail_tr, err_tr};

pub const MIN_PASSWORD: usize = 8;
pub const MAX_PASSWORD: usize = 128;

/// A Resin Account's ID: a UUID whose version nibble is 8 (dashed or not).
pub fn is_resin_uuid(uuid: &str) -> bool {
    let hex: Vec<u8> = uuid.bytes().filter(|b| *b != b'-').collect();
    hex.len() == 32 && hex.iter().all(u8::is_ascii_hexdigit) && hex[12] == b'8'
}

pub fn valid_name(name: &str) -> bool {
    (3..=16).contains(&name.len()) && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

fn check_password(password: &str) -> Result<()> {
    let n = password.chars().count();
    if !(MIN_PASSWORD..=MAX_PASSWORD).contains(&n) {
        bail_tr!("resinAcc.badPassword", "Passwords are {min} to {max} characters.", min = MIN_PASSWORD, max = MAX_PASSWORD);
    }
    Ok(())
}

/// Why the relay can't be used with a Resin Account right now: its session ran out or was signed out.
pub fn signed_out(name: &str) -> anyhow::Error {
    err_tr!("resinAcc.signedOut", "Sign in to your Resin Account {name} again: Settings → Resin Accounts → Sign in.", name = name)
}

/// One of the relay's Resin Account routes, with a session (`bearer`) or without.
async fn call(method: &str, path: &str, body: Option<Value>, bearer: Option<&str>) -> Result<Value> {
    let Some(s) = relay::settings() else {
        bail_tr!("resinAcc.noRelay", "This build of ResinCraft has no relay, so it has no Resin Accounts.");
    };
    let url = format!("https://{}/api/chat/resin/{path}", s.domain);
    let http = crate::core::ctx::http();
    let mut req = if method == "GET" { http.get(url) } else { http.post(url).json(&body.unwrap_or_else(|| json!({}))) };
    if let Some(b) = bearer {
        req = req.bearer_auth(b);
    }
    let res = req
        .timeout(std::time::Duration::from_secs(30))
        .send()
        .await
        .map_err(|e| err_tr!("resinAcc.unreachable", "Couldn't reach ResinCraft Relay ({error}).", error = e.without_url().to_string()))?;
    let status = res.status();
    if status.as_u16() == 404 {
        bail_tr!("resinAcc.notYet", "This ResinCraft Relay doesn't have Resin Accounts yet.");
    }
    let answer: Value = res.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        let why = answer.get("error").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| format!("HTTP {}", status.as_u16()));
        return Err(err_tr!("resinAcc.relaySaid", "ResinCraft Relay: {error}", error = why));
    }
    Ok(answer)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResinInfo {
    /// This build has a relay.
    pub available: bool,
    /// The relay makes new Resin Accounts (its admins can close that; signing in still works).
    pub enabled: bool,
    pub min_password: usize,
}

pub async fn info() -> ResinInfo {
    if relay::settings().is_none() {
        return ResinInfo { available: false, enabled: false, min_password: MIN_PASSWORD };
    }
    let enabled = call("GET", "info", None, None).await.ok().and_then(|v| v.get("enabled").and_then(Value::as_bool)).unwrap_or(false);
    ResinInfo { available: true, enabled, min_password: MIN_PASSWORD }
}

/// The relay's answer to create and sign-in: the account is saved as the active one, with its relay session.
async fn signed_in(answer: Value) -> Result<AccountView> {
    let field = |k: &str| answer.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
    let (uuid, name, session) = (field("uuid"), field("name"), field("session"));
    if !is_resin_uuid(&uuid) || name.is_empty() || session.is_empty() {
        bail!("ResinCraft Relay's answer had no account in it");
    }
    relay::keep_session(&uuid, Some(&session)).await;
    accounts::save_resin(&uuid, &name).await
}

pub async fn create(name: &str, password: &str) -> Result<AccountView> {
    let name = name.trim();
    if !valid_name(name) {
        bail_tr!("accounts.badUsername", "Usernames are 3–16 characters: letters, numbers and _");
    }
    check_password(password)?;
    signed_in(call("POST", "create", Some(json!({ "name": name, "password": password })), None).await?).await
}

pub async fn sign_in(name: &str, password: &str) -> Result<AccountView> {
    let name = name.trim();
    if name.is_empty() || password.is_empty() {
        bail_tr!("resinAcc.fillIn", "Type the Resin Account's name and password.");
    }
    signed_in(call("POST", "signin", Some(json!({ "name": name, "password": password })), None).await?).await
}

/// The relay account (and its session) behind a stored account id.
async fn relay_account(id: &str) -> Result<(accounts::MicrosoftAccount, String)> {
    let Some(acc) = accounts::microsoft_accounts().await.into_iter().find(|a| a.id == id) else {
        return Err(relay::needs_microsoft());
    };
    let (session, _) = relay::session_token(&acc).await?;
    Ok((acc, session))
}

pub async fn change_password(id: &str, old: &str, new: &str) -> Result<()> {
    check_password(new)?;
    let (acc, session) = relay_account(id).await?;
    if !acc.resin {
        bail!("not a Resin Account");
    }
    call("POST", "password", Some(json!({ "old": old, "new": new })), Some(&session)).await?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Merged {
    /// The account everything is under now.
    pub name: String,
    /// What moved, as the relay counted it (friends, conversations, messages, shares…).
    pub moved: Value,
}

async fn merged(answer: Value, target: &accounts::MicrosoftAccount) -> Merged {
    let name = answer.get("name").and_then(Value::as_str).filter(|n| !n.is_empty()).unwrap_or(&target.username).to_string();
    Merged { name, moved: answer.get("moved").cloned().unwrap_or(Value::Null) }
}

/// Links a Resin Account on this PC (`resin_id`) to another account on it (`target_id`, usually the Minecraft account
/// just signed in): the relay moves everything to the target, and the Resin Account leaves this PC.
pub async fn merge(resin_id: &str, target_id: &str) -> Result<Merged> {
    if resin_id == target_id {
        bail!("an account can't be merged into itself");
    }
    let (resin, from) = relay_account(resin_id).await?;
    if !resin.resin {
        bail!("only a Resin Account can be merged into another account");
    }
    let (target, session) = relay_account(target_id).await?;
    let answer = call("POST", "merge", Some(json!({ "from": from })), Some(&session)).await?;
    relay::keep_session(&resin.uuid, None).await;
    accounts::merged_away(resin_id, target_id).await?;
    Ok(merged(answer, &target).await)
}

/// Merges a Resin Account that isn't signed in on this PC (its name and password) into `target_id`.
pub async fn merge_by_password(name: &str, password: &str, target_id: &str) -> Result<Merged> {
    let name = name.trim();
    if name.is_empty() || password.is_empty() {
        bail_tr!("resinAcc.fillIn", "Type the Resin Account's name and password.");
    }
    let (target, session) = relay_account(target_id).await?;
    let answer = call("POST", "merge", Some(json!({ "name": name, "password": password })), Some(&session)).await?;
    // The same Resin Account signed in here too: it's gone now.
    if let Some(uuid) = answer.get("from").and_then(Value::as_str) {
        if let Some(local) = accounts::microsoft_accounts().await.into_iter().find(|a| a.resin && relay::same_account(&a.uuid, uuid)) {
            relay::keep_session(&local.uuid, None).await;
            accounts::merged_away(&local.id, target_id).await?;
        }
    }
    Ok(merged(answer, &target).await)
}

/// "Keep them apart": the Resin Account stays as it is and the launcher doesn't ask again for this Minecraft account.
pub async fn keep_apart(resin_id: &str, mc_account_id: &str) -> Result<()> {
    let Some((_, uuid, _)) = accounts::account_by_id(mc_account_id).await else {
        bail_tr!("accounts.gone", "This account isn't signed in any more. It may have been removed.");
    };
    accounts::keep_apart(resin_id, &uuid).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resin_ids_are_version_8() {
        assert!(is_resin_uuid("1f0c3a2b-9d4e-8a11-b2c3-0123456789ab"));
        assert!(is_resin_uuid("1f0c3a2b9d4e8a11b2c30123456789ab"));
        // Mojang's (version 4) and offline profiles' (version 3) never are.
        assert!(!is_resin_uuid("069a79f4-44e9-4726-a5be-fca90e38aaf5"));
        assert!(!is_resin_uuid(&accounts::offline_uuid("Steve")));
        assert!(!is_resin_uuid("2535412345678901"));
        assert!(!is_resin_uuid("zz0c3a2b-9d4e-8a11-b2c3-0123456789ab"));
    }

    #[test]
    fn names_and_passwords() {
        assert!(valid_name("Sprout_42"));
        assert!(!valid_name("ab"));
        assert!(!valid_name("seventeen_chars_x"));
        assert!(!valid_name("no spaces"));
        assert!(check_password("12345678").is_ok());
        assert!(check_password("1234567").is_err());
        assert!(check_password(&"x".repeat(129)).is_err());
    }
}
