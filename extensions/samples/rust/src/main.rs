//! A sample ResinCraft stream extension in Rust. Prints every event from ResinCraft's event feed, and shows where to
//! do your own action on a gift, bits or a Super Chat. The address: the first argument, else RESIN_FEED, else it asks
//! (and keeps it in address.txt next to the program).
//!
//!     cargo run --release -- "ws://127.0.0.1:47621/events?key=..."

use std::time::Duration;

use futures::StreamExt;
use serde_json::Value;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio_tungstenite::tungstenite::Message;

async fn address() -> String {
    let saved = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.join("address.txt")));
    if let Some(a) = std::env::args().nth(1).or_else(|| std::env::var("RESIN_FEED").ok()).filter(|a| !a.trim().is_empty()) {
        return a.trim().to_string();
    }
    if let Some(a) = saved.as_ref().and_then(|p| std::fs::read_to_string(p).ok()).filter(|a| !a.trim().is_empty()) {
        return a.trim().to_string();
    }
    let mut out = tokio::io::stdout();
    let _ = out.write_all("Paste the address from ResinCraft (Settings > Streaming > Extensions > Copy address): ".as_bytes()).await;
    let _ = out.flush().await;
    let mut line = String::new();
    let _ = BufReader::new(tokio::io::stdin()).read_line(&mut line).await;
    if let Some(p) = saved {
        let _ = std::fs::write(p, line.trim());
    }
    line.trim().to_string()
}

fn on_event(e: &Value) {
    let s = |k: &str| e[k].as_str().unwrap_or_default().to_string();
    let user = if s("user").is_empty() { "(anonymous)".to_string() } else { s("user") };
    let count = e["count"].as_u64().map(|c| format!(" x{c}")).unwrap_or_default();
    let what = if s("text").is_empty() { s("amount") } else { s("text") };
    let test = if e["test"].as_bool() == Some(true) { "[test] " } else { "" };
    println!("{test}{} {} {user}{count} {what}", s("platform"), s("kind"));
    if matches!(s("kind").as_str(), "gift" | "bits" | "superchat") {
        println!("  -> do your action here");
    }
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    let url = address().await;
    loop {
        match tokio_tungstenite::connect_async(url.as_str()).await {
            Ok((ws, _)) => {
                println!("Connected to ResinCraft. Waiting for events (Ctrl+C to stop)...");
                let (_, mut rx) = ws.split();
                while let Some(Ok(m)) = rx.next().await {
                    if let Message::Text(t) = m {
                        if let Ok(msg) = serde_json::from_str::<Value>(&t) {
                            if msg["type"] == "event" {
                                on_event(&msg);
                            }
                        }
                    }
                }
            }
            Err(e) => eprintln!("Not connected ({e}). Is ResinCraft open with Stream chat and the event feed on?"),
        }
        println!("Trying again...");
        tokio::time::sleep(Duration::from_secs(3)).await;
    }
}
