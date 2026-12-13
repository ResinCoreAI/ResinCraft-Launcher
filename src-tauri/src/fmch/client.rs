//! What the launcher needs from FreeMcHosting (FMCH), as one interface. The launcher never talks to FMCH itself: the
//! open-source launcher can't hold FMCH's partner key, the OAuth client secret or players' FMCH tokens, so
//! `RelayClient` (relay.rs) asks ResinCraft Relay, which is FMCH's OAuth client and makes each call for the player.
//! `MockClient` (mock.rs) stands in for it in dev builds without a relay. Nothing here names an FMCH endpoint.
//!
//! FMCH's partner API (2026-12-13): players make their FMCH account on FMCH's dashboard and link it once (an authorize
//! page), then see their account and credits, list their servers, create one (pool, memory, disk, CPU, databases,
//! backups from FMCH's options) and delete ones ResinCraft made (confirmed by the server's name). FMCH doesn't offer
//! console, commands, start/stop, a signed-in earn-credits link or accounts made for Microsoft players yet: the relay
//! answers `notAvailableYet` for those and says which in `Features`, so the UI shows them off until FMCH adds them.
//! Credits are earned on FMCH's own website. Each server's address comes from the API. Some IPs are banned on FMCH's
//! network, and players on them can't join or create FMCH servers.

use std::future::Future;

use serde::{Deserialize, Serialize};

/// How this FMCH account is linked. FMCH hasn't chosen yet, so both are modelled.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum LinkMethod {
    /// The launcher opens `url` (FMCH's page) in the browser; the player approves there, and `finish_link` is called
    /// with `state` once FMCH reports the approval.
    Authorize,
    /// The player copies a one-time link token from FMCH's site into the launcher; `finish_link` gets that token.
    Token,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkStart {
    pub method: LinkMethod,
    /// The page to open (Authorize), or FMCH's page where the link token is shown (Token).
    pub url: String,
    /// What `finish_link` is called with for Authorize; empty for Token.
    pub state: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FmchAccount {
    pub id: String,
    pub name: String,
}

/// A finished link. `token` is only the stand-in's handle for its pretend account (kept in memory, mod.rs); with the
/// relay it's empty, because FMCH's tokens never leave the relay.
#[derive(Debug, Clone)]
pub struct Linked {
    pub token: String,
    pub account: FmchAccount,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ServerStatus {
    Creating,
    Offline,
    Starting,
    Online,
    Stopping,
    /// A state the launcher doesn't know (a newer API); shown as is, never acted on.
    #[serde(other)]
    Unknown,
}

impl ServerStatus {
    pub fn busy(self) -> bool {
        matches!(self, ServerStatus::Creating | ServerStatus::Starting | ServerStatus::Stopping)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FmchServer {
    pub id: String,
    pub name: String,
    pub status: ServerStatus,
    /// From the API per server (free and donation tiers use different IPs); never built by the launcher.
    pub address: Option<String>,
    pub port: Option<u16>,
    pub minecraft_version: String,
    /// "vanilla", "paper", "fabric", … as FMCH names it.
    pub software: String,
    /// "free" or a donation tier, as FMCH names it.
    pub tier: String,
    pub players_online: u32,
    pub max_players: u32,
    /// What FMCH gave the server, when its answer says.
    #[serde(default)]
    pub memory_mb: Option<i64>,
    #[serde(default)]
    pub disk_mb: Option<i64>,
    #[serde(default)]
    pub cpu: Option<i64>,
}

impl FmchServer {
    /// What a player types in Multiplayer: `host` alone on the default port, else `host:port`.
    pub fn join_address(&self) -> Option<String> {
        let host = self.address.as_deref().filter(|a| !a.is_empty())?;
        Some(match self.port {
            Some(p) if p != 25565 => format!("{host}:{p}"),
            _ => host.to_string(),
        })
    }
}

/// FMCH's create call: a pool and its resources (FMCH's example: free, 1024 MB, 2048 MB, 100 % CPU, 0, 0).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateServer {
    pub name: String,
    #[serde(default = "free")]
    pub pool_type: String,
    pub memory_mb: i64,
    pub disk_mb: i64,
    pub cpu: i64,
    #[serde(default)]
    pub databases: i64,
    #[serde(default)]
    pub backups: i64,
}

fn free() -> String {
    "free".into()
}

/// One field of the create form: FMCH's range or choices (each missing when FMCH didn't say).
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct OptionRange {
    pub min: Option<i64>,
    pub max: Option<i64>,
    pub default: Option<i64>,
    pub step: Option<i64>,
    pub choices: Vec<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Pool {
    pub id: String,
    pub name: String,
}

/// What the create form offers (the relay's reading of FMCH's `GET /servers/options`). `known` false: FMCH's answer
/// couldn't be read, and the form offers FMCH's example values.
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct CreateOptions {
    pub known: bool,
    pub pool: String,
    pub pools: Vec<Pool>,
    pub name_max: u32,
    pub memory_mb: OptionRange,
    pub disk_mb: OptionRange,
    pub cpu: OptionRange,
    pub databases: OptionRange,
    pub backups: OptionRange,
}

/// Which of FMCH's features work through the relay (its `GET /api/fmch/status` → `features`). A relay from before
/// this list said nothing: everything counts as on, and a `notAvailableYet` answer turns one off in the UI.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Features {
    pub create_server: bool,
    pub delete_server: bool,
    pub console: bool,
    pub command: bool,
    pub power: bool,
    pub earn_link: bool,
    pub create_account: bool,
}

impl Default for Features {
    fn default() -> Self {
        Features { create_server: true, delete_server: true, console: true, command: true, power: true, earn_link: true, create_account: true }
    }
}

impl Features {
    /// What FMCH's partner API offers today (2026-12-13), for the stand-in: no console, commands, start/stop, earn
    /// link or accounts made for players.
    pub const FMCH_NOW: Features = Features { create_server: true, delete_server: true, console: false, command: false, power: false, earn_link: false, create_account: false };
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConsoleLine {
    /// Increases by one per line; `console(after)` returns the lines after it.
    pub seq: u64,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Credits {
    pub balance: i64,
}

/// Errors the launcher must tell apart. Each has a stable code the UI translates (`servers.fmch.error.<code>`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FmchError {
    /// No linked FMCH account (or FMCH dropped the link): link again.
    NotLinked,
    /// This IP is banned on FMCH's network. Never retried: the player can't join or create FMCH servers from it.
    BannedIp,
    NotFound,
    NotEnoughCredits,
    /// Too many requests; try again after this many seconds.
    RateLimited(u64),
    /// FMCH couldn't be reached.
    Unreachable,
    /// Any other answer from FMCH, with its own code and message.
    Api { code: String, message: String },
    /// The link isn't approved in the browser yet (ask again shortly).
    Pending,
    /// The link took too long, or the relay doesn't know it any more: start again.
    LinkExpired,
    /// The player said no on FMCH's page.
    LinkCancelled,
    /// FMCH isn't available here: the relay doesn't have it (yet), or this build has no relay.
    Unavailable,
    /// FMCH can only make an account for a Microsoft account (not a Resin Account): link one instead.
    NeedsMicrosoft,
    /// FMCH doesn't offer this to ResinCraft yet (console, commands, start/stop, …): which one.
    NotAvailableYet(String),
    /// FMCH deletes only servers made in ResinCraft; this one was made on FMCH's dashboard.
    NotOurs,
    /// The name typed to confirm a delete isn't the server's name.
    NameMismatch,
    /// No account that can use ResinCraft Relay (a Microsoft account or a Resin Account) is signed in.
    NeedsAccount,
}

impl FmchError {
    pub fn code(&self) -> &str {
        match self {
            FmchError::NotLinked => "notLinked",
            FmchError::BannedIp => "bannedIp",
            FmchError::NotFound => "notFound",
            FmchError::NotEnoughCredits => "notEnoughCredits",
            FmchError::RateLimited(_) => "rateLimited",
            FmchError::Unreachable => "unreachable",
            FmchError::Api { .. } => "api",
            FmchError::Pending => "pending",
            FmchError::LinkExpired => "linkExpired",
            FmchError::LinkCancelled => "linkCancelled",
            FmchError::Unavailable => "unavailable",
            // The UI's existing words for "this needs a Microsoft account".
            FmchError::NeedsMicrosoft => "signIn",
            FmchError::NeedsAccount => "needsAccount",
            FmchError::NotAvailableYet(_) => "notAvailableYet",
            FmchError::NotOurs => "notOurs",
            FmchError::NameMismatch => "nameMismatch",
        }
    }

    /// Whether trying again later can help. A banned IP never retries.
    pub fn retryable(&self) -> bool {
        matches!(self, FmchError::RateLimited(_) | FmchError::Unreachable)
    }
}

/// The message the UI receives: `fmch:<code>` then optional detail after a second colon. The UI shows its own
/// translated text for the code and never a raw error.
impl std::fmt::Display for FmchError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            FmchError::RateLimited(s) => write!(f, "fmch:rateLimited:{s}"),
            FmchError::NotAvailableYet(feature) => write!(f, "fmch:notAvailableYet:{feature}"),
            FmchError::Api { code, message } => write!(f, "fmch:api:{code}: {message}"),
            other => write!(f, "fmch:{}", other.code()),
        }
    }
}

impl std::error::Error for FmchError {}

pub type FmchResult<T> = Result<T, FmchError>;

/// Everything the launcher asks of FMCH. `token` is the stand-in's handle for the linked account (from `finish_link`);
/// `RelayClient` ignores it (the relay knows the player by their relay session).
pub trait FmchClient: Send + Sync {
    /// Makes an FMCH account for a player signed in with a Microsoft account, tied to their ResinCraft identity
    /// (`resincraft_id`, the account's UUID), and links it. Returns the existing one if there is already one.
    fn create_account(&self, resincraft_id: &str, name: &str) -> impl Future<Output = FmchResult<Linked>> + Send;
    fn start_link(&self) -> impl Future<Output = FmchResult<LinkStart>> + Send;
    /// Whether the link is done: the account, or `Pending` while the player hasn't approved it yet.
    fn finish_link(&self, state_or_token: &str) -> impl Future<Output = FmchResult<Linked>> + Send;
    fn unlink(&self, token: &str) -> impl Future<Output = FmchResult<()>> + Send;
    fn account(&self, token: &str) -> impl Future<Output = FmchResult<FmchAccount>> + Send;

    fn servers(&self, token: &str) -> impl Future<Output = FmchResult<Vec<FmchServer>>> + Send;
    fn server(&self, token: &str, id: &str) -> impl Future<Output = FmchResult<FmchServer>> + Send;
    /// What the create form offers for this pool (FMCH's choices and limits).
    fn options(&self, token: &str, pool: &str) -> impl Future<Output = FmchResult<CreateOptions>> + Send;
    fn create_server(&self, token: &str, req: &CreateServer) -> impl Future<Output = FmchResult<FmchServer>> + Send;
    /// Deletes a server; `confirm_name` is the name the player typed, which must be the server's. FMCH deletes only
    /// servers made in ResinCraft (`NotOurs`).
    fn delete_server(&self, token: &str, id: &str, confirm_name: &str) -> impl Future<Output = FmchResult<()>> + Send;
    fn start(&self, token: &str, id: &str) -> impl Future<Output = FmchResult<()>> + Send;
    fn stop(&self, token: &str, id: &str) -> impl Future<Output = FmchResult<()>> + Send;

    /// Console lines after `after` (0 = the recent ones). Works for either a WebSocket or polling API behind it.
    fn console(&self, token: &str, id: &str, after: u64) -> impl Future<Output = FmchResult<Vec<ConsoleLine>>> + Send;
    fn command(&self, token: &str, id: &str, command: &str) -> impl Future<Output = FmchResult<()>> + Send;

    fn credits(&self, token: &str) -> impl Future<Output = FmchResult<Credits>> + Send;
    /// A one-time link to FMCH's credit-earning page that signs this player in there. Earning happens on FMCH's site.
    fn earn_link(&self, token: &str) -> impl Future<Output = FmchResult<String>> + Send;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn errors_carry_a_code_the_ui_translates() {
        assert_eq!(FmchError::BannedIp.to_string(), "fmch:bannedIp");
        assert_eq!(FmchError::RateLimited(30).to_string(), "fmch:rateLimited:30");
        assert!(!FmchError::BannedIp.retryable(), "a banned IP must never be retried");
        assert!(FmchError::Unreachable.retryable());
        assert_eq!(FmchError::NotAvailableYet("console".into()).to_string(), "fmch:notAvailableYet:console");
        assert_eq!(FmchError::NotOurs.to_string(), "fmch:notOurs");
    }

    #[test]
    fn create_requests_and_options_read_leniently() {
        let req: CreateServer = serde_json::from_value(serde_json::json!({ "name": "SMP", "memoryMb": 1024, "diskMb": 2048, "cpu": 100 })).unwrap();
        assert_eq!((req.pool_type.as_str(), req.databases, req.backups), ("free", 0, 0));
        assert_eq!(serde_json::to_value(&req).unwrap(), serde_json::json!({ "name": "SMP", "poolType": "free", "memoryMb": 1024, "diskMb": 2048, "cpu": 100, "databases": 0, "backups": 0 }));
        let o: CreateOptions = serde_json::from_value(serde_json::json!({ "known": true, "pool": "free", "pools": [{ "id": "free", "name": "Free" }], "memoryMb": { "choices": [512, 1024], "min": null } })).unwrap();
        assert_eq!((o.memory_mb.choices.clone(), o.disk_mb.max, o.pools[0].name.as_str()), (vec![512, 1024], None, "Free"));
        let old: Features = serde_json::from_value(serde_json::json!({})).unwrap();
        assert!(old.power && old.console, "a relay that doesn't say: everything on");
        let now: Features = serde_json::from_value(serde_json::json!({ "console": false, "power": false, "earnLink": false, "createAccount": false, "command": false, "account": true })).unwrap();
        assert_eq!(now, Features::FMCH_NOW);
    }

    #[test]
    fn join_address_leaves_out_the_default_port() {
        let mut s = FmchServer {
            id: "a".into(),
            name: "a".into(),
            status: ServerStatus::Online,
            address: Some("free.example".into()),
            port: Some(25565),
            minecraft_version: "1.21.1".into(),
            software: "paper".into(),
            tier: "free".into(),
            players_online: 0,
            max_players: 10,
            memory_mb: None,
            disk_mb: None,
            cpu: None,
        };
        assert_eq!(s.join_address().as_deref(), Some("free.example"));
        s.port = Some(25570);
        assert_eq!(s.join_address().as_deref(), Some("free.example:25570"));
        s.address = None;
        assert_eq!(s.join_address(), None);
    }
}
