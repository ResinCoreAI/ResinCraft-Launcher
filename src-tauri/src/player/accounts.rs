//! Microsoft, offline and Resin accounts (a Resin Account is the relay's own account for players without Minecraft:
//! online features only, see `player::resin`).
//! Microsoft sign-in: device-code flow → Xbox Live → XSTS → Minecraft services.
//! Interface used by `game::launch`: keep `LaunchAuth`, `get_launch_auth` and `launch_auth_for` signatures stable.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use anyhow::{bail, Result};
use base64::Engine;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::core::ctx::http;
use crate::core::events::emit;
use crate::core::fsutil::{now_ms, read_json, write_json};
use crate::core::net::{body_of, send_json, status_of, HttpError};
use crate::core::types::{AccountView, DeviceCode, LoginEvent};
use crate::core::{paths, settings};
use crate::{bail_tr, err_tr};

const MS_BASE: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0";
const SCOPE: &str = "XboxLive.signin offline_access";

/// What the game needs to start as a player.
#[derive(Debug, Clone)]
pub struct LaunchAuth {
    /// The accounts.json entry this came from.
    pub account_id: String,
    pub username: String,
    /// Dashed or undashed UUID.
    pub uuid: String,
    pub access_token: String,
    /// "msa" or "legacy" (offline).
    pub user_type: &'static str,
    pub xuid: Option<String>,
}

/// One entry of accounts.json (same format since launcher 0.1).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredAccount {
    #[serde(default)]
    id: String,
    /// "msa" | "bedrock" (a Microsoft account without Java Edition, named after its gamertag) | "offline" | "resin" (a
    /// Resin Account: the relay's own account, for its online features, playing offline; or a Minecraft account signed
    /// in with its Resin sign-in instead of Microsoft, under the Minecraft UUID and name)
    #[serde(rename = "type", default)]
    kind: String,
    #[serde(default)]
    username: String,
    #[serde(default)]
    uuid: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    skin_url: Option<String>,
    #[serde(default)]
    active: bool,
    /// Sealed: "dpapi:…" (Windows), "raw:…", or "enc:…" (launcher 0.1; unreadable here).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    refresh_token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mc_token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mc_token_expires: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    xuid: Option<String>,
    /// Owns Minecraft for Windows (Bedrock), as Minecraft's entitlement service said at the last sign-in. None:
    /// not asked yet (accounts added before ResinCraft asked), or the service didn't answer.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    owns_bedrock: Option<bool>,
    /// A Resin Account: the Minecraft accounts (UUIDs) the player chose to keep apart from it when asked to link them.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    kept_apart: Vec<String>,
    /// A renamed Resin Account: the offline UUID it played under before, kept so its singleplayer worlds still know it
    /// (an offline UUID comes from the name).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    offline_uuid: Option<String>,
    /// Anything else in the file is kept as is.
    #[serde(flatten)]
    extra: Map<String, Value>,
}

// ---------- Token sealing ----------

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

/// Raised when a token was sealed by launcher 0.1, which this version can't open.
#[derive(Debug)]
struct SignedOut;
impl std::fmt::Display for SignedOut {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("This sign-in was saved by an older version of ResinCraft")
    }
}
impl std::error::Error for SignedOut {}

#[cfg(windows)]
mod dpapi {
    use anyhow::{anyhow, Result};
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};

    fn run(data: &[u8], protect: bool) -> Result<Vec<u8>> {
        let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
        let mut output = CRYPT_INTEGER_BLOB::default();
        // SAFETY: `input` borrows `data` for the call; `output` is allocated by Windows and freed with LocalFree.
        unsafe {
            let res = if protect {
                CryptProtectData(&input, PCWSTR::null(), None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output)
            } else {
                CryptUnprotectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output)
            };
            res.map_err(|e| anyhow!("Couldn't {} the saved sign-in: {e}", if protect { "protect" } else { "read" }))?;
            let out = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
            LocalFree(HLOCAL(output.pbData as *mut core::ffi::c_void));
            Ok(out)
        }
    }

    pub fn protect(data: &[u8]) -> Result<Vec<u8>> {
        run(data, true)
    }
    pub fn unprotect(data: &[u8]) -> Result<Vec<u8>> {
        run(data, false)
    }
}

/// Encrypts a token for accounts.json: DPAPI (current Windows user) where available, else base64 in a file only
/// this user can read (see `save`).
pub fn seal(s: &str) -> String {
    #[cfg(windows)]
    if let Ok(enc) = dpapi::protect(s.as_bytes()) {
        return format!("dpapi:{}", B64.encode(enc));
    }
    format!("raw:{}", B64.encode(s.as_bytes()))
}

/// Opens a sealed token. Tokens sealed by launcher 0.1 ("enc:") fail with a sign-in-again error.
pub fn unseal(s: Option<&str>) -> Result<String> {
    let Some(s) = s.filter(|s| !s.is_empty()) else { return Ok(String::new()) };
    if s.starts_with("enc:") {
        return Err(SignedOut.into());
    }
    if let Some(data) = s.strip_prefix("dpapi:") {
        #[cfg(windows)]
        {
            let bytes = dpapi::unprotect(&B64.decode(data)?)?;
            return Ok(String::from_utf8(bytes)?);
        }
        #[cfg(not(windows))]
        {
            let _ = data;
            return Err(SignedOut.into());
        }
    }
    let data = s.get(4..).unwrap_or_default();
    Ok(String::from_utf8_lossy(&B64.decode(data)?).into_owned())
}

fn is_unreadable(s: Option<&str>) -> bool {
    s.is_some_and(|s| s.starts_with("enc:") || (cfg!(not(windows)) && s.starts_with("dpapi:")))
}

fn sign_in_again(acc: &StoredAccount) -> anyhow::Error {
    err_tr!(
        "accounts.signInAgain",
        "Please sign in to {name} again: add your Microsoft account under Accounts (this replaces the old entry). \
         Sign-ins saved by the previous version of ResinCraft can't be read by this one.",
        name = acc.username
    )
}

// ---------- Storage ----------

async fn load() -> Vec<StoredAccount> {
    read_json(&paths::accounts_file()).await.unwrap_or_default()
}

async fn save(list: &[StoredAccount]) -> Result<()> {
    write_json(&paths::accounts_file(), list).await?;
    // macOS and Linux have no DPAPI, so the tokens are only encoded: keep the file to this user.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = tokio::fs::set_permissions(paths::accounts_file(), std::fs::Permissions::from_mode(0o600)).await;
    }
    Ok(())
}

fn view(a: &StoredAccount) -> AccountView {
    AccountView {
        id: a.id.clone(),
        kind: a.kind.clone(),
        username: a.username.clone(),
        uuid: a.uuid.clone(),
        skin_url: a.skin_url.clone(),
        active: a.active,
        kept_apart: a.kept_apart.clone(),
    }
}

/// A Microsoft account in ResinCraft as Bedrock's account check sees it: its Xbox user ID when known.
#[derive(Debug, Clone, PartialEq)]
pub struct XboxIdentity {
    pub id: String,
    /// "msa" or "bedrock".
    pub kind: String,
    /// The Minecraft name (msa) or the gamertag (bedrock).
    pub username: String,
    pub xuid: Option<String>,
    /// Owns Minecraft for Windows; None when not known.
    pub owns_bedrock: Option<bool>,
}

fn identity(a: &StoredAccount) -> XboxIdentity {
    XboxIdentity {
        id: a.id.clone(),
        kind: a.kind.clone(),
        username: a.username.clone(),
        xuid: a.xuid.clone().filter(|x| !x.trim().is_empty()),
        owns_bedrock: a.owns_bedrock,
    }
}

/// The Microsoft and Bedrock accounts, with their Xbox user IDs and whether they own Bedrock (offline profiles
/// have neither). An account that doesn't know them yet (added before ResinCraft kept them) signs in again
/// quietly, the way starting Java does, to learn them; if that fails it stays unknown.
pub async fn xbox_identities() -> Vec<XboxIdentity> {
    let mut out = Vec::new();
    for a in load().await.into_iter().filter(|a| a.kind == "msa" || a.kind == "bedrock") {
        let a = if (a.xuid.is_none() || a.owns_bedrock.is_none()) && !is_unreadable(a.refresh_token.as_deref()) {
            refresh(&a).await.unwrap_or(a)
        } else {
            a
        };
        out.push(identity(&a));
    }
    out
}

pub async fn list_accounts() -> Result<Vec<AccountView>> {
    Ok(load().await.iter().map(view).collect())
}

pub async fn set_active_account(id: &str) -> Result<()> {
    let mut list = load().await;
    for a in &mut list {
        a.active = a.id == id;
    }
    save(&list).await
}

pub async fn remove_account(id: &str) -> Result<()> {
    let mut list: Vec<StoredAccount> = load().await.into_iter().filter(|a| a.id != id).collect();
    if !list.is_empty() && !list.iter().any(|a| a.active) {
        list[0].active = true;
    }
    save(&list).await
}

async fn upsert(mut acc: StoredAccount) -> Result<StoredAccount> {
    let key = |u: &str| u.replace('-', "").to_ascii_lowercase();
    let loaded = load().await;
    // A Microsoft sign-in replaces that Minecraft account's Resin sign-in on this PC (and its relay session, which
    // would otherwise be used for both: the Microsoft account signs in to the relay afresh).
    let resin_signin = acc.kind == "msa" && loaded.iter().any(|a| a.kind == "resin" && key(&a.uuid) == key(&acc.uuid));
    let mut list: Vec<StoredAccount> = loaded.into_iter().filter(|a| (a.uuid != acc.uuid || a.kind != acc.kind) && !(resin_signin && a.kind == "resin" && key(&a.uuid) == key(&acc.uuid))).collect();
    if resin_signin {
        crate::server::relay::keep_session(&acc.uuid, None).await;
    }
    for a in &mut list {
        a.active = false;
    }
    acc.active = true;
    list.insert(0, acc.clone());
    save(&list).await?;
    Ok(acc)
}

// ---------- Microsoft / Xbox / Minecraft ----------

async fn client_id() -> Result<String> {
    let id = settings::ms_client_id().await;
    if id.is_empty() {
        bail_tr!("accounts.noClientId", "Microsoft sign-in isn't set up in this build of ResinCraft.");
    }
    Ok(id)
}

/// POSTs a form to the Microsoft identity endpoint. OAuth errors (400 with `error`) come back as JSON, not as Err.
async fn ms_form(path: &str, body: &[(&str, &str)]) -> Result<Value> {
    let form = body.iter().map(|(k, v)| format!("{}={}", urlencoding::encode(k), urlencoding::encode(v))).collect::<Vec<_>>().join("&");
    let res = http()
        .post(format!("{MS_BASE}/{path}"))
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("Accept", "application/json")
        .body(form)
        .send()
        .await?;
    let status = res.status();
    let text = res.text().await?;
    let parsed: Option<Value> = serde_json::from_str(&text).ok();
    let has_error = parsed.as_ref().is_some_and(|v| v.get("error").is_some_and(|e| !e.is_null()));
    if !status.is_success() && !has_error {
        return Err(HttpError { status: status.as_u16(), url: path.to_string(), body: String::new() }.into());
    }
    parsed.ok_or_else(|| err_tr!("accounts.badResponse", "Unexpected response from Microsoft sign-in"))
}

fn s<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v.get(key).and_then(Value::as_str)
}

fn xsts_error(code: &str) -> Option<anyhow::Error> {
    Some(match code {
        "2148916227" => err_tr!("accounts.xbox.banned", "This Xbox account is banned."),
        "2148916233" => err_tr!("accounts.xbox.noProfile", "This Microsoft account doesn't have an Xbox profile yet. Sign in once at xbox.com, then try again."),
        "2148916235" => err_tr!("accounts.xbox.country", "Xbox Live isn't available in this account's country."),
        "2148916236" | "2148916237" => err_tr!("accounts.xbox.adultCheck", "This account needs adult verification on xbox.com (South Korea)."),
        "2148916238" => err_tr!("accounts.xbox.child", "This is a child account. An adult needs to add it to a Microsoft Family group first."),
        _ => return None,
    })
}

#[derive(Deserialize)]
struct XuiClaim {
    uhs: String,
    #[serde(default)]
    xid: Option<String>,
    /// The Xbox gamertag (only in tokens for http://xboxlive.com).
    #[serde(default)]
    gtg: Option<String>,
}
#[derive(Deserialize)]
struct DisplayClaims {
    xui: Vec<XuiClaim>,
}
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct XboxToken {
    token: String,
    display_claims: DisplayClaims,
}
#[derive(Deserialize)]
struct McLogin {
    access_token: String,
    expires_in: i64,
}
#[derive(Deserialize)]
struct Skin {
    url: String,
    state: String,
}
#[derive(Deserialize)]
struct Profile {
    id: String,
    name: String,
    #[serde(default)]
    skins: Vec<Skin>,
}

struct McLoginResult {
    /// Owns Minecraft: Java Edition; false makes a Bedrock profile.
    java: bool,
    username: String,
    uuid: String,
    skin_url: Option<String>,
    mc_token: String,
    mc_token_expires: i64,
    xuid: Option<String>,
    owns_bedrock: Option<bool>,
}

#[derive(Deserialize)]
struct Entitlements {
    #[serde(default)]
    items: Vec<Entitlement>,
}
#[derive(Deserialize)]
struct Entitlement {
    #[serde(default)]
    name: String,
}

/// Whether Minecraft's entitlement list includes Bedrock for Windows (bought alone, with Java Edition since June
/// 2022, or in a bundle).
fn owns_bedrock(list: &Entitlements) -> bool {
    list.items.iter().any(|e| e.name == "product_minecraft_bedrock" || e.name == "game_minecraft_bedrock")
}

/// Asks Minecraft's entitlement service what the account owns. None when it doesn't answer.
async fn bedrock_entitlement(mc_token: &str) -> Option<bool> {
    let list: Entitlements = send_json(http().get("https://api.minecraftservices.com/entitlements/mcstore").bearer_auth(mc_token)).await.ok()?;
    Some(owns_bedrock(&list))
}

async fn minecraft_login(ms_access_token: &str) -> Result<McLoginResult> {
    let xbl: XboxToken = send_json(http().post("https://user.auth.xboxlive.com/user/authenticate").json(&json!({
        "Properties": { "AuthMethod": "RPS", "SiteName": "user.auth.xboxlive.com", "RpsTicket": format!("d={ms_access_token}") },
        "RelyingParty": "http://auth.xboxlive.com",
        "TokenType": "JWT"
    })))
    .await?;

    let xsts: XboxToken = match send_json(http().post("https://xsts.auth.xboxlive.com/xsts/authorize").json(&json!({
        "Properties": { "SandboxId": "RETAIL", "UserTokens": [xbl.token] },
        "RelyingParty": "rp://api.minecraftservices.com/",
        "TokenType": "JWT"
    })))
    .await
    {
        Ok(x) => x,
        Err(e) => {
            static XERR: OnceLock<Regex> = OnceLock::new();
            let re = XERR.get_or_init(|| Regex::new(r#""XErr"\s*:\s*(\d+)"#).unwrap());
            let code = body_of(&e).and_then(|b| re.captures(b)).map(|c| c[1].to_string());
            match code.as_deref().and_then(xsts_error) {
                Some(err) => return Err(err),
                None => bail_tr!("accounts.xbox.failed", "Xbox sign-in failed: {error}", error = e.to_string()),
            }
        }
    };
    let claim = xsts.display_claims.xui.first().ok_or_else(|| err_tr!("accounts.xbox.failed", "Xbox sign-in failed: {error}", error = "no user claims"))?;

    let mc: McLogin = match send_json(
        http().post("https://api.minecraftservices.com/authentication/login_with_xbox").json(&json!({ "identityToken": format!("XBL3.0 x={};{}", claim.uhs, xsts.token) })),
    )
    .await
    {
        Ok(m) => m,
        Err(e) if status_of(&e) == Some(403) => {
            bail_tr!(
                "accounts.clientRejected",
                "Minecraft rejected this app's Client ID. New Azure apps must be approved by Mojang before they can sign in to Minecraft."
            )
        }
        Err(e) => return Err(e),
    };

    // The profile and the Bedrock entitlement need only the Minecraft token, so they're asked for together: one
    // round trip less on every sign-in, and a Play whose token ran out waits that much less.
    let (profile, owns_bedrock) = tokio::join!(
        send_json::<Profile>(http().get("https://api.minecraftservices.com/minecraft/profile").bearer_auth(&mc.access_token)),
        bedrock_entitlement(&mc.access_token)
    );
    let profile: Profile = match profile {
        Ok(p) => p,
        // No Java Edition: a Bedrock profile, named after the Xbox gamertag.
        Err(e) if status_of(&e) == Some(404) => {
            let (gamertag, xuid) = xbox_identity(&xbl.token).await?;
            return Ok(McLoginResult {
                java: false,
                username: gamertag,
                uuid: xuid.clone(),
                skin_url: None,
                mc_token: mc.access_token,
                mc_token_expires: now_ms() + mc.expires_in * 1000,
                xuid: Some(xuid),
                owns_bedrock,
            });
        }
        Err(e) => return Err(e),
    };
    // The Minecraft token's claims carry no Xbox user ID: Xbox Live's own token does. Both are best effort here, so
    // a hiccup doesn't stop a Java sign-in.
    let xuid = match claim.xid.clone() {
        Some(x) => Some(x),
        None => xbox_identity(&xbl.token).await.ok().map(|(_, xuid)| xuid),
    };

    Ok(McLoginResult {
        java: true,
        username: profile.name,
        uuid: profile.id,
        skin_url: profile.skins.into_iter().find(|s| s.state == "ACTIVE").map(|s| https_texture(&s.url)),
        mc_token: mc.access_token,
        mc_token_expires: now_ms() + mc.expires_in * 1000,
        xuid,
        owns_bedrock,
    })
}

/// The Xbox gamertag and XUID, from an XSTS token for Xbox Live itself.
async fn xbox_identity(xbl_token: &str) -> Result<(String, String)> {
    let xsts: XboxToken = send_json(http().post("https://xsts.auth.xboxlive.com/xsts/authorize").json(&json!({
        "Properties": { "SandboxId": "RETAIL", "UserTokens": [xbl_token] },
        "RelyingParty": "http://xboxlive.com",
        "TokenType": "JWT"
    })))
    .await
    .map_err(|e| err_tr!("accounts.xbox.failed", "Xbox sign-in failed: {error}", error = e.to_string()))?;
    let claim = xsts.display_claims.xui.into_iter().next();
    let xuid = claim.as_ref().and_then(|c| c.xid.clone()).ok_or_else(|| err_tr!("accounts.xbox.failed", "Xbox sign-in failed: {error}", error = "no Xbox user ID"))?;
    let gamertag = claim.and_then(|c| c.gtg).filter(|g| !g.trim().is_empty()).unwrap_or_else(|| format!("Xbox {}", &xuid[xuid.len().saturating_sub(4)..]));
    Ok((gamertag, xuid))
}

/// "msa" for an account with Java Edition, "bedrock" for one without.
fn kind_of(mc: &McLoginResult) -> String {
    if mc.java { "msa" } else { "bedrock" }.into()
}

/// The running device-code poller's cancel flag.
static LOGIN_ABORT: Mutex<Option<Arc<AtomicBool>>> = Mutex::new(None);

/// Starts the device-code flow; the result arrives later as a `login` event.
pub async fn begin_microsoft_login() -> Result<DeviceCode> {
    let abort = Arc::new(AtomicBool::new(false));
    if let Some(old) = LOGIN_ABORT.lock().unwrap().replace(abort.clone()) {
        old.store(true, Ordering::SeqCst);
    }
    let client = client_id().await?;
    let dc = ms_form("devicecode", &[("client_id", &client), ("scope", SCOPE)]).await?;
    let Some(device_code) = s(&dc, "device_code").map(String::from) else {
        match s(&dc, "error_description") {
            Some(desc) => bail!("{desc}"),
            None => bail_tr!("accounts.loginNoStart", "Microsoft sign-in could not start"),
        }
    };
    let expires_in = dc.get("expires_in").and_then(Value::as_u64).unwrap_or(0);
    let interval = dc.get("interval").and_then(Value::as_u64).filter(|i| *i > 0).unwrap_or(5);

    let poll_abort = abort.clone();
    tokio::spawn(async move {
        let abort = poll_abort;
        let result = poll_device_code(&client, &device_code, interval, expires_in, &abort).await;
        if abort.load(Ordering::SeqCst) {
            return;
        }
        report_login(result);
    });

    Ok(DeviceCode {
        user_code: s(&dc, "user_code").unwrap_or_default().to_string(),
        verification_uri: s(&dc, "verification_uri").unwrap_or_default().to_string(),
        expires_in,
    })
}

/// Polls the token endpoint until the user finishes in the browser. Ok(None) means cancelled.
async fn poll_device_code(client: &str, device_code: &str, interval_s: u64, expires_in: u64, abort: &AtomicBool) -> Result<Option<StoredAccount>> {
    let mut interval = Duration::from_secs(interval_s);
    let deadline = std::time::Instant::now() + Duration::from_secs(expires_in);
    while std::time::Instant::now() < deadline {
        tokio::time::sleep(interval).await;
        if abort.load(Ordering::SeqCst) {
            return Ok(None);
        }
        let tok = ms_form(
            "token",
            &[("grant_type", "urn:ietf:params:oauth:grant-type:device_code"), ("client_id", client), ("device_code", device_code)],
        )
        .await?;
        match s(&tok, "error") {
            Some("authorization_pending") => continue,
            Some("slow_down") => {
                interval += Duration::from_secs(5);
                continue;
            }
            Some("authorization_declined") => bail_tr!("accounts.loginCancelled", "Sign-in was cancelled in the browser."),
            _ => {}
        }
        return finish_login(&tok, abort).await;
    }
    bail_tr!("accounts.codeExpired", "The sign-in code expired. Please try again.")
}

/// Microsoft's answer with tokens -> Xbox -> Minecraft -> a saved account. Ok(None) means cancelled meanwhile.
async fn finish_login(tok: &Value, abort: &AtomicBool) -> Result<Option<StoredAccount>> {
    let access = s(tok, "access_token").filter(|t| !t.is_empty());
    let Some(access) = access.filter(|_| tok.get("error").map_or(true, Value::is_null)) else {
        match s(tok, "error_description") {
            Some(desc) => bail!("{desc}"),
            None => bail_tr!("accounts.loginFailed", "Microsoft sign-in failed"),
        }
    };
    let mc = minecraft_login(access).await?;
    if abort.load(Ordering::SeqCst) {
        return Ok(None);
    }
    let acc = upsert(StoredAccount {
        id: uuid::Uuid::new_v4().to_string(),
        kind: kind_of(&mc),
        username: mc.username,
        uuid: mc.uuid,
        skin_url: mc.skin_url,
        active: true,
        refresh_token: Some(seal(s(tok, "refresh_token").unwrap_or_default())),
        mc_token: Some(seal(&mc.mc_token)),
        mc_token_expires: Some(mc.mc_token_expires),
        xuid: mc.xuid,
        owns_bedrock: mc.owns_bedrock,
        kept_apart: Vec::new(),
        offline_uuid: None,
        extra: Map::new(),
    })
    .await?;
    Ok(Some(acc))
}

/// Tells the Accounts page how a sign-in ended (nothing when it was cancelled).
fn report_login(result: Result<Option<StoredAccount>>) {
    match result {
        Ok(Some(acc)) => emit("login", LoginEvent { state: "success", account: Some(view(&acc)), error: None, error_text: None }),
        Ok(None) => {}
        Err(e) => {
            let error_text = crate::core::text::text_of(&e).cloned();
            emit("login", LoginEvent { state: "error", account: None, error: Some(e.to_string()), error_text })
        }
    }
}

// ---------- Sign-in window ----------

/// Microsoft's redirect address for desktop apps. The Azure app registration lists it under Authentication ->
/// "Mobile and desktop applications"; Microsoft only sends the sign-in back to an address listed there.
const NATIVE_REDIRECT: &str = "https://login.microsoftonline.com/common/oauth2/nativeclient";
const LOGIN_WINDOW: &str = "microsoft-login";

/// A one-time PKCE pair: the secret this sign-in keeps, and its SHA-256 that goes to Microsoft first.
fn pkce() -> (String, String) {
    use sha2::{Digest, Sha256};
    let verifier = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
    let challenge = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    (verifier, challenge)
}

/// The authorize page: always shows Microsoft's account picker (`prompt=select_account`).
fn authorize_url(client: &str, challenge: &str, state: &str) -> String {
    let enc = |v: &str| urlencoding::encode(v).into_owned();
    format!(
        "{MS_BASE}/authorize?client_id={}&response_type=code&redirect_uri={}&scope={}&code_challenge={}&code_challenge_method=S256&prompt=select_account&state={}",
        enc(client),
        enc(NATIVE_REDIRECT),
        enc(SCOPE),
        enc(challenge),
        enc(state)
    )
}

/// What came back to the redirect address: the code, or Microsoft's reason.
fn redirect_result(url: &str, state: &str) -> Result<String> {
    let query = url.split_once('?').map(|(_, q)| q).unwrap_or_default();
    let get = |key: &str| {
        query.split('&').find_map(|kv| {
            let (k, v) = kv.split_once('=').unwrap_or((kv, ""));
            (k == key).then(|| urlencoding::decode(&v.replace('+', " ")).map(|c| c.into_owned()).unwrap_or_default())
        })
    };
    if let Some(err) = get("error") {
        if err == "access_denied" {
            bail_tr!("accounts.loginCancelled", "Sign-in was cancelled in the browser.");
        }
        let desc = get("error_description").unwrap_or(err);
        bail!("{desc}");
    }
    if get("state").as_deref() != Some(state) {
        bail_tr!("accounts.loginFailed", "Microsoft sign-in failed");
    }
    get("code").filter(|c| !c.is_empty()).ok_or_else(|| err_tr!("accounts.loginFailed", "Microsoft sign-in failed"))
}

/// Whether Microsoft accepts the redirect address for this app: it has to be listed in the Azure app registration
/// (Authentication -> Mobile and desktop applications). Unsure (offline, an unexpected page) counts as yes.
async fn redirect_accepted(url: &str) -> bool {
    let Ok(res) = http().get(url).send().await else { return true };
    let Ok(body) = res.text().await else { return true };
    !(body.contains("redirect_uri&#39; is not valid") || body.contains("redirect_uri' is not valid"))
}

fn close_login_window() {
    use tauri::Manager;
    if let Some(w) = crate::core::ctx::app().and_then(|a| a.get_webview_window(LOGIN_WINDOW)) {
        let _ = w.close();
    }
}

/// Signs in on Microsoft's own page, in a private ResinCraft window (no saved browser sign-in, so Microsoft asks
/// which account to use). The result arrives later as a `login` event, like the code sign-in. Ok(false): this
/// app's registration doesn't allow the window yet, so the caller uses the code sign-in instead.
pub async fn begin_microsoft_window_login() -> Result<bool> {
    use tauri::{WebviewUrl, WebviewWindowBuilder, WindowEvent};
    let abort = Arc::new(AtomicBool::new(false));
    if let Some(old) = LOGIN_ABORT.lock().unwrap().replace(abort.clone()) {
        old.store(true, Ordering::SeqCst);
    }
    close_login_window();
    let client = client_id().await?;
    let (verifier, challenge) = pkce();
    let state = uuid::Uuid::new_v4().simple().to_string();
    let url = authorize_url(&client, &challenge, &state);
    if !redirect_accepted(&url).await {
        return Ok(false);
    }
    let app = crate::core::ctx::app().ok_or_else(|| anyhow::anyhow!("Not available without the app window"))?;

    // The first answer wins: the redirect (code or error), or the window being closed.
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<Result<String>>>();
    let tx = Arc::new(Mutex::new(Some(tx)));
    let nav_tx = tx.clone();
    let builder = WebviewWindowBuilder::new(app, LOGIN_WINDOW, WebviewUrl::External(url.parse()?));
    #[cfg(windows)]
    let builder = builder.additional_browser_args(crate::webview::BROWSER_ARGS);
    let window = builder
        .title(crate::tr!("accounts.loginWindow", "Sign in with Microsoft").to_string())
        .inner_size(500.0, 680.0)
        .center()
        .incognito(true)
        .on_navigation(move |u| {
            if !u.as_str().starts_with(NATIVE_REDIRECT) {
                return true;
            }
            if let Some(tx) = nav_tx.lock().unwrap().take() {
                let _ = tx.send(Some(redirect_result(u.as_str(), &state)));
            }
            false
        })
        .build()?;
    window.on_window_event(move |e| {
        if matches!(e, WindowEvent::Destroyed) {
            if let Some(tx) = tx.lock().unwrap().take() {
                let _ = tx.send(None);
            }
        }
    });

    tokio::spawn(async move {
        let result = async {
            let code = match rx.await {
                Ok(Some(code)) => code?,
                // Closed before finishing.
                _ if abort.load(Ordering::SeqCst) => return Ok(None),
                _ => bail_tr!("accounts.loginWindowClosed", "The sign-in window was closed before you finished."),
            };
            close_login_window();
            let tok = ms_form(
                "token",
                &[
                    ("grant_type", "authorization_code"),
                    ("client_id", &client),
                    ("code", &code),
                    ("redirect_uri", NATIVE_REDIRECT),
                    ("code_verifier", &verifier),
                    ("scope", SCOPE),
                ],
            )
            .await?;
            finish_login(&tok, &abort).await
        }
        .await;
        close_login_window();
        if !abort.load(Ordering::SeqCst) {
            report_login(result);
        }
    });
    Ok(true)
}

pub fn cancel_microsoft_login() {
    if let Some(abort) = LOGIN_ABORT.lock().unwrap().as_ref() {
        abort.store(true, Ordering::SeqCst);
    }
    close_login_window();
}

async fn refresh(acc: &StoredAccount) -> Result<StoredAccount> {
    let refresh_token = unseal(acc.refresh_token.as_deref()).map_err(|_| sign_in_again(acc))?;
    let client = client_id().await?;
    let tok = ms_form("token", &[("grant_type", "refresh_token"), ("client_id", &client), ("refresh_token", &refresh_token), ("scope", SCOPE)]).await?;
    let Some(access) = s(&tok, "access_token").filter(|t| !t.is_empty()) else {
        bail_tr!(
            "accounts.sessionExpired",
            "Your Microsoft session expired. Remove and re-add {name}. ({reason})",
            name = acc.username,
            reason = s(&tok, "error_description").unwrap_or("no token")
        );
    };
    let mc = minecraft_login(access).await?;
    // A Bedrock profile becomes a Java one once the account owns Java Edition.
    let updated = StoredAccount {
        kind: kind_of(&mc),
        username: mc.username,
        uuid: mc.uuid,
        skin_url: mc.skin_url,
        mc_token: Some(seal(&mc.mc_token)),
        mc_token_expires: Some(mc.mc_token_expires),
        // A hiccup at this sign-in doesn't forget what an earlier one learnt.
        xuid: mc.xuid.or_else(|| acc.xuid.clone()),
        owns_bedrock: mc.owns_bedrock.or(acc.owns_bedrock),
        refresh_token: match s(&tok, "refresh_token").filter(|t| !t.is_empty()) {
            Some(t) => Some(seal(t)),
            None => acc.refresh_token.clone(),
        },
        ..acc.clone()
    };
    let list: Vec<StoredAccount> = load().await.into_iter().map(|a| if a.id == acc.id { updated.clone() } else { a }).collect();
    save(&list).await?;
    Ok(updated)
}

// ---------- Offline ----------

/// Same scheme Java's UUID.nameUUIDFromBytes uses, so servers in offline mode agree with us.
pub fn offline_uuid(name: &str) -> String {
    use md5::{Digest, Md5};
    let mut b: [u8; 16] = Md5::digest(format!("OfflinePlayer:{name}").as_bytes()).into();
    b[6] = (b[6] & 0x0f) | 0x30;
    b[8] = (b[8] & 0x3f) | 0x80;
    uuid::Uuid::from_bytes(b).hyphenated().to_string()
}

pub async fn add_offline_account(username: &str) -> Result<AccountView> {
    let name = username.trim();
    static NAME: OnceLock<Regex> = OnceLock::new();
    if !NAME.get_or_init(|| Regex::new("^[A-Za-z0-9_]{3,16}$").unwrap()).is_match(name) {
        bail_tr!("accounts.badUsername", "Usernames are 3–16 characters: letters, numbers and _");
    }
    // Offline profiles don't need a Microsoft account first (the owner's choice).
    let acc = upsert(StoredAccount {
        id: uuid::Uuid::new_v4().to_string(),
        kind: "offline".into(),
        username: name.to_string(),
        uuid: offline_uuid(name),
        active: true,
        ..Default::default()
    })
    .await?;
    Ok(view(&acc))
}

// ---------- Launch ----------

/// The active account's credentials, refreshing the Minecraft token if it's about to expire.
pub async fn get_launch_auth() -> Result<LaunchAuth> {
    launch_auth_for(None).await
}

/// Credentials for one account (`None`: the active one). Picking an account here doesn't make it the active one.
/// How a Resin Account (or a Minecraft account's Resin sign-in) starts the game: like an offline profile, under its
/// name and that name's offline UUID (not the relay's UUID, which only its online features use).
fn resin_launch(acc: StoredAccount) -> LaunchAuth {
    let uuid = acc.offline_uuid.clone().filter(|u| !u.is_empty()).unwrap_or_else(|| offline_uuid(&acc.username));
    LaunchAuth { account_id: acc.id, username: acc.username, uuid, access_token: "0".into(), user_type: "legacy", xuid: None }
}

pub async fn launch_auth_for(id: Option<&str>) -> Result<LaunchAuth> {
    let list = load().await;
    let picked = match id {
        Some(id) => list.iter().find(|a| a.id == id),
        None => list.iter().find(|a| a.active).or_else(|| list.first()),
    };
    let Some(acc) = picked.cloned() else {
        if id.is_some() {
            bail_tr!("accounts.gone", "This account isn't signed in any more. It may have been removed.");
        }
        bail_tr!("accounts.signInFirst", "Sign in with your Microsoft account before playing.");
    };
    // A Resin Account (or a Minecraft account's Resin sign-in) plays like an offline profile: under its name and the
    // offline UUID of that name, never its relay UUID (online features keep that one).
    if acc.kind == "resin" {
        return Ok(resin_launch(acc));
    }
    if acc.kind == "offline" {
        return Ok(LaunchAuth { account_id: acc.id, username: acc.username, uuid: acc.uuid, access_token: "0".into(), user_type: "legacy", xuid: None });
    }
    // Signing in again notices a Java Edition bought since; still none, and Java can't start.
    let acc = if acc.kind == "bedrock" { refresh(&acc).await? } else { acc };
    if acc.kind == "bedrock" {
        bail_tr!(
            "accounts.bedrockOnly",
            "{name} is a Bedrock profile: this Microsoft account doesn't own Minecraft: Java Edition. Play Bedrock from the Bedrock page, or switch to another account in Accounts.",
            name = acc.username
        );
    }
    let (acc, access_token) = fresh_token(acc, false).await?;
    Ok(LaunchAuth { account_id: acc.id, username: acc.username, uuid: acc.uuid, access_token, user_type: "msa", xuid: acc.xuid })
}

/// Opens a Microsoft account's Minecraft token, refreshing it first when it's about to expire (or when `force`d).
async fn fresh_token(acc: StoredAccount, force: bool) -> Result<(StoredAccount, String)> {
    renewed(acc, force, 5 * 60_000).await
}

/// Like `fresh_token`, renewing a token with less than `within_ms` left.
async fn renewed(mut acc: StoredAccount, force: bool, within_ms: i64) -> Result<(StoredAccount, String)> {
    // Tokens sealed by launcher 0.1 can't be opened here: the account is effectively signed out.
    if is_unreadable(acc.mc_token.as_deref()) || is_unreadable(acc.refresh_token.as_deref()) {
        return Err(sign_in_again(&acc));
    }
    if force || expires_within(&acc, within_ms) {
        // One renewal per account at a time: Play and the background renewal (`keep_token_fresh`) don't both sign in,
        // and the second finds the token the first saved.
        let turn = REFRESHING.lock().unwrap().entry(acc.id.clone()).or_default().clone();
        let _turn = turn.lock().await;
        if let Some(saved) = load().await.into_iter().find(|a| a.id == acc.id) {
            acc = saved;
        }
        if force || expires_within(&acc, within_ms) {
            acc = refresh(&acc).await?;
        }
    }
    let token = unseal(acc.mc_token.as_deref()).map_err(|_| sign_in_again(&acc))?;
    Ok((acc, token))
}

static REFRESHING: std::sync::LazyLock<Mutex<std::collections::HashMap<String, Arc<tokio::sync::Mutex<()>>>>> =
    std::sync::LazyLock::new(Default::default);

fn expires_within(acc: &StoredAccount, ms: i64) -> bool {
    acc.mc_token_expires.map_or(true, |exp| exp - now_ms() < ms)
}

/// How long before its token runs out the active account signs in again by itself (a Minecraft token lasts a day).
const RENEW_BEFORE_MS: i64 = 3 * 60 * 60_000;

/// Keeps the active Microsoft account's Minecraft token fresh in the background: soon after the launcher starts and
/// then every half hour, a token with less than three hours left is renewed. Play then starts with a valid token
/// instead of first signing in to Microsoft, Xbox Live (twice) and Minecraft, five to seven requests one after another,
/// which the first Play of each day used to wait for. Quiet: a renewal that fails (offline, a revoked sign-in) is left
/// to Play, which says what's wrong.
pub fn keep_token_fresh() {
    tauri::async_runtime::spawn(async {
        tokio::time::sleep(Duration::from_secs(20)).await;
        loop {
            let list = load().await;
            if let Some(acc) = list.iter().find(|a| a.active).or_else(|| list.first()) {
                if acc.kind == "msa" && expires_within(acc, RENEW_BEFORE_MS) {
                    let _ = renewed(acc.clone(), false, RENEW_BEFORE_MS).await;
                }
            }
            tokio::time::sleep(Duration::from_secs(30 * 60)).await;
        }
    });
}

// ---------- ResinCraft Relay (see `server::relay`) ----------

/// A signed-in Microsoft account, for signing in to ResinCraft Relay.
#[derive(Debug, Clone)]
pub struct MicrosoftAccount {
    pub id: String,
    pub uuid: String,
    pub username: String,
    /// A Resin Account (the relay's own account, no Minecraft): it has a relay session but no Minecraft token, so the
    /// relay can't be signed in to again without its password (`player::resin`).
    pub resin: bool,
}

/// A Microsoft account with a readable sign-in, or a Resin Account: the accounts that can use the relay.
fn relay_capable(a: &StoredAccount) -> bool {
    (a.kind == "msa" && !is_unreadable(a.refresh_token.as_deref())) || a.kind == "resin"
}

fn relay_view(a: &StoredAccount) -> MicrosoftAccount {
    MicrosoftAccount { id: a.id.clone(), uuid: a.uuid.clone(), username: a.username.clone(), resin: a.kind == "resin" }
}

/// The account the relay uses: `preferred` (a UUID, the account a server's name belongs to) while it's still signed
/// in, else the active account if it's a Microsoft account or a Resin Account, else the first Microsoft account (a
/// Resin Account that isn't in use is never picked for someone else).
pub async fn microsoft_account(preferred: Option<&str>) -> Option<MicrosoftAccount> {
    let list: Vec<StoredAccount> = load().await.into_iter().filter(relay_capable).collect();
    let same = |a: &&StoredAccount, uuid: &str| a.uuid.replace('-', "").eq_ignore_ascii_case(&uuid.replace('-', ""));
    let acc = preferred
        .and_then(|p| list.iter().find(|a| same(a, p)))
        .or_else(|| list.iter().find(|a| a.active))
        .or_else(|| list.iter().find(|a| a.kind == "msa"))?;
    Some(relay_view(acc))
}

/// The account the player is using now, only when it's a Microsoft account. Unlike `microsoft_account`, an offline
/// or Bedrock account being used doesn't fall back to another Microsoft account on this PC: for things that belong to
/// the player in front of the launcher (the relay Admin page), not to the PC.
/// A Resin Account in use counts too (`resin`): friends, chat and the rest are its own.
pub async fn active_microsoft_account() -> Option<MicrosoftAccount> {
    let list = load().await;
    let acc = list.iter().find(|a| a.active).or_else(|| list.first())?;
    relay_capable(acc).then(|| relay_view(acc))
}

/// Every signed-in Microsoft account, and the Resin Accounts on this PC (`resin`).
pub async fn microsoft_accounts() -> Vec<MicrosoftAccount> {
    load().await.iter().filter(|a| relay_capable(a)).map(relay_view).collect()
}

/// A fresh Minecraft services token for a Microsoft account (`force`: refresh even if it looks valid).
pub async fn microsoft_token(id: &str, force: bool) -> Result<String> {
    minecraft_token(id, force).await
}

// ---------- Profile changes (see `player::profile`) ----------

/// A Minecraft services token for one Microsoft account. `force` refreshes even if the saved one looks valid
/// (used after a 401).
pub(super) async fn minecraft_token(id: &str, force: bool) -> Result<String> {
    let Some(acc) = load().await.into_iter().find(|a| a.id == id) else {
        bail_tr!("accounts.gone", "This account isn't signed in any more. It may have been removed.");
    };
    if acc.kind == "bedrock" {
        bail_tr!("accounts.bedrockNoProfile", "Bedrock profiles have no Java Edition skin, cape or name to change. Change your Bedrock look in the game.");
    }
    if acc.kind == "resin" {
        bail_tr!("resinAcc.noProfile", "Resin Accounts have no Minecraft skin, cape or name. Sign in with a Microsoft account that owns Minecraft to change those.");
    }
    if acc.kind != "msa" {
        bail_tr!("accounts.offlineNoProfile", "Offline profiles can't change skins, capes or names. Sign in with Microsoft to do that.");
    }
    Ok(fresh_token(acc, force).await?.1)
}

/// Saves a changed name or skin into accounts.json so the sidebar avatar and the next launch use it.
pub(super) async fn sync_profile(id: &str, username: &str, skin_url: Option<String>) -> Result<()> {
    let mut list = load().await;
    let Some(acc) = list.iter_mut().find(|a| a.id == id) else { return Ok(()) };
    if acc.username == username && acc.skin_url == skin_url {
        return Ok(());
    }
    acc.username = username.to_string();
    acc.skin_url = skin_url;
    save(&list).await
}

/// Mojang hands out texture links as plain http; the window's content policy only loads https images.
pub(super) fn https_texture(url: &str) -> String {
    match url.strip_prefix("http://") {
        Some(rest) if rest.starts_with("textures.minecraft.net/") => format!("https://{rest}"),
        _ => url.to_string(),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn resin_accounts_play_offline_under_their_name() {
        let resin = StoredAccount { id: "r1".into(), kind: "resin".into(), username: "Sprout".into(), uuid: "1f0c3a2b-9d4e-8a11-b2c3-0123456789ab".into(), ..Default::default() };
        let a = resin_launch(resin);
        assert_eq!(a.username, "Sprout");
        assert_eq!(a.uuid, offline_uuid("Sprout"), "the offline UUID of its name, not the relay's");
        assert_ne!(a.uuid, "1f0c3a2b-9d4e-8a11-b2c3-0123456789ab");
        assert_eq!((a.user_type, a.access_token.as_str(), a.xuid), ("legacy", "0", None));
        // A Minecraft account's Resin sign-in plays offline under its Minecraft name.
        let signin = StoredAccount { id: "r2".into(), kind: "resin".into(), username: "Puirkle".into(), uuid: "8667ba71-b85a-4004-af54-457a9734eed7".into(), ..Default::default() };
        let b = resin_launch(signin);
        assert_eq!(b.uuid, offline_uuid("Puirkle"));
        assert_ne!(b.uuid, "8667ba71-b85a-4004-af54-457a9734eed7");
    }

    #[test]
    fn a_renamed_resin_account_keeps_its_worlds() {
        let mut acc = StoredAccount { id: "r1".into(), kind: "resin".into(), username: "Dream".into(), uuid: "1f0c3a2b-9d4e-8a11-b2c3-0123456789ab".into(), ..Default::default() };
        renamed(&mut acc, "Sprout");
        renamed(&mut acc, "Sprout_2");
        let a = resin_launch(acc);
        assert_eq!(a.username, "Sprout_2");
        assert_eq!(a.uuid, offline_uuid("Dream"), "the first name's offline UUID, through every rename");
    }

    use super::*;

    #[test]
    fn reads_bedrock_ownership() {
        let read = |json: &str| owns_bedrock(&serde_json::from_str::<Entitlements>(json).unwrap());
        // Java owners since June 2022 (the shape Minecraft's service answers with; signatures left out).
        assert!(read(r#"{"items":[{"name":"product_minecraft","signature":"x"},{"name":"game_minecraft","signature":"x"},{"name":"product_minecraft_bedrock","signature":"x"},{"name":"game_minecraft_bedrock","signature":"x"}],"signature":"x","keyId":"1"}"#));
        assert!(read(r#"{"items":[{"name":"game_minecraft_bedrock"}]}"#));
        // Java Edition only, nothing, and an answer without items.
        assert!(!read(r#"{"items":[{"name":"product_minecraft"},{"name":"game_minecraft"}]}"#));
        assert!(!read(r#"{"items":[]}"#));
        assert!(!read(r#"{}"#));
        assert!(!read(r#"{"items":[{"name":"product_minecraft_bedrock_trial"}]}"#));
        // Accounts saved before this field existed read as "not known yet".
        let old: StoredAccount = serde_json::from_str(r#"{"id":"1","type":"msa","username":"Steve","uuid":"u"}"#).unwrap();
        assert_eq!((old.owns_bedrock, old.xuid.as_deref()), (None, None));
        assert!(!serde_json::to_string(&old).unwrap().contains("ownsBedrock"));
    }

    #[test]
    fn pkce_pair_is_well_formed() {
        use sha2::{Digest, Sha256};
        let (verifier, challenge) = pkce();
        assert_eq!(verifier.len(), 64);
        assert!(verifier.bytes().all(|b| b.is_ascii_alphanumeric()));
        assert_eq!(challenge, base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes())));
        assert_ne!(pkce().0, verifier);
    }

    #[test]
    fn authorize_url_asks_for_an_account() {
        let url = authorize_url("abc-123", "CHAL", "st8");
        assert!(url.starts_with("https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize?client_id=abc-123&"));
        assert!(url.contains("prompt=select_account") && url.contains("code_challenge=CHAL") && url.contains("state=st8"));
        assert!(url.contains("redirect_uri=https%3A%2F%2Flogin.microsoftonline.com%2Fcommon%2Foauth2%2Fnativeclient"));
        assert!(url.contains("scope=XboxLive.signin%20offline_access"));
    }

    #[test]
    fn reads_the_redirect() {
        let base = NATIVE_REDIRECT;
        assert_eq!(redirect_result(&format!("{base}?code=M.C1_abc&state=s1"), "s1").unwrap(), "M.C1_abc");
        // Another sign-in's answer (wrong state) and an empty code are refused.
        assert!(redirect_result(&format!("{base}?code=x&state=other"), "s1").is_err());
        assert!(redirect_result(&format!("{base}?code=&state=s1"), "s1").is_err());
        let err = redirect_result(&format!("{base}?error=server_error&error_description=Try+again%21&state=s1"), "s1").unwrap_err();
        assert_eq!(err.to_string(), "Try again!");
        assert!(redirect_result(&format!("{base}?error=access_denied&state=s1"), "s1").is_err());
    }
}

// ---------- Resin Accounts (see `player::resin`) ----------

/// Whether this PC has `uuid` signed in with Microsoft (then its Resin sign-in isn't saved next to it).
pub(super) async fn has_microsoft(uuid: &str) -> bool {
    let key = |u: &str| u.replace('-', "").to_ascii_lowercase();
    load().await.iter().any(|a| a.kind == "msa" && key(&a.uuid) == key(uuid))
}

/// Saves a Resin Account the relay made or signed in to, as the active account (replacing an older entry for it).
pub(super) async fn save_resin(uuid: &str, name: &str) -> Result<AccountView> {
    let kept_apart = load().await.into_iter().find(|a| a.kind == "resin" && a.uuid == uuid).map(|a| a.kept_apart).unwrap_or_default();
    let acc = upsert(StoredAccount { id: uuid::Uuid::new_v4().to_string(), kind: "resin".into(), username: name.to_string(), uuid: uuid.to_string(), active: true, kept_apart, ..Default::default() }).await?;
    Ok(view(&acc))
}

/// A stored account by its id: (kind, uuid, name).
pub(super) async fn account_by_id(id: &str) -> Option<(String, String, String)> {
    load().await.into_iter().find(|a| a.id == id).map(|a| (a.kind, a.uuid, a.username))
}

/// A Resin Account's new name (renamed here, or on another PC as the relay says): it shows and plays under it, with the
/// offline UUID it had before, so its worlds still know it.
pub(super) async fn renamed_resin(id: &str, name: &str) -> Result<()> {
    let mut list = load().await;
    let Some(acc) = list.iter_mut().find(|a| a.id == id && a.kind == "resin") else {
        return Ok(());
    };
    if acc.username == name {
        return Ok(());
    }
    renamed(acc, name);
    save(&list).await
}

fn renamed(acc: &mut StoredAccount, name: &str) {
    if acc.offline_uuid.is_none() {
        acc.offline_uuid = Some(offline_uuid(&acc.username));
    }
    acc.username = name.to_string();
}

/// The player chose to keep a Resin Account apart from a Minecraft account (`mc_uuid`): don't ask again.
pub(super) async fn keep_apart(resin_id: &str, mc_uuid: &str) -> Result<()> {
    let mut list = load().await;
    let key = mc_uuid.replace('-', "").to_ascii_lowercase();
    let Some(acc) = list.iter_mut().find(|a| a.id == resin_id && a.kind == "resin") else {
        bail_tr!("accounts.gone", "This account isn't signed in any more. It may have been removed.");
    };
    if !acc.kept_apart.contains(&key) {
        acc.kept_apart.push(key);
    }
    save(&list).await
}

/// After a merge: the Resin Account is gone (its things are the target's now); the target becomes the active account.
pub(super) async fn merged_away(resin_id: &str, target_id: &str) -> Result<()> {
    let mut list: Vec<StoredAccount> = load().await.into_iter().filter(|a| a.id != resin_id).collect();
    for a in &mut list {
        a.active = a.id == target_id;
    }
    if !list.is_empty() && !list.iter().any(|a| a.active) {
        list[0].active = true;
    }
    save(&list).await
}
