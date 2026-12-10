//! Safety Mode's sign-in stand-in (beta, Settings → Safety Mode → "Hide my sign-in from mods"): a sandboxed game gets
//! a made-up token instead of the player's Minecraft one, so no mod can send the real one anywhere. Minecraft's sign-in
//! library lets a launcher point it at other addresses for Mojang's servers (the `minecraft.api.<name>.host` system
//! properties); they point here, a small relay on this PC that puts the real token back in and passes each request
//! on to that one Mojang server, and nothing else.
//!
//! What it doesn't stop: while the game runs, a mod can still use the session through Minecraft (join servers, change
//! the skin), as the game itself can. Realms talks to its own server with the token, so Realms doesn't work with the
//! stand-in. It needs the sandbox to reach this PC (localhost) and Minecraft 1.19 or newer.

use std::sync::Arc;

use anyhow::Result;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

/// The Mojang servers the game's sign-in library talks to: the property name, and where it really goes.
pub const HOSTS: [(&str, &str); 4] = [
    ("auth", "https://authserver.mojang.com"),
    ("account", "https://api.mojang.com"),
    ("session", "https://sessionserver.mojang.com"),
    ("services", "https://api.minecraftservices.com"),
];

/// Requests bigger than this aren't passed on (sign-in calls are a few KB).
const MAX_BODY: usize = 4 << 20;

/// Whether this game can use the stand-in: a Microsoft account, Minecraft 1.19 or newer.
pub fn possible(user_type: &str, mc_version: &str) -> bool {
    user_type == "msa" && from_1_19(mc_version)
}

/// 1.19 or newer, year-numbered versions ("26.1") included; snapshots and odd names count as old.
pub fn from_1_19(mc: &str) -> bool {
    let mut parts = mc.split(['.', '-', ' ']).map(|p| p.parse::<u32>().ok());
    match (parts.next().flatten(), parts.next().flatten()) {
        (Some(1), Some(minor)) => minor >= 19,
        (Some(major), Some(_)) => major >= 2,
        _ => false,
    }
}

/// A made-up token: the same shape as a real one's start, random, useless anywhere else.
pub fn stand_in() -> String {
    // Random v4 UUIDs (the OS's random source) as hex.
    let part = |n: usize| (0..n.div_ceil(32)).map(|_| uuid::Uuid::new_v4().simple().to_string()).collect::<String>()[..n].to_string();
    format!("eyJraWQiOiJyZXNpbiIsImFsZyI6IkhTMjU2In0.{}.{}", part(120), part(43))
}

/// A running relay for one game: its JVM options. It stops when the game's run drops it.
pub struct Relay {
    pub port: u16,
    task: tokio::task::JoinHandle<()>,
}

impl Drop for Relay {
    fn drop(&mut self) {
        self.task.abort();
    }
}

impl Relay {
    /// The system properties that send the sign-in library here.
    pub fn jvm_args(&self) -> Vec<String> {
        HOSTS.iter().map(|(name, _)| format!("-Dminecraft.api.{name}.host=http://127.0.0.1:{}/{name}", self.port)).collect()
    }
}

/// Starts a relay that swaps `fake` for `real` on the way to Mojang.
pub async fn start(fake: String, real: String) -> Result<Relay> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
    let port = listener.local_addr()?.port();
    let swap = Arc::new((fake, real));
    let client = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(std::time::Duration::from_secs(30)).build()?;
    let task = tokio::spawn(async move {
        while let Ok((stream, _)) = listener.accept().await {
            let (swap, client) = (swap.clone(), client.clone());
            tokio::spawn(async move {
                let _ = serve(stream, &swap.0, &swap.1, &client).await;
            });
        }
    });
    Ok(Relay { port, task })
}

/// One request: read it, pass it on with the real token, send the answer back.
async fn serve(mut stream: TcpStream, fake: &str, real: &str, client: &reqwest::Client) -> Result<()> {
    let Some(req) = read_request(&mut stream).await? else {
        return respond(&mut stream, 400, &[], b"bad request").await;
    };
    let Some(url) = target(&req.path) else {
        return respond(&mut stream, 404, &[], b"not a sign-in address").await;
    };
    let method = reqwest::Method::from_bytes(req.method.as_bytes())?;
    let mut out = client.request(method, url);
    for (k, v) in &req.headers {
        let lower = k.to_ascii_lowercase();
        if matches!(lower.as_str(), "host" | "content-length" | "connection" | "accept-encoding" | "transfer-encoding") {
            continue;
        }
        out = out.header(k, v.replace(fake, real));
    }
    let body = swap_bytes(&req.body, fake.as_bytes(), real.as_bytes());
    let answer = match out.body(body).send().await {
        Ok(a) => a,
        Err(_) => return respond(&mut stream, 502, &[], b"Mojang couldn't be reached").await,
    };
    let status = answer.status().as_u16();
    let headers: Vec<(String, String)> = answer
        .headers()
        .iter()
        .filter(|(k, _)| !matches!(k.as_str(), "content-length" | "transfer-encoding" | "connection" | "content-encoding"))
        .filter_map(|(k, v)| v.to_str().ok().map(|v| (k.to_string(), v.to_string())))
        .collect();
    let bytes = answer.bytes().await.unwrap_or_default();
    // The real token never goes back to the game, even if a server echoed it.
    let bytes = swap_bytes(&bytes, real.as_bytes(), fake.as_bytes());
    respond(&mut stream, status, &headers, &bytes).await
}

/// "/session/session/minecraft/join?x=1" → "https://sessionserver.mojang.com/session/minecraft/join?x=1".
pub fn target(path: &str) -> Option<String> {
    let rest = path.strip_prefix('/')?;
    let (name, tail) = rest.split_once('/').map_or((rest, ""), |(n, t)| (n, t));
    let base = HOSTS.iter().find(|(n, _)| *n == name)?.1;
    // Only paths: no "@", no scheme, no way to name another server.
    if tail.contains("://") || tail.starts_with('/') || tail.contains('@') || tail.contains('\\') {
        return None;
    }
    Some(format!("{base}/{tail}"))
}

pub struct Request {
    pub method: String,
    pub path: String,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

/// An HTTP/1.1 request with a Content-Length body (the sign-in library sends no chunked bodies).
async fn read_request(stream: &mut TcpStream) -> Result<Option<Request>> {
    let mut buf = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let head_end = loop {
        if let Some(i) = find(&buf, b"\r\n\r\n") {
            break i;
        }
        if buf.len() > 64 * 1024 {
            return Ok(None);
        }
        let n = stream.read(&mut chunk).await?;
        if n == 0 {
            return Ok(None);
        }
        buf.extend_from_slice(&chunk[..n]);
    };
    let head = String::from_utf8_lossy(&buf[..head_end]).into_owned();
    let Some(req) = parse_head(&head) else { return Ok(None) };
    let len: usize = req.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("content-length")).and_then(|(_, v)| v.trim().parse().ok()).unwrap_or(0);
    if len > MAX_BODY || req.headers.iter().any(|(k, _)| k.eq_ignore_ascii_case("transfer-encoding")) {
        return Ok(None);
    }
    let mut body = buf[head_end + 4..].to_vec();
    while body.len() < len {
        let n = stream.read(&mut chunk).await?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..n]);
    }
    body.truncate(len);
    Ok(Some(Request { body, ..req }))
}

pub fn parse_head(head: &str) -> Option<Request> {
    let mut lines = head.split("\r\n");
    let mut first = lines.next()?.split(' ');
    let method = first.next()?.to_string();
    let path = first.next()?.to_string();
    if !first.next()?.starts_with("HTTP/1.") {
        return None;
    }
    let headers = lines.filter_map(|l| l.split_once(':')).map(|(k, v)| (k.trim().to_string(), v.trim().to_string())).collect();
    Some(Request { method, path, headers, body: Vec::new() })
}

async fn respond(stream: &mut TcpStream, status: u16, headers: &[(String, String)], body: &[u8]) -> Result<()> {
    let mut head = format!("HTTP/1.1 {status} {}\r\n", reason(status));
    for (k, v) in headers {
        head.push_str(&format!("{k}: {v}\r\n"));
    }
    head.push_str(&format!("Content-Length: {}\r\nConnection: close\r\n\r\n", body.len()));
    stream.write_all(head.as_bytes()).await?;
    stream.write_all(body).await?;
    stream.shutdown().await?;
    Ok(())
}

fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        204 => "No Content",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        429 => "Too Many Requests",
        502 => "Bad Gateway",
        _ => "Status",
    }
}

fn find(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

/// `from` → `to` everywhere in `bytes`.
pub fn swap_bytes(bytes: &[u8], from: &[u8], to: &[u8]) -> Vec<u8> {
    if from.is_empty() {
        return bytes.to_vec();
    }
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i..].starts_with(from) {
            out.extend_from_slice(to);
            i += from.len();
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    out
}
