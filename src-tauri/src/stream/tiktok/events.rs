//! A TikTok LIVE event as the launcher handles it: what TikTok's own page in the hidden window reported (page.rs, in
//! the shape page.js sends), a mock event from Settings, or a rule's test. Everything here came from outside the
//! launcher, so parsing keeps each part in its range before rules or the panel see it.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::stream::StreamEvent;

/// What happened.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Chat,
    Gift,
    Like,
    Follow,
    Share,
    Subscribe,
    Join,
}

impl Kind {
    fn parse(s: &str) -> Option<Kind> {
        Some(match s {
            "chat" | "comment" => Kind::Chat,
            "gift" => Kind::Gift,
            "like" => Kind::Like,
            "follow" => Kind::Follow,
            "share" => Kind::Share,
            "subscribe" | "sub" => Kind::Subscribe,
            "join" | "member" => Kind::Join,
            _ => return None,
        })
    }
}

/// One TikTok LIVE event.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TtEvent {
    /// The page's id for it when it has one, else made here; the panel drops a repeat with the same id.
    pub id: String,
    pub kind: Kind,
    /// The viewer's @handle (TikTok's unique id), without the @.
    pub user: String,
    /// The name the viewer shows (anything, emoji included).
    pub nickname: String,
    /// A chat message.
    pub text: String,
    /// A gift's name ("Rose").
    pub gift: String,
    /// How many of the gift (a combo's total), likes in this batch, or 1.
    pub count: u64,
    /// One gift's value in coins.
    pub coins: u64,
    pub follower: bool,
    pub subscriber: bool,
    pub moderator: bool,
    /// A gift combo still going: TikTok sends the count as it climbs and marks the last. Only the last one counts.
    pub streaking: bool,
    /// Unix milliseconds.
    pub at: i64,
}

impl Default for TtEvent {
    fn default() -> Self {
        TtEvent {
            id: String::new(),
            kind: Kind::Chat,
            user: String::new(),
            nickname: String::new(),
            text: String::new(),
            gift: String::new(),
            count: 1,
            coins: 0,
            follower: false,
            subscriber: false,
            moderator: false,
            streaking: false,
            at: 0,
        }
    }
}

/// The longest chat message kept (TikTok's own limit is 150).
const MAX_TEXT: usize = 300;
const MAX_NAME: usize = 64;
/// More than any real combo or like batch: a bigger number is a broken or forged message.
const MAX_COUNT: u64 = 100_000;
const MAX_COINS: u64 = 1_000_000;

/// Text with control characters gone and at most `max` characters.
fn clean(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control()).take(max).collect::<String>().trim().to_string()
}

fn text(v: &Value, key: &str, max: usize) -> String {
    v.get(key).and_then(Value::as_str).map(|s| clean(s, max)).unwrap_or_default()
}

fn number(v: &Value, key: &str) -> Option<u64> {
    match v.get(key)? {
        Value::Number(n) => n.as_u64().or_else(|| n.as_f64().filter(|f| f.is_finite() && *f >= 0.0).map(|f| f as u64)),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}

fn flag(v: &Value, key: &str) -> bool {
    v.get(key).and_then(Value::as_bool).unwrap_or(false)
}

/// Reads one event as page.js (or a mock) sends it:
/// `{type, id?, user, nickname?, text?, gift?, count?, coins?, follower?, subscriber?, moderator?, streaking?}`.
/// None for anything that isn't one.
pub fn parse(v: &Value, now: i64) -> Option<TtEvent> {
    let kind = Kind::parse(v.get("type")?.as_str()?)?;
    let user = text(v, "user", MAX_NAME).trim_start_matches('@').to_string();
    let nickname = Some(text(v, "nickname", MAX_NAME)).filter(|n| !n.is_empty()).unwrap_or_else(|| user.clone());
    let e = TtEvent {
        id: text(v, "id", 80),
        kind,
        user,
        nickname,
        text: if kind == Kind::Chat { text(v, "text", MAX_TEXT) } else { String::new() },
        gift: if kind == Kind::Gift { text(v, "gift", MAX_NAME) } else { String::new() },
        count: number(v, "count").unwrap_or(1).clamp(1, MAX_COUNT),
        coins: if kind == Kind::Gift { number(v, "coins").unwrap_or(0).min(MAX_COINS) } else { 0 },
        follower: flag(v, "follower"),
        subscriber: flag(v, "subscriber"),
        moderator: flag(v, "moderator"),
        streaking: kind == Kind::Gift && flag(v, "streaking"),
        at: now,
    };
    // A chat line with nothing in it, or a gift with no name, says nothing.
    if (kind == Kind::Chat && e.text.is_empty()) || (kind == Kind::Gift && e.gift.is_empty()) {
        return None;
    }
    let mut e = e;
    if e.id.is_empty() {
        e.id = format!("tt-{now}-{}", uuid::Uuid::new_v4().simple());
    }
    Some(e)
}

/// The batch page.js sends: an array of events (anything else in it is skipped).
pub fn parse_batch(v: &Value, now: i64) -> Vec<TtEvent> {
    v.as_array().map(|a| a.iter().take(200).filter_map(|e| parse(e, now)).collect()).unwrap_or_default()
}

impl TtEvent {
    /// How the panel over the game and the OBS page show it; None for likes and joins, which would flood the chat,
    /// and for a gift combo still going.
    fn base(&self) -> StreamEvent {
        let mut badges = Vec::new();
        if self.moderator {
            badges.push("moderator".to_string());
        }
        if self.subscriber {
            badges.push("subscriber".to_string());
        }
        StreamEvent { id: self.id.clone(), platform: "tiktok".into(), user: self.nickname.clone(), badges, at: self.at, ..Default::default() }
    }

    /// Likes and viewer joins: never shown, but extensions get them.
    pub fn to_extension_only(&self) -> Option<StreamEvent> {
        Some(match self.kind {
            Kind::Like => StreamEvent { kind: "like".into(), count: Some(self.count), ..self.base() },
            Kind::Join => StreamEvent { kind: "join".into(), ..self.base() },
            _ => return None,
        })
    }

    /// What extensions get besides the event: the viewer's @handle, and a gift's coins.
    pub fn extension_extra(&self) -> serde_json::Value {
        serde_json::json!({ "handle": self.user, "coins": (self.kind == Kind::Gift).then_some(self.coins) })
    }

    pub fn to_stream(&self) -> Option<StreamEvent> {
        let base = self.base();
        Some(match self.kind {
            Kind::Chat => StreamEvent { kind: "chat".into(), text: Some(self.text.clone()), ..base },
            Kind::Gift if !self.streaking => StreamEvent { kind: "gift".into(), amount: Some(self.gift.clone()), count: Some(self.count), ..base },
            Kind::Follow => StreamEvent { kind: "follow".into(), ..base },
            Kind::Share => StreamEvent { kind: "share".into(), ..base },
            Kind::Subscribe => StreamEvent { kind: "sub".into(), ..base },
            _ => return None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_each_kind() {
        let g = parse(&json!({ "type": "gift", "id": "g1", "user": "@alex", "nickname": "Alex 🌹", "gift": "Rose", "count": 5, "coins": 1 }), 7).unwrap();
        assert_eq!((g.kind, g.user.as_str(), g.nickname.as_str(), g.gift.as_str(), g.count, g.coins, g.at), (Kind::Gift, "alex", "Alex 🌹", "Rose", 5, 1, 7));
        let c = parse(&json!({ "type": "comment", "user": "bob", "text": "  !tnt please ", "moderator": true }), 1).unwrap();
        assert_eq!((c.kind, c.text.as_str(), c.nickname.as_str(), c.moderator), (Kind::Chat, "!tnt please", "bob", true));
        assert!(c.id.starts_with("tt-1-"), "an id is made when the page has none");
        let l = parse(&json!({ "type": "like", "user": "cara", "count": "15" }), 1).unwrap();
        assert_eq!((l.kind, l.count), (Kind::Like, 15));
        for (t, k) in [("follow", Kind::Follow), ("share", Kind::Share), ("subscribe", Kind::Subscribe), ("join", Kind::Join)] {
            assert_eq!(parse(&json!({ "type": t, "user": "d" }), 1).unwrap().kind, k);
        }
    }

    #[test]
    fn keeps_parts_in_range() {
        let e = parse(&json!({ "type": "gift", "user": "x\u{0007}y", "gift": "Lion", "count": 1e12, "coins": -4 }), 1).unwrap();
        assert_eq!(e.user, "xy", "control characters go");
        assert_eq!(e.count, MAX_COUNT);
        assert_eq!(e.coins, 0, "a negative value isn't a number of coins");
        let long = "a".repeat(1000);
        let c = parse(&json!({ "type": "chat", "user": long, "text": long }), 1).unwrap();
        assert_eq!((c.user.chars().count(), c.text.chars().count()), (MAX_NAME, MAX_TEXT));
        assert_eq!(parse(&json!({ "type": "like", "user": "a", "count": 0 }), 1).unwrap().count, 1);
        // Only a chat line has text and only a gift a name and coins.
        let f = parse(&json!({ "type": "follow", "user": "a", "text": "hi", "gift": "Rose", "coins": 5 }), 1).unwrap();
        assert!(f.text.is_empty() && f.gift.is_empty() && f.coins == 0);
    }

    #[test]
    fn skips_what_isnt_an_event() {
        for v in [json!({ "type": "poll" }), json!({ "user": "a" }), json!({ "type": "chat", "user": "a", "text": "   " }), json!({ "type": "gift", "user": "a" }), json!("gift"), json!({ "type": 5 })] {
            assert!(parse(&v, 1).is_none(), "{v}");
        }
        let batch = parse_batch(&json!([{ "type": "follow", "user": "a" }, { "type": "nope" }, 4, { "type": "share", "user": "b" }]), 1);
        assert_eq!(batch.iter().map(|e| e.kind).collect::<Vec<_>>(), [Kind::Follow, Kind::Share]);
        assert!(parse_batch(&json!({ "type": "follow" }), 1).is_empty(), "a batch is an array");
    }

    #[test]
    fn shows_on_the_panel_as_stream_events() {
        let g = parse(&json!({ "type": "gift", "id": "g", "user": "a", "nickname": "Ann", "gift": "Rose", "count": 3 }), 9).unwrap();
        let s = g.to_stream().unwrap();
        assert_eq!((s.platform.as_str(), s.kind.as_str(), s.user.as_str(), s.amount.as_deref(), s.count), ("tiktok", "gift", "Ann", Some("Rose"), Some(3)));
        let streak = parse(&json!({ "type": "gift", "user": "a", "gift": "Rose", "streaking": true }), 9).unwrap();
        assert!(streak.streaking && streak.to_stream().is_none(), "a combo shows once, when it ends");
        assert!(parse(&json!({ "type": "like", "user": "a" }), 1).unwrap().to_stream().is_none());
        assert_eq!(parse(&json!({ "type": "share", "user": "a" }), 1).unwrap().to_stream().unwrap().kind, "share");
        let c = parse(&json!({ "type": "chat", "user": "a", "text": "hi", "moderator": true }), 1).unwrap().to_stream().unwrap();
        assert_eq!((c.kind.as_str(), c.text.as_deref(), c.badges.clone()), ("chat", Some("hi"), vec!["moderator".to_string()]));
    }
}
