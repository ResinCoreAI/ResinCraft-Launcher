//! Dev mod builds: our own mods' newest jars on the relay (relay-server's devmods.rs, uploaded by
//! release-dev-mod.bat), for accounts with the Dev build (developers and launcher admins). github.rs offers each as
//! the first version of `gh:ResinCoreAI/<id>`, even when that repository isn't on GitHub yet.
//!
//! The list is asked for only with a relay and a Microsoft account, and kept 5 minutes. Anything going wrong (no
//! relay, signed out, not a developer, an older relay) means no Dev mods, silently.

use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Deserialize;
use tokio::sync::Mutex;

use crate::core::ctx::http;
use crate::server::relay;

#[derive(Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DevMod {
    /// The mod's GitHub repository name ("ResinHUD").
    pub id: String,
    pub version: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub uploaded_at: u64,
    #[serde(default)]
    pub files: Vec<DevModFile>,
}

#[derive(Deserialize, Clone, Debug, PartialEq)]
pub struct DevModFile {
    pub name: String,
    #[serde(default)]
    pub mc: Vec<String>,
    #[serde(default)]
    pub loaders: Vec<String>,
    #[serde(default)]
    pub size: u64,
    #[serde(default)]
    pub sha256: String,
    /// On the relay; the download needs the relay session ([`session`]).
    pub url: String,
}

const KEEP: Duration = Duration::from_secs(300);

struct Cached {
    at: Instant,
    /// Whose list it is.
    account: String,
    mods: Arc<Vec<DevMod>>,
}

/// One fetch at a time: the callers asking together (Discover's ResinCraft tab) share it.
static CACHE: Mutex<Option<Cached>> = Mutex::const_new(None);

/// The Dev mods this launcher's account gets (none without Dev access).
pub async fn list() -> Arc<Vec<DevMod>> {
    if relay::settings().is_none() {
        return Arc::default();
    }
    let Some(account) = crate::player::accounts::microsoft_account(None).await else { return Arc::default() };
    let mut cache = CACHE.lock().await;
    if let Some(c) = cache.as_ref().filter(|c| c.account == account.uuid && c.at.elapsed() < KEEP) {
        return c.mods.clone();
    }
    let mods = Arc::new(fetch(&account).await.unwrap_or_default());
    *cache = Some(Cached { at: Instant::now(), account: account.uuid.clone(), mods: mods.clone() });
    mods
}

async fn fetch(account: &crate::player::accounts::MicrosoftAccount) -> Option<Vec<DevMod>> {
    #[derive(Deserialize)]
    struct Answer {
        mods: Vec<DevMod>,
    }
    for retry in [false, true] {
        let (session, domain) = relay::session_token(account).await.ok()?;
        let res = http().get(format!("https://{domain}/api/dev/mods")).bearer_auth(&session).timeout(Duration::from_secs(15)).send().await.ok()?;
        match res.status().as_u16() {
            // The saved session ran out: sign in again, once.
            401 if !retry => relay::forget_session(account).await,
            200 => return res.json::<Answer>().await.ok().map(|a| a.mods),
            // Not a developer (403), a relay without Dev mods (404), or anything else: none.
            _ => return None,
        }
    }
    None
}

/// The Dev mod of a repository ("ResinCoreAI/ResinHUD"): only our own, matched without regard to case.
pub async fn find(full: &str) -> Option<DevMod> {
    let (owner, name) = full.split_once('/')?;
    if !owner.eq_ignore_ascii_case(super::github::OWN) {
        return None;
    }
    list().await.iter().find(|m| m.id.eq_ignore_ascii_case(name)).cloned()
}

/// The relay session, sent with a Dev mod's download.
pub async fn session() -> Option<String> {
    let account = crate::player::accounts::microsoft_account(None).await?;
    relay::session_token(&account).await.ok().map(|(t, _)| t)
}

/// A download was refused (signed out, or no longer a developer): the next ones sign in again and ask afresh.
pub async fn forget() {
    *CACHE.lock().await = None;
    if let Some(account) = crate::player::accounts::microsoft_account(None).await {
        relay::forget_session(&account).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_relays_list() {
        let v = serde_json::json!({ "mods": [{
            "id": "ResinHUD", "version": "0.2.0", "notes": "", "uploadedAt": 1_795_361_400u64,
            "files": [{ "name": "ResinHUD-0.2.0-fabric-1.21.6.jar", "mc": ["1.21.6"], "loaders": ["fabric"], "size": 12, "sha256": "ab", "url": "https://relay.example/dev/mods/ResinHUD/ResinHUD-0.2.0-fabric-1.21.6.jar" }]
        }]});
        #[derive(Deserialize)]
        struct Answer {
            mods: Vec<DevMod>,
        }
        let a: Answer = serde_json::from_value(v).unwrap();
        assert_eq!(a.mods[0].uploaded_at, 1_795_361_400);
        assert_eq!(a.mods[0].files[0].loaders, ["fabric"]);
    }
}
