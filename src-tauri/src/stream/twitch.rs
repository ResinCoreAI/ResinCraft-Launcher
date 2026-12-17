//! Twitch chat by channel name: read anonymously over Twitch's IRC WebSocket (a `justinfan` nick needs no sign-in and no
//! app id), so the streamer only types their channel. That's what Settings offers now. Its USERNOTICE lines bring subs,
//! gifted subs and raids, and cheers carry bits, all with no sign-in. Follows, channel points and hype trains need the
//! signed-in way below:
//!
//! Twitch: the streamer signs in with the OAuth Device Code flow (a code to type at twitch.tv/activate), with the
//! public client id the app is built with (`RESINCRAFT_TWITCH_CLIENT_ID` in keys.local.env, no client secret: a public
//! client's tokens refresh without one). Settings offers it only in a build with that id. Then EventSub over WebSocket
//! brings chat messages, follows, subs, resubs, gifted subs, cheers, raids, channel point rewards, hype trains, polls,
//! predictions, charity donations and shoutouts for their own channel.

use std::sync::Arc;
use std::time::Duration;

use anyhow::{anyhow, bail, Result};
use futures::{SinkExt, StreamExt};
use serde::Serialize;
use serde_json::{json, Value};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{connect_async_tls_with_config, Connector};

use super::{publish, save_account, set_state, set_status, Account, StreamEvent};
use crate::core::ctx::http;
use crate::core::fsutil::now_ms;

const ID: &str = "https://id.twitch.tv/oauth2";
const HELIX: &str = "https://api.twitch.tv/helix";
const EVENTSUB: &str = "wss://eventsub.wss.twitch.tv/ws";
const IRC: &str = "wss://irc-ws.chat.twitch.tv:443";
/// Chat, follows and shoutouts (as the channel's own moderator), subs, cheers, channel points, hype trains, polls,
/// predictions and charity donations. Raids need no scope.
const SCOPES: &str = "user:read:chat moderator:read:followers moderator:read:shoutouts channel:read:subscriptions bits:read \
channel:read:redemptions channel:read:hype_train channel:read:polls channel:read:predictions channel:read:charity";

/// The app's public Twitch client id, compiled in by build.rs (or the environment while developing).
pub fn client_id() -> Option<String> {
    option_env!("RESINCRAFT_TWITCH_CLIENT_ID")
        .map(str::to_string)
        .or_else(|| std::env::var("RESINCRAFT_TWITCH_CLIENT_ID").ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCode {
    pub user_code: String,
    /// Twitch's activation page with the code already filled in.
    pub verification_uri: String,
    pub expires_in: u64,
}

fn s<'a>(v: &'a Value, k: &str) -> Option<&'a str> {
    v.get(k).and_then(Value::as_str).filter(|x| !x.is_empty())
}

/// Starts the sign-in; the account arrives later (the status changes to connected, or to an error).
pub async fn begin_login() -> Result<DeviceCode> {
    let client = client_id().ok_or_else(|| anyhow!("stream.err.noTwitch"))?;
    let v: Value = http().post(format!("{ID}/device")).form(&[("client_id", client.as_str()), ("scopes", SCOPES)]).send().await?.json().await?;
    let Some(device) = s(&v, "device_code").map(str::to_string) else {
        bail!("{}", s(&v, "message").unwrap_or("stream.err.twitchDown"))
    };
    let interval = v["interval"].as_u64().filter(|i| *i > 0).unwrap_or(5);
    let expires_in = v["expires_in"].as_u64().unwrap_or(1800);
    let code = DeviceCode {
        user_code: s(&v, "user_code").unwrap_or_default().to_string(),
        verification_uri: s(&v, "verification_uri").unwrap_or("https://www.twitch.tv/activate").to_string(),
        expires_in,
    };
    set_state("twitch", "connecting", None);
    super::start_login(tokio::spawn(async move {
        match poll(&client, &device, interval, expires_in).await {
            Ok(acc) => {
                if let Err(e) = save_account("twitch", Some(&acc)).await {
                    set_state("twitch", "error", Some(e.to_string()));
                    return;
                }
                set_state("twitch", "off", None);
                super::restart("twitch").await;
            }
            Err(e) => set_state("twitch", "error", Some(e.to_string())),
        }
    }));
    Ok(code)
}

/// Waits for the streamer to approve the code.
async fn poll(client: &str, device: &str, interval: u64, expires_in: u64) -> Result<Account> {
    let deadline = std::time::Instant::now() + Duration::from_secs(expires_in);
    let mut wait = Duration::from_secs(interval);
    while std::time::Instant::now() < deadline {
        tokio::time::sleep(wait).await;
        let res = http()
            .post(format!("{ID}/token"))
            .form(&[("client_id", client), ("scopes", SCOPES), ("device_code", device), ("grant_type", "urn:ietf:params:oauth:grant-type:device_code")])
            .send()
            .await;
        let Ok(res) = res else { continue };
        let v: Value = res.json().await.unwrap_or(Value::Null);
        if let Some(token) = s(&v, "access_token") {
            return account_from(token, s(&v, "refresh_token").unwrap_or_default(), v["expires_in"].as_i64().unwrap_or(3600)).await;
        }
        match s(&v, "message").unwrap_or_default() {
            "authorization_pending" => {}
            "slow_down" => wait += Duration::from_secs(5),
            "authorization_declined" | "access_denied" => bail!("stream.err.declined"),
            "invalid device code" => bail!("stream.err.codeExpired"),
            _ => {}
        }
    }
    bail!("stream.err.codeExpired")
}

/// The signed-in channel, from Twitch's token check and its user record.
async fn account_from(access: &str, refresh: &str, expires_in: i64) -> Result<Account> {
    let v: Value = http().get(format!("{ID}/validate")).header("Authorization", format!("OAuth {access}")).send().await?.json().await?;
    let user_id = s(&v, "user_id").ok_or_else(|| anyhow!("stream.err.twitchDown"))?.to_string();
    let login = s(&v, "login").unwrap_or_default().to_string();
    let name = match helix_get(access, &format!("/users?id={user_id}")).await {
        Ok(u) => s(&u["data"][0], "display_name").map(str::to_string).unwrap_or(login),
        Err(_) => login,
    };
    Ok(Account { access: access.into(), refresh: refresh.into(), expires_at: now_ms() + expires_in * 1000, user_id, name, anonymous: false })
}

async fn helix_get(access: &str, path: &str) -> Result<Value> {
    let client = client_id().unwrap_or_default();
    let res = http().get(format!("{HELIX}{path}")).bearer_auth(access).header("Client-Id", client).send().await?;
    if !res.status().is_success() {
        bail!("Twitch: HTTP {}", res.status().as_u16());
    }
    Ok(res.json().await?)
}

/// A refresh Twitch turned down: the streamer has to sign in again.
const SIGN_IN_AGAIN: &str = "stream.err.signInAgain";

/// The account with an access token that is good for a while, refreshed (and saved) when needed.
async fn fresh(force: bool) -> Result<Account> {
    let acc = super::account("twitch").await.ok_or_else(|| anyhow!(SIGN_IN_AGAIN))?;
    if !force && acc.expires_at > now_ms() + 5 * 60_000 {
        return Ok(acc);
    }
    let client = client_id().ok_or_else(|| anyhow!("stream.err.noTwitch"))?;
    let res = http()
        .post(format!("{ID}/token"))
        .form(&[("client_id", client.as_str()), ("grant_type", "refresh_token"), ("refresh_token", acc.refresh.as_str())])
        .send()
        .await?;
    let status = res.status().as_u16();
    let v: Value = res.json().await.unwrap_or(Value::Null);
    let Some(access) = s(&v, "access_token") else {
        if status == 400 || status == 401 {
            bail!(SIGN_IN_AGAIN);
        }
        bail!("Twitch: HTTP {status}");
    };
    let next = Account {
        access: access.to_string(),
        refresh: s(&v, "refresh_token").unwrap_or(&acc.refresh).to_string(),
        expires_at: now_ms() + v["expires_in"].as_i64().unwrap_or(3600) * 1000,
        ..acc
    };
    save_account("twitch", Some(&next)).await?;
    Ok(next)
}

/// Signs the streamer out at Twitch (best effort; the account is forgotten here either way).
pub async fn revoke(acc: &Account) {
    if let Some(client) = client_id() {
        let _ = http().post(format!("{ID}/revoke")).form(&[("client_id", client.as_str()), ("token", acc.access.as_str())]).timeout(Duration::from_secs(10)).send().await;
    }
}

// ---------- EventSub ----------

/// One message from EventSub's WebSocket.
#[derive(Debug, PartialEq)]
pub enum Incoming {
    Welcome { session: String, keepalive: u64 },
    Keepalive,
    /// A notification; None for one that isn't shown (a gifted sub's own channel.subscribe, an unknown type).
    Notification(Option<StreamEvent>),
    /// Connect to this address instead; the subscriptions move along.
    Reconnect(String),
    /// Twitch ended a subscription (the token lost a scope, or the user was banned or deleted).
    Revoked(String),
    Other,
}

pub fn parse(text: &str) -> Incoming {
    let Ok(v) = serde_json::from_str::<Value>(text) else { return Incoming::Other };
    let meta = &v["metadata"];
    let payload = &v["payload"];
    match meta["message_type"].as_str().unwrap_or_default() {
        "session_welcome" => match s(&payload["session"], "id") {
            Some(id) => Incoming::Welcome { session: id.to_string(), keepalive: payload["session"]["keepalive_timeout_seconds"].as_u64().unwrap_or(10) },
            None => Incoming::Other,
        },
        "session_keepalive" => Incoming::Keepalive,
        "session_reconnect" => s(&payload["session"], "reconnect_url").map(|u| Incoming::Reconnect(u.to_string())).unwrap_or(Incoming::Other),
        "revocation" => Incoming::Revoked(s(&payload["subscription"], "type").unwrap_or_default().to_string()),
        "notification" => {
            let kind = s(meta, "subscription_type").or_else(|| s(&payload["subscription"], "type")).unwrap_or_default();
            let id = s(meta, "message_id").unwrap_or_default();
            Incoming::Notification(event_of(kind, id, &payload["event"]))
        }
        _ => Incoming::Other,
    }
}

/// "1000" → "1"; Prime stays "prime".
fn tier(v: &Value) -> Option<String> {
    s(v, "tier").map(|t| match t {
        "1000" => "1".into(),
        "2000" => "2".into(),
        "3000" => "3".into(),
        other => other.to_ascii_lowercase(),
    })
}

fn named(e: &Value, key: &str) -> String {
    if e["is_anonymous"].as_bool() == Some(true) {
        return String::new();
    }
    s(e, key).unwrap_or_default().to_string()
}

/// A notification's event as the panel shows it.
pub fn event_of(kind: &str, id: &str, e: &Value) -> Option<StreamEvent> {
    let base = |kind: &str, user: String| StreamEvent { id: id.to_string(), platform: "twitch".into(), kind: kind.into(), user, at: now_ms(), ..Default::default() };
    let text = |v: &Value| s(v, "text").map(str::to_string);
    Some(match kind {
        "channel.chat.message" => {
            let badges = e["badges"]
                .as_array()
                .map(|b| {
                    b.iter()
                        .filter_map(|x| s(x, "set_id"))
                        .filter(|x| matches!(*x, "broadcaster" | "moderator" | "vip" | "subscriber"))
                        .map(str::to_string)
                        .collect()
                })
                .unwrap_or_default();
            StreamEvent {
                id: s(e, "message_id").unwrap_or(id).to_string(),
                color: s(e, "color").map(str::to_string),
                text: text(&e["message"]),
                badges,
                ..base("chat", s(e, "chatter_user_name").unwrap_or_default().to_string())
            }
        }
        "channel.follow" => base("follow", s(e, "user_name").unwrap_or_default().to_string()),
        // A gifted sub also arrives as channel.subscription.gift, once for all of them.
        "channel.subscribe" if e["is_gift"].as_bool() == Some(true) => return None,
        "channel.subscribe" => StreamEvent { tier: tier(e), ..base("sub", s(e, "user_name").unwrap_or_default().to_string()) },
        "channel.subscription.message" => StreamEvent {
            tier: tier(e),
            months: e["cumulative_months"].as_u64(),
            text: text(&e["message"]),
            ..base("resub", s(e, "user_name").unwrap_or_default().to_string())
        },
        "channel.subscription.gift" => StreamEvent { tier: tier(e), count: e["total"].as_u64(), ..base("giftsub", named(e, "user_name")) },
        "channel.cheer" => {
            let bits = e["bits"].as_u64();
            StreamEvent { count: bits, amount: bits.map(|b| b.to_string()), text: s(e, "message").map(str::to_string), ..base("bits", named(e, "user_name")) }
        }
        "channel.raid" => StreamEvent { count: e["viewers"].as_u64(), ..base("raid", s(e, "from_broadcaster_user_name").unwrap_or_default().to_string()) },
        "channel.channel_points_custom_reward_redemption.add" => StreamEvent {
            amount: s(&e["reward"], "title").map(str::to_string),
            count: e["reward"]["cost"].as_u64(),
            text: s(e, "user_input").map(str::to_string),
            ..base("points", s(e, "user_name").unwrap_or_default().to_string())
        },
        "channel.hype_train.begin" => StreamEvent { count: e["level"].as_u64().or(Some(1)), ..base("hypetrain", String::new()) },
        "channel.hype_train.end" => StreamEvent { count: e["level"].as_u64(), ..base("hypetrainend", String::new()) },
        "channel.poll.begin" => StreamEvent { amount: s(e, "title").map(str::to_string), ..base("poll", String::new()) },
        "channel.prediction.begin" => StreamEvent { amount: s(e, "title").map(str::to_string), ..base("prediction", String::new()) },
        "channel.charity_campaign.donate" => StreamEvent {
            amount: money(&e["amount"]),
            text: s(e, "charity_name").map(str::to_string),
            ..base("charity", s(e, "user_name").unwrap_or_default().to_string())
        },
        "channel.shoutout.receive" => StreamEvent { count: e["viewer_count"].as_u64(), ..base("shoutout", s(e, "from_broadcaster_user_name").unwrap_or_default().to_string()) },
        _ => return None,
    })
}

/// Twitch's money ({value: 10000, decimal_places: 2, currency: "USD"}) as "100.00 USD".
fn money(a: &Value) -> Option<String> {
    let value = a["value"].as_i64()?;
    let places = a["decimal_places"].as_u64().unwrap_or(0).min(6) as u32;
    let currency = s(a, "currency").unwrap_or_default();
    let shown = if places == 0 {
        value.to_string()
    } else {
        let div = 10i64.pow(places);
        format!("{}{}.{:0width$}", if value < 0 { "-" } else { "" }, (value / div).abs(), (value % div).abs(), width = places as usize)
    };
    Some(format!("{shown} {currency}").trim().to_string())
}

/// The subscriptions for the streamer's own channel: (type, version, condition).
pub fn subscriptions(user: &str) -> Vec<(&'static str, &'static str, Value)> {
    vec![
        ("channel.chat.message", "1", json!({ "broadcaster_user_id": user, "user_id": user })),
        ("channel.follow", "2", json!({ "broadcaster_user_id": user, "moderator_user_id": user })),
        ("channel.subscribe", "1", json!({ "broadcaster_user_id": user })),
        ("channel.subscription.message", "1", json!({ "broadcaster_user_id": user })),
        ("channel.subscription.gift", "1", json!({ "broadcaster_user_id": user })),
        ("channel.cheer", "1", json!({ "broadcaster_user_id": user })),
        ("channel.raid", "1", json!({ "to_broadcaster_user_id": user })),
        ("channel.channel_points_custom_reward_redemption.add", "1", json!({ "broadcaster_user_id": user })),
        ("channel.hype_train.begin", "2", json!({ "broadcaster_user_id": user })),
        ("channel.hype_train.end", "2", json!({ "broadcaster_user_id": user })),
        ("channel.poll.begin", "1", json!({ "broadcaster_user_id": user })),
        ("channel.prediction.begin", "1", json!({ "broadcaster_user_id": user })),
        ("channel.charity_campaign.donate", "1", json!({ "broadcaster_user_id": user })),
        ("channel.shoutout.receive", "1", json!({ "broadcaster_user_id": user, "moderator_user_id": user })),
    ]
}

/// Subscribes this WebSocket session to every event. A type Twitch turns down (a channel that can't have subs yet)
/// is skipped; only a refused token ends the session.
async fn subscribe(acc: &Account, session: &str) -> Result<(), End> {
    let client = client_id().unwrap_or_default();
    for (kind, version, condition) in subscriptions(&acc.user_id) {
        let body = json!({ "type": kind, "version": version, "condition": condition, "transport": { "method": "websocket", "session_id": session } });
        let res = http().post(format!("{HELIX}/eventsub/subscriptions")).bearer_auth(&acc.access).header("Client-Id", &client).json(&body).send().await;
        match res.map(|r| r.status().as_u16()) {
            Ok(401) => return Err(End::Unauthorized),
            Ok(code) if code >= 400 => eprintln!("[stream] Twitch didn't subscribe to {kind}: HTTP {code}"),
            Err(e) => return Err(End::Again(e.to_string())),
            _ => {}
        }
    }
    Ok(())
}

enum End {
    Reconnect(String),
    Unauthorized,
    Again(String),
}

fn tls() -> Result<Arc<rustls::ClientConfig>> {
    let mut roots = rustls::RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let provider = crate::core::net::tls_provider();
    Ok(Arc::new(rustls::ClientConfig::builder_with_provider(provider).with_safe_default_protocol_versions()?.with_root_certificates(roots).with_no_client_auth()))
}

/// One WebSocket connection, until it ends. `fresh`: a new session that needs its subscriptions (a reconnect keeps them).
async fn session(acc: &Account, url: &str, fresh: bool) -> End {
    let config = match tls() {
        Ok(c) => c,
        Err(e) => return End::Again(e.to_string()),
    };
    let ws = match connect_async_tls_with_config(url, None, false, Some(Connector::Rustls(config))).await {
        Ok((ws, _)) => ws,
        Err(e) => return End::Again(format!("Twitch: {e}")),
    };
    let (mut tx, mut rx) = ws.split();
    let mut keepalive = 10u64;
    let mut welcomed = false;
    loop {
        // Twitch sends something (at least a keepalive) within the keepalive time; silence means the line is dead.
        let wait = Duration::from_secs(if welcomed { keepalive + 10 } else { 15 });
        let msg = match tokio::time::timeout(wait, rx.next()).await {
            Err(_) => return End::Again("Twitch went quiet".into()),
            Ok(None) => return End::Again("Twitch closed the connection".into()),
            Ok(Some(Err(e))) => return End::Again(format!("Twitch: {e}")),
            Ok(Some(Ok(m))) => m,
        };
        let text = match msg {
            Message::Text(t) => t.to_string(),
            Message::Ping(p) => {
                let _ = tx.send(Message::Pong(p)).await;
                continue;
            }
            Message::Close(_) => return End::Again("Twitch closed the connection".into()),
            _ => continue,
        };
        match parse(&text) {
            Incoming::Welcome { session, keepalive: k } => {
                keepalive = k.max(10);
                welcomed = true;
                if fresh {
                    if let Err(end) = subscribe(acc, &session).await {
                        return end;
                    }
                }
                set_state("twitch", "live", None);
            }
            Incoming::Notification(Some(e)) => publish(e),
            Incoming::Reconnect(next) => return End::Reconnect(next),
            Incoming::Revoked(kind) => eprintln!("[stream] Twitch ended the {kind} subscription"),
            _ => {}
        }
    }
}

// ---------- Chat by channel name (IRC, anonymous) ----------

/// A channel as the streamer types it ("@Name", "twitch.tv/name", a link): Twitch's login, or None if it can't be one.
pub fn channel_name(typed: &str) -> Option<String> {
    let t = typed.trim();
    let t = t.split(['?', '#']).next().unwrap_or_default();
    let t = t.rsplit('/').find(|p| !p.is_empty()).unwrap_or_default();
    let t = t.trim_start_matches('@').to_ascii_lowercase();
    (t.len() >= 3 && t.len() <= 25 && t.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')).then_some(t)
}

/// IRCv3 tag values escape `;`, spaces, `\`, CR and LF.
fn unescape_tag(v: &str) -> String {
    let mut out = String::with_capacity(v.len());
    let mut it = v.chars();
    while let Some(c) = it.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match it.next() {
            Some(':') => out.push(';'),
            Some('s') => out.push(' '),
            Some('r') => out.push('\r'),
            Some('n') => out.push('\n'),
            Some(o) => out.push(o),
            None => {}
        }
    }
    out
}

/// One IRC line as a stream event; None for anything else. PRIVMSG is chat (a cheer when it carries bits);
/// USERNOTICE is a sub, resub, gifted subs, a gifted or Prime sub turned paid, or a raid.
pub fn irc_event(line: &str) -> Option<StreamEvent> {
    let (tags, rest) = match line.strip_prefix('@') {
        Some(r) => r.split_once(' ')?,
        None => ("", line),
    };
    let (prefix, rest) = rest.strip_prefix(':')?.split_once(' ')?;
    let (command, rest) = rest.split_once(' ').unwrap_or((rest, ""));
    let text = rest.split_once(" :").map(|(_, t)| t);
    let tag = |k: &str| tags.split(';').find_map(|kv| kv.split_once('=').filter(|(a, _)| *a == k).map(|(_, v)| unescape_tag(v)));
    let num = |k: &str| tag(k).and_then(|v| v.parse::<u64>().ok());
    let login = tag("login").unwrap_or_else(|| prefix.split('!').next().unwrap_or_default().to_string());
    let badges = tag("badges")
        .unwrap_or_default()
        .split(',')
        .filter_map(|b| b.split('/').next())
        .filter(|b| matches!(*b, "broadcaster" | "moderator" | "vip" | "subscriber"))
        .map(str::to_string)
        .collect();
    let at = tag("tmi-sent-ts").and_then(|t| t.parse().ok()).unwrap_or_else(now_ms);
    let base = StreamEvent {
        id: tag("id").filter(|i| !i.is_empty()).unwrap_or_else(|| format!("{login}-{at}")),
        platform: "twitch".into(),
        user: tag("display-name").filter(|n| !n.is_empty()).unwrap_or_else(|| login.clone()),
        color: tag("color").filter(|c| !c.is_empty()),
        badges,
        at,
        ..Default::default()
    };
    match command {
        "PRIVMSG" => {
            let text = text?;
            // "/me waves" comes as CTCP ACTION.
            let text = text.strip_prefix("\u{1}ACTION ").and_then(|t| t.strip_suffix('\u{1}')).unwrap_or(text).to_string();
            Some(match num("bits").filter(|b| *b > 0) {
                Some(bits) => StreamEvent { kind: "bits".into(), count: Some(bits), amount: Some(bits.to_string()), text: Some(text), ..base },
                None => StreamEvent { kind: "chat".into(), text: Some(text), ..base },
            })
        }
        "USERNOTICE" => {
            let tier = tag("msg-param-sub-plan").map(|p| match p.as_str() {
                "2000" => "2".to_string(),
                "3000" => "3".to_string(),
                "Prime" => "prime".to_string(),
                _ => "1".to_string(),
            });
            let message = text.map(str::to_string);
            let anonymous = login == "ananonymousgifter";
            let gifter = |e: StreamEvent| if anonymous { StreamEvent { user: String::new(), ..e } } else { e };
            match tag("msg-id")?.as_str() {
                "sub" => Some(StreamEvent { kind: "sub".into(), tier, text: message, ..base }),
                "resub" => Some(StreamEvent { kind: "resub".into(), tier, months: num("msg-param-cumulative-months"), text: message, ..base }),
                // One gift; part of a bigger gift (it has a community gift id) is counted by that one's line.
                "subgift" if tag("msg-param-community-gift-id").is_none() => Some(gifter(StreamEvent { kind: "giftsub".into(), tier, count: Some(1), ..base })),
                "submysterygift" => Some(gifter(StreamEvent { kind: "giftsub".into(), tier, count: num("msg-param-mass-gift-count").or(Some(1)), ..base })),
                // A gifted (or Prime) sub the viewer now pays for themself: a sub.
                "giftpaidupgrade" | "anongiftpaidupgrade" | "primepaidupgrade" => Some(StreamEvent { kind: "sub".into(), tier, text: message, ..base }),
                "raid" => Some(StreamEvent {
                    kind: "raid".into(),
                    user: tag("msg-param-displayName").filter(|n| !n.is_empty()).unwrap_or(base.user.clone()),
                    count: num("msg-param-viewerCount"),
                    ..base
                }),
                _ => None,
            }
        }
        _ => None,
    }
}

/// One anonymous IRC connection to the channel's chat, until it ends; why it ended.
async fn chat_session(channel: &str) -> String {
    let config = match tls() {
        Ok(c) => c,
        Err(e) => return e.to_string(),
    };
    let ws = match connect_async_tls_with_config(IRC, None, false, Some(Connector::Rustls(config))).await {
        Ok((ws, _)) => ws,
        Err(e) => return format!("Twitch: {e}"),
    };
    let (mut tx, mut rx) = ws.split();
    let nick = format!("justinfan{}", 10_000 + now_ms().rem_euclid(89_999));
    for line in ["CAP REQ :twitch.tv/tags twitch.tv/commands".to_string(), "PASS SCHMOOPIIE".into(), format!("NICK {nick}"), format!("JOIN #{channel}")] {
        if let Err(e) = tx.send(Message::Text(line.into())).await {
            return format!("Twitch: {e}");
        }
    }
    loop {
        // Twitch PINGs about every five minutes; longer silence means the line is dead.
        let msg = match tokio::time::timeout(Duration::from_secs(400), rx.next()).await {
            Err(_) => return "Twitch went quiet".into(),
            Ok(None) => return "Twitch closed the connection".into(),
            Ok(Some(Err(e))) => return format!("Twitch: {e}"),
            Ok(Some(Ok(m))) => m,
        };
        let text = match msg {
            Message::Text(t) => t.to_string(),
            Message::Ping(p) => {
                let _ = tx.send(Message::Pong(p)).await;
                continue;
            }
            Message::Close(_) => return "Twitch closed the connection".into(),
            _ => continue,
        };
        for line in text.split("\r\n").filter(|l| !l.is_empty()) {
            if let Some(arg) = line.strip_prefix("PING") {
                let _ = tx.send(Message::Text(format!("PONG{arg}").into())).await;
            } else if line.contains(" ROOMSTATE ") {
                set_state("twitch", "live", None);
            } else if line.contains(" RECONNECT") {
                return "Twitch asked to reconnect".into();
            } else if let Some(e) = irc_event(line) {
                publish(e);
            }
        }
    }
}

/// Keeps the channel's chat connected while streaming is on.
async fn run_chat(channel: String) {
    let mut wait = Duration::from_secs(2);
    set_state("twitch", "connecting", None);
    loop {
        let started = std::time::Instant::now();
        let why = chat_session(&channel).await;
        if started.elapsed() > Duration::from_secs(60) {
            wait = Duration::from_secs(2);
        }
        set_state("twitch", "connecting", Some(why));
        tokio::time::sleep(wait).await;
        wait = (wait * 2).min(Duration::from_secs(60));
    }
}

/// Keeps the streamer's EventSub connection up while streaming is on (mod.rs starts and stops it).
pub async fn run() {
    if let Some(acc) = super::account("twitch").await.filter(|a| a.anonymous) {
        return run_chat(acc.name).await;
    }
    let mut wait = Duration::from_secs(2);
    let mut url = EVENTSUB.to_string();
    let mut fresh_session = true;
    let mut force = false;
    loop {
        let acc = match fresh(force).await {
            Ok(a) => a,
            Err(e) if e.to_string() == SIGN_IN_AGAIN => {
                // The account is no good any more: forget it, so Settings offers Connect again.
                let _ = save_account("twitch", None).await;
                set_status("twitch", |p| {
                    p.connected = false;
                    p.user = None;
                    p.signed_in = false;
                    p.state = "error".into();
                    p.error = Some(SIGN_IN_AGAIN.into());
                });
                return;
            }
            Err(e) => {
                set_state("twitch", "connecting", Some(e.to_string()));
                tokio::time::sleep(wait).await;
                wait = (wait * 2).min(Duration::from_secs(60));
                continue;
            }
        };
        force = false;
        if fresh_session {
            set_state("twitch", "connecting", None);
        }
        match session(&acc, &url, fresh_session).await {
            End::Reconnect(next) => {
                url = next;
                fresh_session = false;
                wait = Duration::from_secs(2);
            }
            End::Unauthorized => {
                force = true;
                url = EVENTSUB.to_string();
                fresh_session = true;
            }
            End::Again(why) => {
                set_state("twitch", "connecting", Some(why));
                tokio::time::sleep(wait).await;
                wait = (wait * 2).min(Duration::from_secs(60));
                url = EVENTSUB.to_string();
                fresh_session = true;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(kind: &str, event: Value) -> String {
        json!({
            "metadata": { "message_id": "m-1", "message_type": "notification", "message_timestamp": "2026-12-11T10:00:00Z", "subscription_type": kind, "subscription_version": "1" },
            "payload": { "subscription": { "id": "s-1", "type": kind, "version": "1", "status": "enabled" }, "event": event }
        })
        .to_string()
    }

    fn event(text: &str) -> StreamEvent {
        match parse(text) {
            Incoming::Notification(Some(e)) => e,
            other => panic!("not an event: {other:?}"),
        }
    }

    #[test]
    fn reads_the_session_messages() {
        let welcome = r#"{"metadata":{"message_id":"96a3f3b5","message_type":"session_welcome","message_timestamp":"2023-07-19T14:56:51.634234626Z"},
            "payload":{"session":{"id":"AQoQILE98gtqShGmLD7AM6yJThAB","status":"connected","connected_at":"2023-07-19T14:56:51.616329898Z","keepalive_timeout_seconds":10,"reconnect_url":null}}}"#;
        assert_eq!(parse(welcome), Incoming::Welcome { session: "AQoQILE98gtqShGmLD7AM6yJThAB".into(), keepalive: 10 });
        let keepalive = r#"{"metadata":{"message_id":"84c1e79a","message_type":"session_keepalive","message_timestamp":"2023-07-19T10:11:12.634234626Z"},"payload":{}}"#;
        assert_eq!(parse(keepalive), Incoming::Keepalive);
        let reconnect = r#"{"metadata":{"message_id":"84c1e79a","message_type":"session_reconnect","message_timestamp":"2022-11-18T09:10:11.634234626Z"},
            "payload":{"session":{"id":"AQoQexAWVYKSTIu4ec_2VAxyuhAB","status":"reconnecting","keepalive_timeout_seconds":null,"reconnect_url":"wss://eventsub.wss.twitch.tv?...","connected_at":"2022-11-16T10:11:12.634234626Z"}}}"#;
        assert_eq!(parse(reconnect), Incoming::Reconnect("wss://eventsub.wss.twitch.tv?...".into()));
        let revoked = r#"{"metadata":{"message_id":"84c1e79a","message_type":"revocation","subscription_type":"channel.follow"},
            "payload":{"subscription":{"id":"f1c2a387","status":"authorization_revoked","type":"channel.follow","version":"2"}}}"#;
        assert_eq!(parse(revoked), Incoming::Revoked("channel.follow".into()));
        assert_eq!(parse("not json"), Incoming::Other);
    }

    #[test]
    fn reads_chat_messages() {
        let e = event(&note(
            "channel.chat.message",
            json!({
                "broadcaster_user_id": "1971641", "broadcaster_user_login": "streamer", "broadcaster_user_name": "streamer",
                "chatter_user_id": "4145994", "chatter_user_login": "viewer32", "chatter_user_name": "Viewer32",
                "message_id": "cc106a89-1814-919d-454c-f4f2f970aae7",
                "message": { "text": "Hi chat", "fragments": [{ "type": "text", "text": "Hi chat", "cheermote": null, "emote": null, "mention": null }] },
                "color": "#00FF7F",
                "badges": [{ "set_id": "moderator", "id": "1", "info": "" }, { "set_id": "subscriber", "id": "12", "info": "16" }, { "set_id": "sub-gifter", "id": "1", "info": "" }],
                "message_type": "text", "cheer": null, "reply": null, "channel_points_custom_reward_id": null
            }),
        ));
        assert_eq!(e.kind, "chat");
        assert_eq!(e.platform, "twitch");
        assert_eq!(e.user, "Viewer32");
        assert_eq!(e.text.as_deref(), Some("Hi chat"));
        assert_eq!(e.color.as_deref(), Some("#00FF7F"));
        assert_eq!(e.badges, vec!["moderator", "subscriber"]);
        assert_eq!(e.id, "cc106a89-1814-919d-454c-f4f2f970aae7");
    }

    #[test]
    fn reads_alerts() {
        let follow = event(&note("channel.follow", json!({ "user_id": "1234", "user_login": "cool_user", "user_name": "Cool_User", "broadcaster_user_id": "1337", "followed_at": "2020-07-15T18:16:11.17106713Z" })));
        assert_eq!((follow.kind.as_str(), follow.user.as_str()), ("follow", "Cool_User"));

        let sub = event(&note("channel.subscribe", json!({ "user_name": "Cool_User", "tier": "1000", "is_gift": false })));
        assert_eq!((sub.kind.as_str(), sub.tier.as_deref()), ("sub", Some("1")));
        assert_eq!(parse(&note("channel.subscribe", json!({ "user_name": "Lucky", "tier": "1000", "is_gift": true }))), Incoming::Notification(None));

        let resub = event(&note(
            "channel.subscription.message",
            json!({ "user_name": "Cool_User", "tier": "2000", "message": { "text": "Love the stream! FevziGG", "emotes": [] }, "cumulative_months": 15, "streak_months": 1, "duration_months": 6 }),
        ));
        assert_eq!((resub.kind.as_str(), resub.months, resub.tier.as_deref()), ("resub", Some(15), Some("2")));
        assert_eq!(resub.text.as_deref(), Some("Love the stream! FevziGG"));

        let gift = event(&note("channel.subscription.gift", json!({ "user_name": "Cool_User", "total": 2, "tier": "1000", "cumulative_total": 284, "is_anonymous": false })));
        assert_eq!((gift.kind.as_str(), gift.count, gift.user.as_str()), ("giftsub", Some(2), "Cool_User"));
        let anon = event(&note("channel.subscription.gift", json!({ "user_name": null, "total": 5, "tier": "3000", "is_anonymous": true })));
        assert_eq!((anon.user.as_str(), anon.tier.as_deref()), ("", Some("3")));

        let cheer = event(&note("channel.cheer", json!({ "is_anonymous": false, "user_name": "Cool_User", "message": "pogchamp", "bits": 1000 })));
        assert_eq!((cheer.kind.as_str(), cheer.count, cheer.amount.as_deref(), cheer.text.as_deref()), ("bits", Some(1000), Some("1000"), Some("pogchamp")));

        let raid = event(&note("channel.raid", json!({ "from_broadcaster_user_id": "1234", "from_broadcaster_user_login": "cool_user", "from_broadcaster_user_name": "Cool_User", "to_broadcaster_user_id": "1337", "viewers": 9001 })));
        assert_eq!((raid.kind.as_str(), raid.user.as_str(), raid.count), ("raid", "Cool_User", Some(9001)));

        assert_eq!(parse(&note("channel.ban", json!({}))), Incoming::Notification(None));
    }

    #[test]
    fn reads_channel_events() {
        let points = event(&note(
            "channel.channel_points_custom_reward_redemption.add",
            json!({ "user_name": "Cool_User", "user_input": "pogchamp", "status": "unfulfilled", "reward": { "id": "9001", "title": "title", "cost": 100, "prompt": "reward prompt" } }),
        ));
        assert_eq!((points.kind.as_str(), points.user.as_str(), points.amount.as_deref(), points.count), ("points", "Cool_User", Some("title"), Some(100)));
        assert_eq!(points.text.as_deref(), Some("pogchamp"));

        let train = event(&note("channel.hype_train.begin", json!({ "total": 137, "progress": 137, "goal": 500, "level": 2, "type": "regular" })));
        assert_eq!((train.kind.as_str(), train.count, train.user.as_str()), ("hypetrain", Some(2), ""));
        let ended = event(&note("channel.hype_train.end", json!({ "total": 137, "level": 5, "type": "golden_kappa" })));
        assert_eq!((ended.kind.as_str(), ended.count), ("hypetrainend", Some(5)));

        let poll = event(&note("channel.poll.begin", json!({ "title": "Aren't shoes just really hard socks?", "choices": [{ "id": "123", "title": "Yeah!" }] })));
        assert_eq!((poll.kind.as_str(), poll.amount.as_deref()), ("poll", Some("Aren't shoes just really hard socks?")));
        let prediction = event(&note("channel.prediction.begin", json!({ "title": "Aren't shoes just really hard socks?", "outcomes": [{ "id": "1", "title": "Yeah", "color": "blue" }] })));
        assert_eq!(prediction.kind, "prediction");

        let charity = event(&note(
            "channel.charity_campaign.donate",
            json!({ "user_name": "Cool_User", "charity_name": "Example name", "amount": { "value": 10000, "decimal_places": 2, "currency": "USD" } }),
        ));
        assert_eq!((charity.kind.as_str(), charity.amount.as_deref(), charity.text.as_deref()), ("charity", Some("100.00 USD"), Some("Example name")));
        assert_eq!(money(&json!({ "value": 505, "decimal_places": 2, "currency": "EUR" })).as_deref(), Some("5.05 EUR"));
        assert_eq!(money(&json!({ "value": 500, "decimal_places": 0, "currency": "JPY" })).as_deref(), Some("500 JPY"));

        let shoutout = event(&note("channel.shoutout.receive", json!({ "from_broadcaster_user_name": "SomeStreamer", "viewer_count": 860 })));
        assert_eq!((shoutout.kind.as_str(), shoutout.user.as_str(), shoutout.count), ("shoutout", "SomeStreamer", Some(860)));
    }

    #[test]
    fn subscribes_to_the_streamers_own_channel() {
        let subs = subscriptions("1337");
        assert_eq!(subs.len(), 14);
        let shoutout = subs.iter().find(|s| s.0 == "channel.shoutout.receive").unwrap();
        assert_eq!(shoutout.2, json!({ "broadcaster_user_id": "1337", "moderator_user_id": "1337" }));
        assert_eq!(subs.iter().find(|s| s.0 == "channel.hype_train.begin").unwrap().1, "2");
        let follow = subs.iter().find(|s| s.0 == "channel.follow").unwrap();
        assert_eq!(follow.1, "2");
        assert_eq!(follow.2["moderator_user_id"], "1337");
        let raid = subs.iter().find(|s| s.0 == "channel.raid").unwrap();
        assert_eq!(raid.2, json!({ "to_broadcaster_user_id": "1337" }), "raids coming in, not going out");
    }

    #[test]
    fn a_channel_is_read_from_what_the_streamer_types() {
        for typed in ["puirkle", "@Puirkle", " https://www.twitch.tv/Puirkle?sr=a ", "twitch.tv/puirkle/"] {
            assert_eq!(channel_name(typed).as_deref(), Some("puirkle"), "{typed}");
        }
        for bad in ["", "ab", "has space", "x".repeat(26).as_str(), "na-me"] {
            assert_eq!(channel_name(bad), None, "{bad}");
        }
    }

    #[test]
    fn irc_chat_lines_become_chat_events() {
        let line = r"@badge-info=;badges=moderator/1,premium/1;color=#1E90FF;display-name=Steve_MC;id=abc-1;tmi-sent-ts=1797440000000 :steve_mc!steve_mc@steve_mc.tmi.twitch.tv PRIVMSG #puirkle :hi\sthere :)";
        let e = irc_event(line).unwrap();
        assert_eq!((e.id.as_str(), e.user.as_str(), e.kind.as_str(), e.at), ("abc-1", "Steve_MC", "chat", 1_797_440_000_000));
        assert_eq!(e.text.as_deref(), Some(r"hi\sthere :)"), "only tags are unescaped, not the message");
        assert_eq!((e.color.as_deref(), e.badges.clone()), (Some("#1E90FF"), vec!["moderator".to_string()]));
        let me = irc_event(":alex!alex@alex.tmi.twitch.tv PRIVMSG #puirkle :\u{1}ACTION waves\u{1}").unwrap();
        assert_eq!((me.user.as_str(), me.text.as_deref()), ("alex", Some("waves")));
        assert_eq!(unescape_tag(r"a\sb\:c\\d"), "a b;c\\d");
        for other in ["PING :tmi.twitch.tv", ":tmi.twitch.tv 001 justinfan1 :Welcome", "@room-id=1 :tmi.twitch.tv ROOMSTATE #puirkle"] {
            assert!(irc_event(other).is_none(), "{other}");
        }
    }

    #[test]
    fn irc_alerts_are_read_for_extensions() {
        let cheer = irc_event(r"@bits=100;display-name=Alex;id=c1;tmi-sent-ts=5 :alex!alex@alex.tmi.twitch.tv PRIVMSG #puirkle :Cheer100 gg").unwrap();
        assert_eq!((cheer.kind.as_str(), cheer.count, cheer.text.as_deref()), ("bits", Some(100), Some("Cheer100 gg")));
        let resub = irc_event(r"@display-name=Bob;id=r1;login=bob;msg-id=resub;msg-param-cumulative-months=6;msg-param-sub-plan=2000;tmi-sent-ts=5 :tmi.twitch.tv USERNOTICE #puirkle :six\smonths").unwrap();
        assert_eq!((resub.kind.as_str(), resub.user.as_str(), resub.months, resub.tier.as_deref()), ("resub", "Bob", Some(6), Some("2")));
        assert_eq!(resub.text.as_deref(), Some(r"six\smonths"));
        let sub = irc_event(r"@display-name=Cat;id=s1;login=cat;msg-id=sub;msg-param-sub-plan=Prime :tmi.twitch.tv USERNOTICE #puirkle").unwrap();
        assert_eq!((sub.kind.as_str(), sub.tier.as_deref(), sub.text), ("sub", Some("prime"), None));
        let mystery = irc_event(r"@display-name=AnAnonymousGifter;id=m1;login=ananonymousgifter;msg-id=submysterygift;msg-param-mass-gift-count=5;msg-param-sub-plan=1000 :tmi.twitch.tv USERNOTICE #puirkle").unwrap();
        assert_eq!((mystery.kind.as_str(), mystery.user.as_str(), mystery.count), ("giftsub", "", Some(5)));
        assert!(irc_event(r"@display-name=Dan;id=g2;login=dan;msg-id=subgift;msg-param-community-gift-id=99 :tmi.twitch.tv USERNOTICE #puirkle").is_none(), "counted by its mystery gift");
        let upgrade = irc_event(r"@display-name=Eve;id=u1;login=eve;msg-id=giftpaidupgrade;msg-param-sender-login=dan :tmi.twitch.tv USERNOTICE #puirkle").unwrap();
        assert_eq!((upgrade.kind.as_str(), upgrade.user.as_str()), ("sub", "Eve"));
        assert_eq!(irc_event(r"@display-name=Eve;id=p1;login=eve;msg-id=primepaidupgrade;msg-param-sub-plan=1000 :tmi.twitch.tv USERNOTICE #puirkle").unwrap().tier.as_deref(), Some("1"));
        let raid = irc_event(r"@display-name=eve;id=x1;login=eve;msg-id=raid;msg-param-displayName=Eve;msg-param-viewerCount=42 :tmi.twitch.tv USERNOTICE #puirkle").unwrap();
        assert_eq!((raid.kind.as_str(), raid.user.as_str(), raid.count), ("raid", "Eve", Some(42)));
        assert!(irc_event(r"@msg-id=announcement;login=a :tmi.twitch.tv USERNOTICE #puirkle :hi").is_none());
    }

}
