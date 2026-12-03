//! "Players must use my pack": a listed ResinCraft server whose owner turned it on takes players only on its own
//! client pack (clientpack.rs / clientplan.rs), at the owner's newest version.
//!
//! Every launch into a server asks the relay whether the address belongs to such a listing
//! (`GET /api/servers/packs?addresses=…`), so it holds wherever the player joins from: Find servers, Quick join, an
//! invite, a server card. With the pack's own instance, that instance is first updated in place to the owner's
//! newest version; with any other, the launch stops with `packGate.needsPack`, and the UI offers to install (or
//! update) the pack and join with it. Play on the pack's instance updates it the same way, without stopping the
//! game when that fails (single player doesn't need the newest pack).
//!
//! An older relay, no relay, or no answer in time lets the launch go on as before.

use std::time::Duration;

use anyhow::Result;
use resincraft_relay::proto::ListingPack;
use serde::Deserialize;
use serde_json::Value;

use crate::core::text::param;
use crate::game::launch::Target;
use crate::tr;

use super::{clientpack, relay};

/// A listing that takes players only on its own pack.
#[derive(Debug, Clone, Deserialize)]
pub struct Required {
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub address: String,
    pub pack: ListingPack,
}

/// The listings in a browse answer that require their pack (and have one).
fn required_in(list: &Value) -> Vec<Required> {
    list.as_array()
        .map(|a| {
            a.iter()
                .filter(|s| s.get("pack_required").and_then(Value::as_bool) == Some(true))
                .filter_map(|s| serde_json::from_value::<Required>(s.clone()).ok())
                .collect()
        })
        .unwrap_or_default()
}

async fn get_json(path: &str) -> Option<Value> {
    let s = relay::settings()?;
    let res = crate::core::ctx::http().get(format!("https://{}{path}", s.domain)).timeout(Duration::from_secs(8)).send().await.ok()?;
    if !res.status().is_success() {
        return None;
    }
    res.json().await.ok()
}

/// The listing at `address` that requires its pack, if any.
pub async fn at_address(address: &str) -> Option<Required> {
    let address = address.trim();
    if address.is_empty() {
        return None;
    }
    let page = get_json(&format!("/api/servers/packs?addresses={}", urlencoding::encode(address))).await?;
    required_in(&page["servers"]).into_iter().next()
}

/// Listing `id`, when it requires its pack.
pub async fn of_listing(id: &str) -> Option<Required> {
    let one = get_json(&format!("/api/servers/{}", urlencoding::encode(id))).await?;
    required_in(&Value::Array(vec![one])).into_iter().next()
}

/// The pack's name as players see it.
fn pack_name(r: &Required) -> String {
    if r.pack.name.trim().is_empty() {
        r.title.clone()
    } else {
        r.pack.name.clone()
    }
}

/// The launch stops: this isn't the pack's instance. The UI reads the params to offer Install (or Update) & join.
fn needs_pack(r: &Required, instance: Option<&str>) -> anyhow::Error {
    let mut text = tr!("packGate.needsPack", "{server} only lets players join with its own pack, {pack}.", server = r.title.clone(), pack = pack_name(r));
    for (k, v) in [
        ("listing", param(&r.id)),
        ("address", param(&r.address)),
        ("url", param(&r.pack.url)),
        ("sha256", param(&r.pack.sha256)),
        ("format", param(&r.pack.format)),
        ("version", param(&r.pack.version)),
        ("instance", param(&instance.unwrap_or_default())),
    ] {
        text.params.insert(k.to_string(), v);
    }
    text.into()
}

/// Brings the pack's instance to the owner's newest version (a no-op when it is); `fresh_ok`: a pack whose base
/// changed may be installed anew (joining), else it stays as it is (Play). Returns the instance to launch.
async fn sync(r: &Required, instance_id: &str, fresh_ok: bool) -> Result<String> {
    if r.pack.format == 2 {
        return super::clientplan::install_with(&r.id, &r.pack.url, fresh_ok).await;
    }
    // An older .mrpack pack can only be installed anew; that's for joining.
    if !fresh_ok {
        return Ok(instance_id.to_string());
    }
    clientpack::install(clientpack::InstallReq { id: r.id.clone(), url: r.pack.url.clone(), sha256: r.pack.sha256.clone(), format: r.pack.format }).await
}

/// Before a launch of `instance_id`: the instance to launch (the same one, or the pack's new instance when the owner
/// moved it to another modpack), or the reason it can't join.
pub async fn before_launch(instance_id: &str, target: Option<&Target>) -> Result<String> {
    match target {
        Some(Target::Server(address)) => {
            let Some(r) = at_address(address).await else { return Ok(instance_id.to_string()) };
            let mine = clientpack::instance_of(&r.id).await;
            if mine.as_deref() != Some(instance_id) {
                return Err(needs_pack(&r, mine.as_deref()));
            }
            sync(&r, instance_id, true).await
        }
        _ => {
            let Some(listing) = clientpack::listing_of(instance_id).await else { return Ok(instance_id.to_string()) };
            let Some(r) = of_listing(&listing).await else { return Ok(instance_id.to_string()) };
            match sync(&r, instance_id, false).await {
                Ok(id) => Ok(id),
                Err(e) => {
                    eprintln!("[packgate] couldn't update {instance_id} to {}'s newest pack: {e:#}", r.id);
                    Ok(instance_id.to_string())
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn listed(id: &str, required: bool, pack: bool) -> Value {
        let mut v = json!({ "id": id, "title": "SMP", "address": "smp.example.org", "pack_required": required });
        if pack {
            v["pack"] = json!({ "url": "https://relay.example/packs/rc-smp.json", "format": 2, "size": 10, "sha256": "ab", "name": "SMP pack", "version": "2026.12.03-1200", "mc_version": "1.21.1", "loader": "fabric", "updated_at": 1 });
        }
        v
    }

    #[test]
    fn only_listings_that_require_a_pack_they_have() {
        let list = json!([listed("rc-a", true, true), listed("rc-b", false, true), listed("rc-c", true, false), { "id": "rc-old-relay", "pack": null }]);
        let found = required_in(&list);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].id, "rc-a");
        assert_eq!(found[0].pack.version, "2026.12.03-1200");
        assert!(required_in(&Value::Null).is_empty(), "an older relay's answer: nothing required");
    }

    #[test]
    fn the_refusal_carries_what_the_ui_needs() {
        let r: Required = serde_json::from_value(listed("rc-a", true, true)).unwrap();
        let e = needs_pack(&r, Some("inst-1"));
        let t = crate::core::text::text_of(&e).expect("a translatable error");
        assert_eq!(t.key, "packGate.needsPack");
        assert_eq!(t.text, "SMP only lets players join with its own pack, SMP pack.");
        assert_eq!(t.params["listing"], "rc-a");
        assert_eq!(t.params["format"], 2);
        assert_eq!(t.params["instance"], "inst-1");
        let none = needs_pack(&r, None);
        assert_eq!(crate::core::text::text_of(&none).unwrap().params["instance"], "");
    }
}
