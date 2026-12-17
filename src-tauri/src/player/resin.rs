//! Resin Accounts: ResinCraft Relay's own accounts, for players who don't own Minecraft (yet). One gives the
//! launcher's online features (friends and chat, shared instances, the servers list, the inbox, Discover's community
//! projects) under a name, an ID and a friend code from the relay, and signs in again on another PC with its name (or
//! email address) and password. It plays like an offline profile (`accounts::launch_auth_for`): singleplayer and
//! offline-mode servers, under its name and the offline UUID of that name; online features keep the relay's UUID.
//!
//! When the player later signs in with a Microsoft account that owns Minecraft, the launcher asks whether to link the
//! two: linking merges the Resin Account into the Minecraft account on the relay (its friends, chats, shares and roles
//! move to the Minecraft UUID, and its name is freed) and removes the Resin Account from this PC. Keeping them apart is
//! remembered per Minecraft account (`kept_apart`). Settings → Resin Accounts links or merges later.
//!
//! Minecraft accounts' Resin sign-ins: the relay gives every Minecraft account a sign-in name; once the player sets a
//! password (Settings → Resin Accounts), that name and password sign in to the same Minecraft account on a PC or phone
//! without Microsoft. Such an account is stored as kind "resin" with the Minecraft UUID and name: online features,
//! offline play under its Minecraft name, never Resin Credit or the Store (the relay refuses those to it).
//!
//! The relay's routes (relay-server resinacc.rs and resinauth.rs), all under `/api/chat/resin/`: `GET info`, `POST
//! create/start {name, password, email}` (emails a code) and `create {name, password, email, code}`, `signin {name,
//! password, code?}` (`name` or email; `code` for two-factor sign-in), `forgot {who}` and `reset {who, code,
//! password}`; with a session: `GET me`, `POST password {old, new}`, `name {name}`, `email {email}`, `email/confirm
//! {code}`, `email/remove`, `2fa/setup`, `2fa/confirm {code}`, `2fa/off {password, code}`, and `merge {from}` or
//! `{name, password, code?}`. A Resin Account's ID is a UUID with version nibble 8, which Mojang never hands out.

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

/// The relay wants the code from the account's authenticator app (two-factor sign-in).
#[derive(Debug)]
struct NeedsCode(String);

impl std::fmt::Display for NeedsCode {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for NeedsCode {}

/// The relay turned the session away (401): it ran out, or a password change signed it out.
#[derive(Debug)]
struct SessionEnded(String);

impl std::fmt::Display for SessionEnded {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for SessionEnded {}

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
    // Cloudflare's own 502/503/504 page (the server was restarting or out of reach): not the relay's answer.
    if matches!(status.as_u16(), 502..=504) && answer.get("error").is_none() {
        bail_tr!("resinAcc.unreachable", "Couldn't reach ResinCraft Relay ({error}).", error = format!("HTTP {}", status.as_u16()));
    }
    if !status.is_success() {
        let why = answer.get("error").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| format!("HTTP {}", status.as_u16()));
        // The relay's `reason` for answers the player should read in their own language.
        let err = match answer.get("reason").and_then(Value::as_str) {
            Some("email-resin") => err_tr!("resinAcc.emailResin", "This email address already has a Resin Account. Sign in to it, or use Forgot password."),
            Some("email-microsoft") => err_tr!(
                "resinAcc.emailMicrosoft",
                "This email address is linked to a Microsoft account's Resin sign-in. Sign in with Microsoft, or use Forgot password."
            ),
            Some("rate-limited") => err_tr!("resinAcc.tooManyTries", "Too many tries. Wait 10 minutes and try again."),
            Some("email-failed") => err_tr!("resinAcc.emailFailed", "ResinCraft couldn't send the email just now. Try again in a few minutes."),
            _ => err_tr!("resinAcc.relaySaid", "ResinCraft Relay: {error}", error = why),
        };
        if answer.get("twoFactor").and_then(Value::as_bool) == Some(true) {
            return Err(anyhow::Error::new(NeedsCode(err.to_string())));
        }
        if status.as_u16() == 401 && bearer.is_some() {
            return Err(anyhow::Error::new(SessionEnded(err.to_string())));
        }
        return Err(err);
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
    /// New accounts need an email address confirmed with a code (the relay sends email); without, none is asked.
    pub email: bool,
}

pub async fn info() -> ResinInfo {
    if relay::settings().is_none() {
        return ResinInfo { available: false, enabled: false, min_password: MIN_PASSWORD, email: false };
    }
    let answer = call("GET", "info", None, None).await.ok();
    let flag = |k: &str| answer.as_ref().and_then(|v| v.get(k).and_then(Value::as_bool)).unwrap_or(false);
    ResinInfo { available: true, enabled: flag("enabled"), min_password: MIN_PASSWORD, email: flag("email") }
}

/// The relay's answer to create and sign-in: the account is saved as the active one, with its relay session. A
/// Minecraft account's Resin sign-in (`minecraft`) is saved as a Resin sign-in of that Minecraft account, unless this
/// PC has it signed in with Microsoft already.
async fn signed_in(answer: Value) -> Result<AccountView> {
    let field = |k: &str| answer.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
    let (uuid, name, session) = (field("uuid"), field("name"), field("session"));
    let minecraft = answer.get("minecraft").and_then(Value::as_bool) == Some(true);
    if (!is_resin_uuid(&uuid) && !minecraft) || name.is_empty() || session.is_empty() {
        bail!("ResinCraft Relay's answer had no account in it");
    }
    if minecraft && accounts::has_microsoft(&uuid).await {
        bail_tr!("resinAcc.haveMicrosoft", "{name} is signed in with Microsoft on this PC already: use that account.", name = name);
    }
    relay::keep_session(&uuid, Some(&session)).await;
    accounts::save_resin(&uuid, &name).await
}

/// First step of a new account where the relay sends email: checks everything and emails a code to `email`.
pub async fn create_start(name: &str, password: &str, email: &str) -> Result<()> {
    let name = name.trim();
    if !valid_name(name) {
        bail_tr!("accounts.badUsername", "Usernames are 3–16 characters: letters, numbers and _");
    }
    check_password(password)?;
    call("POST", "create/start", Some(json!({ "name": name, "password": password, "email": email.trim() })), None).await?;
    Ok(())
}

/// Makes the account (`email` and `code`: the address and the code emailed to it, where the relay sends email).
pub async fn create(name: &str, password: &str, email: &str, code: &str) -> Result<AccountView> {
    let name = name.trim();
    if !valid_name(name) {
        bail_tr!("accounts.badUsername", "Usernames are 3–16 characters: letters, numbers and _");
    }
    check_password(password)?;
    signed_in(call("POST", "create", Some(json!({ "name": name, "password": password, "email": email.trim(), "code": code.trim() })), None).await?).await
}

/// A sign-in's outcome: the account, or (two-factor sign-in, no code given yet) that a code is needed.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SignIn {
    pub account: Option<AccountView>,
    pub two_factor: bool,
}

/// Signs in with a name or email address and the password (and, for two-factor sign-in, the code).
pub async fn sign_in(name: &str, password: &str, code: &str) -> Result<SignIn> {
    let name = name.trim();
    if name.is_empty() || password.is_empty() {
        bail_tr!("resinAcc.fillIn", "Type the Resin Account's name and password.");
    }
    match call("POST", "signin", Some(json!({ "name": name, "password": password, "code": code.trim() })), None).await {
        Ok(answer) => Ok(SignIn { account: Some(signed_in(answer).await?), two_factor: false }),
        Err(e) if code.trim().is_empty() && e.downcast_ref::<NeedsCode>().is_some() => Ok(SignIn { account: None, two_factor: true }),
        Err(e) => Err(e),
    }
}

/// "Forgot password": the relay emails a code to the account's address (it answers the same for unknown names).
pub async fn forgot(who: &str) -> Result<()> {
    if who.trim().is_empty() {
        bail_tr!("resinAcc.fillIn", "Type the Resin Account's name and password.");
    }
    call("POST", "forgot", Some(json!({ "who": who.trim() })), None).await?;
    Ok(())
}

/// A new password with the emailed code; every Resin sign-in of the account is signed out.
pub async fn reset(who: &str, code: &str, password: &str) -> Result<()> {
    check_password(password)?;
    call("POST", "reset", Some(json!({ "who": who.trim(), "code": code.trim(), "password": password })), None).await?;
    Ok(())
}

/// The relay account (and its session) behind a stored account id.
async fn relay_account(id: &str) -> Result<(accounts::MicrosoftAccount, String)> {
    let Some(acc) = accounts::microsoft_accounts().await.into_iter().find(|a| a.id == id) else {
        return Err(relay::needs_microsoft());
    };
    let (session, _) = relay::session_token(&acc).await?;
    Ok((acc, session))
}

/// One of the session routes for the account `id`.
async fn with_session(id: &str, method: &str, path: &str, body: Option<Value>) -> Result<Value> {
    let (acc, session) = relay_account(id).await?;
    match call(method, path, body.clone(), Some(&session)).await {
        Err(e) if e.downcast_ref::<SessionEnded>().is_some() => {
            // The session ended: a Microsoft account signs in again once; a Resin sign-in needs its password.
            relay::forget_session(&acc).await;
            if acc.resin {
                return Err(signed_out(&acc.username));
            }
            let (session, _) = relay::session_token(&acc).await?;
            call(method, path, body, Some(&session)).await
        }
        other => other,
    }
}

/// The account's Resin sign-in as the relay has it (`GET me`): `{uuid, name, resin, code, signin: {name, password}?,
/// fromSignin, email, emailPending, twoFactor, emailOn}`. For a Minecraft account the relay makes its sign-in now if
/// it had none.
/// A Resin Account's `clash`: `{name, uuid}` of a Minecraft player with its name, or null. A Resin Account renamed on
/// another PC gets its new name here too.
pub async fn me(id: &str) -> Result<Value> {
    let answer = with_session(id, "GET", "me", None).await?;
    if answer.get("resin").and_then(Value::as_bool) == Some(true) {
        if let Some(name) = answer.get("name").and_then(Value::as_str).filter(|n| valid_name(n)) {
            accounts::renamed_resin(id, name).await?;
        }
    }
    Ok(answer)
}

/// A new password: a Resin Account (or a Resin sign-in) needs the old one; a Minecraft account signed in with
/// Microsoft here doesn't (that's how a forgotten one is replaced). The account's other Resin sign-ins are signed out.
pub async fn change_password(id: &str, old: &str, new: &str) -> Result<()> {
    check_password(new)?;
    with_session(id, "POST", "password", Some(json!({ "old": old, "new": new }))).await?;
    Ok(())
}

/// A new name: a Minecraft account's sign-in name, or a Resin Account's own name (it shows, chats and plays under it;
/// its offline UUID stays, see `accounts::renamed_resin`).
pub async fn rename(id: &str, name: &str) -> Result<String> {
    let name = name.trim();
    if !valid_name(name) {
        bail_tr!("accounts.badUsername", "Usernames are 3–16 characters: letters, numbers and _");
    }
    let answer = with_session(id, "POST", "name", Some(json!({ "name": name }))).await?;
    let name = answer.get("name").and_then(Value::as_str).unwrap_or(name).to_string();
    if let Some((kind, uuid, _)) = accounts::account_by_id(id).await {
        if kind == "resin" && is_resin_uuid(&uuid) {
            accounts::renamed_resin(id, &name).await?;
        }
    }
    Ok(name)
}

pub async fn email_start(id: &str, email: &str) -> Result<()> {
    with_session(id, "POST", "email", Some(json!({ "email": email.trim() }))).await?;
    Ok(())
}

pub async fn email_confirm(id: &str, code: &str) -> Result<()> {
    with_session(id, "POST", "email/confirm", Some(json!({ "code": code.trim() }))).await?;
    Ok(())
}

pub async fn email_remove(id: &str) -> Result<()> {
    with_session(id, "POST", "email/remove", None).await?;
    Ok(())
}

/// Two-factor sign-in, step one: `{secret, uri}` for the authenticator app.
pub async fn two_factor_setup(id: &str) -> Result<Value> {
    with_session(id, "POST", "2fa/setup", None).await
}

/// Step two: a code from the app turns it on. `{recoveryCodes}`, shown once.
pub async fn two_factor_confirm(id: &str, code: &str) -> Result<Value> {
    with_session(id, "POST", "2fa/confirm", Some(json!({ "code": code.trim() }))).await
}

pub async fn two_factor_off(id: &str, password: &str, code: &str) -> Result<()> {
    with_session(id, "POST", "2fa/off", Some(json!({ "password": password, "code": code.trim() }))).await?;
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
    if !resin.resin || !is_resin_uuid(&resin.uuid) {
        bail!("only a Resin Account can be merged into another account");
    }
    let (target, session) = relay_account(target_id).await?;
    let answer = call("POST", "merge", Some(json!({ "from": from })), Some(&session)).await?;
    relay::keep_session(&resin.uuid, None).await;
    accounts::merged_away(resin_id, target_id).await?;
    Ok(merged(answer, &target).await)
}

/// Merges a Resin Account that isn't signed in on this PC (its name or email, password, and its two-factor code when
/// it has that) into `target_id`.
pub async fn merge_by_password(name: &str, password: &str, code: &str, target_id: &str) -> Result<Merged> {
    let name = name.trim();
    if name.is_empty() || password.is_empty() {
        bail_tr!("resinAcc.fillIn", "Type the Resin Account's name and password.");
    }
    let (target, session) = relay_account(target_id).await?;
    let answer = match call("POST", "merge", Some(json!({ "name": name, "password": password, "code": code.trim() })), Some(&session)).await {
        Err(e) if code.trim().is_empty() && e.downcast_ref::<NeedsCode>().is_some() => {
            bail_tr!("resinAcc.needsCode", "This Resin Account has two-factor sign-in: type the code from its authenticator app too.")
        }
        other => other?,
    };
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
