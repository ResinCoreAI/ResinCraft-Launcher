//! A shared instance's own page on ResinCraft Relay (relay-server instshare.rs, docs: the share owner API): its server
//! page (title, texts, pictures, buttons, a server address), its news, the public instances list, and a few owner
//! tools (a `.mrpack` brought in as the share's files, a link into the relay's web dashboard).
//!
//! All of it is the relay's, behind the player's relay session (`crate::chat::call`); this file only checks what goes
//! out and makes what comes back fit the webview: the relay names its pictures by a path on its own site
//! (`/api/chat/shares/img/<share>/<id>`), so the answers get absolute `https://` addresses for them (the app's CSP
//! takes `img-src https:`), and the owner's Markdown comes as the relay's sanitized HTML, whose pictures get the same.
//! Everything an owner wrote is untrusted: the page shows it through SafeHtml, and links open only when they're
//! plain http(s) addresses.

use std::path::Path;

use anyhow::{bail, Context, Result};
use serde_json::{json, Value};

use crate::core::events;
use crate::core::router::{done, json};
use crate::core::types::Instance;
use crate::core::{instances, shell, Args};
use crate::{bail_tr, err_tr, tr};

/// Where the relay serves a share's pictures (`<prefix><share>/<image id>`), on its own site.
const IMG_PREFIX: &str = "/api/chat/shares/img/";
/// What the server page and news take (the relay sniffs them again).
const IMAGE_KINDS: [&str; 4] = ["banner", "icon", "gallery", "news"];
const ICON_MAX: u64 = 2 * 1024 * 1024;
const IMAGE_MAX: u64 = 10 * 1024 * 1024;
const MRPACK_MAX: u64 = 95 * 1024 * 1024;
/// The relay's category keys (the UI translates them).
pub const CATEGORIES: [&str; 12] = ["survival", "creative", "modded", "pvp", "rpg", "skyblock", "minigames", "tech", "magic", "adventure", "building", "other"];
const REPORT_REASONS: [&str; 5] = ["spam", "abuse", "scam", "nsfw", "other"];

async fn relay(method: &str, path: &str, body: Option<Value>) -> Result<Value> {
    crate::chat::call(method, path, body).await
}

fn q(s: &str) -> String {
    urlencoding::encode(s).into_owned()
}

/// The relay's own site, where its pictures are (`https://<relay domain>`).
fn origin() -> Result<String> {
    let s = crate::server::relay::settings().ok_or_else(|| err_tr!("chat.noRelay", "This build of ResinCraft has no relay, so it has no chat."))?;
    Ok(format!("https://{}", s.domain))
}

// ---------- Checks (pure) ----------

/// One plain path part (a share id, an image id): letters, digits, `-`, `_` and `.`, never `..`.
pub(crate) fn plain_part(s: &str) -> bool {
    !s.is_empty() && s.len() <= 128 && s != "." && !s.contains("..") && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
}

/// The address a share's pictures start with: the relay's `img` when it is the usual path for one plain share id,
/// else that path built here.
pub(crate) fn img_base(origin: &str, answer_img: Option<&str>, share: &str) -> String {
    let given = answer_img.filter(|p| p.strip_prefix(IMG_PREFIX).and_then(|rest| rest.strip_suffix('/')).is_some_and(plain_part));
    match given {
        Some(p) => format!("{origin}{p}"),
        None => format!("{origin}{IMG_PREFIX}{}/", q(share)),
    }
}

/// An image id's address (Null for none or an id that isn't a plain one).
fn img_url(base: &str, id: &Value) -> Value {
    match id.as_str().filter(|i| plain_part(i)) {
        Some(i) => json!(format!("{base}{i}")),
        None => Value::Null,
    }
}

/// The relay's sanitized HTML names its own pictures by path; the webview needs the whole address.
pub(crate) fn absolute_imgs(html: &str, origin: &str) -> String {
    html.replace(&format!("src=\"{IMG_PREFIX}"), &format!("src=\"{origin}{IMG_PREFIX}")).replace(&format!("src='{IMG_PREFIX}"), &format!("src='{origin}{IMG_PREFIX}"))
}

/// A link an owner put on the page: a plain http or https address with a host (no other schemes, no spaces).
pub(crate) fn link_ok(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    if url.len() > 500 || !(lower.starts_with("https://") || lower.starts_with("http://")) || url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return false;
    }
    match reqwest::Url::parse(url) {
        Ok(u) => matches!(u.scheme(), "http" | "https") && u.host_str().is_some_and(|h| !h.is_empty()) && u.username().is_empty() && u.password().is_none(),
        Err(_) => false,
    }
}

/// The relay's sign-in link into its web dashboard: https, and its `/owner/in/<token>` path.
pub(crate) fn weblink_ok(url: &str) -> bool {
    let Ok(u) = reqwest::Url::parse(url) else { return false };
    url.starts_with("https://") && u.scheme() == "https" && u.host_str().is_some_and(|h| !h.is_empty()) && u.username().is_empty() && u.password().is_none() && u.path().contains("/owner/in/")
}

/// A picture's type from its first bytes (PNG, JPEG, WebP or GIF), as the relay checks it.
pub(crate) fn sniff_image(b: &[u8]) -> Option<&'static str> {
    if b.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if b.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("image/jpeg")
    } else if b.starts_with(b"GIF87a") || b.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if b.len() >= 12 && &b[..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

/// The biggest picture of a kind (None: not a kind the page takes).
pub(crate) fn image_max(kind: &str) -> Option<u64> {
    match kind {
        "icon" => Some(ICON_MAX),
        k if IMAGE_KINDS.contains(&k) => Some(IMAGE_MAX),
        _ => None,
    }
}

/// A public listing's tags as the relay takes them: at most 6, each 1 to 24 lowercase letters, digits or `-`.
pub(crate) fn clean_tags(tags: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for t in tags {
        let t = t.trim().to_lowercase().replace([' ', '_'], "-");
        let t: String = t.chars().filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == '-').take(24).collect();
        let t = t.trim_matches('-').to_string();
        if !t.is_empty() && !out.contains(&t) {
            out.push(t);
        }
        if out.len() == 6 {
            break;
        }
    }
    out
}

// ---------- The page ----------

/// Gives a page answer (or a news post, or a listing) the absolute addresses the UI shows: `imgBase`, the page's
/// `bannerUrl`/`iconUrl` and gallery `url`s, each post's `imageUrl`, and absolute pictures in the HTML.
fn decorate(v: &mut Value, origin: &str, share: &str) {
    let base = img_base(origin, v["img"].as_str(), share);
    if let Some(page) = v.get_mut("page").filter(|p| p.is_object()) {
        decorate_page(page, &base, origin);
    }
    if let Some(news) = v.get_mut("news").and_then(Value::as_array_mut) {
        for post in news {
            decorate_post(post, &base, origin);
        }
    }
    v["imgBase"] = json!(base);
}

fn decorate_page(page: &mut Value, base: &str, origin: &str) {
    page["bannerUrl"] = img_url(base, &page["banner"]);
    page["iconUrl"] = img_url(base, &page["icon"]);
    if let Some(g) = page.get_mut("gallery").and_then(Value::as_array_mut) {
        for item in g {
            item["url"] = img_url(base, &item["img"]);
        }
    }
    if let Some(h) = page["longHtml"].as_str().map(|h| absolute_imgs(h, origin)) {
        page["longHtml"] = json!(h);
    }
}

fn decorate_post(post: &mut Value, base: &str, origin: &str) {
    post["imageUrl"] = img_url(base, &post["image"]);
    if let Some(h) = post["bodyHtml"].as_str().map(|h| absolute_imgs(h, origin)) {
        post["bodyHtml"] = json!(h);
    }
}

async fn get_page(share: &str) -> Result<Value> {
    let mut v = relay("GET", &format!("/api/chat/shares/page?id={}", q(share)), None).await?;
    decorate(&mut v, &origin()?, share);
    Ok(v)
}

async fn save_page(share: &str, page: Value) -> Result<Value> {
    if let Some(buttons) = page["buttons"].as_array() {
        if let Some(b) = buttons.iter().find(|b| !link_ok(b["url"].as_str().unwrap_or(""))) {
            bail_tr!("sharePage.badLink", "{url} isn't an http or https link.", url = b["url"].as_str().unwrap_or("").to_string());
        }
    }
    let mut v = relay("POST", "/api/chat/shares/page/save", Some(json!({ "id": share, "page": page }))).await?;
    let o = origin()?;
    let base = img_base(&o, None, share);
    if let Some(p) = v.get_mut("page").filter(|p| p.is_object()) {
        decorate_page(p, &base, &o);
    }
    Ok(v)
}

/// Picks a picture, checks its type and size here too, and uploads it for the page (`kind`: banner, icon, gallery or
/// news). Null when the picker was closed.
async fn pick_image(share: &str, kind: &str) -> Result<Value> {
    let Some(max) = image_max(kind) else { bail!("not a picture kind: {kind}") };
    let title = tr!("sharePage.pickImage", "Choose a picture").to_string();
    let Some(file) = shell::pick_file(&title, &[("Picture", &["png", "jpg", "jpeg", "webp", "gif"])]).await? else { return Ok(Value::Null) };
    let len = tokio::fs::metadata(&file).await?.len();
    if len > max {
        bail_tr!("sharePage.imageTooBig", "That picture is too big (at most {mb} MB).", mb = (max / (1024 * 1024)).to_string());
    }
    let bytes = tokio::fs::read(&file).await?;
    let Some(mime) = sniff_image(&bytes) else { bail_tr!("sharePage.imageType", "Only PNG, JPEG, WebP and GIF pictures can be used.") };
    let base_for = img_base(&origin()?, None, share);
    let (share, kind) = (share.to_string(), kind.to_string());
    let res = crate::chat::relay_send(move |http, base| {
        http.post(format!("{base}/api/chat/shares/page/image?id={}&kind={}", q(&share), q(&kind)))
            .header("Content-Type", mime)
            .header("Content-Length", bytes.len())
            .body(bytes.clone())
            .timeout(std::time::Duration::from_secs(300))
    })
    .await?;
    let mut v = crate::chat::relay_json(res).await?;
    v["url"] = img_url(&base_for, &v["img"]);
    Ok(v)
}

// ---------- News ----------

async fn news(action: &str, body: Value) -> Result<Value> {
    let share = body["id"].as_str().unwrap_or("").to_string();
    let mut v = relay("POST", &format!("/api/chat/shares/news/{action}"), Some(body)).await?;
    let o = origin()?;
    let base = img_base(&o, None, &share);
    if let Some(p) = v.get_mut("post").filter(|p| p.is_object()) {
        decorate_post(p, &base, &o);
    }
    Ok(v)
}

// ---------- Public instances ----------

async fn public_set(share: &str, mut s: Value) -> Result<Value> {
    let category = s["category"].as_str().unwrap_or("other");
    if !CATEGORIES.contains(&category) {
        bail!("not a category: {category}");
    }
    let tags: Vec<String> = s["tags"].as_array().map(|a| a.iter().filter_map(Value::as_str).map(str::to_string).collect()).unwrap_or_default();
    s["tags"] = json!(clean_tags(&tags));
    s["id"] = json!(share);
    if s["joinRole"].as_str().map_or(true, |r| r.is_empty() || r == "owner") {
        s["joinRole"] = json!("viewer");
    }
    relay("POST", "/api/chat/shares/public/set", Some(s)).await
}

async fn public_list(query: &str, category: &str, sort: &str, offset: i64) -> Result<Value> {
    let sort = if matches!(sort, "members" | "new" | "updated") { sort } else { "members" };
    let category = if CATEGORIES.contains(&category) { category } else { "" };
    let mut v = relay("GET", &format!("/api/chat/shares/public/list?q={}&category={}&sort={sort}&offset={}", q(query.trim()), q(category), offset.max(0)), None).await?;
    let o = origin()?;
    if let Some(items) = v.get_mut("items").and_then(Value::as_array_mut) {
        for it in items {
            let share = it["id"].as_str().unwrap_or("").to_string();
            let base = img_base(&o, it["img"].as_str(), &share);
            it["iconUrl"] = img_url(&base, &it["icon"]);
            it["bannerUrl"] = img_url(&base, &it["banner"]);
        }
    }
    Ok(v)
}

/// Joins a public instance (as the role its owner picked): a new instance with the shared copy, or the copy this PC
/// has already.
async fn public_join(share: &str) -> Result<Instance> {
    let answer = relay("POST", "/api/chat/shares/public/join", Some(json!({ "id": share }))).await?;
    let id = answer["id"].as_str().filter(|s| !s.is_empty()).unwrap_or(share).to_string();
    if let Some(inst) = super::copy_here(&id).await {
        return instances::get(&inst).await;
    }
    let inst = super::copy_of(&id, answer["name"].as_str().unwrap_or("Shared instance")).await?;
    events::emit("sharedInst:changed", json!({ "instanceId": inst.id }));
    Ok(inst)
}

async fn report(share: &str, reason: &str, text: &str) -> Result<Value> {
    if !REPORT_REASONS.contains(&reason) {
        bail!("not a report reason: {reason}");
    }
    let text: String = text.trim().chars().take(500).collect();
    relay("POST", "/api/chat/shares/public/report", Some(json!({ "id": share, "reason": reason, "text": text }))).await
}

// ---------- Owner tools ----------

/// Picks a `.mrpack` and sends it to the share (`mode`: replace or merge); this copy then takes the new revision.
/// Null when the picker was closed.
async fn import_pack(instance_id: &str, mode: &str, note: &str) -> Result<Value> {
    if !matches!(mode, "replace" | "merge") {
        bail!("not an import mode: {mode}");
    }
    let link = super::link_of(instance_id).await.ok_or_else(|| err_tr!("sharedInst.notShared", "This instance isn't shared."))?;
    let title = tr!("sharePage.pickPack", "Choose a Modrinth modpack").to_string();
    let Some(file) = shell::pick_file(&title, &[("Modrinth modpack", &["mrpack"])]).await? else { return Ok(Value::Null) };
    let v = upload_pack(&link.share, &file, mode, note).await?;
    events::emit("sharedInst:changed", json!({ "instanceId": instance_id }));
    // This copy updates now (live sync would too, with the next chat sync).
    if let Err(e) = super::pull(instance_id).await {
        eprintln!("shared instance {instance_id} couldn't take the imported pack yet: {e:#}");
    }
    Ok(v)
}

async fn upload_pack(share: &str, file: &Path, mode: &str, note: &str) -> Result<Value> {
    let len = tokio::fs::metadata(file).await?.len();
    if len > MRPACK_MAX {
        bail_tr!("sharePage.packTooBig", "That modpack is too big (at most {mb} MB).", mb = (MRPACK_MAX / (1024 * 1024)).to_string());
    }
    let mut head = [0u8; 4];
    {
        use tokio::io::AsyncReadExt;
        let mut f = tokio::fs::File::open(file).await?;
        f.read_exact(&mut head).await.ok();
    }
    if &head != b"PK\x03\x04" {
        bail_tr!("sharePage.notPack", "That isn't a Modrinth modpack (.mrpack).");
    }
    let note: String = note.trim().chars().take(200).collect();
    let (share, mode, file) = (share.to_string(), mode.to_string(), file.to_path_buf());
    let res = crate::chat::relay_send(move |http, base| {
        let body = match std::fs::File::open(&file) {
            Ok(f) => reqwest::Body::wrap_stream(tokio_util::io::ReaderStream::with_capacity(tokio::fs::File::from_std(f), 256 * 1024)),
            Err(_) => reqwest::Body::from(Vec::new()),
        };
        http.post(format!("{base}/api/chat/shares/import?id={}&mode={mode}&note={}", q(&share), q(&note)))
            .header("Content-Type", "application/zip")
            .header("Content-Length", len)
            .body(body)
            .timeout(std::time::Duration::from_secs(900 + len / 250_000))
    })
    .await?;
    crate::chat::relay_json(res).await.context("the modpack wasn't taken")
}

/// Asks the relay for a one-time sign-in link into its web dashboard and opens it in the browser.
async fn web_link(share: &str) -> Result<()> {
    let v = relay("POST", "/api/chat/shares/weblink", Some(json!({ "id": share }))).await?;
    let url = v["url"].as_str().unwrap_or("");
    if !weblink_ok(url) {
        bail_tr!("sharePage.badWebLink", "ResinCraft Relay sent a dashboard link that doesn't look right, so it wasn't opened.");
    }
    shell::open_url(url)
}

/// Opens a link from a server page (http as well as https) in the browser, once it's checked.
fn open_link(url: &str) -> Result<()> {
    use tauri_plugin_opener::OpenerExt;
    if !link_ok(url) {
        bail_tr!("sharePage.badLink", "{url} isn't an http or https link.", url = url.to_string());
    }
    let app = crate::core::ctx::app().ok_or_else(|| anyhow::anyhow!("Not available without the app window"))?;
    app.opener().open_url(url, None::<&str>).map_err(|e| err_tr!("shell.openLinkFailed", "Couldn't open the link: {error}", error = e.to_string()))
}

pub async fn handle(channel: &str, args: Args) -> Result<Value> {
    let s = |i: usize| args.get::<String>(i);
    match channel {
        "sharePage:get" => get_page(&s(0)?).await,
        "sharePage:save" => save_page(&s(0)?, args.get::<Value>(1)?).await,
        "sharePage:pickImage" => pick_image(&s(0)?, &s(1)?).await,
        "sharePage:newsPost" => news("post", json!({ "id": s(0)?, "title": s(1)?, "body": s(2)?, "image": args.get::<Option<String>>(3)? })).await,
        "sharePage:newsEdit" => news("edit", json!({ "id": s(0)?, "post": s(1)?, "title": s(2)?, "body": s(3)?, "image": args.get::<Option<String>>(4)? })).await,
        "sharePage:newsDelete" => news("delete", json!({ "id": s(0)?, "post": s(1)? })).await,
        "sharePage:publicSet" => public_set(&s(0)?, args.get::<Value>(1)?).await,
        "sharePage:publicList" => {
            let (query, category, sort) = (args.get::<Option<String>>(0)?.unwrap_or_default(), args.get::<Option<String>>(1)?.unwrap_or_default(), args.get::<Option<String>>(2)?.unwrap_or_default());
            public_list(&query, &category, &sort, args.get::<Option<i64>>(3)?.unwrap_or(0)).await
        }
        "sharePage:publicJoin" => json(public_join(&s(0)?).await?),
        "sharePage:report" => report(&s(0)?, &s(1)?, &args.get::<Option<String>>(2)?.unwrap_or_default()).await,
        "sharePage:importPack" => import_pack(&s(0)?, &s(1)?, &args.get::<Option<String>>(2)?.unwrap_or_default()).await,
        "sharePage:webLink" => {
            web_link(&s(0)?).await?;
            done()
        }
        "sharePage:openLink" => {
            open_link(&s(0)?)?;
            done()
        }
        _ => bail!("Unknown channel {channel}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const O: &str = "https://relay.example.org";

    #[test]
    fn plain_parts_only() {
        assert!(plain_part("a41c09e7b2d35f86") && plain_part("img_01-x.webp"));
        assert!(!plain_part("") && !plain_part("..") && !plain_part("a/b") && !plain_part("a..b") && !plain_part("x?y") && !plain_part("."));
        assert!(!plain_part(&"a".repeat(129)));
    }

    #[test]
    fn picture_addresses_stay_on_the_relay() {
        assert_eq!(img_base(O, Some("/api/chat/shares/img/abc123/"), "abc123"), "https://relay.example.org/api/chat/shares/img/abc123/");
        // Anything else the answer says is ignored: the usual path for the share is built instead.
        assert_eq!(img_base(O, Some("https://evil.example/x/"), "abc"), "https://relay.example.org/api/chat/shares/img/abc/");
        assert_eq!(img_base(O, Some("/api/chat/shares/img/../x/"), "abc"), "https://relay.example.org/api/chat/shares/img/abc/");
        assert_eq!(img_base(O, None, "a b"), "https://relay.example.org/api/chat/shares/img/a%20b/");
        let base = img_base(O, None, "abc");
        assert_eq!(img_url(&base, &json!("p1.png")), json!("https://relay.example.org/api/chat/shares/img/abc/p1.png"));
        assert_eq!(img_url(&base, &json!("../secret")), Value::Null);
        assert_eq!(img_url(&base, &Value::Null), Value::Null);
    }

    #[test]
    fn html_pictures_become_absolute() {
        let html = r#"<p><img src="/api/chat/shares/img/abc/1.png" alt=""><img src='/api/chat/shares/img/abc/2.png'><img src="https://cdn.example/3.png"></p>"#;
        let out = absolute_imgs(html, O);
        assert!(out.contains(r#"src="https://relay.example.org/api/chat/shares/img/abc/1.png""#));
        assert!(out.contains("src='https://relay.example.org/api/chat/shares/img/abc/2.png'"));
        assert!(out.contains(r#"src="https://cdn.example/3.png""#));
    }

    #[test]
    fn decorates_a_page_answer() {
        let mut v = json!({
            "img": "/api/chat/shares/img/abc/",
            "page": { "banner": "b.png", "icon": null, "gallery": [{ "img": "g1.png", "caption": "" }], "longHtml": "<img src=\"/api/chat/shares/img/abc/g1.png\">" },
            "news": [{ "image": "n.png", "bodyHtml": "<p>hi</p>" }, { "image": null, "bodyHtml": "" }]
        });
        decorate(&mut v, O, "abc");
        assert_eq!(v["imgBase"], "https://relay.example.org/api/chat/shares/img/abc/");
        assert_eq!(v["page"]["bannerUrl"], "https://relay.example.org/api/chat/shares/img/abc/b.png");
        assert_eq!(v["page"]["iconUrl"], Value::Null);
        assert_eq!(v["page"]["gallery"][0]["url"], "https://relay.example.org/api/chat/shares/img/abc/g1.png");
        assert!(v["page"]["longHtml"].as_str().unwrap().contains("https://relay.example.org/api/chat/shares/img/abc/g1.png"));
        assert_eq!(v["news"][0]["imageUrl"], "https://relay.example.org/api/chat/shares/img/abc/n.png");
        assert_eq!(v["news"][1]["imageUrl"], Value::Null);
    }

    #[test]
    fn only_plain_web_links() {
        assert!(link_ok("https://discord.gg/abc") && link_ok("http://example.org/shop?x=1") && link_ok("HTTPS://Example.org"));
        for bad in ["javascript:alert(1)", "file:///C:/x", "ftp://x.org", "https://", "https://a b.org", "https://user:pw@x.org", "data:text/html,x", "mailto:a@b.c", "//x.org", "https://x.org/\n"] {
            assert!(!link_ok(bad), "{bad}");
        }
        assert!(!link_ok(&format!("https://x.org/{}", "a".repeat(500))));
    }

    #[test]
    fn only_the_relays_dashboard_link() {
        assert!(weblink_ok("https://rscraft.example.org/owner/in/tok123"));
        assert!(!weblink_ok("http://rscraft.example.org/owner/in/tok123"));
        assert!(!weblink_ok("https://rscraft.example.org/owner/tok123"));
        assert!(!weblink_ok("https://x@rscraft.example.org/owner/in/tok"));
        assert!(!weblink_ok("javascript:'https:///owner/in/'"));
        assert!(!weblink_ok(""));
    }

    #[test]
    fn sniffs_pictures_by_their_bytes() {
        assert_eq!(sniff_image(b"\x89PNG\r\n\x1a\n...."), Some("image/png"));
        assert_eq!(sniff_image(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("image/jpeg"));
        assert_eq!(sniff_image(b"GIF89a..."), Some("image/gif"));
        assert_eq!(sniff_image(b"RIFF\0\0\0\0WEBPVP8 "), Some("image/webp"));
        assert_eq!(sniff_image(b"<svg xmlns="), None);
        assert_eq!(sniff_image(b"RIFF\0\0\0\0WAVE"), None);
        assert_eq!(image_max("icon"), Some(2 * 1024 * 1024));
        assert_eq!(image_max("banner"), Some(10 * 1024 * 1024));
        assert_eq!(image_max("news"), Some(10 * 1024 * 1024));
        assert_eq!(image_max("avatar"), None);
    }

    #[test]
    fn tags_as_the_relay_takes_them() {
        let t = |v: &[&str]| clean_tags(&v.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        assert_eq!(t(&["Tech", "  create mod ", "tech", "ÄÖ", "--x--"]), ["tech", "create-mod", "x"]);
        assert_eq!(t(&["a", "b", "c", "d", "e", "f", "g"]).len(), 6);
        assert_eq!(t(&[&"x".repeat(40)])[0].len(), 24);
    }
}
