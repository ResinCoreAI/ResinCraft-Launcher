//! Share links for shared instances: `https://<relay domain>/share/<share code>` and `resincraft://share/<share code>`
//! (the UI's links.ts and shareLinks.ts). A link is the share code in another form: joining by it is
//! `sharedInst:joinCode`, the same as typing the code in.
//!
//! `shareLinks:preview` is what a chat card and the "Join …?" confirm show: the relay's `GET
//! /api/chat/shares/preview?code=` (its sharelink.rs), with the pictures' absolute addresses and, when this account is
//! already in the share and this PC has its copy, that instance. Null when the code no longer works (turned off or
//! made anew). The relay names no members, only how many there are.

use anyhow::{bail, Result};
use serde_json::{json, Value};

use crate::core::Args;

/// A share code as typed ("S-ABCD-EF23", "s-abcd-ef23", "ABCDEF23"): its 8 letters and digits, else None.
pub(crate) fn clean_code(typed: &str) -> Option<String> {
    let t = typed.trim();
    let t = t.strip_prefix("S-").or_else(|| t.strip_prefix("s-")).unwrap_or(t);
    let c: String = t.chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_ascii_uppercase()).collect();
    // Crockford-like: no 0, 1, I, L or O (the relay's chat.rs CODE_ALPHABET).
    (c.len() == 8 && c.bytes().all(|b| b"ABCDEFGHJKMNPQRSTUVWXYZ23456789".contains(&b))).then_some(c)
}

/// "ABCDEF23" → "S-ABCD-EF23".
pub(crate) fn show_code(code: &str) -> String {
    format!("S-{}-{}", &code[..4], &code[4..])
}

/// The relay's answer as the UI takes it: picture ids become addresses on the relay's site.
pub(crate) fn decorate(v: &Value, origin: &str) -> Value {
    let share = v["id"].as_str().unwrap_or("");
    let base = super::page::img_base(origin, v["img"].as_str(), share);
    let url = |k: &str| match v[k].as_str().filter(|i| super::page::plain_part(i)) {
        Some(i) => json!(format!("{base}{i}")),
        None => Value::Null,
    };
    json!({
        "id": share, "title": v["title"], "short": v["short"], "mc": v["mc"], "loader": v["loader"],
        "members": v["members"].as_i64().unwrap_or(0), "member": v["member"].as_bool().unwrap_or(false), "code": v["code"],
        "iconUrl": url("icon"), "bannerUrl": url("banner"), "instanceId": Value::Null,
    })
}

/// `shareLinks:link`: the link for a share code, on the relay's site (`resincraft://share/…` without a relay).
pub fn link(code: &str) -> Result<String> {
    let Some(code) = clean_code(code) else { bail!("A share code looks like S-ABCD-EF23.") };
    Ok(link_for(crate::server::relay::settings().map(|s| s.domain).as_deref(), &code))
}

/// A friend's invite code as shown (friends/code.rs: groups of Crockford base32 with dashes), upper case, without
/// spaces; None for anything else.
fn friend_code(typed: &str) -> Option<String> {
    let c: String = typed.chars().filter(|c| !c.is_whitespace()).map(|c| c.to_ascii_uppercase()).collect();
    let letters = c.chars().filter(char::is_ascii_alphanumeric).count();
    ((8..=120).contains(&letters) && c.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-')).then_some(c)
}

/// `shareLinks:friendLink`: a friend invite's link. On the relay's site (`/share/friend/<code>`, a page that opens
/// ResinCraft or offers the download), so it works for friends who don't have ResinCraft yet; `resincraft://friend/…`
/// without a relay.
pub fn friend_link(code: &str) -> Result<String> {
    let Some(code) = friend_code(code) else { bail!("That isn't an invite code.") };
    Ok(friend_link_for(crate::server::relay::settings().map(|s| s.domain).as_deref(), &code))
}

fn friend_link_for(domain: Option<&str>, code: &str) -> String {
    match domain {
        Some(d) => format!("https://{d}/share/friend/{code}"),
        None => format!("resincraft://friend/{code}"),
    }
}

fn link_for(domain: Option<&str>, code: &str) -> String {
    match domain {
        Some(d) => format!("https://{d}/share/{}", show_code(code)),
        None => format!("resincraft://share/{}", show_code(code)),
    }
}

pub async fn preview(code: &str) -> Result<Value> {
    let Some(code) = clean_code(code) else { bail!("A share code looks like S-ABCD-EF23.") };
    let settings = crate::server::relay::settings().ok_or_else(|| anyhow::anyhow!("This build of ResinCraft has no relay, so it has no shared instances."))?;
    let origin = format!("https://{}", settings.domain);
    let answer = match crate::chat::call("GET", &format!("/api/chat/shares/preview?code={}", show_code(&code)), None).await {
        Ok(v) => v,
        // Turned off or made anew: the card says the link no longer works.
        Err(e) if e.to_string().contains("no longer works") => return Ok(Value::Null),
        Err(e) => return Err(e),
    };
    let mut v = decorate(&answer, &origin);
    if v["member"].as_bool() == Some(true) {
        if let Some(id) = super::copy_here(v["id"].as_str().unwrap_or("")).await {
            v["instanceId"] = json!(id);
        }
    }
    Ok(v)
}

pub async fn handle(channel: &str, args: Args) -> Result<Value> {
    match channel {
        "shareLinks:preview" => preview(&args.get::<String>(0)?).await,
        "shareLinks:link" => Ok(json!(link(&args.get::<String>(0)?)?)),
        "shareLinks:friendLink" => Ok(json!(friend_link(&args.get::<String>(0)?)?)),
        _ => bail!("Unknown channel {channel}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn friend_links_go_to_the_relays_page() {
        assert_eq!(friend_link_for(Some("rscraft.resincore.tech"), &friend_code(" 09x34-bkyjn-bfxmp ").unwrap()), "https://rscraft.resincore.tech/share/friend/09X34-BKYJN-BFXMP");
        assert_eq!(friend_link_for(None, "09X34-BKYJN"), "resincraft://friend/09X34-BKYJN");
        assert_eq!(friend_code("ABC"), None);
        assert_eq!(friend_code("../../etc/passwd"), None);
        assert_eq!(friend_code(&"A".repeat(121)), None);
    }

    #[test]
    fn codes_as_typed_and_shown() {
        assert_eq!(clean_code("S-ABCD-EF23").as_deref(), Some("ABCDEF23"));
        assert_eq!(clean_code(" s-abcd-ef23 ").as_deref(), Some("ABCDEF23"));
        assert_eq!(clean_code("ABCDEF23").as_deref(), Some("ABCDEF23"));
        assert_eq!(clean_code("S-ABCD-EF20"), None, "no 0");
        assert_eq!(clean_code("S-ABCD-EF2"), None);
        assert_eq!(clean_code("../../etc"), None);
        assert_eq!(show_code("ABCDEF23"), "S-ABCD-EF23");
        assert_eq!(link_for(Some("rscraft.resincore.tech"), "ABCDEF23"), "https://rscraft.resincore.tech/share/S-ABCD-EF23");
        assert_eq!(link_for(None, "ABCDEF23"), "resincraft://share/S-ABCD-EF23");
    }

    #[test]
    fn pictures_get_the_relays_addresses() {
        let icon = "0123456789abcdef0123456789abcdef";
        let v = decorate(
            &json!({ "id": "a41c09e7b2d35f86", "title": "Tech", "short": "", "mc": "1.21.1", "loader": "fabric", "members": 3, "member": true,
                "icon": icon, "banner": "../x", "img": "/api/chat/shares/img/a41c09e7b2d35f86/", "code": "S-ABCD-EF23" }),
            "https://rscraft.example",
        );
        assert_eq!(v["iconUrl"], format!("https://rscraft.example/api/chat/shares/img/a41c09e7b2d35f86/{icon}"));
        assert!(v["bannerUrl"].is_null(), "not a plain id");
        assert_eq!((v["members"].as_i64(), v["member"].as_bool(), v["instanceId"].is_null()), (Some(3), Some(true), true));
        // Only what the card shows passes through.
        assert!(v.get("img").is_none() && v.get("icon").is_none());
    }
}
