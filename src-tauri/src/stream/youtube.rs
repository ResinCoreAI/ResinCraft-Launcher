//! YouTube: Google's OAuth goes through ResinCraft Relay, which holds the Google client secret (the relay's
//! stream.rs, `/api/stream/youtube/*`): the relay gives the sign-in page, Google sends the browser back to the relay,
//! and the launcher collects the tokens from the relay with its relay session. Refreshes go through the relay too.
//!
//! Live chat is read here with the YouTube Live Chat API (liveChatMessages.list), at the interval each answer asks
//! for. Every streamer's calls count against one API quota, so before each call the launcher asks the relay
//! (`/api/stream/youtube/poll`), which keeps a budget per account a day and may ask it to wait.

use std::time::Duration;

use anyhow::{anyhow, bail, Result};
use serde::Serialize;
use serde_json::{json, Value};

use super::{publish, save_account, set_state, set_status, Account, Quota, StreamEvent};
use crate::core::ctx::http;
use crate::core::fsutil::now_ms;
use crate::player::accounts;
use crate::server::relay;

const API: &str = "https://www.googleapis.com/youtube/v3";

fn s<'a>(v: &'a Value, k: &str) -> Option<&'a str> {
    v.get(k).and_then(Value::as_str).filter(|x| !x.is_empty())
}

// ---------- The relay ----------

/// A call to the relay's YouTube routes with this account's relay session; (HTTP status, JSON answer).
async fn relay_call(path: &str, body: Value) -> Result<(u16, Value)> {
    if relay::settings().is_none() {
        bail!("stream.err.noRelay");
    }
    let Some(account) = accounts::active_microsoft_account().await else { return Err(relay::needs_microsoft()) };
    for retry in [false, true] {
        let (session, domain) = relay::session_token(&account).await?;
        let res = http()
            .post(format!("https://{domain}/api/stream/youtube/{path}"))
            .bearer_auth(&session)
            .json(&body)
            .timeout(Duration::from_secs(30))
            .send()
            .await
            .map_err(|_| anyhow!("stream.err.relayDown"))?;
        let status = res.status().as_u16();
        if status == 401 && !retry {
            relay::forget_session(&account).await;
            continue;
        }
        return Ok((status, res.json().await.unwrap_or(Value::Null)));
    }
    bail!("stream.err.relayDown")
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BrowserLogin {
    /// Google's sign-in page, opened in the browser already (shown in case it didn't open).
    pub url: String,
}

/// Starts the sign-in in the browser; the account arrives later (the status changes to connected, or to an error).
pub async fn begin_login() -> Result<BrowserLogin> {
    let (status, v) = relay_call("start", json!({})).await?;
    match status {
        200 => {}
        // A relay without Google's client set up, or from before YouTube.
        503 | 404 => bail!("stream.err.youtubeOff"),
        429 => bail!("stream.err.tooMany"),
        _ => bail!("{}", s(&v, "error").unwrap_or("stream.err.relayDown")),
    }
    let (Some(url), Some(state)) = (s(&v, "url").map(str::to_string), s(&v, "state").map(str::to_string)) else { bail!("stream.err.relayDown") };
    let _ = crate::core::shell::open_url(&url);
    set_state("youtube", "connecting", None);
    super::start_login(tokio::spawn(async move {
        match finish(&state).await {
            Ok(acc) => {
                if let Err(e) = save_account("youtube", Some(&acc)).await {
                    set_state("youtube", "error", Some(e.to_string()));
                    return;
                }
                set_state("youtube", "off", None);
                super::restart("youtube").await;
            }
            Err(e) => set_state("youtube", "error", Some(e.to_string())),
        }
    }));
    Ok(BrowserLogin { url })
}

/// Asks the relay for the tokens until Google sent the streamer back (10 minutes at most).
async fn finish(state: &str) -> Result<Account> {
    let deadline = std::time::Instant::now() + Duration::from_secs(600);
    while std::time::Instant::now() < deadline {
        tokio::time::sleep(Duration::from_secs(2)).await;
        let Ok((status, v)) = relay_call("finish", json!({ "state": state })).await else { continue };
        match status {
            200 if v["pending"].as_bool() == Some(true) => continue,
            200 => {
                let access = s(&v, "accessToken").ok_or_else(|| anyhow!("stream.err.relayDown"))?.to_string();
                let refresh = s(&v, "refreshToken").unwrap_or_default().to_string();
                let expires_at = now_ms() + v["expiresIn"].as_i64().unwrap_or(3600) * 1000;
                let (user_id, name) = channel(&access).await.unwrap_or_default();
                return Ok(Account { access, refresh, expires_at, user_id, name, anonymous: false });
            }
            403 => bail!("stream.err.declined"),
            404 => bail!("stream.err.codeExpired"),
            _ => continue,
        }
    }
    bail!("stream.err.codeExpired")
}

/// The signed-in YouTube channel: (id, title).
async fn channel(access: &str) -> Result<(String, String)> {
    let v: Value = http().get(format!("{API}/channels?part=snippet&mine=true")).bearer_auth(access).send().await?.json().await?;
    let item = &v["items"][0];
    Ok((s(item, "id").unwrap_or_default().to_string(), s(&item["snippet"], "title").unwrap_or("YouTube").to_string()))
}

const SIGN_IN_AGAIN: &str = "stream.err.signInAgain";

/// The account with a good access token, refreshed through the relay (and saved) when needed.
async fn fresh(force: bool) -> Result<Account> {
    let acc = super::account("youtube").await.ok_or_else(|| anyhow!(SIGN_IN_AGAIN))?;
    if !force && acc.expires_at > now_ms() + 5 * 60_000 {
        return Ok(acc);
    }
    if acc.refresh.is_empty() {
        bail!(SIGN_IN_AGAIN);
    }
    let (status, v) = relay_call("refresh", json!({ "refreshToken": acc.refresh })).await?;
    let Some(access) = s(&v, "accessToken").filter(|_| status == 200) else {
        // Google turned the refresh token down (revoked, or unused for six months).
        if status == 400 && s(&v, "error") == Some("invalid_grant") {
            bail!(SIGN_IN_AGAIN);
        }
        bail!("{}", s(&v, "error").unwrap_or("stream.err.relayDown"));
    };
    let next = Account { access: access.to_string(), expires_at: now_ms() + v["expiresIn"].as_i64().unwrap_or(3600) * 1000, ..acc };
    save_account("youtube", Some(&next)).await?;
    Ok(next)
}

/// Signs the streamer out at Google through the relay (best effort).
pub async fn revoke(acc: &Account) {
    let token = if acc.refresh.is_empty() { &acc.access } else { &acc.refresh };
    let _ = relay_call("revoke", json!({ "token": token })).await;
}

/// The relay's answer to "may I call the API now?".
#[derive(Debug, PartialEq)]
pub struct Ticket {
    pub ok: bool,
    pub used: u64,
    pub budget: u64,
    /// Polls never come closer than this.
    pub min_interval: Duration,
    /// How often to look for a live stream while there's none.
    pub lookup_every: Duration,
    /// When not ok: try again after this.
    pub retry_after: Duration,
}

pub fn ticket_of(v: &Value) -> Ticket {
    let secs = |k: &str, d: u64| v[k].as_u64().unwrap_or(d);
    Ticket {
        ok: v["ok"].as_bool().unwrap_or(false),
        used: secs("used", 0),
        budget: secs("budget", 0),
        min_interval: Duration::from_millis(secs("minIntervalMs", 5000).max(1000)),
        lookup_every: Duration::from_secs(secs("lookupSecs", 120).max(30)),
        retry_after: Duration::from_secs(secs("retryAfter", 300).max(10)),
    }
}

async fn ticket(kind: &str, channel: &str) -> Ticket {
    match relay_call("poll", json!({ "kind": kind, "channel": channel })).await {
        Ok((200 | 429, v)) => ticket_of(&v),
        // The relay isn't reachable: wait a minute instead of using quota it can't count.
        _ => Ticket { ok: false, used: 0, budget: 0, min_interval: Duration::from_secs(5), lookup_every: Duration::from_secs(120), retry_after: Duration::from_secs(60) },
    }
}

// ---------- The Live Chat API ----------

/// The live stream's chat, from liveBroadcasts.list (broadcastStatus=active): (liveChatId, the stream's title).
pub fn live_chat(v: &Value) -> Option<(String, String)> {
    v["items"].as_array()?.iter().find_map(|b| {
        let snippet = &b["snippet"];
        s(snippet, "liveChatId").map(|id| (id.to_string(), s(snippet, "title").unwrap_or_default().to_string()))
    })
}

/// One page of liveChatMessages.list.
#[derive(Debug, PartialEq)]
pub struct Page {
    pub interval: Duration,
    pub next: Option<String>,
    /// The stream ended.
    pub offline: bool,
    pub events: Vec<StreamEvent>,
}

pub fn parse_page(v: &Value) -> Page {
    Page {
        interval: Duration::from_millis(v["pollingIntervalMillis"].as_u64().unwrap_or(5000)),
        next: s(v, "nextPageToken").map(str::to_string),
        offline: s(v, "offlineAt").is_some(),
        events: v["items"].as_array().map(|items| items.iter().filter_map(item_event).collect()).unwrap_or_default(),
    }
}

/// The reason in a YouTube API error ("liveChatEnded", "liveChatNotFound", "quotaExceeded", "rateLimitExceeded"…).
pub fn error_reason(v: &Value) -> Option<String> {
    s(&v["error"]["errors"][0], "reason").map(str::to_string)
}

/// One chat item as the panel shows it; None for kinds it doesn't (deleted messages, bans, polls…).
pub fn item_event(item: &Value) -> Option<StreamEvent> {
    let sn = &item["snippet"];
    let author = &item["authorDetails"];
    let mut badges = Vec::new();
    for (flag, badge) in [("isChatOwner", "broadcaster"), ("isChatModerator", "moderator"), ("isChatSponsor", "member")] {
        if author[flag].as_bool() == Some(true) {
            badges.push(badge.to_string());
        }
    }
    let base = |kind: &str| StreamEvent {
        id: s(item, "id").unwrap_or_default().to_string(),
        platform: "youtube".into(),
        kind: kind.into(),
        user: s(author, "displayName").unwrap_or_default().to_string(),
        badges: badges.clone(),
        at: now_ms(),
        ..Default::default()
    };
    let comment = |d: &Value| s(d, "userComment").map(str::to_string);
    Some(match s(sn, "type")? {
        "textMessageEvent" => StreamEvent { text: s(&sn["textMessageDetails"], "messageText").or_else(|| s(sn, "displayMessage")).map(str::to_string), ..base("chat") },
        "superChatEvent" => {
            let d = &sn["superChatDetails"];
            StreamEvent { amount: s(d, "amountDisplayString").map(str::to_string), text: comment(d), ..base("superchat") }
        }
        "superStickerEvent" => StreamEvent { amount: s(&sn["superStickerDetails"], "amountDisplayString").map(str::to_string), ..base("supersticker") },
        "newSponsorEvent" => StreamEvent { tier: s(&sn["newSponsorDetails"], "memberLevelName").map(str::to_string), ..base("member") },
        "memberMilestoneChatEvent" => {
            let d = &sn["memberMilestoneChatDetails"];
            StreamEvent { months: d["memberMonth"].as_u64(), tier: s(d, "memberLevelName").map(str::to_string), text: comment(d), ..base("milestone") }
        }
        "membershipGiftingEvent" => {
            let d = &sn["membershipGiftingDetails"];
            StreamEvent { count: d["giftMembershipsCount"].as_u64(), tier: s(d, "giftMembershipsLevelName").map(str::to_string), ..base("giftsub") }
        }
        _ => return None,
    })
}

enum Got {
    Page(Page),
    /// The chat is gone (the stream ended, or chat was turned off): look for a live stream again.
    Ended,
    Unauthorized,
    /// The shared quota is used up for today.
    Quota,
    Failed(String),
}

async fn api_get(access: &str, url: &str) -> Result<(u16, Value)> {
    let res = http().get(url).bearer_auth(access).timeout(Duration::from_secs(30)).send().await?;
    let status = res.status().as_u16();
    Ok((status, res.json().await.unwrap_or(Value::Null)))
}

fn classify(status: u16, v: &Value) -> Option<Got> {
    if status == 200 {
        return None;
    }
    Some(match (status, error_reason(v).as_deref()) {
        (401, _) => Got::Unauthorized,
        (_, Some("quotaExceeded" | "dailyLimitExceeded")) => Got::Quota,
        (403 | 404, Some("liveChatEnded" | "liveChatNotFound" | "liveChatDisabled")) => Got::Ended,
        (_, reason) => Got::Failed(format!("YouTube: {}", reason.map(str::to_string).unwrap_or_else(|| format!("HTTP {status}")))),
    })
}

async fn messages(access: &str, chat: &str, page: Option<&str>) -> Got {
    let mut url = format!("{API}/liveChat/messages?part=snippet,authorDetails&maxResults=200&liveChatId={}", urlencoding::encode(chat));
    if let Some(p) = page {
        url.push_str(&format!("&pageToken={}", urlencoding::encode(p)));
    }
    match api_get(access, &url).await {
        Ok((status, v)) => classify(status, &v).unwrap_or_else(|| Got::Page(parse_page(&v))),
        Err(e) => Got::Failed(e.to_string()),
    }
}

fn quota(t: &Ticket) {
    let q = (t.budget > 0).then(|| Quota { used: t.used, budget: t.budget });
    set_status("youtube", |p| p.quota = q);
}

/// Keeps reading the streamer's live chat while streaming is on (mod.rs starts and stops it).
pub async fn run() {
    let mut force = false;
    let mut chat: Option<String> = None;
    let mut page: Option<String> = None;
    let mut first = true;
    loop {
        let acc = match fresh(force).await {
            Ok(a) => a,
            Err(e) if e.to_string() == SIGN_IN_AGAIN => {
                let _ = save_account("youtube", None).await;
                set_status("youtube", |p| {
                    p.connected = false;
                    p.user = None;
                    p.quota = None;
                    p.state = "error".into();
                    p.error = Some(SIGN_IN_AGAIN.into());
                });
                return;
            }
            Err(e) => {
                set_state("youtube", "connecting", Some(e.to_string()));
                tokio::time::sleep(Duration::from_secs(60)).await;
                continue;
            }
        };
        force = false;
        // No live chat yet: look for a live stream now and then.
        let Some(chat_id) = chat.clone() else {
            let t = ticket("lookup", &acc.name).await;
            quota(&t);
            if !t.ok {
                set_state("youtube", "quota", None);
                tokio::time::sleep(t.retry_after).await;
                continue;
            }
            match api_get(&acc.access, &format!("{API}/liveBroadcasts?part=snippet&broadcastStatus=active&broadcastType=all&maxResults=5")).await {
                Ok((status, v)) => match classify(status, &v) {
                    None => match live_chat(&v) {
                        Some((id, _title)) => {
                            chat = Some(id);
                            page = None;
                            first = true;
                            set_state("youtube", "live", None);
                            continue;
                        }
                        None => set_state("youtube", "waiting", None),
                    },
                    Some(Got::Unauthorized) => {
                        force = true;
                        continue;
                    }
                    Some(Got::Quota) => set_state("youtube", "error", Some("stream.err.quota".into())),
                    Some(Got::Failed(why)) => set_state("youtube", "error", Some(why)),
                    _ => set_state("youtube", "waiting", None),
                },
                Err(e) => set_state("youtube", "connecting", Some(e.to_string())),
            }
            tokio::time::sleep(t.lookup_every).await;
            continue;
        };
        let t = ticket("poll", &acc.name).await;
        quota(&t);
        if !t.ok {
            set_state("youtube", "quota", None);
            tokio::time::sleep(t.retry_after).await;
            continue;
        }
        match messages(&acc.access, &chat_id, page.as_deref()).await {
            Got::Page(p) => {
                set_state("youtube", "live", None);
                // The first page is what was said before: chat lines only, no alert pop-ups for old news.
                let backlog = std::mem::replace(&mut first, false);
                let mut events = p.events;
                if backlog {
                    events.retain(|e| e.kind == "chat");
                    events.drain(..events.len().saturating_sub(15));
                }
                for e in events {
                    publish(StreamEvent { backlog, ..e });
                }
                page = p.next;
                if p.offline {
                    chat = None;
                    set_state("youtube", "waiting", None);
                    continue;
                }
                tokio::time::sleep(p.interval.max(t.min_interval)).await;
            }
            Got::Ended => {
                chat = None;
                set_state("youtube", "waiting", None);
            }
            Got::Unauthorized => force = true,
            Got::Quota => {
                set_state("youtube", "error", Some("stream.err.quota".into()));
                tokio::time::sleep(Duration::from_secs(1800)).await;
            }
            Got::Failed(why) => {
                set_state("youtube", "error", Some(why));
                tokio::time::sleep(Duration::from_secs(30)).await;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_chat_page() {
        let v = json!({
            "kind": "youtube#liveChatMessageListResponse",
            "etag": "x",
            "pollingIntervalMillis": 6000,
            "nextPageToken": "GO2Ny8iRtPgCELHzz8iRtPgC",
            "pageInfo": { "totalResults": 6, "resultsPerPage": 6 },
            "items": [
                { "kind": "youtube#liveChatMessage", "id": "LCC.1", "snippet": { "type": "textMessageEvent", "liveChatId": "Cg0K", "authorChannelId": "UC1", "publishedAt": "2026-12-11T10:00:00.5Z", "hasDisplayContent": true, "displayMessage": "hello!", "textMessageDetails": { "messageText": "hello!" } },
                  "authorDetails": { "channelId": "UC1", "displayName": "Alex", "isVerified": false, "isChatOwner": false, "isChatSponsor": true, "isChatModerator": true } },
                { "id": "LCC.2", "snippet": { "type": "superChatEvent", "displayMessage": "$5.00 from Sam: gg", "superChatDetails": { "amountMicros": "5000000", "currency": "USD", "amountDisplayString": "$5.00", "userComment": "gg", "tier": 2 } },
                  "authorDetails": { "displayName": "Sam" } },
                { "id": "LCC.3", "snippet": { "type": "newSponsorEvent", "newSponsorDetails": { "memberLevelName": "Diamond", "isUpgrade": false } }, "authorDetails": { "displayName": "Kim" } },
                { "id": "LCC.4", "snippet": { "type": "memberMilestoneChatEvent", "memberMilestoneChatDetails": { "memberMonth": 12, "memberLevelName": "Diamond", "userComment": "a year!" } }, "authorDetails": { "displayName": "Kim" } },
                { "id": "LCC.5", "snippet": { "type": "membershipGiftingEvent", "membershipGiftingDetails": { "giftMembershipsCount": 5, "giftMembershipsLevelName": "Diamond" } }, "authorDetails": { "displayName": "Pat" } },
                { "id": "LCC.6", "snippet": { "type": "messageDeletedEvent", "messageDeletedDetails": { "deletedMessageId": "LCC.1" } }, "authorDetails": { "displayName": "Mod" } },
                { "id": "LCC.7", "snippet": { "type": "superStickerEvent", "superStickerDetails": { "amountDisplayString": "€2.00", "tier": 1 } }, "authorDetails": { "displayName": "Eve", "isChatOwner": true } }
            ]
        });
        let p = parse_page(&v);
        assert_eq!(p.interval, Duration::from_millis(6000));
        assert_eq!(p.next.as_deref(), Some("GO2Ny8iRtPgCELHzz8iRtPgC"));
        assert!(!p.offline);
        let kinds: Vec<&str> = p.events.iter().map(|e| e.kind.as_str()).collect();
        assert_eq!(kinds, ["chat", "superchat", "member", "milestone", "giftsub", "supersticker"], "the deleted-message item isn't shown");
        let chat = &p.events[0];
        assert_eq!((chat.user.as_str(), chat.text.as_deref(), chat.platform.as_str()), ("Alex", Some("hello!"), "youtube"));
        assert_eq!(chat.badges, vec!["moderator", "member"]);
        assert_eq!((p.events[1].amount.as_deref(), p.events[1].text.as_deref()), (Some("$5.00"), Some("gg")));
        assert_eq!(p.events[2].tier.as_deref(), Some("Diamond"));
        assert_eq!((p.events[3].months, p.events[3].text.as_deref()), (Some(12), Some("a year!")));
        assert_eq!(p.events[4].count, Some(5));
        assert_eq!(p.events[5].badges, vec!["broadcaster"]);
    }

    #[test]
    fn notices_the_end_and_errors() {
        let ended = parse_page(&json!({ "pollingIntervalMillis": 2000, "offlineAt": "2026-12-11T11:00:00Z", "items": [] }));
        assert!(ended.offline);
        assert!(ended.next.is_none());
        let err = json!({ "error": { "code": 403, "message": "The live chat is no longer live.", "errors": [{ "message": "The live chat is no longer live.", "domain": "youtube.liveChat", "reason": "liveChatEnded" }] } });
        assert_eq!(error_reason(&err).as_deref(), Some("liveChatEnded"));
        assert!(matches!(classify(403, &err), Some(Got::Ended)));
        let quota = json!({ "error": { "code": 403, "errors": [{ "domain": "youtube.quota", "reason": "quotaExceeded" }] } });
        assert!(matches!(classify(403, &quota), Some(Got::Quota)));
        assert!(matches!(classify(401, &Value::Null), Some(Got::Unauthorized)));
        assert!(classify(200, &Value::Null).is_none());
    }

    #[test]
    fn finds_the_live_chat() {
        let v = json!({ "items": [
            { "id": "a", "snippet": { "title": "Old", "liveChatId": null } },
            { "id": "b", "snippet": { "title": "Building a castle", "liveChatId": "KicKGFVDb" } }
        ] });
        assert_eq!(live_chat(&v), Some(("KicKGFVDb".into(), "Building a castle".into())));
        assert_eq!(live_chat(&json!({ "items": [] })), None);
    }

    #[test]
    fn reads_the_relays_ticket() {
        let t = ticket_of(&json!({ "ok": true, "used": 12, "budget": 1000, "minIntervalMs": 8000, "lookupSecs": 180 }));
        assert!(t.ok);
        assert_eq!((t.used, t.budget), (12, 1000));
        assert_eq!(t.min_interval, Duration::from_secs(8));
        assert_eq!(t.lookup_every, Duration::from_secs(180));
        let no = ticket_of(&json!({ "ok": false, "retryAfter": 3600 }));
        assert!(!no.ok);
        assert_eq!(no.retry_after, Duration::from_secs(3600));
        // Nonsense from the relay can't make the launcher poll faster than once a second.
        assert_eq!(ticket_of(&json!({ "ok": true, "minIntervalMs": 0 })).min_interval, Duration::from_secs(1));
    }
}
