//! Joining a FreeMcHosting server through its ResinCraft address while it's asleep. Since relay 2.1.5 the relay starts
//! such a server when a player its owner allows logs in (relay fmch.rs `wake`: off, friends and the whitelist, or
//! anyone; each start uses the owner's FMCH credits) and tells them to join again in about a minute.
//!
//! A join from this launcher does better than "join again": before the game starts it asks the relay whether the
//! server is asleep (`wake-status`), knocks once the way the game would (a handshake and Login Start with the player's
//! own name and UUID) so the relay starts it, then waits as a task the player can cancel until the relay says it's
//! online (at most [`WAIT`]), and only then starts the game.
//!
//! Only addresses on the relay's own domain are asked about, so no other server's address leaves this PC. Anything
//! going wrong (an older relay, no answer, no account that can use the relay) lets the launch go on as before.

use std::time::{Duration, Instant};

use anyhow::Result;
use serde_json::Value;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

use super::relay::RelayClient;
use crate::core::events::Task;
use crate::game::launch::Target;
use crate::player::servers::{chat_text, mc_string, packet, parse_address, read_varint, resolve_srv, varint};

/// The longest the launcher waits for a server to start before letting the game try anyway.
const WAIT: Duration = Duration::from_secs(180);
/// How often the relay is asked while waiting.
const EVERY: Duration = Duration::from_secs(5);
/// About how long an FMCH server takes to start: the task's progress bar fills over this.
const TYPICAL: Duration = Duration::from_secs(60);
/// Answers in a row that still say "asleep" after the knock before the launcher gives up: the owner doesn't let this
/// player wake it, or is out of credits.
const STILL_ASLEEP: u32 = 3;
/// The protocol the knock speaks (1.21.1). The relay only reads the name and UUID from it.
const PROTOCOL: i32 = 767;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum State {
    Asleep,
    Starting,
    Online,
    Unknown,
}

fn state_of(v: &Value) -> State {
    match v.get("state").and_then(Value::as_str) {
        Some("asleep") => State::Asleep,
        Some("starting") => State::Starting,
        Some("online") => State::Online,
        _ => State::Unknown,
    }
}

async fn state(host: &str) -> State {
    match RelayClient.wake_status(host).await {
        Ok(v) => state_of(&v),
        Err(_) => State::Unknown,
    }
}

/// `address` ("name.domain" or "name.domain:port") as (host, port) when it's a name on the relay's own `domain`.
pub fn relay_address(address: &str, domain: &str) -> Option<(String, Option<u16>)> {
    let (host, port) = parse_address(address).ok()?;
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    let domain = domain.trim_matches('.').to_ascii_lowercase();
    if domain.is_empty() {
        return None;
    }
    let name = host.strip_suffix(&format!(".{domain}"))?;
    (!name.is_empty()).then(|| (host.clone(), port))
}

/// A handshake (to log in) and a Login Start, as the game sends them.
fn knock_packets(host: &str, port: u16, name: &str, uuid: &str) -> Vec<u8> {
    let mut hs = Vec::new();
    varint(PROTOCOL, &mut hs);
    mc_string(host, &mut hs);
    hs.extend_from_slice(&port.to_be_bytes());
    varint(2, &mut hs);
    let mut login = Vec::new();
    mc_string(name, &mut login);
    login.extend_from_slice(uuid::Uuid::parse_str(uuid).map(|u| *u.as_bytes()).as_ref().unwrap_or(&[0; 16]));
    let mut out = packet(0, &hs);
    out.extend(packet(0, &login));
    out
}

/// The reason in a Login Disconnect (packet 0 with a chat component), once `buf` holds all of it.
fn disconnect_reason(buf: &[u8]) -> Option<String> {
    let (len, at) = read_varint(buf, 0).ok()??;
    let end = at + usize::try_from(len).ok()?;
    let body = buf.get(at..end)?;
    let (id, at) = read_varint(body, 0).ok()??;
    if id != 0 {
        return None;
    }
    let (size, at) = read_varint(body, at).ok()??;
    let text = std::str::from_utf8(body.get(at..at + usize::try_from(size).ok()?)?).ok()?;
    let chat = serde_json::from_str::<Value>(text).unwrap_or_else(|_| Value::String(text.to_string()));
    Some(chat_text(&chat)).map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

/// Knocks once, as the game would: the relay starts the server if the owner lets this player wake it. The relay's
/// answer (why it didn't, or "starting…"), when it gave one.
async fn knock(host: &str, port: Option<u16>, name: &str, uuid: &str) -> Option<String> {
    let (to, to_port) = match port {
        Some(p) => (host.to_string(), p),
        None => resolve_srv(host).await.unwrap_or_else(|| (host.to_string(), 25565)),
    };
    let talk = async {
        let mut sock = TcpStream::connect((to.as_str(), to_port)).await.ok()?;
        sock.write_all(&knock_packets(host, port.unwrap_or(25565), name, uuid)).await.ok()?;
        let mut buf = Vec::new();
        let mut chunk = [0u8; 4096];
        loop {
            let n = sock.read(&mut chunk).await.ok()?;
            if n == 0 || buf.len() > 64 * 1024 {
                break;
            }
            buf.extend_from_slice(&chunk[..n]);
            if let Some(reason) = disconnect_reason(&buf) {
                return Some(reason);
            }
        }
        disconnect_reason(&buf)
    };
    tokio::time::timeout(Duration::from_secs(10), talk).await.ok().flatten()
}

/// Before a launch that joins `target`: when it's a sleeping FMCH server behind a ResinCraft address, wakes it and
/// waits until it's online. Err when the relay keeps saying it's asleep (this player may not wake it) or the player
/// cancels; Ok otherwise, also when it's unclear (the game then tries as before).
pub async fn before_join(instance_id: &str, target: Option<&Target>, name: &str, uuid: &str) -> Result<()> {
    let Some(Target::Server(address)) = target else { return Ok(()) };
    let Some(domain) = crate::server::relay::settings().map(|s| s.domain) else { return Ok(()) };
    let Some((host, port)) = relay_address(address, &domain) else { return Ok(()) };
    let first = state(&host).await;
    if !matches!(first, State::Asleep | State::Starting) {
        return Ok(());
    }
    let (name, uuid) = (name.to_string(), uuid.to_string());
    let title = crate::tr!("fmch.wake.title", "Starting {address}", address = host);
    Task::run(title, Some(instance_id.to_string()), move |task| async move {
        let reason = if first == State::Asleep {
            task.update(crate::tr!("fmch.wake.knocking", "Asking the server to start…"), None);
            knock(&host, port, &name, &uuid).await
        } else {
            None
        };
        let started = Instant::now();
        let mut asleep = 0;
        loop {
            tokio::time::sleep(EVERY).await;
            match state(&host).await {
                State::Online => return Ok(()),
                State::Starting => {
                    asleep = 0;
                    let secs = started.elapsed().as_secs();
                    let part = (started.elapsed().as_secs_f64() / TYPICAL.as_secs_f64()).min(0.95);
                    task.update(crate::tr!("fmch.wake.starting", "The server is starting… {secs} s", secs = secs), Some(part));
                }
                State::Asleep => {
                    asleep += 1;
                    if asleep >= STILL_ASLEEP {
                        return Err(match &reason {
                            Some(r) => crate::err_tr!("fmch.wake.said", "The server didn't start: {reason}", reason = r),
                            None => crate::err_tr!(
                                "fmch.wake.notStarted",
                                "The server didn't start. Its owner may not let you wake it, or is out of FreeMcHosting credits."
                            ),
                        });
                    }
                }
                State::Unknown => {}
            }
            if started.elapsed() >= WAIT {
                return Ok(());
            }
        }
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_names_on_the_relays_domain() {
        let d = "rscraft.example";
        assert_eq!(relay_address("smp.rscraft.example", d), Some(("smp.rscraft.example".into(), None)));
        assert_eq!(relay_address("SMP.RSCraft.Example.:25570", d), Some(("smp.rscraft.example".into(), Some(25570))));
        assert_eq!(relay_address("rscraft.example", d), None, "the domain itself isn't a name");
        assert_eq!(relay_address("play.hypixel.net", d), None, "other servers are never asked about");
        assert_eq!(relay_address("evilrscraft.example", d), None);
        assert_eq!(relay_address("smp.rscraft.example", ""), None);
    }

    #[test]
    fn reads_the_relays_states() {
        assert_eq!(state_of(&json!({ "state": "asleep" })), State::Asleep);
        assert_eq!(state_of(&json!({ "state": "starting" })), State::Starting);
        assert_eq!(state_of(&json!({ "state": "online" })), State::Online);
        assert_eq!(state_of(&json!({ "state": "dancing" })), State::Unknown);
        assert_eq!(state_of(&Value::Null), State::Unknown);
    }

    #[test]
    fn knocks_as_the_game_logs_in() {
        let bytes = knock_packets("smp.rscraft.example", 25565, "Steve", "069a79f4-44e9-4726-a5be-fca90e38aaf5");
        // Handshake: length, id 0, protocol, host, port, next state 2 (login).
        let (len, at) = read_varint(&bytes, 0).unwrap().unwrap();
        let hs = &bytes[at..at + len as usize];
        let (id, p) = read_varint(hs, 0).unwrap().unwrap();
        let (proto, p) = read_varint(hs, p).unwrap().unwrap();
        let (hl, p) = read_varint(hs, p).unwrap().unwrap();
        assert_eq!((id, proto), (0, PROTOCOL));
        assert_eq!(&hs[p..p + hl as usize], b"smp.rscraft.example");
        let p = p + hl as usize;
        assert_eq!(u16::from_be_bytes([hs[p], hs[p + 1]]), 25565);
        assert_eq!(hs[p + 2], 2);
        // Login Start: the name, then the UUID's 16 bytes.
        let rest = &bytes[at + len as usize..];
        let (len, at) = read_varint(rest, 0).unwrap().unwrap();
        let login = &rest[at..at + len as usize];
        assert_eq!(&login[..7], &[0, 5, b'S', b't', b'e', b'v', b'e']);
        assert_eq!(login[7..].len(), 16);
        assert_eq!(login[7], 0x06);
    }

    #[test]
    fn reads_the_relays_answer() {
        let text = json!({ "text": "Starting smp… join again in about a minute." }).to_string();
        let mut body = Vec::new();
        mc_string(&text, &mut body);
        let full = packet(0, &body);
        assert_eq!(disconnect_reason(&full).as_deref(), Some("Starting smp… join again in about a minute."));
        assert_eq!(disconnect_reason(&full[..full.len() - 3]), None, "not all of it yet");
        assert_eq!(disconnect_reason(&packet(2, &body)), None, "not a disconnect");
    }
}
