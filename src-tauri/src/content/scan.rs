//! The mod scanner: looks inside every jar an instance plays (its mods, and the jars bundled inside them) for known
//! Minecraft malware: fractureiser's command servers, stealers that take Discord tokens, browser passwords, crypto
//! wallets or the Minecraft session and send them to a webhook, and mods that make themselves start with the PC.
//!
//! It runs when a modpack or mod is installed (`after_install`), before every launch (`guard`: malware stops the
//! launch) and from Settings → Protection (`scan_all`, which also checks this PC for fractureiser's files). What it
//! finds goes to the UI as `resin:threats` (ThreatDialog.tsx), plus a Windows notification when the launcher isn't in
//! front. The player moves files to quarantine (restorable) or keeps them (remembered by SHA-1).
//!
//! It reads the text in each class (constant strings, and text built from `new byte[]{…}`, a common way to hide a
//! URL), and Safety Mode's class reader (classread.rs) reads each class's code: the calls each method makes, and
//! text it hides and builds while it runs (arrays, StringBuilder, Base64, XOR loops), so a hidden `powershell`
//! handed to ProcessBuilder is caught and shown with the method's instructions (`Evidence`). Heavily encrypted
//! payloads can still get past it. Each file is looked at once: results are kept by path, size and date until the
//! rules change (`RULES`).

use std::collections::{HashMap, HashSet};
use std::io::{Cursor, Read, Seek};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};

use aho_corasick::AhoCorasick;
use anyhow::Result;
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};

use super::index::{index_key, load_index, save_index};
use crate::core::events::emit;
use crate::core::fsutil::{now_ms, read_json, safe_join_within, write_json};
use crate::core::types::{ContentKind, Instance, LoaderType};
use crate::core::{instances, paths};
use crate::bail_tr;

/// Bumped whenever the rules change, so every file is looked at again.
const RULES: u32 = 3;

/// SHA-1s of known Minecraft malware jars (empty until confirmed ones are added; the check only runs when it isn't).
const KNOWN_BAD_SHA1: &[&str] = &[];

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    /// Worth a look; launches still go ahead (told once per file).
    Suspicious,
    /// Matches how known malware works; launches stop until the player decides.
    Malware,
}

/// What a jar was found to do: `reasons` are the rule names the UI explains (scan.reason.* in i18n).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    pub level: Level,
    pub reasons: Vec<String>,
    /// The jar bundled inside the mod where it was found, when it wasn't the mod's own code.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inside: Option<String>,
    /// What the class reader saw: the methods behind the reasons (Safety Mode's "Show what it does").
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub evidence: Vec<Evidence>,
}

/// One method the class reader flagged.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Evidence {
    /// The rule it supports.
    pub reason: String,
    /// "a/b/C" (and "inner.jar → a/b/C" inside a bundled jar).
    pub class: String,
    /// "run()V".
    pub method: String,
    /// Calls that matter, readable.
    pub calls: Vec<String>,
    /// Hidden text it builds that matched (at most 10).
    pub strings: Vec<String>,
    /// The method's instructions around those calls (at most 80 lines).
    pub code: Vec<String>,
}

/// Evidence kept per finding.
const MAX_EVIDENCE: usize = 8;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Threat {
    /// Relative to the instance's game folder ("mods/x.jar"); a full path for files found on the PC.
    pub file: String,
    pub sha1: String,
    #[serde(flatten)]
    pub finding: Finding,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ThreatReport {
    /// Empty for the PC check.
    pub instance_id: String,
    pub instance_name: String,
    /// "install", "launch", "scan" (Settings → Protection) or "pc" (fractureiser's files on this PC).
    pub when: &'static str,
    pub threats: Vec<Threat>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ScanAll {
    /// Instances looked at.
    pub instances: usize,
    /// Jars looked at.
    pub files: usize,
    pub reports: Vec<ThreatReport>,
    pub pc: Vec<Threat>,
}

/// A file moved to quarantine: where it came from, so it can be put back.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Quarantined {
    pub id: String,
    pub instance_id: String,
    pub instance_name: String,
    /// As in `Threat::file`.
    pub file: String,
    pub sha1: String,
    pub level: Level,
    pub reasons: Vec<String>,
    /// Milliseconds since 1970.
    pub at: i64,
}

// ---------- The rules ----------

const C2: u32 = 1; // fractureiser's servers
const EXFIL: u32 = 1 << 1; // somewhere to send stolen data
const CRED: u32 = 1 << 2; // other programs' passwords, tokens and wallets
const SESSION: u32 = 1 << 3; // the Minecraft session token
const EXEC: u32 = 1 << 4; // running other programs
const PERSIST: u32 = 1 << 5; // starting with the PC
const LOADER: u32 = 1 << 6; // loading code at run time
const B64: u32 = 1 << 7;
const HTTP: u32 = 1 << 8;

/// Text found in class files, and what it means. Matched ignoring case.
const NEEDLES: &[(&str, u32)] = &[
    // fractureiser (2023): its stage 0 fetched the next stage from these.
    ("85.217.144.130", C2),
    ("107.189.3.101", C2),
    ("files-8ie.pages.dev", C2),
    ("discord.com/api/webhooks", EXFIL),
    ("discordapp.com/api/webhooks", EXFIL),
    ("api.telegram.org/bot", EXFIL),
    ("webhook.site", EXFIL),
    // Discord's saved token (and the prefix of its encrypted form), browsers' passwords and cookies, wallets.
    ("Local Storage\\leveldb", CRED),
    ("Local Storage/leveldb", CRED),
    ("dQw4w9WgXcQ:", CRED),
    ("[\\w-]{24}\\.[\\w-]{6}\\.", CRED),
    ("mfa\\.[\\w-]{84}", CRED),
    ("Login Data", CRED),
    ("encrypted_key", CRED),
    ("Network\\Cookies", CRED),
    ("cookies.sqlite", CRED),
    ("Mozilla\\Firefox\\Profiles", CRED),
    ("wallet.dat", CRED),
    ("exodus.wallet", CRED),
    ("Telegram Desktop", CRED),
    (".ROBLOSECURITY", CRED),
    // Other launchers' saved Minecraft sign-ins.
    ("launcher_accounts.json", CRED),
    ("lunarclient/settings/game/accounts.json", CRED),
    ("feather/accounts.json", CRED),
    // The game's own session token (names in 1.8.9 MCP, Fabric intermediary, Forge SRG).
    ("getSessionID", SESSION),
    ("func_148254_d", SESSION),
    ("method_1674", SESSION),
    ("m_92547_", SESSION),
    ("powershell", EXEC),
    ("cmd.exe", EXEC),
    ("wscript", EXEC),
    ("mshta", EXEC),
    ("regsvr32", EXEC),
    ("certutil", EXEC),
    ("CurrentVersion\\Run", PERSIST),
    ("Start Menu\\Programs\\Startup", PERSIST),
    ("schtasks", PERSIST),
    ("systemd-utility", PERSIST),
    ("LaunchAgents", PERSIST),
    (".config/autostart", PERSIST),
    ("defineClass", LOADER),
    ("URLClassLoader", LOADER),
    ("java/util/Base64", B64),
    ("http://", HTTP),
    ("https://", HTTP),
];

/// Files a mod has no reason to carry: Windows programs and scripts (outside its assets, where a stray file is only
/// data), apart from the helpers native renderers ship.
const SCRIPTS: &[&str] = &[".exe", ".scr", ".bat", ".cmd", ".ps1", ".vbs", ".hta"];
const HELPERS: &[&str] = &["crashpad_handler.exe", "jcef_helper.exe"];

fn is_script(lower: &str) -> bool {
    SCRIPTS.iter().any(|x| lower.ends_with(x)) && !lower.starts_with("assets/") && !HELPERS.iter().any(|h| lower.rsplit('/').next() == Some(h))
}

fn automaton() -> &'static AhoCorasick {
    static AC: OnceLock<AhoCorasick> = OnceLock::new();
    AC.get_or_init(|| AhoCorasick::builder().ascii_case_insensitive(true).build(NEEDLES.iter().map(|n| n.0)).expect("scan rules"))
}

fn signals(bytes: &[u8]) -> u32 {
    automaton().find_overlapping_iter(bytes).fold(0, |s, m| s | NEEDLES[m.pattern().as_usize()].1)
}

/// Text a class builds from `new byte[]{…}`: each `bipush n; bastore` adds a byte; a gap starts a new piece.
fn byte_arrays(class: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    let (mut i, mut end) = (0, 0);
    while i + 2 < class.len() {
        if class[i] == 0x10 && class[i + 2] == 0x54 {
            if !out.is_empty() && i - end > 8 {
                out.push(b'\n');
            }
            out.push(class[i + 1]);
            end = i + 3;
            i += 3;
        } else {
            i += 1;
        }
    }
    out
}

/// What one jar's classes add up to.
#[derive(Default)]
struct Seen {
    jar: u32,
    /// Rules that need their signals in the same class.
    persistence: bool,
    remote_code: bool,
    script: bool,
    /// The class reader's rules (signals in the same method).
    hidden_command: bool,
    hidden_strings: bool,
    stealer_method: bool,
    /// A native library that isn't one of the well-known ones.
    native: bool,
    evidence: Vec<Evidence>,
}

/// Signals worth telling when only decoded text has them.
const HIDDEN_WORTH: u32 = C2 | EXFIL | CRED | SESSION | EXEC | PERSIST;

impl Seen {
    fn class(&mut self, bytes: &[u8]) {
        let s = signals(bytes) | signals(&byte_arrays(bytes));
        self.jar |= s;
        if s & PERSIST != 0 && s & (EXEC | HTTP) != 0 {
            self.persistence = true;
        }
        if s & LOADER != 0 && s & B64 != 0 && s & HTTP != 0 {
            self.remote_code = true;
        }
        if let Some(info) = super::classread::analyze_fast(bytes) {
            let before = self.evidence.len();
            self.deep(&info, s);
            // Something to show: read the class again with its instructions written out, for the evidence.
            if self.evidence.len() > before {
                if let Some(full) = super::classread::analyze(bytes) {
                    for e in &mut self.evidence[before..] {
                        if let Some(m) = full.methods.iter().find(|m| m.name == e.method) {
                            let calls: Vec<&str> = m.calls.iter().map(|c| c.split('(').next().unwrap_or(c)).collect();
                            e.code = super::classread::code_around(m, &calls, 80);
                        }
                    }
                }
            }
        }
    }

    /// The class reader's view: per method, the calls it makes and the text it hides.
    fn deep(&mut self, info: &super::classread::ClassInfo, raw: u32) {
        use super::classread::{code_around, CALL_EXEC, CALL_LOAD, CALL_NET};
        let mut caps = 0;
        let mut hidden_all = 0;
        for m in &info.methods {
            caps |= m.caps;
            let hidden = signals(m.built.join("\n").as_bytes());
            hidden_all |= hidden;
            let consts = signals(m.consts.join("\n").as_bytes());
            let make = |reason: &str, matched: u32| {
                let strings: Vec<String> = m.built.iter().filter(|b| signals(b.as_bytes()) & matched != 0).take(10).cloned().collect();
                let calls: Vec<&str> = m.calls.iter().map(|c| c.split('(').next().unwrap_or(c)).collect();
                Evidence { reason: reason.to_string(), class: info.name.clone(), method: m.name.clone(), calls: m.calls.clone(), strings, code: code_around(m, &calls, 80) }
            };
            // A command hidden in the code and handed to a program start.
            if m.caps & CALL_EXEC != 0 && hidden & EXEC != 0 {
                self.hidden_command = true;
                self.evidence.push(make("runsHiddenCommand", EXEC));
            }
            // Other programs' passwords or tokens, read and sent from the same method.
            if (hidden | consts) & CRED != 0 && m.caps & CALL_NET != 0 {
                self.stealer_method = true;
                self.evidence.push(make("stealer", CRED));
            }
            // Text that only shows once decoded.
            let only_hidden = hidden & !raw & HIDDEN_WORTH;
            if only_hidden != 0 {
                self.hidden_strings = true;
                self.jar |= only_hidden;
                self.evidence.push(make("hiddenStrings", only_hidden));
            }
        }
        if caps & CALL_LOAD != 0 && caps & CALL_NET != 0 && (raw | hidden_all) & B64 != 0 {
            self.remote_code = true;
        }
    }

    fn judge(&self) -> Option<Finding> {
        let s = self.jar;
        let mut reasons = Vec::new();
        let mut level = Level::Suspicious;
        let mut hit = |r: &str, l: Level| {
            reasons.push(r.to_string());
            level = level.max(l);
        };
        if s & C2 != 0 {
            hit("knownMalware", Level::Malware);
        }
        if s & CRED != 0 && s & (EXFIL | HTTP) != 0 || self.stealer_method {
            hit("stealer", Level::Malware);
        } else if s & CRED != 0 {
            hit("credentials", Level::Suspicious);
        }
        if s & EXFIL != 0 && s & SESSION != 0 {
            hit("tokenGrab", Level::Malware);
        }
        if self.persistence {
            hit("persistence", Level::Malware);
        } else if s & PERSIST != 0 {
            hit("persistence", Level::Suspicious);
        }
        if self.remote_code {
            hit("remoteCode", Level::Suspicious);
        }
        if self.script {
            hit("script", Level::Suspicious);
        }
        if self.hidden_command {
            hit("runsHiddenCommand", Level::Malware);
        }
        if self.hidden_strings {
            hit("hiddenStrings", Level::Suspicious);
        }
        if self.native {
            hit("nativeCode", Level::Suspicious);
        }
        if reasons.is_empty() {
            return None;
        }
        // The methods behind the reasons, most serious first.
        let rank = |r: &str| match r {
            "runsHiddenCommand" | "stealer" => 0,
            _ => 1,
        };
        let mut evidence: Vec<Evidence> = self.evidence.iter().filter(|e| reasons.contains(&e.reason)).cloned().collect();
        evidence.sort_by_key(|e| rank(&e.reason));
        evidence.truncate(MAX_EVIDENCE);
        Some(Finding { level, reasons, inside: None, evidence })
    }
}

/// Native libraries mods ship for well-known reasons: graphics, sound, input, Discord, voice chat, compression,
/// databases, embedded browsers. Anything else bundled as a DLL is worth a look.
const KNOWN_NATIVES: &[&str] = &[
    "lwjgl", "glfw", "openal", "jemalloc", "sdl", "jinput", "discord_game_sdk", "discord-rpc", "discord_rpc", "jcef", "libcef", "chrome_elf", "fmod", "bullet", "jna", "steam",
    "sqlite", "zstd", "lz4", "snappy", "brotli", "netty", "conscrypt", "imgui", "opus", "rnnoise", "speex", "lame", "jogl", "gluegen", "tinyfd", "nfd", "assimp", "freetype",
    "harfbuzz", "jxinput", "xinput", "jamepad", "spout", "openvr", "openxr", "vulkan", "shaderc", "spirv", "meshoptimizer", "yoga", "nanovg", "stb",
    // Profilers (spark), databases (Voxy's RocksDB), Unix sockets (Discord presence, Essential), Swing looks (Crash
    // Assistant), fast ciphers and compression (Krypton, Velocity), controllers (hidapi), video (Flashback's FFmpeg),
    // machine learning, particles (Effekseer), Lua (OpenComputers) and the C++ runtimes they bring along.
    "asyncprofiler", "attach_hotspot", "rocksdb", "leveldb", "lmdb", "junixsocket", "flatlaf", "gpu-detect", "velocity-cipher", "velocity-compress", "recastssl", "recastxz", "hidapi", "hid4java",
    "bytedeco", "ffmpeg", "avcodec", "avformat", "avutil", "avfilter", "avdevice", "swscale", "swresample", "postproc", "onnxruntime", "tokenizers", "effekseer", "lua5",
    "luajit", "remix-sdk", "libgcc_s", "libstdc++", "libwinpthread", "msvcp", "vcruntime", "zlib", "libzip", "jemalloc", "mimalloc", "oshi", "sigar",
];

/// A native library this computer can run: a DLL on Windows, a shared object on Linux, a dylib on macOS. Mods carry
/// builds for every system; the ones for other systems can't be loaded here.
fn is_native(lower: &str) -> bool {
    if cfg!(windows) {
        lower.ends_with(".dll")
    } else if cfg!(target_os = "macos") {
        lower.ends_with(".dylib") || lower.ends_with(".jnilib")
    } else {
        lower.ends_with(".so") || lower.contains(".so.")
    }
}

fn known_native(lower: &str) -> bool {
    let name = lower.rsplit('/').next().unwrap_or(lower);
    KNOWN_NATIVES.iter().any(|k| name.contains(k) || lower.split('/').any(|part| part.contains(k)))
}

/// Whether a jar's SHA-1 is known malware.
fn known_bad(sha1: &str) -> bool {
    KNOWN_BAD_SHA1.iter().any(|k| k.eq_ignore_ascii_case(sha1))
}

/// Classes bigger than this are skipped (generated tables, not code worth hiding malware in).
const MAX_CLASS: u64 = 8 << 20;
/// Bundled jars bigger than this aren't opened.
const MAX_NESTED: u64 = 64 << 20;

/// Looks inside a jar (and the jars bundled in it, a few levels deep); the worst finding.
pub fn scan_zip<R: Read + Seek>(reader: R, depth: u8) -> Option<Finding> {
    let mut zip = zip::ZipArchive::new(reader).ok()?;
    let mut seen = Seen::default();
    let mut nested: Vec<(String, Vec<u8>)> = Vec::new();
    for i in 0..zip.len() {
        let Ok(mut entry) = zip.by_index(i) else { continue };
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().to_string();
        let lower = name.to_ascii_lowercase();
        if lower.ends_with(".class") && entry.size() <= MAX_CLASS {
            let mut bytes = Vec::with_capacity(entry.size() as usize);
            if entry.read_to_end(&mut bytes).is_ok() {
                seen.class(&bytes);
            }
        } else if lower.ends_with(".jar") && depth < 3 && entry.size() <= MAX_NESTED {
            let mut bytes = Vec::with_capacity(entry.size() as usize);
            if entry.read_to_end(&mut bytes).is_ok() {
                nested.push((name, bytes));
            }
        } else if is_script(&lower) {
            seen.script = true;
        } else if is_native(&lower) && !known_native(&lower) {
            seen.native = true;
        }
    }
    let mut worst = seen.judge();
    for (name, bytes) in nested {
        if let Some(mut f) = scan_zip(Cursor::new(bytes), depth + 1) {
            if worst.as_ref().is_none_or(|w| f.level > w.level) {
                for e in f.evidence.iter_mut() {
                    e.class = format!("{name} → {}", e.class);
                }
                f.inside = Some(f.inside.map_or(name.clone(), |deeper| format!("{name} → {deeper}")));
                worst = Some(f);
            }
        }
    }
    worst
}

pub fn scan_file(path: &Path) -> Option<Finding> {
    if !KNOWN_BAD_SHA1.is_empty() && known_bad(&sha1_of(path)) {
        return Some(Finding { level: Level::Malware, reasons: vec!["knownMalware".into()], inside: None, evidence: Vec::new() });
    }
    let f = std::fs::File::open(path).ok()?;
    scan_zip(std::io::BufReader::new(f), 0)
}

// ---------- Remembering what was looked at ----------

#[derive(Serialize, Deserialize, Clone)]
struct Known {
    size: u64,
    modified: i64,
    rules: u32,
    finding: Option<Finding>,
    /// A suspicious file the player was already told about (it isn't shown at every launch).
    #[serde(default)]
    told: bool,
}

static KNOWN: Mutex<Option<HashMap<String, Known>>> = Mutex::new(None);

fn known_file() -> PathBuf {
    paths::cache().join("mod-scan.json")
}

fn allowed_file() -> PathBuf {
    paths::root().join("scan-allowed.json")
}

fn quarantine_dir() -> PathBuf {
    paths::root().join("quarantine")
}

fn quarantine_file() -> PathBuf {
    quarantine_dir().join("quarantine.json")
}

fn stamp(path: &Path) -> Option<(u64, i64)> {
    let m = std::fs::metadata(path).ok()?;
    let modified = m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
    Some((m.len(), modified))
}

fn sha1_of(path: &Path) -> String {
    let Ok(mut f) = std::fs::File::open(path) else { return String::new() };
    let mut h = Sha1::new();
    let mut buf = vec![0u8; 1 << 16];
    loop {
        match f.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => h.update(&buf[..n]),
        }
    }
    hex::encode(h.finalize())
}

/// The jars an instance's game loads: mods (and their subfolders) and old Forge's coremods. Disabled ones aren't.
fn jars_of(inst: &Instance) -> Vec<PathBuf> {
    fn walk(dir: &Path, depth: u8, out: &mut Vec<PathBuf>) {
        let Ok(rd) = std::fs::read_dir(dir) else { return };
        for e in rd.flatten() {
            let p = e.path();
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_dir() && depth < 3 {
                walk(&p, depth + 1, out);
            } else if ft.is_file() && p.extension().is_some_and(|x| x.eq_ignore_ascii_case("jar")) {
                out.push(p);
            }
        }
    }
    let game = paths::game_dir(&inst.id);
    let mut out = Vec::new();
    for folder in ["mods", "coremods"] {
        walk(&game.join(folder), 0, &mut out);
    }
    out
}

/// Looks at the jars not looked at before (on up to `threads` at once); every jar's finding, by path.
fn look(files: &[PathBuf], threads: usize) -> HashMap<PathBuf, (Option<Finding>, bool)> {
    let mut out = HashMap::new();
    let mut todo = Vec::new();
    {
        let mut known = KNOWN.lock().unwrap();
        let map = known.get_or_insert_with(|| std::fs::read(known_file()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default());
        for f in files {
            match (stamp(f), map.get(&*f.to_string_lossy())) {
                (Some((size, modified)), Some(k)) if k.size == size && k.modified == modified && k.rules == RULES => {
                    out.insert(f.clone(), (k.finding.clone(), k.told));
                }
                (Some(st), _) => todo.push((f.clone(), st)),
                (None, _) => {}
            }
        }
    }
    if todo.is_empty() {
        return out;
    }
    // Read without holding the list, so a launch's check isn't kept waiting by the quiet scan after start.
    let next = AtomicUsize::new(0);
    let found: Mutex<Vec<(usize, Option<Finding>)>> = Mutex::new(Vec::new());
    std::thread::scope(|s| {
        for _ in 0..threads.clamp(1, todo.len()) {
            s.spawn(|| loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                let Some((path, _)) = todo.get(i) else { break };
                let f = scan_file(path);
                found.lock().unwrap().push((i, f));
            });
        }
    });
    let mut known = KNOWN.lock().unwrap();
    let map = known.get_or_insert_with(HashMap::new);
    for (i, finding) in found.into_inner().unwrap() {
        let (path, (size, modified)) = &todo[i];
        // Told before (the same file, looked at by another scan meanwhile) stays told.
        let told = map.get(&*path.to_string_lossy()).is_some_and(|k| k.told && k.size == *size && k.modified == *modified);
        map.insert(path.to_string_lossy().into_owned(), Known { size: *size, modified: *modified, rules: RULES, finding: finding.clone(), told });
        out.insert(path.clone(), (finding, told));
    }
    // Files that are gone are forgotten.
    map.retain(|k, _| Path::new(k).exists());
    if let Ok(json) = serde_json::to_vec(&*map) {
        if let Some(dir) = known_file().parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(known_file(), json);
    }
    out
}

fn mark_told(files: &[PathBuf]) {
    let mut known = KNOWN.lock().unwrap();
    let Some(map) = known.as_mut() else { return };
    for f in files {
        if let Some(k) = map.get_mut(&*f.to_string_lossy()) {
            k.told = true;
        }
    }
    if let Ok(json) = serde_json::to_vec(&*map) {
        let _ = std::fs::write(known_file(), json);
    }
}

fn load_allowed() -> HashSet<String> {
    std::fs::read(allowed_file()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

// ---------- Scanning ----------

#[derive(Clone, Copy, PartialEq)]
pub enum When {
    Install,
    Launch,
    Scan,
}

/// The instance's threats worth showing now: every one for a scan from Settings; malware and suspicious files not
/// shown before after an install or at a launch. Files the player chose to keep are left out.
pub async fn scan(inst: &Instance, when: When) -> Result<(ThreatReport, usize)> {
    let name = when_name(when);
    let mut report = ThreatReport { instance_id: inst.id.clone(), instance_name: inst.name.clone(), when: name, threats: vec![] };
    if inst.loader == LoaderType::Horizon {
        return Ok((report, 0));
    }
    let inst = inst.clone();
    let (threats, count) = tokio::task::spawn_blocking(move || {
        let files = jars_of(&inst);
        let found = look(&files, std::thread::available_parallelism().map_or(4, |n| n.get()).min(8));
        let allowed = load_allowed();
        let game = paths::game_dir(&inst.id);
        let mut threats = Vec::new();
        let mut told = Vec::new();
        let mut paths: Vec<_> = found.into_iter().filter_map(|(p, (f, t))| f.map(|f| (p, f, t))).collect();
        paths.sort_by(|a, b| b.1.level.cmp(&a.1.level).then(a.0.cmp(&b.0)));
        for (path, finding, was_told) in paths {
            if when != When::Scan && finding.level == Level::Suspicious && was_told {
                continue;
            }
            let sha1 = sha1_of(&path);
            if allowed.contains(&sha1) {
                continue;
            }
            let rel = path.strip_prefix(&game).unwrap_or(&path).to_string_lossy().replace('\\', "/");
            told.push(path);
            threats.push(Threat { file: rel, sha1, finding });
        }
        mark_told(&told);
        (threats, files.len())
    })
    .await?;
    report.threats = threats;
    Ok((report, count))
}

fn when_name(w: When) -> &'static str {
    match w {
        When::Install => "install",
        When::Launch => "launch",
        When::Scan => "scan",
    }
}

/// Before a launch: malware stops it (the player decides in the dialog); suspicious files are shown once.
pub async fn guard(id: &str) -> Result<()> {
    let inst = instances::get(id).await?;
    let (report, _) = match scan(&inst, When::Launch).await {
        Ok(r) => r,
        // A scan that can't run doesn't stop the game.
        Err(_) => return Ok(()),
    };
    if report.threats.is_empty() {
        return Ok(());
    }
    let malware = report.threats.iter().any(|t| t.finding.level == Level::Malware);
    tell(&report);
    if malware {
        bail_tr!("scan.blocked", "{name} wasn't started: ResinCraft found malware in its mods", name = inst.name);
    }
    Ok(())
}

/// Some files of an instance ("mods/x.jar"), every finding shown (a mod's "Scan for malware"). Files the player
/// chose to keep are still left out.
pub async fn scan_files(inst: &Instance, rel_files: &[String]) -> Result<ThreatReport> {
    let game = paths::game_dir(&inst.id);
    let mut files = Vec::new();
    for f in rel_files {
        let Ok(p) = safe_join_within(&game, f) else { bail_tr!("scan.badFile", "{file} isn't a file of this instance", file = f.clone()) };
        if p.is_file() {
            files.push(p);
        }
    }
    let mut report = ThreatReport { instance_id: inst.id.clone(), instance_name: inst.name.clone(), when: "scan", threats: vec![] };
    report.threats = tokio::task::spawn_blocking(move || {
        let found = look(&files, 4);
        let allowed = load_allowed();
        let mut threats: Vec<Threat> = found
            .into_iter()
            .filter_map(|(path, (finding, _))| {
                let finding = finding?;
                let sha1 = sha1_of(&path);
                (!allowed.contains(&sha1)).then(|| Threat { file: path.strip_prefix(&game).unwrap_or(&path).to_string_lossy().replace('\\', "/"), sha1, finding })
            })
            .collect();
        threats.sort_by(|a, b| b.finding.level.cmp(&a.finding.level).then(a.file.cmp(&b.file)));
        threats
    })
    .await?;
    Ok(report)
}

/// An instance's mods, every finding shown, and how many jars were looked at (Mods tab → Scan mods).
pub async fn scan_instance(id: &str) -> Result<(ThreatReport, usize)> {
    scan(&instances::get(id).await?, When::Scan).await
}

/// After a mod or modpack was installed: looks at the new files in the background and tells the player
/// (unless Settings → Safety Mode → "Scan mods automatically" is off).
pub fn after_install(id: &str) {
    let id = id.to_string();
    tauri::async_runtime::spawn(async move {
        if !crate::core::settings::get().await.safety_auto_scan {
            return;
        }
        let Ok(inst) = instances::get(&id).await else { return };
        if let Ok((report, _)) = scan(&inst, When::Install).await {
            if !report.threats.is_empty() {
                tell(&report);
            }
        }
    });
}

/// Every instance, and this PC (Settings → Protection).
pub async fn scan_all() -> Result<ScanAll> {
    let list = instances::list().await?;
    let mut out = ScanAll { instances: list.len(), files: 0, reports: vec![], pc: vec![] };
    for inst in &list {
        let (report, files) = scan(inst, When::Scan).await?;
        out.files += files;
        if !report.threats.is_empty() {
            out.reports.push(report);
        }
    }
    out.pc = tokio::task::spawn_blocking(pc_threats).await?;
    Ok(out)
}

/// Shows a report: the dialog (which also asks for a notification, in the player's language, when the launcher
/// isn't in front: `notify`).
fn tell(report: &ThreatReport) {
    emit("threats", report);
}

/// A Windows notification for a report, and the taskbar button flashing; nothing while the launcher is in front.
/// False where there are no notifications.
pub fn notify(title: &str, body: &str) -> bool {
    use tauri::Manager;
    let Some(app) = crate::core::ctx::app() else { return false };
    if app.webview_windows().values().any(|w| w.is_focused().unwrap_or(false)) {
        return false;
    }
    if let Some(w) = app.webview_windows().values().next() {
        let _ = w.request_user_attention(Some(tauri::UserAttentionType::Critical));
    }
    #[cfg(windows)]
    {
        use tauri_winrt_notification::{Duration, Sound, Toast};
        return Toast::new(crate::APP_ID)
            .title(&title.chars().take(120).collect::<String>())
            .text1(&body.chars().take(200).collect::<String>())
            .sound(Some(Sound::Default))
            .duration(Duration::Long)
            .on_activated(move |_| {
                if let Some(app) = crate::core::ctx::app() {
                    crate::tray::show(app);
                }
                Ok(())
            })
            .show()
            .is_ok();
    }
    #[cfg(not(windows))]
    {
        let _ = (title, body);
        false
    }
}
// ---------- This PC ----------

/// fractureiser's later stages on this PC (the files its own clean-up guide lists): a jar that already ran.
pub fn pc_threats() -> Vec<Threat> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    #[cfg(windows)]
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        // "Microsoft Edge" with a space: Edge's real folder is Microsoft\Edge.
        let dir = PathBuf::from(local).join("Microsoft Edge");
        for f in [".ref", "client.jar", "lib.dll", "libWebGL64.jar", "run.bat"] {
            candidates.push(dir.join(f));
        }
    }
    #[cfg(target_os = "linux")]
    {
        if let Some(home) = std::env::var_os("HOME") {
            let home = PathBuf::from(home);
            for f in [".ref", "client.jar", "lib.jar"] {
                candidates.push(home.join(".config/.data").join(f));
            }
            candidates.push(home.join(".config/systemd/user/systemd-utility.service"));
        }
        candidates.push(PathBuf::from("/etc/systemd/system/systemd-utility.service"));
    }
    candidates
        .into_iter()
        .filter(|p| p.is_file())
        .map(|p| Threat {
            sha1: sha1_of(&p),
            file: p.to_string_lossy().into_owned(),
            finding: Finding { level: Level::Malware, reasons: vec!["pcInfection".into()], inside: None, evidence: Vec::new() },
        })
        .collect()
}

/// A while after start: fractureiser's files on this PC are reported (every start, until they're gone). Then every
/// instance's mods are looked at quietly, two at a time, so the check before a launch has nothing left to read.
pub async fn check_pc_later() {
    tokio::time::sleep(std::time::Duration::from_secs(20)).await;
    let Ok(found) = tokio::task::spawn_blocking(pc_threats).await else { return };
    if !found.is_empty() {
        tell(&ThreatReport { instance_id: String::new(), instance_name: String::new(), when: "pc", threats: found });
    }
    let Ok(list) = instances::list().await else { return };
    for inst in list.into_iter().filter(|i| i.loader != LoaderType::Horizon) {
        let _ = tokio::task::spawn_blocking(move || look(&jars_of(&inst), 2)).await;
    }
}

// ---------- What the player decides ----------

/// The full path of a reported file; refused unless it's one of the files the scanner reports there now.
async fn reported(instance_id: &str, files: &[String]) -> Result<Vec<(String, PathBuf, Threat)>> {
    let current: Vec<Threat> = if instance_id.is_empty() {
        tokio::task::spawn_blocking(pc_threats).await?
    } else {
        let inst = instances::get(instance_id).await?;
        scan(&inst, When::Scan).await?.0.threats
    };
    let game = paths::game_dir(instance_id);
    let mut out = Vec::new();
    for f in files {
        let Some(t) = current.iter().find(|t| &t.file == f) else {
            bail_tr!("scan.notReported", "{file} isn't one of the files the scan found", file = f.clone());
        };
        let path = if instance_id.is_empty() { PathBuf::from(f) } else { safe_join_within(&game, f)? };
        out.push((f.clone(), path, t.clone()));
    }
    Ok(out)
}

/// Moves reported files to the quarantine folder (renamed so nothing loads them); they can be put back.
pub async fn quarantine(instance_id: &str, files: Vec<String>) -> Result<()> {
    let picked = reported(instance_id, &files).await?;
    let name = if instance_id.is_empty() { String::new() } else { instances::get(instance_id).await?.name };
    let mut list: Vec<Quarantined> = read_json(&quarantine_file()).await.unwrap_or_default();
    let folder = quarantine_dir().join(if instance_id.is_empty() { "pc" } else { instance_id });
    tokio::fs::create_dir_all(&folder).await?;
    let mut idx = if instance_id.is_empty() { None } else { Some(load_index(instance_id).await) };
    for (rel, path, threat) in picked {
        let id = format!("{}-{}", now_ms(), &threat.sha1.get(..8).unwrap_or("x"));
        let base = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let dest = folder.join(format!("{id}-{base}.quarantined"));
        move_file(&path, &dest).await?;
        if let (Some(idx), Some(file)) = (idx.as_mut(), rel.strip_prefix("mods/")) {
            idx.remove(&index_key(ContentKind::Mod, file));
        }
        list.push(Quarantined {
            id,
            instance_id: instance_id.to_string(),
            instance_name: name.clone(),
            file: rel,
            sha1: threat.sha1,
            level: threat.finding.level,
            reasons: threat.finding.reasons,
            at: now_ms(),
        });
    }
    if let Some(idx) = idx {
        save_index(instance_id, &idx).await?;
    }
    write_json(&quarantine_file(), &list).await
}

async fn move_file(from: &Path, to: &Path) -> Result<()> {
    if tokio::fs::rename(from, to).await.is_err() {
        tokio::fs::copy(from, to).await?;
        tokio::fs::remove_file(from).await?;
    }
    Ok(())
}

/// The player trusts these files: they aren't reported again (until they change).
pub async fn allow(instance_id: &str, files: Vec<String>) -> Result<()> {
    let picked = reported(instance_id, &files).await?;
    let mut allowed = load_allowed();
    allowed.extend(picked.into_iter().map(|(_, _, t)| t.sha1).filter(|s| !s.is_empty()));
    write_json(&allowed_file(), &allowed).await
}

pub async fn quarantined() -> Vec<Quarantined> {
    let mut list: Vec<Quarantined> = read_json(&quarantine_file()).await.unwrap_or_default();
    list.sort_by(|a, b| b.at.cmp(&a.at));
    list
}

fn stored(q: &Quarantined) -> PathBuf {
    let folder = quarantine_dir().join(if q.instance_id.is_empty() { "pc" } else { q.instance_id.as_str() });
    let base = Path::new(&q.file).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    folder.join(format!("{}-{base}.quarantined", q.id))
}

/// Puts a quarantined file back where it was, and keeps it (it isn't reported again).
pub async fn restore(id: &str) -> Result<()> {
    let mut list: Vec<Quarantined> = read_json(&quarantine_file()).await.unwrap_or_default();
    let Some(pos) = list.iter().position(|q| q.id == id) else {
        bail_tr!("scan.notQuarantined", "That file isn't in quarantine any more");
    };
    let q = list[pos].clone();
    let back = if q.instance_id.is_empty() {
        PathBuf::from(&q.file)
    } else {
        instances::get(&q.instance_id).await?;
        crate::core::fsutil::safe_join(&paths::game_dir(&q.instance_id), &q.file)?
    };
    if back.exists() {
        bail_tr!("scan.restoreExists", "{file} is there again already", file = q.file.clone());
    }
    if let Some(dir) = back.parent() {
        tokio::fs::create_dir_all(dir).await?;
    }
    move_file(&stored(&q), &back).await?;
    let mut allowed = load_allowed();
    allowed.insert(q.sha1.clone());
    write_json(&allowed_file(), &allowed).await?;
    list.remove(pos);
    write_json(&quarantine_file(), &list).await
}

/// Deletes a quarantined file for good.
pub async fn forget(id: &str) -> Result<()> {
    let mut list: Vec<Quarantined> = read_json(&quarantine_file()).await.unwrap_or_default();
    let Some(pos) = list.iter().position(|q| q.id == id) else { return Ok(()) };
    let _ = tokio::fs::remove_file(stored(&list[pos])).await;
    list.remove(pos);
    write_json(&quarantine_file(), &list).await
}

pub fn open_quarantine() -> Result<()> {
    let dir = quarantine_dir();
    std::fs::create_dir_all(&dir)?;
    crate::core::shell::open_path(&dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    /// Dev check, not run by default: scans every jar listed (one path a line) in the file `SCAN_LIST` names and
    /// prints what it flags. `SCAN_LIST=jars.txt cargo test --lib scan_list -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn scan_list() {
        let Ok(list) = std::env::var("SCAN_LIST") else { return };
        let files: Vec<PathBuf> = std::fs::read_to_string(list).unwrap().lines().filter(|l| !l.trim().is_empty()).map(|l| PathBuf::from(l.trim())).collect();
        let next = AtomicUsize::new(0);
        let out: Mutex<Vec<String>> = Mutex::new(Vec::new());
        let started = std::time::Instant::now();
        std::thread::scope(|s| {
            for _ in 0..8 {
                s.spawn(|| loop {
                    let i = next.fetch_add(1, Ordering::Relaxed);
                    let Some(path) = files.get(i) else { break };
                    if let Some(f) = scan_file(path) {
                        let ev: Vec<String> = f.evidence.iter().take(3).map(|e| format!("{}:{}.{} {:?}", e.reason, e.class, e.method, e.strings.iter().take(3).collect::<Vec<_>>())).collect();
                        let name = path.file_name().unwrap().to_string_lossy();
                        out.lock().unwrap().push(format!("{:?}\t{}\t{}\tinside={:?}\t{}", f.level, name, f.reasons.join(","), f.inside, ev.join(" | ")));
                    }
                });
            }
        });
        let mut out = out.into_inner().unwrap();
        out.sort();
        for l in &out {
            println!("{l}");
        }
        println!("SCANNED {} jars in {:.1}s, {} flagged", files.len(), started.elapsed().as_secs_f32(), out.len());
    }

    fn jar(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut out = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut out);
            for (name, bytes) in entries {
                z.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
                z.write_all(bytes).unwrap();
            }
            z.finish().unwrap();
        }
        out.into_inner()
    }

    /// `new byte[]{…}` as javac writes it: dup, the index, bipush the byte, bastore.
    fn byte_array_code(text: &str) -> Vec<u8> {
        let mut code = vec![0xCA, 0xFE, 0xBA, 0xBE];
        for (i, b) in text.bytes().enumerate() {
            code.extend([0x59, 0x10, i as u8, 0x10, b, 0x54]);
        }
        code
    }

    fn scan(bytes: Vec<u8>) -> Option<Finding> {
        scan_zip(Cursor::new(bytes), 0)
    }

    #[test]
    fn clean_mods_pass() {
        let m = jar(&[("a/Mod.class", b"net/minecraft/client/Minecraft https://modrinth.com defineClass"), ("assets/x.png", b"png")]);
        assert_eq!(scan(m), None);
        // A Discord chat bridge posts to a webhook; that alone is fine.
        let bridge = jar(&[("b/Bridge.class", b"https://discord.com/api/webhooks/ chat")]);
        assert_eq!(scan(bridge), None);
    }

    #[test]
    fn fractureiser_hidden_in_a_byte_array() {
        let m = jar(&[("dev/Utility.class", &byte_array_code("http://85.217.144.130:8080/dl"))]);
        let f = scan(m).expect("found");
        assert_eq!(f.level, Level::Malware);
        assert_eq!(f.reasons, vec!["knownMalware"]);
    }

    #[test]
    fn session_sent_to_a_webhook_is_malware() {
        let m = jar(&[("x/A.class", b"func_148254_d"), ("x/B.class", b"https://discordapp.com/api/webhooks/123/abc")]);
        let f = scan(m).expect("found");
        assert_eq!(f.level, Level::Malware);
        assert!(f.reasons.contains(&"tokenGrab".to_string()));
    }

    #[test]
    fn browser_passwords_with_a_url_are_a_stealer() {
        let m = jar(&[("s/S.class", b"\\Google\\Chrome\\User Data\\Default\\Login Data https://evil.example/u")]);
        assert_eq!(scan(m).unwrap().reasons, vec!["stealer"]);
        let quiet = jar(&[("s/S.class", b"wallet.dat")]);
        let f = scan(quiet).unwrap();
        assert_eq!((f.level, f.reasons), (Level::Suspicious, vec!["credentials".to_string()]));
    }

    #[test]
    fn startup_entries_and_scripts() {
        let m = jar(&[("p/P.class", b"Software\\Microsoft\\Windows\\CurrentVersion\\Run powershell -w hidden")]);
        assert_eq!(scan(m).unwrap().level, Level::Malware);
        let s = jar(&[("tools/run.bat", b"@echo off"), ("assets/m/x - Shortcut.lnk", b"x"), ("native/win/crashpad_handler.exe", b"MZ")]);
        assert_eq!(scan(s).unwrap(), Finding { level: Level::Suspicious, reasons: vec!["script".into()], inside: None, evidence: Vec::new() });
        // A stray file in the assets, and a native renderer's crash helper, aren't.
        let ok = jar(&[("assets/m/run.bat", b"x"), ("native/win/crashpad_handler.exe", b"MZ")]);
        assert_eq!(scan(ok), None);
    }

    #[test]
    fn bundled_jars_are_looked_inside() {
        let inner = jar(&[("z/Z.class", b"files-8ie.pages.dev")]);
        let outer = jar(&[("a/Mod.class", b"clean"), ("META-INF/jars/lib.jar", &inner)]);
        let f = scan(outer).expect("found");
        assert_eq!(f.level, Level::Malware);
        assert_eq!(f.inside.as_deref(), Some("META-INF/jars/lib.jar"));
    }

    /// Real mods, for false positives: `SCAN_DIR=<folder> cargo test --lib real_mods -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn real_mods() {
        let dir = std::env::var("SCAN_DIR").expect("SCAN_DIR");
        fn walk(d: &Path, out: &mut Vec<PathBuf>) {
            for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
                let p = e.path();
                if p.is_dir() {
                    walk(&p, out);
                } else if p.extension().is_some_and(|x| x == "jar") && p.to_string_lossy().contains("mods") {
                    out.push(p);
                }
            }
        }
        let mut files = Vec::new();
        walk(Path::new(&dir), &mut files);
        let t = std::time::Instant::now();
        let mut flagged = 0;
        for f in &files {
            if let Some(found) = scan_file(f) {
                flagged += 1;
                println!("{:?} {:?} {:?} {}", found.level, found.reasons, found.inside, f.display());
            }
        }
        println!("{} jars, {flagged} flagged, {:?}", files.len(), t.elapsed());
    }

    #[test]
    fn not_a_jar_is_no_threat() {
        assert_eq!(scan(b"not a zip".to_vec()), None);
    }

    #[test]
    fn a_hidden_command_handed_to_a_program_start_is_malware_with_evidence() {
        let class = crate::content::classread::tests::hidden_command_class("powershell -w hidden -enc AAAA");
        let f = scan(jar(&[("evil/Loader.class", &class)])).expect("found");
        assert_eq!(f.level, Level::Malware);
        assert!(f.reasons.contains(&"runsHiddenCommand".to_string()), "{:?}", f.reasons);
        assert!(f.reasons.contains(&"hiddenStrings".to_string()), "{:?}", f.reasons);
        let e = f.evidence.iter().find(|e| e.reason == "runsHiddenCommand").expect("evidence");
        assert_eq!(e.class, "evil/Loader");
        assert_eq!(e.method, "run()V");
        assert!(e.strings.iter().any(|s| s.starts_with("powershell")));
        assert!(e.calls.iter().any(|c| c.starts_with("java/lang/ProcessBuilder.start")));
        assert!(!e.code.is_empty() && e.code.len() <= 80);
        // Inside a bundled jar, the evidence says where.
        let outer = jar(&[("META-INF/jars/lib.jar", &jar(&[("evil/Loader.class", &class)]))]);
        let f = scan(outer).unwrap();
        assert!(f.evidence[0].class.starts_with("META-INF/jars/lib.jar → "));
    }

    #[test]
    fn harmless_text_built_at_run_time_is_left_alone() {
        let class = crate::content::classread::tests::hidden_command_class("hello world from a mod");
        assert_eq!(scan(jar(&[("ok/Loader.class", &class)])), None);
    }

    #[test]
    fn unknown_native_libraries_are_worth_a_look() {
        let ok = jar(&[("org/lwjgl/windows/x64/lwjgl_opengl.dll", b"MZ"), ("natives/opus4j.dll", b"MZ"), ("a/Mod.class", b"x")]);
        assert_eq!(scan(ok), None);
        let lib = if cfg!(windows) { "payload/svchelper.dll" } else if cfg!(target_os = "macos") { "payload/svchelper.dylib" } else { "payload/svchelper.so" };
        let odd = jar(&[(lib, b"MZ"), ("a/Mod.class", b"x")]);
        let f = scan(odd).unwrap();
        assert_eq!(f.reasons, vec!["nativeCode".to_string()]);
        assert_eq!(f.level, Level::Suspicious);
        assert!(known_native("lib/linux/libsqlitejdbc.so"));
        // spark's profiler, Voxy's database, Crash Assistant's look, a Discord presence socket.
        for lib in ["win32-x86-64/attach_hotspot_windows.dll", "librocksdbjni-win64.dll", "com/formdev/flatlaf/natives/flatlaf-windows-x86_64.dll", "lib/amd64-Windows10-clang/jni/junixsocket-native-2.6.2.dll"] {
            assert!(known_native(&lib.to_lowercase()), "{lib}");
        }
        // Builds for other systems can't run here.
        let other = if cfg!(windows) { "payload/svchelper.so" } else { "payload/svchelper.dll" };
        assert_eq!(scan(jar(&[(other, b"MZ"), ("a/Mod.class", b"x")])), None);
        assert!(!known_bad("0000000000000000000000000000000000000000"));
    }
}
