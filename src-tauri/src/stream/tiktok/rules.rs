//! TikTok actions: event → rule → actions. A rule says which events it takes (a gift, likes, a follow, a chat command…)
//! and from whom, and lists what happens then: Minecraft commands (made from the actions here and checked against the
//! streamer's allow-list), alerts on screen, goal progress and waits. This file is the pure part: matching, cooldowns,
//! placeholders, the allow-list and goals. mod.rs queues the runs and sends their commands to the game.
//!
//! What viewers send goes into commands only cleaned (`Ctx`): names keep letters, digits and `_`; text loses quotes,
//! backslashes, `§`, `@` and line breaks, and is JSON-escaped inside title and chat text. So no viewer can end a command
//! early, add one, or reach for another selector.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::json;

use super::events::{Kind, TtEvent};

// ---------- Settings ----------

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum MatchMode {
    #[default]
    Contains,
    Starts,
    Exact,
}

/// Which events a rule takes.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Trigger {
    /// `gift` "" is any gift. `min_coins` is the event's whole value (coins × count).
    Gift {
        #[serde(default)]
        gift: String,
        #[serde(default)]
        min_count: u64,
        #[serde(default)]
        min_coins: u64,
    },
    /// Every `every` likes (TikTok sends likes in batches; the rest carries over).
    Likes { every: u64 },
    Follow,
    Share,
    Subscribe,
    Join,
    /// A chat message; `text` "" is any message.
    Chat {
        #[serde(default)]
        mode: MatchMode,
        #[serde(default)]
        text: String,
    },
    /// A goal reaching its target.
    Goal { goal: String },
}

/// Whose events count.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum Who {
    #[default]
    Anyone,
    Followers,
    Subscribers,
    Moderators,
}

/// One thing a rule does.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Action {
    /// Any command, with placeholders; it must pass the allow-list.
    Command { command: String },
    Summon { mob: String, count: u32 },
    Give { item: String, count: u32 },
    Effect { effect: String, seconds: u32, level: u32 },
    /// "clear" | "rain" | "thunder"
    Weather { weather: String },
    /// "day" | "noon" | "night" | "midnight"
    Time { time: String },
    Sound { sound: String },
    Title {
        title: String,
        #[serde(default)]
        subtitle: String,
    },
    /// A line in the game's chat, for every player.
    Message { text: String },
    Particle { particle: String },
    /// A pop-up on the panel over the game and the OBS page.
    Alert { text: String },
    /// Adds to a goal.
    Goal { goal: String, add: u64 },
    Wait { seconds: f64 },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Rule {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub trigger: Trigger,
    pub who: Who,
    /// Seconds before the rule runs again (events meanwhile are skipped).
    pub cooldown: u32,
    /// Seconds before the same viewer can set it off again.
    pub user_cooldown: u32,
    /// Runs once per gift in a combo (five Roses: five times), or once per `every` likes; at most `max_repeats`.
    pub repeat: bool,
    pub max_repeats: u32,
    pub actions: Vec<Action>,
}

impl Default for Rule {
    fn default() -> Self {
        Rule {
            id: String::new(),
            name: String::new(),
            enabled: true,
            trigger: Trigger::Follow,
            who: Who::Anyone,
            cooldown: 3,
            user_cooldown: 0,
            repeat: true,
            max_repeats: 10,
            actions: Vec::new(),
        }
    }
}

/// What a goal counts by itself, from every event.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum Counts {
    #[default]
    Likes,
    Coins,
    Gifts,
    Follows,
    Shares,
    Subscribes,
    /// Only what rules' Goal actions add.
    Nothing,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Goal {
    pub id: String,
    pub name: String,
    pub counts: Counts,
    pub target: u64,
    /// Starts over when reached (else it stays full until reset).
    pub again: bool,
    /// Shown on the panel and the OBS page.
    pub show: bool,
}

impl Default for Goal {
    fn default() -> Self {
        Goal { id: String::new(), name: String::new(), counts: Counts::Likes, target: 1000, again: true, show: true }
    }
}

/// Commands a new setup allows (the streamer can change the list).
pub const DEFAULT_ALLOW: &[&str] = &["summon", "give", "effect", "weather", "time", "playsound", "title", "tellraw", "say", "particle", "xp", "experience"];
/// Never run, even if added to the list: they change who runs the server, stop it, or reach past the world.
pub const NEVER: &[&str] = &[
    "op", "deop", "stop", "ban", "ban-ip", "banlist", "pardon", "pardon-ip", "kick", "whitelist", "save-off", "save-on", "save-all", "reload", "datapack",
    "debug", "jfr", "perf", "publish", "transfer", "setidletimeout", "restart", "plugins", "pl", "lp", "luckperms", "pex", "sudo", "rcon",
];
pub const MAX_RULES: usize = 200;
pub const MAX_ACTIONS: usize = 30;
pub const MAX_GOALS: usize = 20;
/// The most mobs or items one action makes.
pub const MAX_AMOUNT: u32 = 20;
pub const MAX_REPEATS: u32 = 50;
/// The most commands one run sends (repeats × actions).
pub const MAX_RUN_COMMANDS: usize = 200;
const MAX_COMMAND: usize = 1000;

/// Keeps a rule's numbers in range and its lists bounded (the file can be edited by hand).
pub fn normalize_rule(mut r: Rule) -> Rule {
    r.name = r.name.chars().filter(|c| !c.is_control()).take(80).collect();
    r.cooldown = r.cooldown.min(3600);
    r.user_cooldown = r.user_cooldown.min(3600);
    r.max_repeats = r.max_repeats.clamp(1, MAX_REPEATS);
    r.actions.truncate(MAX_ACTIONS);
    if let Trigger::Likes { every } = &mut r.trigger {
        *every = (*every).clamp(1, 1_000_000);
    }
    for a in &mut r.actions {
        match a {
            Action::Summon { count, .. } | Action::Give { count, .. } => *count = (*count).clamp(1, MAX_AMOUNT),
            Action::Effect { seconds, level, .. } => {
                *seconds = (*seconds).clamp(1, 600);
                *level = (*level).clamp(1, 10);
            }
            Action::Wait { seconds } => *seconds = if seconds.is_finite() { seconds.clamp(0.0, 60.0) } else { 0.0 },
            Action::Goal { add, .. } => *add = (*add).min(1_000_000),
            _ => {}
        }
    }
    r
}

// ---------- Placeholders ----------

/// The placeholders' values for one event, cleaned for a command, and as they read on screen.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Ctx {
    command: HashMap<&'static str, String>,
    screen: HashMap<&'static str, String>,
}

/// A name safe anywhere in a command: letters, digits and `_`, at most 24.
pub fn safe_name(s: &str) -> String {
    let n: String = s.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_').take(24).collect();
    if n.is_empty() {
        "viewer".into()
    } else {
        n
    }
}

/// Text safe inside a command's text: no quotes, backslashes, `§`, `@`, brackets or line breaks.
pub fn safe_text(s: &str, max: usize) -> String {
    s.chars()
        .filter(|c| !c.is_control() && !matches!(c, '"' | '\'' | '\\' | '§' | '@' | '{' | '}' | '[' | ']'))
        .take(max)
        .collect::<String>()
        .trim()
        .to_string()
}

impl Ctx {
    pub fn of(e: &TtEvent) -> Ctx {
        let mut c = Ctx::default();
        let mut both = |k: &'static str, cmd: String, screen: String| {
            c.command.insert(k, cmd);
            c.screen.insert(k, screen);
        };
        let total = e.coins.saturating_mul(e.count);
        both("user", safe_name(&e.user), if e.user.is_empty() { "viewer".into() } else { e.user.clone() });
        both("nickname", Some(safe_text(&e.nickname, 40)).filter(|n| !n.is_empty()).unwrap_or_else(|| safe_name(&e.user)), e.nickname.clone());
        both("message", safe_text(&e.text, 100), e.text.clone());
        both("gift", safe_text(&e.gift, 40), e.gift.clone());
        both("count", e.count.to_string(), e.count.to_string());
        let likes = if e.kind == Kind::Like { e.count } else { 0 }.to_string();
        both("likes", likes.clone(), likes);
        both("coins", e.coins.to_string(), e.coins.to_string());
        both("total", total.to_string(), total.to_string());
        c
    }

    /// A goal's own values (`{goal}`, `{target}`), on top of the event's.
    fn with_goal(mut self, g: &Goal) -> Ctx {
        self.command.insert("goal", safe_text(&g.name, 40));
        self.screen.insert("goal", g.name.clone());
        self.command.insert("target", g.target.to_string());
        self.screen.insert("target", g.target.to_string());
        self
    }

    /// Fills `{name}` placeholders; unknown ones stay as written.
    pub fn fill(&self, template: &str, for_command: bool) -> String {
        let values = if for_command { &self.command } else { &self.screen };
        let mut out = String::with_capacity(template.len());
        let mut rest = template;
        while let Some(start) = rest.find('{') {
            out.push_str(&rest[..start]);
            let after = &rest[start + 1..];
            match after.find('}') {
                Some(end) if values.contains_key(&after[..end]) => {
                    out.push_str(&values[&after[..end]]);
                    rest = &after[end + 1..];
                }
                _ => {
                    out.push('{');
                    rest = after;
                }
            }
        }
        out.push_str(rest);
        out
    }
}

// ---------- Commands and the allow-list ----------

/// Why a command didn't run.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Block {
    /// On the never list.
    Never,
    /// Not on the streamer's allow-list.
    NotAllowed,
    /// Empty, too long, or more than one line.
    Bad,
    /// A mob, item, effect, sound or particle name that isn't one.
    BadId,
}

/// A Minecraft id: `zombie`, `minecraft:diamond`, `block.note_block.bell`.
pub fn valid_id(id: &str) -> bool {
    let ok = |s: &str, slash: bool| !s.is_empty() && s.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '_' | '-' | '.') || (slash && c == '/'));
    id.len() <= 100
        && match id.split_once(':') {
            Some((ns, path)) => ok(ns, false) && ok(path, true),
            None => ok(id, true),
        }
}

/// The command's first word, lowercase and without `minecraft:`.
fn root(cmd: &str) -> String {
    let first = cmd.split_whitespace().next().unwrap_or("").to_ascii_lowercase();
    first.strip_prefix("minecraft:").unwrap_or(&first).to_string()
}

/// What follows each top-level `run` of an `execute` (outside quotes and brackets).
fn run_parts(cmd: &str) -> Option<&str> {
    let (mut depth, mut quote) = (0i32, None::<char>);
    let bytes: Vec<(usize, char)> = cmd.char_indices().collect();
    let mut i = 0;
    while i < bytes.len() {
        let (at, c) = bytes[i];
        match (quote, c) {
            (Some(q), _) if c == q => quote = None,
            (Some(_), '\\') => i += 1,
            (Some(_), _) => {}
            (None, '"' | '\'') => quote = Some(c),
            (None, '[' | '{' | '(') => depth += 1,
            (None, ']' | '}' | ')') => depth -= 1,
            (None, _) if depth == 0 && cmd[at..].starts_with("run ") && (at == 0 || cmd[..at].ends_with(' ')) => return Some(cmd[at + 4..].trim_start()),
            _ => {}
        }
        i += 1;
    }
    None
}

/// Checks one command against the allow-list (and inside `execute … run`). Ok with it tidied: trimmed, no leading `/`.
pub fn check(cmd: &str, allow: &[String]) -> Result<String, Block> {
    check_with(cmd, |r| allow.iter().any(|a| a.trim().trim_start_matches('/').eq_ignore_ascii_case(r)))
}

/// Only the shape and the never list (a run's commands, before the streamer's list is applied).
pub fn check_shape(cmd: &str) -> Result<String, Block> {
    check_with(cmd, |_| true)
}

fn check_with(cmd: &str, allowed: impl Fn(&str) -> bool) -> Result<String, Block> {
    let cmd = cmd.trim().trim_start_matches('/').trim();
    if cmd.is_empty() || cmd.len() > MAX_COMMAND || cmd.chars().any(|c| c.is_control()) {
        return Err(Block::Bad);
    }
    let mut part = cmd;
    // `execute … run execute … run say hi`: each command after a `run` counts too.
    for _ in 0..16 {
        let r = root(part);
        if NEVER.contains(&r.as_str()) {
            return Err(Block::Never);
        }
        if r != "execute" && !allowed(&r) {
            return Err(Block::NotAllowed);
        }
        if r != "execute" {
            return Ok(cmd.to_string());
        }
        match run_parts(part) {
            Some(next) => part = next,
            // An execute that runs nothing is only a test of the world.
            None => return Ok(cmd.to_string()),
        }
    }
    Err(Block::Bad)
}

/// A JSON text component for title and tellraw (works as SNBT on 1.21.5 and newer too).
fn text_json(text: &str) -> String {
    json!({ "text": text }).to_string()
}

/// The commands an action stands for, made with the event's values (not yet checked).
pub fn commands_of(a: &Action, ctx: &Ctx) -> Result<Vec<String>, Block> {
    let id = |s: &str| {
        let s = s.trim().to_ascii_lowercase();
        if valid_id(&s) {
            Ok(s)
        } else {
            Err(Block::BadId)
        }
    };
    Ok(match a {
        Action::Command { command } => vec![ctx.fill(command, true)],
        Action::Summon { mob, count } => vec![format!("summon {} ~ ~1 ~", id(mob)?); (*count).clamp(1, MAX_AMOUNT) as usize],
        Action::Give { item, count } => vec![format!("give @s {} {}", id(item)?, (*count).clamp(1, MAX_AMOUNT))],
        Action::Effect { effect, seconds, level } => vec![format!("effect give @s {} {} {}", id(effect)?, (*seconds).clamp(1, 600), (*level).clamp(1, 10) - 1)],
        Action::Weather { weather } => match weather.as_str() {
            "clear" | "rain" | "thunder" => vec![format!("weather {weather}")],
            _ => return Err(Block::BadId),
        },
        Action::Time { time } => match time.as_str() {
            "day" | "noon" | "night" | "midnight" => vec![format!("time set {time}")],
            _ => return Err(Block::BadId),
        },
        Action::Sound { sound } => vec![format!("playsound {} master @s ~ ~ ~ 1 1", id(sound)?)],
        Action::Title { title, subtitle } => {
            let mut v = Vec::new();
            let sub = ctx.fill(subtitle, true);
            if !sub.trim().is_empty() {
                v.push(format!("title @s subtitle {}", text_json(&sub)));
            }
            v.push(format!("title @s title {}", text_json(&ctx.fill(title, true))));
            v
        }
        Action::Message { text } => vec![format!("tellraw @a {}", text_json(&ctx.fill(text, true)))],
        Action::Particle { particle } => vec![format!("particle {} ~ ~1 ~ 0.5 0.5 0.5 0.1 40", id(particle)?)],
        Action::Alert { .. } | Action::Goal { .. } | Action::Wait { .. } => Vec::new(),
    })
}

/// A command run as the streamer's player, where they stand: `@s` and `~` mean them. Without a valid name the
/// command runs as the console (at the world's spawn).
pub fn as_player(cmd: &str, player: &str) -> String {
    let ok = (1..=16).contains(&player.len()) && player.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    if ok {
        format!("execute as {player} at @s run {cmd}")
    } else {
        cmd.to_string()
    }
}

// ---------- Matching ----------

/// One step of a run, ready to do.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Step {
    /// Checked against the allow-list, not yet run as the player.
    Command { command: String },
    Alert { text: String },
    Goal { goal: String, add: u64 },
    Wait { ms: u64 },
}

/// A rule set off by an event: its steps, every repeat in order.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    pub rule: String,
    pub name: String,
    /// Who set it off (their nickname), for the log.
    pub by: String,
    pub repeats: u32,
    pub steps: Vec<Step>,
    /// Commands left out, and why.
    pub blocked: Vec<(String, Block)>,
    /// The event's values, for the goal rules a Goal step may set off.
    #[serde(skip)]
    pub ctx: Ctx,
}

/// Why a rule matched but didn't run.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Skip {
    Cooldown,
    UserCooldown,
}

#[derive(Debug, Default, Clone, PartialEq)]
pub struct Outcome {
    pub runs: Vec<Run>,
    pub skipped: Vec<(String, Skip)>,
    /// Goals that reached their target (their ids).
    pub reached: Vec<String>,
    /// A goal's value changed.
    pub counted: bool,
}

/// An event that sets off a rule with `trigger` (a rule's Test button; Settings' mock events use their own).
pub fn sample_event(trigger: &Trigger, now: i64) -> TtEvent {
    let base = TtEvent { id: format!("test-{now}"), user: "resincraft".into(), nickname: "ResinCraft".into(), follower: true, at: now, ..Default::default() };
    match trigger {
        Trigger::Gift { gift, min_count, .. } => TtEvent {
            kind: Kind::Gift,
            gift: if gift.trim().is_empty() { "Rose".into() } else { gift.trim().to_string() },
            count: (*min_count).max(1),
            coins: 1,
            ..base
        },
        Trigger::Likes { every } => TtEvent { kind: Kind::Like, count: (*every).max(1), ..base },
        Trigger::Follow => TtEvent { kind: Kind::Follow, ..base },
        Trigger::Share => TtEvent { kind: Kind::Share, ..base },
        Trigger::Subscribe => TtEvent { kind: Kind::Subscribe, subscriber: true, ..base },
        Trigger::Join => TtEvent { kind: Kind::Join, ..base },
        Trigger::Chat { text, .. } => TtEvent { kind: Kind::Chat, text: if text.trim().is_empty() { "hello".into() } else { text.trim().to_string() }, ..base },
        Trigger::Goal { .. } => TtEvent { kind: Kind::Follow, ..base },
    }
}

/// What the engine remembers between events: cooldowns, likes carried over, goal values.
#[derive(Debug, Default)]
pub struct Engine {
    last_rule: HashMap<String, i64>,
    last_user: HashMap<(String, String), i64>,
    likes: HashMap<String, u64>,
    pub goals: HashMap<String, u64>,
}

fn who_ok(who: Who, e: &TtEvent) -> bool {
    match who {
        Who::Anyone => true,
        Who::Followers => e.follower || e.subscriber || e.moderator,
        Who::Subscribers => e.subscriber,
        Who::Moderators => e.moderator,
    }
}

fn chat_ok(mode: MatchMode, want: &str, text: &str) -> bool {
    let (want, text) = (want.trim().to_lowercase(), text.trim().to_lowercase());
    if want.is_empty() {
        return true;
    }
    match mode {
        MatchMode::Contains => text.contains(&want),
        MatchMode::Starts => text.starts_with(&want),
        MatchMode::Exact => text == want,
    }
}

impl Engine {
    /// How many times `r` runs for `e` (0: it doesn't take the event). Likes are added up here.
    fn times(&mut self, r: &Rule, e: &TtEvent) -> u32 {
        let cap = |n: u64| if r.repeat { n.min(r.max_repeats as u64) as u32 } else { (n > 0) as u32 };
        match (&r.trigger, e.kind) {
            (Trigger::Gift { gift, min_count, min_coins }, Kind::Gift) => {
                let name_ok = gift.trim().is_empty() || gift.trim().eq_ignore_ascii_case(e.gift.trim());
                let ok = !e.streaking && name_ok && e.count >= *min_count && e.coins.saturating_mul(e.count) >= *min_coins;
                if ok {
                    cap(e.count)
                } else {
                    0
                }
            }
            (Trigger::Likes { every }, Kind::Like) => {
                let every = (*every).max(1);
                let acc = self.likes.entry(r.id.clone()).or_default();
                *acc += e.count;
                let n = *acc / every;
                *acc %= every;
                cap(n)
            }
            (Trigger::Follow, Kind::Follow) | (Trigger::Share, Kind::Share) | (Trigger::Subscribe, Kind::Subscribe) | (Trigger::Join, Kind::Join) => 1,
            (Trigger::Chat { mode, text }, Kind::Chat) => chat_ok(*mode, text, &e.text) as u32,
            _ => 0,
        }
    }

    /// The run of `r`, `times` over, with the event's values.
    fn run_of(r: &Rule, ctx: &Ctx, by: &str, times: u32) -> Run {
        let mut run = Run { rule: r.id.clone(), name: r.name.clone(), by: by.to_string(), repeats: times, steps: Vec::new(), blocked: Vec::new(), ctx: ctx.clone() };
        let mut commands = 0;
        for i in 0..times {
            for a in &r.actions {
                match a {
                    // One alert for the whole run: 5 Roses say so once, while the mobs and goal points come 5 times.
                    Action::Alert { text } if i == 0 => run.steps.push(Step::Alert { text: ctx.fill(text, false) }),
                    Action::Alert { .. } => {}
                    Action::Goal { goal, add } => run.steps.push(Step::Goal { goal: goal.clone(), add: *add }),
                    Action::Wait { seconds } => run.steps.push(Step::Wait { ms: (seconds.clamp(0.0, 60.0) * 1000.0) as u64 }),
                    _ => {}
                }
                let made = match commands_of(a, ctx) {
                    Ok(c) => c,
                    Err(b) => {
                        run.blocked.push((format!("{a:?}"), b));
                        continue;
                    }
                };
                for c in made {
                    if commands >= MAX_RUN_COMMANDS {
                        break;
                    }
                    match check_shape(&c) {
                        Ok(c) => {
                            run.steps.push(Step::Command { command: c });
                            commands += 1;
                        }
                        Err(b) => run.blocked.push((c, b)),
                    }
                }
            }
        }
        run
    }

    /// An event came: the goals it counts for, then every rule it sets off (rules in order, cooldowns kept).
    pub fn on_event(&mut self, rules: &[Rule], goals: &[Goal], allow: &[String], e: &TtEvent, now: i64) -> Outcome {
        let mut out = Outcome::default();
        let ctx = Ctx::of(e);
        for r in rules.iter().filter(|r| r.enabled && !matches!(r.trigger, Trigger::Goal { .. })) {
            let times = self.times(r, e);
            if times == 0 || !who_ok(r.who, e) {
                continue;
            }
            if let Some(last) = self.last_rule.get(&r.id) {
                if now - last < r.cooldown as i64 * 1000 {
                    out.skipped.push((r.id.clone(), Skip::Cooldown));
                    continue;
                }
            }
            let key = (r.id.clone(), e.user.to_lowercase());
            if r.user_cooldown > 0 {
                if let Some(last) = self.last_user.get(&key) {
                    if now - last < r.user_cooldown as i64 * 1000 {
                        out.skipped.push((r.id.clone(), Skip::UserCooldown));
                        continue;
                    }
                }
            }
            self.last_rule.insert(r.id.clone(), now);
            self.last_user.insert(key, now);
            out.runs.push(only_allowed(Self::run_of(r, &ctx, &e.nickname, times), allow));
        }
        // Goals count by themselves.
        for g in goals {
            let add = match (g.counts, e.kind) {
                (Counts::Likes, Kind::Like) | (Counts::Gifts, Kind::Gift) => e.count,
                (Counts::Coins, Kind::Gift) => e.coins.saturating_mul(e.count),
                (Counts::Follows, Kind::Follow) | (Counts::Shares, Kind::Share) | (Counts::Subscribes, Kind::Subscribe) => 1,
                _ => 0,
            };
            if add > 0 && !(e.kind == Kind::Gift && e.streaking) {
                let more = self.add_goal(rules, goals, allow, &g.id, add, &ctx, &e.nickname, now);
                out.counted |= more.counted;
                out.runs.extend(more.runs);
                out.reached.extend(more.reached);
            }
        }
        out
    }

    /// Adds to a goal; when it reaches its target, the goal's rules run.
    #[allow(clippy::too_many_arguments)]
    pub fn add_goal(&mut self, rules: &[Rule], goals: &[Goal], allow: &[String], id: &str, add: u64, ctx: &Ctx, by: &str, now: i64) -> Outcome {
        let mut out = Outcome::default();
        let Some(g) = goals.iter().find(|g| g.id == id) else { return out };
        let target = g.target.max(1);
        let value = self.goals.entry(g.id.clone()).or_default();
        let before = *value;
        if !g.again && before >= target {
            return out;
        }
        *value = value.saturating_add(add);
        out.counted = true;
        if *value < target {
            return out;
        }
        if g.again {
            *value %= target;
        } else {
            *value = target;
        }
        out.reached.push(g.id.clone());
        let ctx = ctx.clone().with_goal(g);
        for r in rules.iter().filter(|r| r.enabled && matches!(&r.trigger, Trigger::Goal { goal } if goal == id)) {
            if let Some(last) = self.last_rule.get(&r.id) {
                if now - last < r.cooldown as i64 * 1000 {
                    out.skipped.push((r.id.clone(), Skip::Cooldown));
                    continue;
                }
            }
            self.last_rule.insert(r.id.clone(), now);
            // A goal's rule doesn't add to a goal again in the same breath: no loops.
            let mut run = only_allowed(Self::run_of(r, &ctx, by, 1), allow);
            run.steps.retain(|s| !matches!(s, Step::Goal { .. }));
            out.runs.push(run);
        }
        out
    }

    /// A rule's run for its Test button: a made-up event that fits its trigger, no cooldown.
    pub fn test_run(r: &Rule, allow: &[String], now: i64) -> Run {
        let e = sample_event(&r.trigger, now);
        let ctx = Ctx::of(&e);
        let times = match &r.trigger {
            Trigger::Gift { .. } if r.repeat => e.count.min(r.max_repeats as u64) as u32,
            _ => 1,
        };
        only_allowed(Self::run_of(r, &ctx, &e.nickname, times.max(1)), allow)
    }

    /// Puts a goal back to 0.
    pub fn reset_goal(&mut self, id: &str) {
        self.goals.remove(id);
    }

    /// Forgets cooldowns and likes carried over (a new stream, or the rules changed).
    pub fn reset_counters(&mut self) {
        self.last_rule.clear();
        self.last_user.clear();
        self.likes.clear();
    }
}

/// The run with every command the streamer's allow-list doesn't take moved to `blocked`.
fn only_allowed(mut run: Run, allow: &[String]) -> Run {
    let mut kept = Vec::with_capacity(run.steps.len());
    for s in run.steps {
        match s {
            Step::Command { command } => match check(&command, allow) {
                Ok(c) => kept.push(Step::Command { command: c }),
                Err(b) => run.blocked.push((command, b)),
            },
            other => kept.push(other),
        }
    }
    run.steps = kept;
    run
}

// ---------- Limits ----------

/// At most `per_minute` runs in any 60 seconds.
#[derive(Debug, Default)]
pub struct RateWindow {
    times: std::collections::VecDeque<i64>,
}

impl RateWindow {
    /// Whether a run may start now (and counts it if so).
    pub fn take(&mut self, now: i64, per_minute: u32) -> bool {
        while self.times.front().is_some_and(|t| now - t >= 60_000) {
            self.times.pop_front();
        }
        if self.times.len() >= per_minute.max(1) as usize {
            return false;
        }
        self.times.push_back(now);
        true
    }

    /// Milliseconds until the next run may start.
    pub fn wait(&self, now: i64, per_minute: u32) -> u64 {
        if self.times.len() < per_minute.max(1) as usize {
            return 0;
        }
        self.times.front().map(|t| (60_000 - (now - t)).max(0) as u64).unwrap_or(0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn allow() -> Vec<String> {
        DEFAULT_ALLOW.iter().map(|s| s.to_string()).collect()
    }

    fn ev(kind: Kind) -> TtEvent {
        TtEvent { id: "e".into(), kind, user: "alex".into(), nickname: "Alex".into(), at: 0, ..Default::default() }
    }

    fn gift(name: &str, count: u64, coins: u64) -> TtEvent {
        TtEvent { gift: name.into(), count, coins, ..ev(Kind::Gift) }
    }

    fn rule(id: &str, trigger: Trigger, actions: Vec<Action>) -> Rule {
        Rule { id: id.into(), name: id.into(), trigger, cooldown: 0, actions, ..Default::default() }
    }

    fn summon(mob: &str, count: u32) -> Action {
        Action::Summon { mob: mob.into(), count }
    }

    fn commands(run: &Run) -> Vec<String> {
        run.steps.iter().filter_map(|s| if let Step::Command { command } = s { Some(command.clone()) } else { None }).collect()
    }

    #[test]
    fn gifts_match_by_name_count_and_value() {
        let rules = vec![
            rule("rose", Trigger::Gift { gift: "rose".into(), min_count: 0, min_coins: 0 }, vec![summon("zombie", 1)]),
            rule("big", Trigger::Gift { gift: String::new(), min_count: 0, min_coins: 100 }, vec![Action::Weather { weather: "thunder".into() }]),
        ];
        let mut e = Engine::default();
        let out = e.on_event(&rules, &[], &allow(), &gift("Rose", 3, 1), 0);
        assert_eq!(out.runs.len(), 1, "only the Rose rule: 3 coins isn't 100");
        assert_eq!((out.runs[0].rule.as_str(), out.runs[0].repeats), ("rose", 3), "once per Rose, name in any case");
        assert_eq!(commands(&out.runs[0]), vec!["summon zombie ~ ~1 ~"; 3]);
        // The mobs come once per Rose, the alert once for the whole run.
        let loud = rule("loud", Trigger::Gift { gift: "rose".into(), min_count: 0, min_coins: 0 }, vec![summon("zombie", 1), Action::Alert { text: "{count} roses".into() }]);
        let out = Engine::default().on_event(&[loud], &[], &allow(), &gift("Rose", 3, 1), 0);
        let alerts: Vec<_> = out.runs[0].steps.iter().filter_map(|s| if let Step::Alert { text } = s { Some(text.as_str()) } else { None }).collect();
        assert_eq!((commands(&out.runs[0]).len(), alerts), (3, vec!["3 roses"]));
        // Any gift worth 100 coins in all (20 × 5).
        let out = e.on_event(&rules, &[], &allow(), &gift("Hat", 5, 20), 1);
        assert_eq!(out.runs.iter().map(|r| r.rule.as_str()).collect::<Vec<_>>(), ["big"]);
        assert_eq!(out.runs[0].repeats, 5);
        // A combo still going sets off nothing; only its last message does.
        let mut streak = gift("Rose", 7, 1);
        streak.streaking = true;
        assert!(e.on_event(&rules, &[], &allow(), &streak, 2).runs.is_empty());
        // Repeats stop at max_repeats; without repeat it runs once.
        let capped = Rule { max_repeats: 4, ..rule("cap", Trigger::Gift { gift: String::new(), min_count: 0, min_coins: 0 }, vec![summon("pig", 1)]) };
        let once = Rule { repeat: false, ..rule("once", Trigger::Gift { gift: String::new(), min_count: 10, min_coins: 0 }, vec![summon("cow", 1)]) };
        let out = Engine::default().on_event(&[capped, once], &[], &allow(), &gift("Rose", 99, 1), 0);
        assert_eq!(out.runs.iter().map(|r| (r.rule.as_str(), r.repeats)).collect::<Vec<_>>(), [("cap", 4), ("once", 1)]);
        let out = Engine::default().on_event(&[rule("x", Trigger::Gift { gift: String::new(), min_count: 10, min_coins: 0 }, vec![])], &[], &allow(), &gift("Rose", 9, 1), 0);
        assert!(out.runs.is_empty(), "fewer than min_count");
    }

    #[test]
    fn likes_add_up_and_carry_over() {
        let rules = vec![rule("likes", Trigger::Likes { every: 100 }, vec![Action::Time { time: "night".into() }])];
        let mut e = Engine::default();
        let like = |n| TtEvent { count: n, ..ev(Kind::Like) };
        assert!(e.on_event(&rules, &[], &allow(), &like(60), 0).runs.is_empty());
        let out = e.on_event(&rules, &[], &allow(), &like(60), 1);
        assert_eq!((out.runs.len(), out.runs[0].repeats), (1, 1), "120 likes: once, 20 carried over");
        let out = e.on_event(&rules, &[], &allow(), &like(380), 2);
        assert_eq!(out.runs[0].repeats, 4, "20 + 380 = 4 × 100");
        assert_eq!(commands(&out.runs[0]), vec!["time set night"; 4]);
    }

    #[test]
    fn chat_who_and_other_triggers() {
        let rules = vec![
            rule("tnt", Trigger::Chat { mode: MatchMode::Starts, text: "!TNT".into() }, vec![summon("tnt", 1)]),
            rule("hi", Trigger::Chat { mode: MatchMode::Contains, text: "hello".into() }, vec![]),
            rule("exact", Trigger::Chat { mode: MatchMode::Exact, text: "gg".into() }, vec![]),
            Rule { who: Who::Moderators, ..rule("mod", Trigger::Chat { mode: MatchMode::Contains, text: String::new() }, vec![]) },
            rule("follow", Trigger::Follow, vec![]),
            rule("share", Trigger::Share, vec![]),
        ];
        let chat = |t: &str| TtEvent { text: t.into(), ..ev(Kind::Chat) };
        let fired = |e: &TtEvent| Engine::default().on_event(&rules, &[], &allow(), e, 0).runs.into_iter().map(|r| r.rule).collect::<Vec<_>>();
        assert_eq!(fired(&chat("!tnt now")), ["tnt"]);
        assert_eq!(fired(&chat("say !tnt")), Vec::<String>::new(), "starts with, not contains");
        assert_eq!(fired(&chat("well HELLO there")), ["hi"]);
        assert_eq!(fired(&chat(" GG ")), ["exact"]);
        assert_eq!(fired(&TtEvent { moderator: true, ..chat("anything") }), ["mod"]);
        assert_eq!(fired(&ev(Kind::Follow)), ["follow"]);
        assert_eq!(fired(&ev(Kind::Share)), ["share"]);
        assert!(fired(&ev(Kind::Join)).is_empty());
        // Followers: a follower, subscriber or moderator; subscribers: only subscribers.
        assert!(!who_ok(Who::Followers, &ev(Kind::Chat)));
        assert!(who_ok(Who::Followers, &TtEvent { subscriber: true, ..ev(Kind::Chat) }));
        assert!(!who_ok(Who::Subscribers, &TtEvent { follower: true, ..ev(Kind::Chat) }));
        // A rule that's off takes nothing.
        let off = Rule { enabled: false, ..rule("off", Trigger::Follow, vec![]) };
        assert!(Engine::default().on_event(&[off], &[], &allow(), &ev(Kind::Follow), 0).runs.is_empty());
    }

    #[test]
    fn cooldowns_per_rule_and_per_viewer() {
        let r = Rule { cooldown: 5, ..rule("f", Trigger::Follow, vec![]) };
        let mut e = Engine::default();
        assert_eq!(e.on_event(std::slice::from_ref(&r), &[], &allow(), &ev(Kind::Follow), 0).runs.len(), 1);
        let out = e.on_event(std::slice::from_ref(&r), &[], &allow(), &ev(Kind::Follow), 4_999);
        assert_eq!((out.runs.len(), out.skipped.clone()), (0, vec![("f".to_string(), Skip::Cooldown)]));
        assert_eq!(e.on_event(std::slice::from_ref(&r), &[], &allow(), &ev(Kind::Follow), 5_000).runs.len(), 1);

        let r = Rule { user_cooldown: 60, ..rule("u", Trigger::Share, vec![]) };
        let mut e = Engine::default();
        let by = |u: &str| TtEvent { user: u.into(), ..ev(Kind::Share) };
        assert_eq!(e.on_event(std::slice::from_ref(&r), &[], &allow(), &by("ann"), 0).runs.len(), 1);
        assert_eq!(e.on_event(std::slice::from_ref(&r), &[], &allow(), &by("bob"), 10).runs.len(), 1, "another viewer");
        assert_eq!(e.on_event(std::slice::from_ref(&r), &[], &allow(), &by("ANN"), 20).skipped, vec![("u".to_string(), Skip::UserCooldown)]);
        e.reset_counters();
        assert_eq!(e.on_event(std::slice::from_ref(&r), &[], &allow(), &by("ann"), 30).runs.len(), 1);
    }

    #[test]
    fn viewers_cant_break_out_of_commands() {
        let evil = TtEvent {
            user: "x; op me".into(),
            nickname: "\"},{\"text\":\"pwn\",\"clickEvent\":{\"action\":\"run_command\",\"value\":\"/op me\"}}".into(),
            text: "@e[type=!player] §k \\n line".into(),
            ..ev(Kind::Chat)
        };
        let ctx = Ctx::of(&evil);
        assert_eq!(ctx.fill("{user}", true), "xopme");
        let nick = ctx.fill("{nickname}", true);
        assert!(!nick.contains(['"', '{', '}', '\\', '@', '[', ']']), "{nick}");
        let msg = ctx.fill("{message}", true);
        assert!(!msg.contains(['@', '§', '\\', '[', ']']), "{msg}");
        // On screen the words stay as they were (React and textContent show them as text).
        assert_eq!(ctx.fill("{nickname}", false), evil.nickname);
        // Title and chat text are JSON strings, so even an unclean template stays one string.
        let cmds = commands_of(&Action::Title { title: "Thanks {nickname}!".into(), subtitle: "\"quoted\"".into() }, &ctx).unwrap();
        assert!(cmds[0].starts_with("title @s subtitle {\"text\":"));
        for c in &cmds {
            let json = c.splitn(4, ' ').nth(3).unwrap();
            let v: serde_json::Value = serde_json::from_str(json).unwrap();
            assert_eq!(v.as_object().unwrap().len(), 1, "only text: {c}");
        }
        // A command template gets the clean values; the result still has to pass the allow-list.
        let cmds = commands_of(&Action::Command { command: "say {user} {unknown}".into() }, &ctx).unwrap();
        assert_eq!(cmds, ["say xopme {unknown}"]);
        assert_eq!(safe_name(""), "viewer");
        let gift_ctx = Ctx::of(&gift("Rose", 3, 2));
        assert_eq!(gift_ctx.fill("{gift} x{count} = {total} coins", true), "Rose x3 = 6 coins");
    }

    #[test]
    fn the_allow_list_and_the_never_list() {
        let a = allow();
        assert_eq!(check("/summon zombie ~ ~ ~", &a), Ok("summon zombie ~ ~ ~".into()));
        assert_eq!(check("minecraft:give @s diamond 1", &a), Ok("minecraft:give @s diamond 1".into()));
        assert_eq!(check("kill @e", &a), Err(Block::NotAllowed));
        assert_eq!(check("op Puirkle", &a), Err(Block::Never));
        // The never list wins even when the streamer adds it.
        let mut with_op = a.clone();
        with_op.push("op".into());
        assert_eq!(check("OP Puirkle", &with_op), Err(Block::Never));
        // Inside execute: what runs counts.
        assert_eq!(check("execute as @a run op x", &a), Err(Block::Never));
        assert_eq!(check("execute at @p run kill @e", &a), Err(Block::NotAllowed));
        assert_eq!(check("execute as @p at @s run summon pig", &a), Ok("execute as @p at @s run summon pig".into()));
        assert_eq!(check("execute if entity @e[name=\"run op\"] run say hi", &a), Ok("execute if entity @e[name=\"run op\"] run say hi".into()), "a `run` in brackets isn't one");
        assert_eq!(check("execute as @p run execute run stop", &a), Err(Block::Never));
        for bad in ["", "   ", "say hi\nop me", "say \u{0}", &"say a".repeat(300)] {
            assert_eq!(check(bad, &a), Err(Block::Bad), "{bad:?}");
        }
        // Built-in actions make their own commands from checked ids.
        let ctx = Ctx::default();
        assert_eq!(commands_of(&summon("minecraft:creeper", 50), &ctx).unwrap().len(), MAX_AMOUNT as usize);
        assert_eq!(commands_of(&summon("zombie ~ ~ ~\nop", 1), &ctx), Err(Block::BadId));
        assert_eq!(commands_of(&Action::Give { item: "diamond".into(), count: 3 }, &ctx).unwrap(), ["give @s diamond 3"]);
        assert_eq!(commands_of(&Action::Effect { effect: "speed".into(), seconds: 9999, level: 2 }, &ctx).unwrap(), ["effect give @s speed 600 1"]);
        assert_eq!(commands_of(&Action::Weather { weather: "snow".into() }, &ctx), Err(Block::BadId));
        assert_eq!(commands_of(&Action::Sound { sound: "entity.ender_dragon.growl".into() }, &ctx).unwrap(), ["playsound entity.ender_dragon.growl master @s ~ ~ ~ 1 1"]);
        assert!(valid_id("minecraft:block/stone") && !valid_id("Zombie") && !valid_id("a:b:c") && !valid_id(""));
        // A run keeps only what the streamer's list allows; the rest is blocked with its reason.
        let r = rule("r", Trigger::Follow, vec![Action::Command { command: "kill @e".into() }, summon("pig", 1), Action::Alert { text: "Hi {nickname}".into() }]);
        let run = Engine::default().on_event(&[r], &[], &a, &ev(Kind::Follow), 0).runs.remove(0);
        assert_eq!(run.steps, vec![Step::Command { command: "summon pig ~ ~1 ~".into() }, Step::Alert { text: "Hi Alex".into() }]);
        assert_eq!(run.blocked, vec![("kill @e".to_string(), Block::NotAllowed)]);
    }

    #[test]
    fn commands_run_as_the_player() {
        assert_eq!(as_player("give @s diamond 1", "Puirkle"), "execute as Puirkle at @s run give @s diamond 1");
        assert_eq!(as_player("weather clear", ""), "weather clear");
        assert_eq!(as_player("weather clear", "@a"), "weather clear", "only a real name");
    }

    #[test]
    fn goals_count_and_set_off_their_rules() {
        let goals = vec![
            Goal { id: "g".into(), name: "Likes".into(), counts: Counts::Likes, target: 100, again: true, show: true },
            Goal { id: "once".into(), name: "Coins".into(), counts: Counts::Coins, target: 10, again: false, show: true },
        ];
        let rules = vec![
            rule("party", Trigger::Goal { goal: "g".into() }, vec![Action::Alert { text: "{goal} {target}!".into() }, Action::Goal { goal: "once".into(), add: 5 }]),
            rule("add", Trigger::Follow, vec![Action::Goal { goal: "once".into(), add: 4 }]),
        ];
        let mut e = Engine::default();
        let like = |n| TtEvent { count: n, ..ev(Kind::Like) };
        let out = e.on_event(&rules, &goals, &allow(), &like(70), 0);
        assert!(out.counted && out.reached.is_empty() && out.runs.is_empty());
        let out = e.on_event(&rules, &goals, &allow(), &like(50), 1);
        assert_eq!(out.reached, ["g"]);
        assert_eq!(e.goals["g"], 20, "starts over, the rest kept");
        assert_eq!(out.runs.len(), 1);
        // The goal's rule says the goal's name; it doesn't add to a goal itself (no loops).
        assert_eq!(out.runs[0].steps, vec![Step::Alert { text: "Likes 100!".into() }]);
        // A rule's Goal step is done when its run is (mod.rs), through add_goal.
        let out = e.on_event(&rules, &goals, &allow(), &ev(Kind::Follow), 2);
        assert_eq!(out.runs[0].steps, vec![Step::Goal { goal: "once".into(), add: 4 }]);
        let ctx = Ctx::of(&ev(Kind::Follow));
        assert!(e.add_goal(&rules, &goals, &allow(), "once", 4, &ctx, "Alex", 3).reached.is_empty());
        assert_eq!(e.add_goal(&rules, &goals, &allow(), "once", 9, &ctx, "Alex", 3).reached, ["once"]);
        assert_eq!(e.goals["once"], 10, "stays full");
        let again = e.add_goal(&rules, &goals, &allow(), "once", 9, &ctx, "Alex", 3);
        assert!(again.reached.is_empty() && !again.counted, "a full goal that doesn't start over takes no more");
        e.reset_goal("once");
        assert!(!e.goals.contains_key("once"));
        // Gifts' coins count for a coin goal; an unknown goal is ignored.
        e.on_event(&rules, &goals, &allow(), &gift("Rose", 3, 2), 4);
        assert_eq!(e.goals["once"], 6);
        assert_eq!(e.add_goal(&rules, &goals, &allow(), "nope", 1, &ctx, "", 5), Outcome::default());
    }

    #[test]
    fn rate_window_and_test_runs() {
        let mut w = RateWindow::default();
        assert!(w.take(0, 2) && w.take(10, 2));
        assert!(!w.take(20, 2));
        assert_eq!(w.wait(20, 2), 59_980);
        assert!(w.take(60_000, 2), "the first one left the minute");
        assert_eq!(w.wait(60_000, 5), 0);
        // A rule's Test button: a made-up event that fits it.
        let r = Rule { max_repeats: 3, ..rule("t", Trigger::Gift { gift: "Lion".into(), min_count: 5, min_coins: 0 }, vec![summon("zombie", 1)]) };
        let run = Engine::test_run(&r, &allow(), 0);
        assert_eq!((run.repeats, run.by.as_str()), (3, "ResinCraft"));
        assert_eq!(sample_event(&Trigger::Chat { mode: MatchMode::Starts, text: "!boom".into() }, 0).text, "!boom");
        let normalized = normalize_rule(Rule { actions: vec![Action::Wait { seconds: f64::NAN }, Action::Effect { effect: "speed".into(), seconds: 0, level: 99 }], ..Rule::default() });
        assert_eq!(normalized.actions, vec![Action::Wait { seconds: 0.0 }, Action::Effect { effect: "speed".into(), seconds: 1, level: 10 }]);
    }

    #[test]
    fn rules_read_from_json() {
        let r: Rule = serde_json::from_value(serde_json::json!({
            "id": "a", "name": "Rose", "trigger": { "type": "gift", "gift": "Rose", "minCount": 2 },
            "who": "followers", "userCooldown": 10,
            "actions": [{ "type": "summon", "mob": "zombie", "count": 2 }, { "type": "title", "title": "Hi" }, { "type": "wait", "seconds": 1.5 }]
        }))
        .unwrap();
        assert_eq!(r.trigger, Trigger::Gift { gift: "Rose".into(), min_count: 2, min_coins: 0 });
        assert_eq!((r.who, r.user_cooldown, r.cooldown, r.enabled, r.max_repeats), (Who::Followers, 10, 3, true, 10));
        assert_eq!(r.actions[1], Action::Title { title: "Hi".into(), subtitle: String::new() });
        let back = serde_json::to_value(&r).unwrap();
        assert_eq!(back["trigger"], serde_json::json!({ "type": "gift", "gift": "Rose", "minCount": 2, "minCoins": 0 }));
        assert_eq!(back["actions"][2], serde_json::json!({ "type": "wait", "seconds": 1.5 }));
    }
}
