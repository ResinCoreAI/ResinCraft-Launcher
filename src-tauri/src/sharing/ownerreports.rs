//! Crash reports to an owner: after a shared instance's game crashes (or a "Players must use my pack" server's pack),
//! the crash window offers to send what happened to the share's owner (and the roles that read reports), or to the
//! server's owner. Nothing goes until the player presses Send; the window shows first exactly what will go.
//!
//! What goes: the crash report and latest.log (trimmed), the mods with their versions, Minecraft, the loader and Java,
//! the system and its memory, what the crash fixer found, and the player's note. Before it leaves the PC every text
//! is masked here ([`redact`]): the player's names and UUIDs, IP addresses, email addresses, tokens and access keys,
//! and the user folder in paths (`C:\Users\<user>\`). The relay (instshare/reports.rs) keeps them for the owner.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use anyhow::{bail, Result};
use regex::Regex;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::core::router::json;
use crate::bail_tr;
use crate::core::{instances, paths, settings, Args};

/// What's kept of each text: its start and its end (a crash's cause is usually at the end of the log, at the start
/// of the crash report).
const CRASH_HEAD: usize = 96 * 1024;
const CRASH_TAIL: usize = 24 * 1024;
const LOG_HEAD: usize = 16 * 1024;
const LOG_TAIL: usize = 96 * 1024;
const LINE_MAX: usize = 4000;
const NOTE_MAX: usize = 1000;

/// What's masked: the player's own names and UUIDs.
#[derive(Debug, Clone, Default)]
pub struct Masks {
    pub names: Vec<String>,
    pub uuids: Vec<String>,
}

struct Patterns {
    args: Regex,
    named: Regex,
    bearer: Regex,
    jwt: Regex,
    query: Regex,
    user_line: Regex,
    win_user: Regex,
    unix_user: Regex,
    email: Regex,
    ipv4: Regex,
    ipv6: Regex,
}

fn patterns() -> &'static Patterns {
    static P: OnceLock<Patterns> = OnceLock::new();
    P.get_or_init(|| Patterns {
        // Minecraft's own launch arguments that carry the session or who it is.
        args: Regex::new(r"(?i)(--(?:accessToken|session|clientId|xuid|uuid|username|userProperties|profileProperties)[ =]+)(\S+)").unwrap(),
        // `token=…`, `"accessToken": "…"`, `api_key: …`, `password=…`.
        named: Regex::new(r#"(?i)\b((?:access|refresh|id|auth|session|bearer|api|client|private|secret)?[_-]?(?:token|key|secret|password|passwd|pwd|sessionid)["']?\s*[:=]\s*["']?)([^\s"',;&<>]{8,})"#).unwrap(),
        bearer: Regex::new(r"(?i)\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}").unwrap(),
        jwt: Regex::new(r"\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}").unwrap(),
        query: Regex::new(r"(?i)([?&](?:token|key|sig|signature|code|access_token|auth|session)=)[^&\s]+").unwrap(),
        user_line: Regex::new(r"(?i)((?:Setting user|Logged in as|user\.name)\s*[:=]?\s*)([^\s,;]+)").unwrap(),
        win_user: Regex::new(r#"(?i)\b([A-Z]:[\\/]+(?:Users|Documents and Settings)[\\/]+)([^\\/:*?"<>|\r\n]+)"#).unwrap(),
        unix_user: Regex::new(r"(/home/|/Users/)([^/\s]+)").unwrap(),
        email: Regex::new(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}").unwrap(),
        ipv4: Regex::new(r"\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b").unwrap(),
        ipv6: Regex::new(r"(?i)\b(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}\b|\b(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4}\b").unwrap(),
    })
}

/// A text with everything personal masked: tokens and keys, the user folder in paths, email and IP addresses (not
/// 127.x and 0.0.0.0), and the player's names and UUIDs.
pub fn redact(text: &str, masks: &Masks) -> String {
    let p = patterns();
    let mut s = p.args.replace_all(text, "$1<hidden>").into_owned();
    s = p.jwt.replace_all(&s, "<token>").into_owned();
    s = p.bearer.replace_all(&s, "$1 <hidden>").into_owned();
    s = p.query.replace_all(&s, "$1<hidden>").into_owned();
    s = p.named.replace_all(&s, "$1<hidden>").into_owned();
    s = p.user_line.replace_all(&s, "$1<player>").into_owned();
    s = p.win_user.replace_all(&s, "$1<user>").into_owned();
    s = p.unix_user.replace_all(&s, "$1<user>").into_owned();
    s = p.email.replace_all(&s, "<email>").into_owned();
    s = mask_ipv4(&s);
    s = p.ipv6.replace_all(&s, "<ip>").into_owned();
    for u in &masks.uuids {
        let plain: String = u.chars().filter(|c| *c != '-').collect();
        if plain.len() != 32 {
            continue;
        }
        let dashed = format!("{}-{}-{}-{}-{}", &plain[..8], &plain[8..12], &plain[12..16], &plain[16..20], &plain[20..]);
        for form in [plain, dashed] {
            if let Ok(r) = Regex::new(&format!("(?i){}", regex::escape(&form))) {
                s = r.replace_all(&s, "<uuid>").into_owned();
            }
        }
    }
    for n in masks.names.iter().map(|n| n.trim()).filter(|n| n.chars().count() >= 3) {
        if let Ok(r) = Regex::new(&format!(r"(?i)(^|[^A-Za-z0-9_]){}($|[^A-Za-z0-9_])", regex::escape(n))) {
            // Twice: a name right after another (`a a`) shares the character between them.
            for _ in 0..2 {
                s = r.replace_all(&s, "${1}<player>${2}").into_owned();
            }
        }
    }
    s
}

/// IPv4 addresses, but not loopback or 0.0.0.0, nor a version number with more parts (`1.2.3.4.5`).
fn mask_ipv4(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut last = 0;
    for m in patterns().ipv4.find_iter(s) {
        let before = s[..m.start()].chars().next_back();
        let after = s[m.end()..].chars().next();
        let after2 = s[m.end()..].chars().nth(1);
        let longer = before == Some('.') || (after == Some('.') && after2.is_some_and(|c| c.is_ascii_digit()));
        let ip = m.as_str();
        if longer || ip.starts_with("127.") || ip == "0.0.0.0" {
            continue;
        }
        out.push_str(&s[last..m.start()]);
        out.push_str("<ip>");
        last = m.end();
    }
    out.push_str(&s[last..]);
    out
}

/// The start and end of a long text (cut at line ends when it can), with how much was left out between them; each
/// line at most [`LINE_MAX`] characters.
pub fn trim(text: &str, head: usize, tail: usize) -> String {
    let lines: String = text
        .replace("\r\n", "\n")
        .split('\n')
        .map(|l| if l.len() > LINE_MAX { format!("{}…", &l[..floor(l, LINE_MAX)]) } else { l.to_string() })
        .collect::<Vec<_>>()
        .join("\n");
    if lines.len() <= head + tail {
        return lines;
    }
    let mut a = floor(&lines, head);
    if let Some(nl) = lines[..a].rfind('\n').filter(|n| *n > head / 2) {
        a = nl + 1;
    }
    let mut b = ceil(&lines, lines.len() - tail);
    if let Some(nl) = lines[b..].find('\n').filter(|n| *n < tail / 2) {
        b += nl + 1;
    }
    format!("{}\n… [{} KB left out] …\n{}", &lines[..a], (b - a) / 1024, &lines[b..])
}

fn floor(s: &str, mut i: usize) -> usize {
    i = i.min(s.len());
    while !s.is_char_boundary(i) {
        i -= 1;
    }
    i
}

fn ceil(s: &str, mut i: usize) -> usize {
    while i < s.len() && !s.is_char_boundary(i) {
        i += 1;
    }
    i
}

/// Where this instance's reports go: its share, or the "Players must use my pack" server it's the pack of.
pub enum Target {
    Share(String),
    Listing(String),
}

impl Target {
    fn query(&self) -> String {
        match self {
            Target::Share(s) => format!("share={}", urlencoding::encode(s)),
            Target::Listing(l) => format!("listing={}", urlencoding::encode(l)),
        }
    }
    fn body_key(&self) -> (&'static str, &str) {
        match self {
            Target::Share(s) => ("share", s),
            Target::Listing(l) => ("listing", l),
        }
    }
}

pub async fn target_of(instance_id: &str) -> Option<Target> {
    if let Some(l) = super::link_of(instance_id).await.filter(|l| !l.removed && !l.share.is_empty()) {
        return Some(Target::Share(l.share));
    }
    crate::server::clientpack::listing_of(instance_id).await.map(Target::Listing)
}

/// `ownerReports:target`: whether reports from this instance go anywhere, and to whom (`ok`, `ownerName`, `mine`;
/// `why` when they can't). Null: not a shared instance or a server's pack.
pub async fn target(instance_id: &str) -> Result<Value> {
    let Some(t) = target_of(instance_id).await else { return Ok(Value::Null) };
    let mut v = crate::chat::call("GET", &format!("/api/chat/shares/reports/target?{}", t.query()), None).await?;
    let (k, id) = t.body_key();
    v["kind"] = json!(k);
    v["id"] = json!(id);
    Ok(v)
}

/// One thing the crash fixer found, in English (the owner reads it whatever language their launcher shows).
#[derive(Debug, Clone, Deserialize, Default)]
#[serde(default)]
pub struct Finding {
    pub title: String,
    pub detail: String,
}

/// What's masked for this PC: every account's name and UUID.
async fn masks() -> Masks {
    let mut m = Masks::default();
    if let Ok(list) = crate::player::accounts::list_accounts().await {
        for a in list {
            m.names.push(a.username);
            m.uuids.push(a.uuid);
        }
    }
    m.names.sort();
    m.names.dedup();
    m
}

/// The crash report file the crash window named, only when it's this instance's own.
fn crash_file(game: &Path, named: Option<&str>) -> Option<PathBuf> {
    let p = PathBuf::from(named?);
    let dir = game.join("crash-reports").canonicalize().ok()?;
    let p = p.canonicalize().ok()?;
    (p.starts_with(&dir) && p.is_file()).then_some(p)
}

fn read_text(p: &Path, max: usize) -> String {
    let bytes = std::fs::read(p).unwrap_or_default();
    let cut = bytes.len().saturating_sub(max);
    String::from_utf8_lossy(&bytes[cut..]).into_owned()
}

/// The Java the game ran on, as the crash report or the log says.
pub fn java_of(crash: &str, log: &str) -> String {
    static R: OnceLock<[Regex; 2]> = OnceLock::new();
    let [a, b] = R.get_or_init(|| [Regex::new(r"(?m)^\s*Java Version:\s*([^\r\n]+)").unwrap(), Regex::new(r"(?i)\bJava(?: version)?\s*(?:is|:)?\s*((?:\d+)(?:\.\d+){1,3}[^\s,]*)").unwrap()]);
    a.captures(crash).or_else(|| b.captures(crash)).or_else(|| b.captures(log)).map(|c| c[1].trim().chars().take(120).collect()).unwrap_or_default()
}

fn os_line() -> String {
    let long = sysinfo::System::long_os_version().unwrap_or_else(|| std::env::consts::OS.to_string());
    format!("{long} ({})", std::env::consts::ARCH)
}

/// The report as it will be sent (masked and trimmed), for the window to show first.
pub async fn build(instance_id: &str, findings: &[Finding], crash_named: Option<&str>, note: &str) -> Result<Value> {
    let inst = instances::get(instance_id).await?;
    let game = paths::game_dir(instance_id);
    let masks = masks().await;
    let (crash, log, mods) = {
        let (game, named) = (game.clone(), crash_named.map(str::to_string));
        tokio::task::spawn_blocking(move || {
            let crash = crash_file(&game, named.as_deref()).map(|p| read_text(&p, 4 * 1024 * 1024)).unwrap_or_default();
            let log = read_text(&game.join("logs").join("latest.log"), 8 * 1024 * 1024);
            let mut mods: Vec<Value> = crate::game::crashfix::scan::scan(&game.join("mods")).into_iter().map(|j| json!({ "file": j.file, "name": j.shown(), "version": j.version.unwrap_or_default(), "enabled": true })).collect();
            // Turned off ones too: the owner sees what this copy has.
            if let Ok(rd) = std::fs::read_dir(game.join("mods")) {
                for e in rd.flatten() {
                    let n = e.file_name().to_string_lossy().to_string();
                    if n.ends_with(".jar.disabled") {
                        mods.push(json!({ "file": n, "name": n.trim_end_matches(".jar.disabled"), "version": "", "enabled": false }));
                    }
                }
            }
            mods.sort_by(|a, b| a["file"].as_str().unwrap_or("").to_lowercase().cmp(&b["file"].as_str().unwrap_or("").to_lowercase()));
            (crash, log, mods)
        })
        .await?
    };
    let java = java_of(&crash, &log);
    let s = settings::get().await;
    let crash = redact(&trim(&crash, CRASH_HEAD, CRASH_TAIL), &masks);
    let log = redact(&trim(&log, LOG_HEAD, LOG_TAIL), &masks);
    let note: String = redact(note.trim(), &masks).chars().take(NOTE_MAX).collect();
    let findings: Vec<Value> = findings.iter().take(40).map(|f| json!({ "title": redact(&f.title, &masks), "detail": redact(&f.detail, &masks) })).collect();
    Ok(json!({
        "kind": if crash.is_empty() { "exit" } else { "crash" },
        "instance": inst.name,
        "mc": inst.mc_version,
        "loader": inst.loader.as_str(),
        "loaderVersion": inst.loader_version.clone().unwrap_or_default(),
        "java": java,
        "os": os_line(),
        "ramMb": settings::total_memory_mb(),
        "gameMb": crate::core::automemory::effective(&inst, &s),
        "mods": mods,
        "findings": findings,
        "crash": crash,
        "crashFile": crash_named.and_then(|n| Path::new(n).file_name()).map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
        "log": log,
        "note": note,
    }))
}

/// `ownerReports:send`: builds the report again (the same as the preview) and sends it.
pub async fn send(instance_id: &str, findings: &[Finding], crash_named: Option<&str>, note: &str) -> Result<Value> {
    let Some(t) = target_of(instance_id).await else { bail_tr!("ownerReports.noTarget", "This instance isn't shared, and it isn't the pack of a server: there's no owner to send a crash report to.") };
    let report = build(instance_id, findings, crash_named, note).await?;
    let (k, id) = t.body_key();
    crate::chat::call("POST", "/api/chat/shares/reports/send", Some(json!({ k: id, "report": report }))).await
}

/// The relay's report routes the Reports list and the Inbox use (`ownerReports:call`).
fn allowed(path: &str) -> bool {
    let p = path.split('?').next().unwrap_or("");
    (p == "/api/chat/shares/reports" || p.starts_with("/api/chat/shares/reports/")) && !p.contains("..") && !path.contains('#')
}

pub async fn handle(channel: &str, args: Args) -> Result<Value> {
    match channel {
        "ownerReports:target" => target(&args.get::<String>(0)?).await,
        "ownerReports:preview" => {
            let findings = args.get::<Option<Vec<Finding>>>(1)?.unwrap_or_default();
            json(build(&args.get::<String>(0)?, &findings, args.get::<Option<String>>(2)?.as_deref(), &args.get::<Option<String>>(3)?.unwrap_or_default()).await?)
        }
        "ownerReports:send" => {
            let findings = args.get::<Option<Vec<Finding>>>(1)?.unwrap_or_default();
            send(&args.get::<String>(0)?, &findings, args.get::<Option<String>>(2)?.as_deref(), &args.get::<Option<String>>(3)?.unwrap_or_default()).await
        }
        "ownerReports:call" => {
            let (method, path) = (args.get::<String>(0)?, args.get::<String>(1)?);
            if !allowed(&path) || !matches!(method.as_str(), "GET" | "POST") {
                bail!("not a crash report request: {path}");
            }
            crate::chat::call(&method, &path, args.get::<Option<Value>>(2)?).await
        }
        _ => bail!("Unknown channel {channel}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn masks() -> Masks {
        Masks { names: vec!["Puirkle".into(), "Al".into()], uuids: vec!["8667ba71b85a4004af54457a9734eed7".into()] }
    }

    #[test]
    fn names_and_uuids_are_masked() {
        let t = "[main/INFO]: Setting user: Puirkle\nPuirkle joined the game\n<puirkle> hi\nUUID of player Puirkle is 8667ba71-b85a-4004-af54-457a9734eed7\nPuirkle2 and xPuirkle stay\nAl stays (too short)";
        let r = redact(t, &masks());
        assert!(!r.to_lowercase().contains("puirkle\n") && !r.contains("Setting user: Puirkle"), "{r}");
        assert!(r.contains("Setting user: <player>"));
        assert!(r.contains("<player> joined the game"));
        assert!(r.contains("<<player>> hi"));
        assert!(r.contains("UUID of player <player> is <uuid>"), "{r}");
        assert!(r.contains("Puirkle2 and xPuirkle stay"), "only the whole name: {r}");
        assert!(r.contains("Al stays"));
        let plain = redact("id=8667BA71B85A4004AF54457A9734EED7.", &masks());
        assert_eq!(plain, "id=<uuid>.");
        // A name that isn't one of this PC's accounts is still masked where Minecraft says who's playing.
        assert_eq!(redact("Setting user: SomeoneElse", &Masks::default()), "Setting user: <player>");
    }

    #[test]
    fn ip_addresses_are_masked_but_not_versions_or_loopback() {
        let r = redact("Connecting to 203.0.113.42, 25565\n[2001:db8::7334]:25565 and 2001:0db8:85a3:0000:0000:8a2e:0370:7334\nlocal 127.0.0.1 and 0.0.0.0\nLWJGL 3.3.3.7.1 at 12:34:56", &Masks::default());
        assert!(r.contains("Connecting to <ip>, 25565"), "{r}");
        assert!(r.contains("[<ip>]:25565 and <ip>"), "{r}");
        assert!(r.contains("local 127.0.0.1 and 0.0.0.0"));
        assert!(r.contains("LWJGL 3.3.3.7.1 at 12:34:56"), "versions and times stay: {r}");
    }

    #[test]
    fn tokens_and_keys_are_masked() {
        let jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";
        let t = format!("--username Puirkle --version 1.21.1 --accessToken {jwt} --uuid 8667ba71b85a4004af54457a9734eed7\naccessToken=abcdefghijklmnop12\n\"api_key\": \"sk-0123456789abcdef\"\nAuthorization: Bearer abc.def.ghijklmnop\nGET https://x.example/dl?token=s3cr3tvalue&name=a\npassword: hunter2hunter2\nsession key: short");
        let r = redact(&t, &Masks::default());
        assert!(!r.contains(jwt) && !r.contains("abcdefghijklmnop12") && !r.contains("sk-0123456789abcdef") && !r.contains("ghijklmnop") && !r.contains("s3cr3tvalue") && !r.contains("hunter2hunter2"), "{r}");
        assert!(r.contains("--username <hidden>") && r.contains("--accessToken <hidden>") && r.contains("--uuid <hidden>"), "{r}");
        assert!(r.contains("--version 1.21.1"));
        assert!(r.contains("Bearer <hidden>"));
        assert!(r.contains("?token=<hidden>&name=a"), "{r}");
        assert!(r.contains("session key: short"), "short values aren't secrets: {r}");
    }

    #[test]
    fn the_user_folder_and_emails_are_masked() {
        let t = "at C:\\Users\\Tackle.Phu\\AppData\\Roaming\\ResinCraft\\instances\\x\nfile:/C:/Users/Some One/Desktop/a.jar\n/home/alice/.minecraft and /Users/bob/Library\nmail me at someone.else@example.co.uk\njava.lang.Object@1a2b3c";
        let r = redact(t, &Masks::default());
        assert!(r.contains("C:\\Users\\<user>\\AppData\\Roaming\\ResinCraft"), "{r}");
        assert!(r.contains("C:/Users/<user>/Desktop/a.jar"), "{r}");
        assert!(r.contains("/home/<user>/.minecraft and /Users/<user>/Library"));
        assert!(r.contains("mail me at <email>"));
        assert!(r.contains("java.lang.Object@1a2b3c"), "not an email: {r}");
    }

    #[test]
    fn long_texts_keep_their_start_and_end() {
        let text: String = (0..20_000).map(|i| format!("line {i}\n")).collect();
        let t = trim(&text, 1000, 2000);
        assert!(t.starts_with("line 0\n"));
        assert!(t.trim_end().ends_with("line 19999"));
        assert!(t.contains("KB left out"));
        assert!(t.len() < 3200, "{}", t.len());
        assert_eq!(trim("short\r\ntext", 100, 100), "short\ntext");
        let wide = format!("{}é", "x".repeat(LINE_MAX - 1));
        assert!(trim(&wide, 10_000, 10_000).ends_with('…'), "a long line is cut on a character boundary");
    }

    #[test]
    fn java_is_read_from_the_crash_report_or_the_log() {
        assert_eq!(java_of("-- System Details --\n\tJava Version: 21.0.5, Eclipse Adoptium\n", ""), "21.0.5, Eclipse Adoptium");
        assert_eq!(java_of("", "[main/INFO]: Java is OpenJDK 64-Bit Server VM, version 17.0.9"), "");
        assert_eq!(java_of("", "Java: 17.0.9+9, vendor"), "17.0.9+9");
    }

    #[test]
    fn only_the_report_routes_go_through() {
        assert!(allowed("/api/chat/shares/reports?share=abc"));
        assert!(allowed("/api/chat/shares/reports/notices"));
        for bad in ["/api/chat/shares/push", "/api/chat/shares/reports/../push", "/api/chat/shares/reportsx", "/api/inbox"] {
            assert!(!allowed(bad), "{bad}");
        }
    }
}
