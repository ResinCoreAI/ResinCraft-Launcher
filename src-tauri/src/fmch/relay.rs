//! FMCH through ResinCraft Relay (the relay's fmch.rs, `/api/fmch/*`): the relay is FMCH's OAuth client, holds the
//! partner key and every player's FMCH tokens, and makes each FMCH call with the player's own IP address. The launcher
//! only sends its relay session (Authorization: Bearer), like Streaming's YouTube sign-in (stream/youtube.rs).
//!
//! Linking: `start_link` returns the relay's FMCH authorize page (opened in the browser); FMCH sends the browser back
//! to the relay; `finish_link(state)` asks the relay once whether it's done (`Pending` until then; the UI asks again).
//!
//! The relay's errors are `{error, code}`; [`map_error`] turns them into [`FmchError`]. A relay without FMCH (404 with
//! no code, from before FMCH, or 503 notConfigured) is `Unavailable`.

use std::time::Duration;

use serde::Deserialize;
use serde_json::{json, Value};

use super::client::*;
use crate::core::ctx::http;
use crate::player::accounts;
use crate::server::relay;

const TIMEOUT: Duration = Duration::from_secs(45);

#[derive(Default)]
pub struct RelayClient;

/// The relay's `GET /api/fmch/status`.
#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RelayStatus {
    /// FMCH is set up on the relay (linking works).
    pub configured: bool,
    /// The relay can make an FMCH account for this (Microsoft) account.
    pub can_create: bool,
    pub account: Option<FmchAccount>,
    /// Which of FMCH's features work (absent from a relay from before: all on).
    pub features: Features,
}

/// The relay's error answer as the UI's code. `status` is the HTTP status, `retry_after` the Retry-After header.
pub fn map_error(status: u16, retry_after: Option<u64>, v: &Value) -> FmchError {
    let message = v.get("error").and_then(Value::as_str).unwrap_or_default().chars().take(300).collect::<String>();
    let retry = || v.get("retryAfter").and_then(Value::as_u64).or(retry_after).unwrap_or(30).clamp(1, 3600);
    match v.get("code").and_then(Value::as_str).unwrap_or_default() {
        "notLinked" => FmchError::NotLinked,
        "bannedIp" => FmchError::BannedIp,
        "notFound" => FmchError::NotFound,
        "notEnoughCredits" => FmchError::NotEnoughCredits,
        "rateLimited" => FmchError::RateLimited(retry()),
        "unreachable" => FmchError::Unreachable,
        "notConfigured" => FmchError::Unavailable,
        "linkExpired" => FmchError::LinkExpired,
        "linkCancelled" => FmchError::LinkCancelled,
        "needsMicrosoft" => FmchError::NeedsMicrosoft,
        "notAvailableYet" => FmchError::NotAvailableYet(v.get("feature").and_then(Value::as_str).unwrap_or_default().chars().filter(char::is_ascii_alphanumeric).take(32).collect()),
        "notOurs" => FmchError::NotOurs,
        "nameMismatch" => FmchError::NameMismatch,
        "api" => FmchError::Api { code: v.get("fmchCode").and_then(Value::as_str).unwrap_or("api").to_string(), message },
        // No code: by the HTTP status alone.
        "" => match status {
            401 => FmchError::NotLinked,
            402 => FmchError::NotEnoughCredits,
            403 => FmchError::BannedIp,
            // The route isn't there: a relay from before FMCH.
            404 | 405 | 503 => FmchError::Unavailable,
            501 => FmchError::NotAvailableYet(String::new()),
            429 => FmchError::RateLimited(retry()),
            502 | 504 => FmchError::Unreachable,
            _ => FmchError::Api { code: format!("http{status}"), message },
        },
        other => FmchError::Api { code: other.to_string(), message },
    }
}

/// A server id the relay could have sent (it checks too); anything else can't be on FMCH.
fn id_ok(id: &str) -> Result<(), FmchError> {
    if !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
        Ok(())
    } else {
        Err(FmchError::NotFound)
    }
}

/// One call to the relay's FMCH routes with this account's relay session: the JSON answer, or the error.
async fn call(method: &str, path: &str, body: Option<Value>) -> FmchResult<Value> {
    if relay::settings().is_none() {
        return Err(FmchError::Unavailable);
    }
    let account = accounts::active_microsoft_account().await.ok_or(FmchError::NeedsAccount)?;
    for retry in [false, true] {
        let (session, domain) = relay::session_token(&account).await.map_err(|_| FmchError::Unreachable)?;
        let url = format!("https://{domain}/api/fmch/{path}");
        let rb = match method {
            "POST" => http().post(&url).json(&body.clone().unwrap_or_else(|| json!({}))),
            "DELETE" => http().delete(&url).json(&body.clone().unwrap_or_else(|| json!({}))),
            _ => http().get(&url),
        };
        let res = rb.bearer_auth(&session).timeout(TIMEOUT).send().await.map_err(|_| FmchError::Unreachable)?;
        let status = res.status().as_u16();
        let retry_after = res.headers().get("retry-after").and_then(|v| v.to_str().ok()).and_then(|s| s.trim().parse().ok());
        let v: Value = res.json().await.unwrap_or(Value::Null);
        if (200..300).contains(&status) {
            return Ok(v);
        }
        // A 401 without the relay's notLinked code is the relay session itself: sign in to the relay again once.
        if status == 401 && v.get("code").is_none() && !retry {
            relay::forget_session(&account).await;
            continue;
        }
        return Err(map_error(status, retry_after, &v));
    }
    Err(FmchError::Unreachable)
}

fn field<T: serde::de::DeserializeOwned>(v: Value, key: &str) -> FmchResult<T> {
    serde_json::from_value(v.get(key).cloned().unwrap_or(Value::Null)).map_err(|_| FmchError::Api { code: "badAnswer".into(), message: format!("ResinCraft Relay's answer had no {key}") })
}

impl RelayClient {
    /// Whether FMCH is on this relay, and this account's link there.
    pub async fn status(&self) -> FmchResult<RelayStatus> {
        let v = call("GET", "status", None).await?;
        serde_json::from_value(v).map_err(|_| FmchError::Unavailable)
    }
}

impl FmchClient for RelayClient {
    async fn create_account(&self, _resincraft_id: &str, _name: &str) -> FmchResult<Linked> {
        // The relay knows who's asking from the relay session.
        let v = call("POST", "create-account", None).await?;
        Ok(Linked { token: String::new(), account: field(v, "account")? })
    }

    async fn start_link(&self) -> FmchResult<LinkStart> {
        let v = call("POST", "link/start", None).await?;
        let url: String = field(v.clone(), "url")?;
        // Only ever a web page is opened.
        if !url.starts_with("https://") && !url.starts_with("http://") {
            return Err(FmchError::Api { code: "badAnswer".into(), message: "ResinCraft Relay's link page isn't a web address".into() });
        }
        Ok(LinkStart { method: LinkMethod::Authorize, url, state: field(v, "state")? })
    }

    async fn finish_link(&self, state: &str) -> FmchResult<Linked> {
        let state = state.trim();
        if state.is_empty() || state.len() > 128 || !state.bytes().all(|b| b.is_ascii_alphanumeric()) {
            return Err(FmchError::LinkExpired);
        }
        let v = call("GET", &format!("link/status?state={state}"), None).await?;
        if v.get("linked").and_then(Value::as_bool) == Some(true) {
            return Ok(Linked { token: String::new(), account: field(v, "account")? });
        }
        Err(FmchError::Pending)
    }

    async fn unlink(&self, _token: &str) -> FmchResult<()> {
        call("POST", "unlink", None).await.map(|_| ())
    }

    async fn account(&self, _token: &str) -> FmchResult<FmchAccount> {
        field(call("GET", "account", None).await?, "account")
    }

    async fn servers(&self, _token: &str) -> FmchResult<Vec<FmchServer>> {
        field(call("GET", "servers", None).await?, "servers")
    }

    async fn server(&self, _token: &str, id: &str) -> FmchResult<FmchServer> {
        id_ok(id)?;
        field(call("GET", &format!("servers/{id}"), None).await?, "server")
    }

    async fn options(&self, _token: &str, pool: &str) -> FmchResult<CreateOptions> {
        let pool = if !pool.is_empty() && pool.len() <= 32 && pool.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') { pool } else { "free" };
        field(call("GET", &format!("servers/options?pool={pool}"), None).await?, "options")
    }

    async fn create_server(&self, _token: &str, req: &CreateServer) -> FmchResult<FmchServer> {
        field(call("POST", "servers", Some(json!(req))).await?, "server")
    }

    async fn delete_server(&self, _token: &str, id: &str, confirm_name: &str) -> FmchResult<()> {
        id_ok(id)?;
        call("DELETE", &format!("servers/{id}"), Some(json!({ "confirmName": confirm_name }))).await.map(|_| ())
    }

    async fn start(&self, _token: &str, id: &str) -> FmchResult<()> {
        id_ok(id)?;
        call("POST", &format!("servers/{id}/start"), None).await.map(|_| ())
    }

    async fn stop(&self, _token: &str, id: &str) -> FmchResult<()> {
        id_ok(id)?;
        call("POST", &format!("servers/{id}/stop"), None).await.map(|_| ())
    }

    async fn console(&self, _token: &str, id: &str, after: u64) -> FmchResult<Vec<ConsoleLine>> {
        id_ok(id)?;
        field(call("GET", &format!("servers/{id}/console?after={after}"), None).await?, "lines")
    }

    async fn command(&self, _token: &str, id: &str, command: &str) -> FmchResult<()> {
        id_ok(id)?;
        call("POST", &format!("servers/{id}/command"), Some(json!({ "command": command }))).await.map(|_| ())
    }

    async fn credits(&self, _token: &str) -> FmchResult<Credits> {
        let v = call("GET", "credits", None).await?;
        Ok(Credits { balance: field(v, "balance")? })
    }

    async fn earn_link(&self, _token: &str) -> FmchResult<String> {
        let url: String = field(call("POST", "earn-link", None).await?, "url")?;
        if url.starts_with("https://") || url.starts_with("http://") {
            Ok(url)
        } else {
            Err(FmchError::Api { code: "badAnswer".into(), message: "FreeMcHosting's credit page isn't a web address".into() })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_relays_errors_become_the_uis_codes() {
        let e = |status, v: Value| map_error(status, None, &v);
        assert_eq!(e(401, json!({ "code": "notLinked" })), FmchError::NotLinked);
        assert_eq!(e(403, json!({ "code": "bannedIp" })), FmchError::BannedIp);
        assert_eq!(e(404, json!({ "code": "notFound" })), FmchError::NotFound);
        assert_eq!(e(402, json!({ "code": "notEnoughCredits" })), FmchError::NotEnoughCredits);
        assert_eq!(e(429, json!({ "code": "rateLimited", "retryAfter": 12 })), FmchError::RateLimited(12));
        assert_eq!(map_error(429, Some(40), &json!({ "code": "rateLimited" })), FmchError::RateLimited(40), "Retry-After when the body has none");
        assert_eq!(e(502, json!({ "code": "unreachable" })), FmchError::Unreachable);
        assert_eq!(e(503, json!({ "code": "notConfigured" })), FmchError::Unavailable);
        assert_eq!(e(404, json!({ "code": "linkExpired" })), FmchError::LinkExpired);
        assert_eq!(e(403, json!({ "code": "linkCancelled" })), FmchError::LinkCancelled);
        assert_eq!(e(403, json!({ "code": "needsMicrosoft" })), FmchError::NeedsMicrosoft);
        assert_eq!(e(422, json!({ "code": "api", "fmchCode": "server_limit", "error": "Free servers: 2 at most" })), FmchError::Api { code: "server_limit".into(), message: "Free servers: 2 at most".into() });
        assert_eq!(e(403, json!({ "code": "linkFailed", "error": "invalid_grant" })), FmchError::Api { code: "linkFailed".into(), message: "invalid_grant".into() });
        // A relay from before FMCH: the route isn't there.
        assert_eq!(e(404, json!({ "error": "not found" })), FmchError::Unavailable);
        assert_eq!(e(401, Value::Null), FmchError::NotLinked);
        assert_eq!(e(403, Value::Null), FmchError::BannedIp);
        assert_eq!(e(402, Value::Null), FmchError::NotEnoughCredits);
        assert_eq!(e(429, Value::Null), FmchError::RateLimited(30));
        assert_eq!(e(504, Value::Null), FmchError::Unreachable);
        assert_eq!(e(500, json!({ "error": "boom" })), FmchError::Api { code: "http500".into(), message: "boom".into() });
        assert!(!e(403, json!({ "code": "bannedIp" })).retryable(), "a banned IP is never retried");
        // What FMCH doesn't offer yet, and its delete refusals.
        assert_eq!(e(501, json!({ "code": "notAvailableYet", "feature": "console", "error": "FreeMcHosting doesn't offer this in ResinCraft yet" })), FmchError::NotAvailableYet("console".into()));
        assert_eq!(e(501, Value::Null), FmchError::NotAvailableYet(String::new()));
        assert_eq!(e(403, json!({ "code": "notOurs", "error": "Only servers made in ResinCraft can be deleted here" })), FmchError::NotOurs);
        assert_eq!(e(400, json!({ "code": "nameMismatch" })), FmchError::NameMismatch);
    }

    #[test]
    fn the_relays_answers_read_as_the_launchers_types() {
        let v = json!({ "servers": [{ "id": "s1", "name": "SMP", "status": "online", "address": "free.fmch.example", "port": 25570, "minecraftVersion": "1.21.1", "software": "paper", "tier": "free", "playersOnline": 1, "maxPlayers": 10 }] });
        let list: Vec<FmchServer> = field(v, "servers").unwrap();
        assert_eq!((list[0].status, list[0].join_address().as_deref()), (ServerStatus::Online, Some("free.fmch.example:25570")));
        let st: RelayStatus = serde_json::from_value(json!({ "configured": true, "canCreate": false, "linked": true, "account": { "id": "fm-1", "name": "PuirkleFM" } })).unwrap();
        assert_eq!((st.configured, st.can_create, st.account.map(|a| a.name)), (true, false, Some("PuirkleFM".to_string())));
        assert!(st.features.power, "a relay that doesn't list features: all on");
        let st: RelayStatus = serde_json::from_value(json!({ "configured": true, "features": { "console": false, "command": false, "power": false, "earnLink": false, "createAccount": false, "createServer": true, "deleteServer": true } })).unwrap();
        assert_eq!(st.features, Features::FMCH_NOW);
        let o: CreateOptions = field(json!({ "options": { "known": false, "pool": "free", "pools": [], "nameMax": 32, "memoryMb": { "min": null, "max": null, "default": null, "step": null, "choices": [] } } }), "options").unwrap();
        assert_eq!((o.known, o.name_max, o.memory_mb.default), (false, 32, None));
        let lines: Vec<ConsoleLine> = field(json!({ "lines": [{ "seq": 3, "text": "Done" }] }), "lines").unwrap();
        assert_eq!(lines[0].seq, 3);
        assert!(field::<Vec<FmchServer>>(json!({}), "servers").is_err());
        assert!(id_ok("s1-a_B").is_ok() && id_ok("../x").is_err() && id_ok("").is_err());
    }
}
