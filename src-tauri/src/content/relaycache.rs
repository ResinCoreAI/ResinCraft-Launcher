//! ResinCraft Relay's copy of Modrinth, CurseForge, GitHub, FTB, ATLauncher and Technic answers (the relay's
//! discover.rs), with the lists Discover opens with loaded ahead. Discover asks the
//! relay and the site at the same time and takes the first good answer: a list the relay already has shows at once,
//! a list it doesn't have costs nothing extra (the site's own answer comes as before), and when the site is down or
//! slow from here the relay's copy still shows. The relay only keeps GET answers of the API paths Discover uses.

use std::future::Future;
use std::time::Duration;

use anyhow::Result;
use serde::de::DeserializeOwned;

use crate::core::ctx::http;
use crate::server::relay;

/// How long the relay gets: it answers from memory, or says at once that it has nothing.
const WAIT: Duration = Duration::from_secs(6);

/// The relay's copy of `url`, if it has one.
async fn lookup<T: DeserializeOwned>(url: &str) -> Option<T> {
    let s = relay::settings()?;
    let res = http()
        .get(format!("https://{}/api/community/discover-cache?u={}", s.domain, urlencoding::encode(url)))
        .timeout(WAIT)
        .send()
        .await
        .ok()?;
    if res.status().as_u16() != 200 {
        return None;
    }
    let bytes = res.bytes().await.ok()?;
    serde_json::from_slice(&bytes).ok()
}

/// The first good answer of the relay's copy of `url` and `direct` (the site itself). The site's error comes back
/// only when the relay has nothing either.
pub async fn json<T, F>(url: &str, direct: F) -> Result<T>
where
    T: DeserializeOwned,
    F: Future<Output = Result<T>>,
{
    first(lookup::<T>(url), direct).await
}

async fn first<T>(relay: impl Future<Output = Option<T>>, direct: impl Future<Output = Result<T>>) -> Result<T> {
    tokio::pin!(relay);
    tokio::pin!(direct);
    let mut relay_done = false;
    loop {
        tokio::select! {
            r = &mut direct => {
                return match r {
                    Ok(v) => Ok(v),
                    Err(e) if relay_done => Err(e),
                    Err(e) => (&mut relay).await.ok_or(e),
                };
            }
            r = &mut relay, if !relay_done => {
                relay_done = true;
                if let Some(v) = r {
                    return Ok(v);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use anyhow::anyhow;

    async fn race<T>(relay: Option<T>, relay_ms: u64, direct: Result<T>, direct_ms: u64) -> Result<T> {
        let relay = async move {
            tokio::time::sleep(Duration::from_millis(relay_ms)).await;
            relay
        };
        let direct = async move {
            tokio::time::sleep(Duration::from_millis(direct_ms)).await;
            direct
        };
        first(relay, direct).await
    }

    #[tokio::test]
    async fn the_first_good_answer_wins() {
        assert_eq!(race(Some("relay"), 5, Ok("site"), 200).await.unwrap(), "relay");
        assert_eq!(race(Some("relay"), 200, Ok("site"), 5).await.unwrap(), "site");
        // The relay has nothing: the site's answer, however slow.
        assert_eq!(race(None, 5, Ok("site"), 100).await.unwrap(), "site");
        // The site is down: the relay's copy, even when it comes later.
        assert_eq!(race(Some("relay"), 100, Err(anyhow!("down")), 5).await.unwrap(), "relay");
        // Neither: the site's error.
        assert_eq!(race::<&str>(None, 5, Err(anyhow!("down")), 50).await.unwrap_err().to_string(), "down");
    }
}
