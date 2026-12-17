//! FMCH through ResinCraft Relay (the relay's fmch.rs, `/api/fmch/*`): the relay is FMCH's OAuth client, holds the
//! partner key and every player's FMCH tokens, and makes each FMCH call with the player's own IP address. The launcher
//! only sends its relay session (Authorization: Bearer), like Streaming's YouTube sign-in (stream/youtube.rs).
//!
//! Linking: `start_link` returns the relay's FMCH authorize page (opened in the browser); FMCH sends the browser back
//! to the relay; `finish_link(state)` asks the relay once whether it's done (`Pending` until then; the UI asks again).
//!
//! The relay's errors are `{error, code}`; [`map_error`] turns them into [`FmchError`]. A relay without FMCH (404 with
//! no code, from before FMCH, or 503 notConfigured) is `Unavailable`.
//!
//! Files go through the relay too: listing, reading and writing text (up to 2 MiB), new folders and renames as JSON;
//! uploads (up to 95 MiB) and downloads (up to 256 MiB) as raw bytes streamed from and to a file on this PC, never
//! held whole in memory.

use std::path::Path;
use std::time::Duration;

use serde::Deserialize;
use serde_json::{json, Value};

use super::client::*;
use crate::core::ctx::http;
use crate::player::accounts;
use crate::server::relay;

const TIMEOUT: Duration = Duration::from_secs(45);
/// Uploads and downloads: big files on slow connections.
const LONG: Duration = Duration::from_secs(2 * 3600);

#[derive(Default, Clone, Copy)]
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
        "tooLarge" => FmchError::TooLarge,
        "api" => FmchError::Api { code: v.get("fmchCode").and_then(Value::as_str).unwrap_or("api").to_string(), message },
        // No code: by the HTTP status alone.
        "" => match status {
            401 => FmchError::NotLinked,
            402 => FmchError::NotEnoughCredits,
            403 => FmchError::BannedIp,
            // The route isn't there: a relay from before FMCH.
            404 | 405 | 503 => FmchError::Unavailable,
            501 => FmchError::NotAvailableYet(String::new()),
            413 => FmchError::TooLarge,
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

/// One request to the relay's FMCH routes with this account's relay session: the answer when it's a success, else the
/// relay's error. `make` builds the request for a URL (called again when the relay session has to be renewed).
async fn send<F>(path: &str, make: F) -> FmchResult<reqwest::Response>
where
    F: Fn(&str) -> FmchResult<reqwest::RequestBuilder> + Send + Sync,
{
    if relay::settings().is_none() {
        return Err(FmchError::Unavailable);
    }
    let account = accounts::active_microsoft_account().await.ok_or(FmchError::NeedsAccount)?;
    for retry in [false, true] {
        let (session, domain) = relay::session_token(&account).await.map_err(|_| FmchError::Unreachable)?;
        let url = format!("https://{domain}/api/fmch/{path}");
        let res = make(&url)?.bearer_auth(&session).send().await.map_err(|_| FmchError::Unreachable)?;
        let status = res.status().as_u16();
        if (200..300).contains(&status) {
            return Ok(res);
        }
        let retry_after = res.headers().get("retry-after").and_then(|v| v.to_str().ok()).and_then(|s| s.trim().parse().ok());
        let v: Value = res.json().await.unwrap_or(Value::Null);
        // A 401 without the relay's notLinked code is the relay session itself: sign in to the relay again once.
        if status == 401 && v.get("code").is_none() && !retry {
            relay::forget_session(&account).await;
            continue;
        }
        return Err(map_error(status, retry_after, &v));
    }
    Err(FmchError::Unreachable)
}

/// One JSON call to the relay's FMCH routes: the JSON answer, or the error.
async fn call(method: &str, path: &str, body: Option<Value>) -> FmchResult<Value> {
    let res = send(path, |url| {
        Ok(match method {
            "POST" => http().post(url).json(&body.clone().unwrap_or_else(|| json!({}))),
            "DELETE" => http().delete(url).json(&body.clone().unwrap_or_else(|| json!({}))),
            "PUT" => http().put(url).json(&body.clone().unwrap_or_else(|| json!({}))),
            _ => http().get(url),
        }
        .timeout(TIMEOUT))
    })
    .await?;
    Ok(res.json().await.unwrap_or(Value::Null))
}

/// A value for the query string.
fn q(v: &str) -> String {
    urlencoding::encode(v).into_owned()
}

/// Something on this PC went wrong (the picked file can't be read, the save place can't be written).
fn local(e: std::io::Error) -> FmchError {
    FmchError::Api { code: "localFile".into(), message: e.to_string() }
}

/// Writes a download to `dest` as it comes (through `dest.part`, renamed when complete), refusing more than `cap` bytes.
async fn save_stream(mut res: reqwest::Response, dest: &Path, cap: u64) -> FmchResult<u64> {
    use tokio::io::AsyncWriteExt;
    if res.content_length().is_some_and(|n| n > cap) {
        return Err(FmchError::TooLarge);
    }
    let tmp = dest.with_extension(match dest.extension() {
        Some(e) => format!("{}.part", e.to_string_lossy()),
        None => "part".into(),
    });
    let mut out = tokio::fs::File::create(&tmp).await.map_err(local)?;
    let mut got = 0u64;
    let copied: FmchResult<()> = async {
        while let Some(chunk) = res.chunk().await.map_err(|_| FmchError::Unreachable)? {
            got += chunk.len() as u64;
            if got > cap {
                return Err(FmchError::TooLarge);
            }
            out.write_all(&chunk).await.map_err(local)?;
        }
        out.flush().await.map_err(local)
    }
    .await;
    drop(out);
    if let Err(e) = copied {
        let _ = tokio::fs::remove_file(&tmp).await;
        return Err(e);
    }
    tokio::fs::rename(&tmp, dest).await.map_err(local)?;
    Ok(got)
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

    /// The relay name pointed at this server (`{name, baseDomain}`; name null when none).
    pub async fn relay_name(&self, id: &str) -> FmchResult<Value> {
        call("GET", &format!("servers/{id}/relay-name"), None).await
    }

    /// Points one of the player's reserved relay names at this server: players who join it go straight to the server.
    pub async fn set_relay_name(&self, id: &str, name: &str) -> FmchResult<Value> {
        call("PUT", &format!("servers/{id}/relay-name"), Some(json!({ "name": name }))).await
    }

    pub async fn clear_relay_name(&self, id: &str) -> FmchResult<Value> {
        call("DELETE", &format!("servers/{id}/relay-name"), None).await
    }

    /// Who may start the server by joining it through its relay name while it's asleep (relay 2.1.5): "off",
    /// "friends" (the owner's friends and the server's whitelist) or "anyone". Each start uses the owner's credits.
    pub async fn set_wake(&self, id: &str, who: &str) -> FmchResult<Value> {
        call("PUT", &format!("servers/{id}/wake"), Some(json!({ "who": who }))).await
    }

    /// The server's listing in Find servers (relay 2.1.9): `{id, state, message?, url?, address, title, description,
    /// tags, …}`; state "off" without one.
    pub async fn listing(&self, id: &str) -> FmchResult<Value> {
        id_ok(id)?;
        call("GET", &format!("servers/{id}/listing"), None).await
    }

    /// Lists the server in Find servers (or updates its listing): `{title, description?, tags?, …}`. The relay uses
    /// FMCH's address for the player's own server, or its relay name.
    pub async fn set_listing(&self, id: &str, body: Value) -> FmchResult<Value> {
        id_ok(id)?;
        call("PUT", &format!("servers/{id}/listing"), Some(body)).await
    }

    pub async fn clear_listing(&self, id: &str) -> FmchResult<Value> {
        id_ok(id)?;
        call("DELETE", &format!("servers/{id}/listing"), None).await
    }

    /// `{state}` of the FMCH server behind a relay name: "asleep", "starting", "online" or "unknown" (relay 2.1.5).
    pub async fn wake_status(&self, address: &str) -> FmchResult<Value> {
        call("GET", &format!("wake-status?address={}", urlencoding::encode(address)), None).await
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

    async fn power(&self, _token: &str, id: &str, action: PowerAction) -> FmchResult<()> {
        id_ok(id)?;
        call("POST", &format!("servers/{id}/power"), Some(json!({ "action": action.as_str() }))).await.map(|_| ())
    }

    async fn console(&self, _token: &str, id: &str, after: u64) -> FmchResult<ConsoleReply> {
        id_ok(id)?;
        let v = call("GET", &format!("servers/{id}/console?after={after}"), None).await?;
        serde_json::from_value(v).map_err(|_| FmchError::Api { code: "badAnswer".into(), message: "ResinCraft Relay's console answer couldn't be read".into() })
    }

    async fn command(&self, _token: &str, id: &str, command: &str) -> FmchResult<()> {
        id_ok(id)?;
        call("POST", &format!("servers/{id}/command"), Some(json!({ "command": command }))).await.map(|_| ())
    }

    async fn files(&self, _token: &str, id: &str, directory: &str, page: u32, per_page: u32) -> FmchResult<FileList> {
        id_ok(id)?;
        let dir = server_path(directory)?;
        let (page, per_page) = (page.max(1), per_page.clamp(1, PER_PAGE_MAX));
        let v = call("GET", &format!("servers/{id}/files?directory={}&page={page}&perPage={per_page}&sort=name_asc", q(&dir)), None).await?;
        serde_json::from_value(v).map_err(|_| FmchError::Api { code: "badAnswer".into(), message: "ResinCraft Relay's file list couldn't be read".into() })
    }

    async fn read_file(&self, _token: &str, id: &str, path: &str) -> FmchResult<FileText> {
        id_ok(id)?;
        let path = server_path(path)?;
        let v = call("GET", &format!("servers/{id}/files/read?path={}", q(&path)), None).await?;
        serde_json::from_value(v).map_err(|_| FmchError::Api { code: "badAnswer".into(), message: "ResinCraft Relay's file answer couldn't be read".into() })
    }

    async fn write_file(&self, _token: &str, id: &str, path: &str, content: &str) -> FmchResult<()> {
        id_ok(id)?;
        let path = server_path(path)?;
        if content.len() > TEXT_MAX {
            return Err(FmchError::TooLarge);
        }
        call("POST", &format!("servers/{id}/files/write"), Some(json!({ "path": path, "content": content }))).await.map(|_| ())
    }

    async fn mkdir(&self, _token: &str, id: &str, root: &str, name: &str) -> FmchResult<()> {
        id_ok(id)?;
        let (root, name) = (server_path(root)?, file_name(name)?);
        call("POST", &format!("servers/{id}/files/mkdir"), Some(json!({ "root": root, "name": name }))).await.map(|_| ())
    }

    async fn rename(&self, _token: &str, id: &str, root: &str, from: &str, to: &str) -> FmchResult<()> {
        id_ok(id)?;
        let (root, from, to) = (server_path(root)?, relative_path(from)?, relative_path(to)?);
        call("POST", &format!("servers/{id}/files/rename"), Some(json!({ "root": root, "from": from, "to": to }))).await.map(|_| ())
    }

    async fn delete_files(&self, _token: &str, id: &str, root: &str, files: &[String]) -> FmchResult<()> {
        id_ok(id)?;
        let root = server_path(root)?;
        let files = files.iter().map(|f| relative_path(f)).collect::<FmchResult<Vec<_>>>()?;
        call("POST", &format!("servers/{id}/files/delete"), Some(json!({ "root": root, "files": files }))).await.map(|_| ())
    }

    async fn upload(&self, _token: &str, id: &str, directory: &str, filename: &str, local_file: &Path) -> FmchResult<Uploaded> {
        id_ok(id)?;
        let (dir, name) = (server_path(directory)?, file_name(filename)?);
        let len = tokio::fs::metadata(local_file).await.map_err(local)?.len();
        if len > UPLOAD_MAX {
            return Err(FmchError::TooLarge);
        }
        let from = local_file.to_path_buf();
        let res = send(&format!("servers/{id}/files/upload?directory={}&filename={}", q(&dir), q(&name)), move |url| {
            // Opened again if the request is sent again (a renewed relay session).
            let file = std::fs::File::open(&from).map_err(local)?;
            let body = reqwest::Body::wrap_stream(tokio_util::io::ReaderStream::with_capacity(tokio::fs::File::from_std(file), 256 * 1024));
            Ok(http()
                .post(url)
                .header(reqwest::header::CONTENT_TYPE, "application/octet-stream")
                .header(reqwest::header::CONTENT_LENGTH, len)
                .body(body)
                .timeout(LONG))
        })
        .await?;
        let v: Value = res.json().await.unwrap_or(Value::Null);
        let mut done: Uploaded = serde_json::from_value(v).unwrap_or_default();
        if done.bytes == 0 {
            done.bytes = len;
        }
        Ok(done)
    }

    async fn download(&self, _token: &str, id: &str, path: &str, dest: &Path) -> FmchResult<u64> {
        id_ok(id)?;
        let path = server_path(path)?;
        let res = send(&format!("servers/{id}/files/download?path={}", q(&path)), |url| Ok(http().get(url).timeout(LONG))).await?;
        save_stream(res, dest, DOWNLOAD_MAX).await
    }

    async fn credits(&self, _token: &str) -> FmchResult<Credits> {
        let v = call("GET", "credits", None).await?;
        // The exact balance (thousandths) from a newer relay, else the whole credits.
        let balance = match v.get("balanceMilli").and_then(Value::as_i64) {
            Some(milli) => milli as f64 / 1000.0,
            None => field::<f64>(v, "balance")?,
        };
        Ok(Credits { balance })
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
        // Files over the relay's limits, bad paths and FMCH's console troubles.
        assert_eq!(e(413, json!({ "code": "tooLarge", "error": "That file is over 2 MiB" })), FmchError::TooLarge);
        assert_eq!(e(413, Value::Null), FmchError::TooLarge);
        assert_eq!(e(400, json!({ "code": "badRequest", "error": "bad path" })), FmchError::Api { code: "badRequest".into(), message: "bad path".into() });
        assert_eq!(e(501, json!({ "code": "notAvailableYet", "feature": "fileDelete" })), FmchError::NotAvailableYet("fileDelete".into()));
        assert_eq!(e(502, json!({ "code": "api", "fmchCode": "consoleUnreadable", "error": "x" })).to_string(), "fmch:api:consoleUnreadable: x");
        assert_eq!(e(503, json!({ "code": "api", "fmchCode": "consoleLimit", "error": "y" })), FmchError::Api { code: "consoleLimit".into(), message: "y".into() });
    }

    #[test]
    fn the_relays_answers_read_as_the_launchers_types() {
        let v = json!({ "servers": [{ "id": "s1", "name": "SMP", "status": "online", "address": "free.fmch.example", "port": 25570, "minecraftVersion": "1.21.1", "software": "paper", "tier": "free", "playersOnline": 1, "maxPlayers": 10 }] });
        let list: Vec<FmchServer> = field(v, "servers").unwrap();
        assert_eq!((list[0].status, list[0].join_address().as_deref()), (ServerStatus::Online, Some("free.fmch.example:25570")));
        let st: RelayStatus = serde_json::from_value(json!({ "configured": true, "canCreate": false, "linked": true, "account": { "id": "fm-1", "name": "PuirkleFM" } })).unwrap();
        assert_eq!((st.configured, st.can_create, st.account.map(|a| a.name)), (true, false, Some("PuirkleFM".to_string())));
        assert!(st.features.power, "a relay that doesn't list features: all on");
        let st: RelayStatus = serde_json::from_value(json!({ "configured": true, "features": { "console": true, "command": true, "power": true, "earnLink": false, "createAccount": false, "createServer": true, "deleteServer": true, "files": true, "fileDelete": false, "properties": true, "players": true } })).unwrap();
        assert_eq!(st.features, Features::FMCH_NOW);
        let o: CreateOptions = field(json!({ "options": { "known": false, "pool": "free", "pools": [], "nameMax": 32, "memoryMb": { "min": null, "max": null, "default": null, "step": null, "choices": [] } } }), "options").unwrap();
        assert_eq!((o.known, o.name_max, o.memory_mb.default), (false, 32, None));
        let reply: ConsoleReply = serde_json::from_value(json!({ "lines": [{ "seq": 3, "text": "Done" }], "connected": false, "state": "starting", "stats": null })).unwrap();
        assert_eq!((reply.lines[0].seq, reply.connected, reply.state.as_deref()), (3, false, Some("starting")));
        let st: RelayStatus = serde_json::from_value(json!({ "configured": true, "features": { "console": true, "files": true } })).unwrap();
        assert!(st.features.files && !st.features.file_delete && !st.features.players, "a feature the relay doesn't list is off when it's a newer one");
        assert!(field::<Vec<FmchServer>>(json!({}), "servers").is_err());
        assert!(id_ok("s1-a_B").is_ok() && id_ok("../x").is_err() && id_ok("").is_err());
        assert_eq!(q("/mods/my mod&x.jar"), "%2Fmods%2Fmy%20mod%26x.jar");
    }

    #[tokio::test]
    async fn a_download_over_the_cap_leaves_nothing_behind() {
        let dir = std::env::temp_dir().join(format!("fmch-dl-test-{}", std::process::id()));
        tokio::fs::create_dir_all(&dir).await.unwrap();
        let dest = dir.join("x.jar");
        let res: reqwest::Response = http_response(vec![7u8; 64]);
        assert_eq!(save_stream(res, &dest, 16).await.unwrap_err(), FmchError::TooLarge);
        assert!(!dest.exists() && !dir.join("x.jar.part").exists());
        let res: reqwest::Response = http_response(vec![7u8; 64]);
        assert_eq!(save_stream(res, &dest, 1024).await.unwrap(), 64);
        assert_eq!(tokio::fs::read(&dest).await.unwrap().len(), 64);
        let _ = tokio::fs::remove_dir_all(&dir).await;
    }

    fn http_response(body: Vec<u8>) -> reqwest::Response {
        reqwest::Response::from(tauri::http::Response::builder().status(200).body(body).unwrap())
    }
}
