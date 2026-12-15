//! Custom capes: the player's own capes on ResinCraft Relay (relay capes.rs), designed in Accounts → Manage → Cape.
//! Other ResinCraft players see the cape in game through the Resin Cosmetics mod (content/cosmetics.rs), which asks
//! the relay itself; the launcher only lists, uploads, renames, deletes, wears and reports, each with the relay
//! session of the account being managed (a Microsoft account or a Resin Account).
//!
//! The UI's `capes:*` calls: `mine(accountId)`, `upload(accountId, name, pngDataUrl)`, `rename(accountId, id, name)`,
//! `delete(accountId, id)`, `wear(accountId, id|null, elytra?)` and `report(accountId, {uuid?, name?, hash?, reason})`.
//! Pictures are served by the relay (`https://<relay>/capes/<sha1>.png`); each cape in `mine` carries its `url`.

use anyhow::Result;
use serde_json::{json, Value};

use crate::core::router::Args;
use crate::player::accounts::{self, MicrosoftAccount};
use crate::server::relay;
use crate::{bail_tr, err_tr};

/// The relay account behind an Accounts entry: a Microsoft account or a Resin Account on this PC.
async fn account(id: &str) -> Result<MicrosoftAccount> {
    match accounts::microsoft_accounts().await.into_iter().find(|a| a.id == id) {
        Some(a) => Ok(a),
        None => bail_tr!("accounts.gone", "This account isn't signed in any more. It may have been removed."),
    }
}

/// One call to the relay's cape API as `account`, signing in again once when its session ran out.
async fn call(account: &MicrosoftAccount, method: reqwest::Method, path: &str, body: Option<Value>) -> Result<(Value, String)> {
    if relay::settings().is_none() {
        return Err(err_tr!("chat.noRelay", "This build of ResinCraft has no relay, so it has no chat."));
    }
    for retry in [false, true] {
        let (session, domain) = relay::session_token(account).await?;
        let mut req = crate::core::ctx::http().request(method.clone(), format!("https://{domain}{path}")).bearer_auth(&session).timeout(std::time::Duration::from_secs(45));
        if let Some(b) = &body {
            req = req.json(b);
        }
        let res = req.send().await.map_err(|e| err_tr!("chat.unreachable", "Couldn't reach ResinCraft Relay ({error}).", error = e.without_url().to_string()))?;
        let status = res.status();
        if status.as_u16() == 401 && !retry {
            relay::forget_session(account).await;
            continue;
        }
        let answer: Value = res.json().await.unwrap_or(Value::Null);
        if !status.is_success() {
            let why = answer.get("error").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| format!("HTTP {}", status.as_u16()));
            return Err(err_tr!("chat.relaySaid", "ResinCraft Relay: {error}", error = why));
        }
        return Ok((answer, domain));
    }
    Err(err_tr!("chat.relaySaid", "ResinCraft Relay: {error}", error = "HTTP 401"))
}

/// The relay's answer to `mine` (or `wear`), with each cape's picture address.
fn with_urls(mut v: Value, domain: &str) -> Value {
    if let Some(list) = v.get_mut("capes").and_then(Value::as_array_mut) {
        for c in list {
            let hash = c.get("hash").and_then(Value::as_str).unwrap_or_default().to_string();
            if is_hash(&hash) {
                c["url"] = json!(format!("https://{domain}/capes/{hash}.png"));
            }
        }
    }
    v
}

fn is_hash(s: &str) -> bool {
    s.len() == 40 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

fn is_cape_id(s: &str) -> bool {
    s.len() == 16 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

/// A picture from the UI: a PNG data URL (or bare base64), as base64.
fn png_base64(png: &str) -> String {
    png.trim().strip_prefix("data:image/png;base64,").unwrap_or(png.trim()).to_string()
}

pub async fn handle(channel: &str, args: Args) -> Result<Value> {
    let acc = account(&args.get::<String>(0)?).await?;
    match channel {
        "capes:mine" => {
            let (v, domain) = call(&acc, reqwest::Method::GET, "/api/capes/mine", None).await?;
            Ok(with_urls(v, &domain))
        }
        "capes:upload" => {
            let name: String = args.get(1)?;
            let png: String = args.get(2)?;
            let (v, _) = call(&acc, reqwest::Method::POST, "/api/capes", Some(json!({ "name": name, "png": png_base64(&png) }))).await?;
            Ok(v)
        }
        "capes:rename" => {
            let id: String = args.get(1)?;
            let name: String = args.get(2)?;
            if !is_cape_id(&id) {
                anyhow::bail!("not a cape: {id}");
            }
            Ok(call(&acc, reqwest::Method::PATCH, &format!("/api/capes/{id}"), Some(json!({ "name": name }))).await?.0)
        }
        "capes:delete" => {
            let id: String = args.get(1)?;
            if !is_cape_id(&id) {
                anyhow::bail!("not a cape: {id}");
            }
            Ok(call(&acc, reqwest::Method::DELETE, &format!("/api/capes/{id}"), None).await?.0)
        }
        "capes:wear" => {
            let id: Option<String> = args.get(1)?;
            let elytra: Option<bool> = args.get(2)?;
            if id.as_deref().is_some_and(|i| !is_cape_id(i)) {
                anyhow::bail!("not a cape");
            }
            let mut body = json!({ "id": id });
            if let Some(e) = elytra {
                body["elytra"] = json!(e);
            }
            let (v, domain) = call(&acc, reqwest::Method::POST, "/api/capes/wear", Some(body)).await?;
            Ok(with_urls(v, &domain))
        }
        "capes:report" => {
            let what: Value = args.get(1)?;
            let body = json!({
                "uuid": what.get("uuid").and_then(Value::as_str),
                "hash": what.get("hash").and_then(Value::as_str),
                "name": what.get("name").and_then(Value::as_str),
                "reason": what.get("reason").and_then(Value::as_str).unwrap_or(""),
            });
            Ok(call(&acc, reqwest::Method::POST, "/api/capes/report", Some(body)).await?.0)
        }
        _ => anyhow::bail!("Unknown request: {channel}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn capes_get_their_picture_address() {
        let v = with_urls(json!({ "capes": [{ "id": "0123456789abcdef", "hash": "a".repeat(40) }, { "id": "x", "hash": "../etc" }], "wearing": null }), "rscraft.example");
        assert_eq!(v["capes"][0]["url"], format!("https://rscraft.example/capes/{}.png", "a".repeat(40)));
        assert!(v["capes"][1].get("url").is_none(), "only real hashes make an address");
    }

    #[test]
    fn pictures_go_as_bare_base64() {
        assert_eq!(png_base64("data:image/png;base64,iVBORw0KGgo="), "iVBORw0KGgo=");
        assert_eq!(png_base64(" iVBORw0KGgo= "), "iVBORw0KGgo=");
        assert!(is_cape_id("0123456789abcdef") && !is_cape_id("../../api") && !is_cape_id("0123"));
    }
}
