//! Rules: which stream events run which Minecraft commands. Pure functions (no I/O), so they're tested here.
//!
//! A rule matches an event by platform ("any" or one), kind, a smallest value (bits, coins, a Super Chat's money,
//! raiders, likes…), and a word (chat: the message has it; a TikTok gift: its name). Its commands are filled with the
//! event's values, then checked: never anything on the never list, and only commands on the streamer's allow-list.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Never sent, whatever the allow-list says. ResinCraft refuses these too.
pub const NEVER: &[&str] = &[
    "op", "deop", "stop", "ban", "ban-ip", "banlist", "pardon", "pardon-ip", "kick", "whitelist", "save-off", "save-on", "save-all", "reload", "datapack",
    "debug", "jfr", "perf", "publish", "transfer", "setidletimeout", "restart", "plugins", "pl", "lp", "luckperms", "pex", "sudo", "rcon",
];

pub const DEFAULT_ALLOW: &[&str] = &["summon", "give", "effect", "weather", "time", "playsound", "title", "tellraw", "say", "particle", "xp", "experience"];

/// At most this many runs for one event with "once per count" (50 roses don't make 50 runs).
pub const MAX_REPEAT: u64 = 20;
pub const MAX_COMMANDS: usize = 20;
const MAX_COMMAND_LEN: usize = 1000;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Rule {
    pub id: String,
    pub name: String,
    pub on: bool,
    /// "any" | "twitch" | "youtube" | "tiktok"
    pub platform: String,
    /// The event's kind: "gift", "bits", "superchat", "sub", "chat", …
    pub kind: String,
    /// The event's value must be at least this (see `value`); 0: any.
    pub min: f64,
    /// Chat: the message must have this word; a TikTok gift: its name. Empty: any.
    pub word: String,
    /// Run once per gift, gifted sub, raider batch…: `count` times (at most MAX_REPEAT).
    pub repeat: bool,
    /// Seconds before the rule runs again; 0: no wait.
    pub cooldown: u64,
    /// One Minecraft command a line, with {user} {count} {amount} {text} {platform}.
    pub commands: Vec<String>,
}

impl Default for Rule {
    fn default() -> Self {
        Rule { id: String::new(), name: String::new(), on: true, platform: "any".into(), kind: "gift".into(), min: 0.0, word: String::new(), repeat: false, cooldown: 0, commands: Vec::new() }
    }
}

/// What a rule reads from a feed event.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Event {
    pub platform: String,
    pub kind: String,
    pub user: String,
    pub text: String,
    pub amount: String,
    pub count: u64,
    pub coins: u64,
    pub test: bool,
}

impl Event {
    pub fn from_feed(v: &Value) -> Event {
        let s = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
        let n = |k: &str| v.get(k).and_then(Value::as_u64).unwrap_or(0);
        Event { platform: s("platform"), kind: s("kind"), user: s("user"), text: s("text"), amount: s("amount"), count: n("count"), coins: n("coins"), test: v.get("test").and_then(Value::as_bool).unwrap_or(false) }
    }

    /// The number `min` is compared with: a TikTok gift's coins (all of them), a Super Chat's money, bits, gifted subs,
    /// raiders, likes; 1 for the rest.
    pub fn value(&self) -> f64 {
        match self.kind.as_str() {
            "gift" if self.coins > 0 => (self.coins * self.count.max(1)) as f64,
            "superchat" | "supersticker" => money(&self.amount),
            _ => self.count.max(1) as f64,
        }
    }
}

/// "$5.00" → 5, "1.234,50 €" → 1234.5, "¥500" → 500.
pub fn money(s: &str) -> f64 {
    let digits: String = s.chars().filter(|c| c.is_ascii_digit() || matches!(c, '.' | ',')).collect();
    // The last separator with one or two digits after it is the decimal point; the others group thousands.
    let cut = digits.rfind(['.', ',']).filter(|&i| (1..=2).contains(&(digits.len() - i - 1)));
    let (whole, frac) = match cut {
        Some(i) => (&digits[..i], &digits[i + 1..]),
        None => (digits.as_str(), ""),
    };
    let whole: String = whole.chars().filter(char::is_ascii_digit).collect();
    format!("{}.{}", if whole.is_empty() { "0" } else { &whole }, if frac.is_empty() { "0" } else { frac }).parse().unwrap_or(0.0)
}

pub fn matches(r: &Rule, e: &Event) -> bool {
    if !r.on || r.kind != e.kind || (r.platform != "any" && r.platform != e.platform) || e.value() < r.min {
        return false;
    }
    let word = r.word.trim().to_lowercase();
    if word.is_empty() {
        return true;
    }
    match e.kind.as_str() {
        "chat" => {
            let text = e.text.to_lowercase();
            // A word on its own, or a phrase anywhere.
            text.split_whitespace().any(|w| w == word) || (word.contains(' ') && text.contains(&word))
        }
        "gift" | "points" => e.amount.trim().to_lowercase() == word,
        _ => true,
    }
}

/// How many times the rule runs for the event.
pub fn times(r: &Rule, e: &Event) -> u64 {
    if r.repeat {
        e.count.clamp(1, MAX_REPEAT)
    } else {
        1
    }
}

/// A viewer's name, safe inside any command: letters, digits, _ and spaces.
fn safe_name(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric() || matches!(c, '_' | ' ')).take(32).collect::<String>().trim().to_string()
}

/// Viewer text, safe inside a command and a JSON text: no quotes, backslashes, brackets, § or control characters.
fn safe_text(s: &str) -> String {
    s.chars().filter(|c| !c.is_control() && !matches!(c, '"' | '\\' | '{' | '}' | '[' | ']' | '§')).take(100).collect::<String>().trim().to_string()
}

/// A command with the event's values put in.
pub fn fill(cmd: &str, e: &Event) -> String {
    cmd.replace("{user}", &safe_name(&e.user))
        .replace("{count}", &e.count.max(1).to_string())
        .replace("{amount}", &safe_text(&e.amount))
        .replace("{text}", &safe_text(&e.text))
        .replace("{platform}", &e.platform)
}

/// Why a command won't go.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Block {
    Never,
    NotAllowed,
    Bad,
}

/// Checks a filled command: Ok with it tidied (no leading `/`). Every command after an `execute … run` counts too.
pub fn check(cmd: &str, allow: &[String]) -> Result<String, Block> {
    let cmd = cmd.trim().trim_start_matches('/').trim();
    if cmd.is_empty() || cmd.len() > MAX_COMMAND_LEN || cmd.chars().any(char::is_control) {
        return Err(Block::Bad);
    }
    let words: Vec<&str> = cmd.split_whitespace().collect();
    // The first word, and the word after every "run" (strict: a "run" in text counts too, which only blocks more).
    let roots = std::iter::once(0).chain(words.iter().enumerate().filter(|(_, w)| **w == "run").map(|(i, _)| i + 1));
    for i in roots {
        let Some(word) = words.get(i) else { return Err(Block::Bad) };
        let root = word.to_ascii_lowercase();
        let root = root.strip_prefix("minecraft:").unwrap_or(&root);
        if NEVER.contains(&root) {
            return Err(Block::Never);
        }
        if root != "execute" && !allow.iter().any(|a| a.trim().trim_start_matches('/').eq_ignore_ascii_case(root)) {
            return Err(Block::NotAllowed);
        }
    }
    Ok(cmd.to_string())
}

/// A pretend event for a rule's Try button.
pub fn sample(r: &Rule) -> Event {
    let platform = if r.platform == "any" {
        match r.kind.as_str() {
            "gift" | "like" | "share" | "join" => "tiktok",
            "superchat" | "supersticker" | "member" | "milestone" => "youtube",
            _ => "twitch",
        }
    } else {
        &r.platform
    };
    let count = r.min.ceil().max(1.0) as u64;
    Event {
        platform: platform.into(),
        kind: r.kind.clone(),
        user: "ResinCraft".into(),
        text: if r.word.is_empty() { "Hello!".into() } else { r.word.clone() },
        amount: match r.kind.as_str() {
            "gift" => if r.word.is_empty() { "Rose".into() } else { r.word.clone() },
            "points" => if r.word.is_empty() { "Hydrate".into() } else { r.word.clone() },
            "superchat" | "supersticker" => format!("${}.00", count),
            _ => count.to_string(),
        },
        count,
        coins: if r.kind == "gift" { 1 } else { 0 },
        test: true,
    }
}

/// Ready-made rules the streamer can add and change.
pub fn presets() -> Vec<Rule> {
    let r = |name: &str, platform: &str, kind: &str, min: f64, word: &str, repeat: bool, commands: &[&str]| Rule {
        id: String::new(),
        name: name.into(),
        on: true,
        platform: platform.into(),
        kind: kind.into(),
        min,
        word: word.into(),
        repeat,
        cooldown: 0,
        commands: commands.iter().map(|c| c.to_string()).collect(),
    };
    vec![
        r("A gift spawns a zombie", "tiktok", "gift", 0.0, "", true, &["summon zombie ~ ~1 ~"]),
        r("100 bits drop a TNT", "twitch", "bits", 100.0, "", false, &["summon tnt ~ ~1 ~", "title @s title \"{user}: {count} bits!\""]),
        r("A Super Chat gives diamonds", "youtube", "superchat", 1.0, "", false, &["give @s diamond 3", "title @s subtitle \"{user}: {amount}\"", "title @s title \"Super Chat!\""]),
        r("A new sub sets off a firework", "any", "sub", 0.0, "", false, &["summon firework_rocket ~ ~1 ~", "title @s title \"{user} subscribed!\""]),
        r("Gifted subs give speed", "any", "giftsub", 0.0, "", false, &["effect give @s speed 30 1"]),
        r("A raid brings zombies", "twitch", "raid", 0.0, "", false, &["summon zombie ~2 ~1 ~", "summon zombie ~-2 ~1 ~", "title @s title \"Raid by {user}!\""]),
        r("A follow says thanks", "any", "follow", 0.0, "", false, &["tellraw @a \"Thanks for the follow, {user}!\""]),
        r("Chat !day makes it day", "any", "chat", 0.0, "!day", false, &["time set day"]),
        r("Chat !rain makes it rain", "any", "chat", 0.0, "!rain", false, &["weather rain"]),
        r("10 likes show hearts", "tiktok", "like", 10.0, "", false, &["particle heart ~ ~1 ~ 0.5 0.5 0.5 0.1 10"]),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn allow() -> Vec<String> {
        DEFAULT_ALLOW.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn events_are_read_from_the_feed() {
        let e = Event::from_feed(&json!({ "type": "event", "platform": "tiktok", "kind": "gift", "user": "Alex", "amount": "Rose", "count": 5, "coins": 1, "test": true }));
        assert_eq!((e.kind.as_str(), e.count, e.coins, e.test, e.value()), ("gift", 5, 1, true, 5.0));
        let sc = Event::from_feed(&json!({ "platform": "youtube", "kind": "superchat", "amount": "$5.00" }));
        assert_eq!(sc.value(), 5.0);
    }

    #[test]
    fn money_reads_the_way_platforms_write_it() {
        assert_eq!(money("$5.00"), 5.0);
        assert_eq!(money("1.234,50 €"), 1234.5);
        assert_eq!(money("¥500"), 500.0);
        assert_eq!(money("₫20.000"), 20000.0);
        assert_eq!(money("CA$2"), 2.0);
        assert_eq!(money(""), 0.0);
    }

    #[test]
    fn rules_match_platform_kind_value_and_word() {
        let bits = Rule { platform: "twitch".into(), kind: "bits".into(), min: 100.0, ..Rule::default() };
        let ev = |platform: &str, kind: &str, count: u64| Event { platform: platform.into(), kind: kind.into(), count, ..Event::default() };
        assert!(matches(&bits, &ev("twitch", "bits", 100)));
        assert!(!matches(&bits, &ev("twitch", "bits", 99)));
        assert!(!matches(&bits, &ev("youtube", "bits", 500)));
        assert!(!matches(&Rule { on: false, ..bits.clone() }, &ev("twitch", "bits", 500)));
        let day = Rule { kind: "chat".into(), word: "!day".into(), ..Rule::default() };
        assert!(matches(&day, &Event { kind: "chat".into(), text: "pls !DAY now".into(), ..Event::default() }));
        assert!(!matches(&day, &Event { kind: "chat".into(), text: "!dayz".into(), ..Event::default() }));
        let rose = Rule { kind: "gift".into(), word: "Rose".into(), ..Rule::default() };
        assert!(matches(&rose, &Event { kind: "gift".into(), amount: "rose".into(), ..Event::default() }));
        assert!(!matches(&rose, &Event { kind: "gift".into(), amount: "Lion".into(), ..Event::default() }));
        let hydrate = Rule { kind: "points".into(), word: "Hydrate".into(), ..rose.clone() };
        assert!(matches(&hydrate, &Event { kind: "points".into(), amount: "hydrate".into(), count: 500, ..Event::default() }));
        assert!(!matches(&hydrate, &Event { kind: "points".into(), amount: "Dance".into(), count: 500, ..Event::default() }));
        let coins = Rule { kind: "gift".into(), min: 100.0, ..Rule::default() };
        assert!(matches(&coins, &Event { kind: "gift".into(), count: 2, coins: 50, ..Event::default() }), "50 coins twice");
    }

    #[test]
    fn repeats_are_capped() {
        let r = Rule { repeat: true, ..Rule::default() };
        assert_eq!(times(&r, &Event { count: 5, ..Event::default() }), 5);
        assert_eq!(times(&r, &Event { count: 999, ..Event::default() }), MAX_REPEAT);
        assert_eq!(times(&Rule::default(), &Event { count: 5, ..Event::default() }), 1);
    }

    #[test]
    fn viewer_text_cant_break_out_of_a_command() {
        let e = Event { user: "Al\"ex§c} @a".into(), text: "hi\"}],{\"text\":\"x".into(), count: 3, ..Event::default() };
        assert_eq!(fill("title @s title \"{user} x{count}: {text}\"", &e), "title @s title \"Alexc a x3: hi,text:x\"");
    }

    #[test]
    fn commands_are_checked() {
        let a = allow();
        assert_eq!(check("/summon zombie ~ ~1 ~", &a), Ok("summon zombie ~ ~1 ~".into()));
        assert_eq!(check("op Steve", &a), Err(Block::Never));
        assert_eq!(check("minecraft:stop", &a), Err(Block::Never));
        assert_eq!(check("execute as @a run kick @s", &a), Err(Block::Never));
        assert_eq!(check("execute at @s run summon zombie", &a), Ok("execute at @s run summon zombie".into()));
        assert_eq!(check("execute at @s run fill ~ ~ ~ ~9 ~9 ~9 air", &a), Err(Block::NotAllowed));
        assert_eq!(check("kill @e", &a), Err(Block::NotAllowed));
        assert_eq!(check("execute run", &a), Err(Block::Bad));
        assert_eq!(check("say a\nop me", &a), Err(Block::Bad));
    }

    #[test]
    fn presets_pass_the_default_checks_and_try() {
        for r in presets() {
            let e = sample(&r);
            assert!(matches(&r, &e), "{} matches its own sample", r.name);
            for c in &r.commands {
                assert!(check(&fill(c, &e), &allow()).is_ok(), "{}: {c}", r.name);
            }
        }
    }
}
