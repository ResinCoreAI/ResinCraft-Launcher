//! Console logins: usernames and passwords the owner makes for the web console (a server's Web access tab), so
//! people without Minecraft or ResinCraft can run this PC's servers from a browser.
//!
//! The relay keeps each login (its username, an Argon2id hash of the password, its sessions and lockout; relay-server
//! console_logins.rs) and gives it an id. This PC keeps what each login may do, server by server: a role (Viewer,
//! Operator, Manager) and full control on or off, in `console-logins.json`. The PC shares itself with the logins that
//! reach a server (the same `remote_share` as other Minecraft accounts, remote.rs), and every call they make is
//! checked here with the role of the server it names ([`grant_for`]).
//!
//! Passwords go from the form straight to the relay over HTTPS: never into a file, a log or an answer.

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use anyhow::{anyhow, bail, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::core::ctx::http;
use crate::core::router::Args;
use crate::player::accounts;
use crate::remote::Grant;
use crate::server::relay;

const TIMEOUT: Duration = Duration::from_secs(30);
const ROLES: &[&str] = &["viewer", "operator", "manager"];

/// What a login may do on one server.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Access {
    pub server: String,
    /// "viewer", "operator" or "manager" (as for other accounts, remote.rs [`Grant`]).
    pub role: String,
    #[serde(default)]
    pub full_control: bool,
}

/// A login as this PC keeps it: the relay's id and username, and its servers.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Login {
    /// The relay's id (a Resin-style UUID), plain lowercase.
    pub id: String,
    pub username: String,
    #[serde(default)]
    pub access: Vec<Access>,
}

static LOGINS: Mutex<Vec<Login>> = Mutex::new(Vec::new());

fn file() -> PathBuf {
    crate::core::paths::root().join("console-logins.json")
}

fn norm(id: &str) -> String {
    id.trim().replace('-', "").to_ascii_lowercase()
}

pub async fn init() {
    *LOGINS.lock().unwrap() = crate::core::fsutil::read_json(&file()).await.unwrap_or_default();
}

pub fn logins() -> Vec<Login> {
    LOGINS.lock().unwrap().clone()
}

pub fn login_of(uuid: &str) -> Option<Login> {
    let id = norm(uuid);
    LOGINS.lock().unwrap().iter().find(|l| l.id == id).cloned()
}

/// The logins that reach at least one server (the ones the relay is told about).
pub fn shared() -> Vec<Login> {
    logins().into_iter().filter(|l| !l.access.is_empty()).collect()
}

fn rank(role: &str) -> u8 {
    match role {
        "manager" => 2,
        "operator" => 1,
        _ => 0,
    }
}

/// What `login` may do for a call: on `server` (the one the call names), that server's role and full control, for that
/// server alone; with no server named (the server list, the version lists), its best role and full control anywhere,
/// over all of its servers. None when it doesn't reach `server`.
pub fn grant_for(login: &Login, server: Option<&str>) -> Option<Grant> {
    let base = |role: &str, servers: Vec<String>, full_control: bool| Grant { uuid: login.id.clone(), name: login.username.clone(), role: role.into(), servers: Some(servers), full_control };
    match server {
        Some(s) => login.access.iter().find(|a| a.server == s).map(|a| base(&a.role, vec![s.to_string()], a.full_control)),
        None => {
            let best = login.access.iter().max_by_key(|a| rank(&a.role))?;
            Some(base(&best.role, login.access.iter().map(|a| a.server.clone()).collect(), login.access.iter().any(|a| a.full_control)))
        }
    }
}

/// Whether `login` reaches `server` (None: any server).
pub fn reaches(login: &Login, server: Option<&str>) -> bool {
    match server {
        Some(s) => login.access.iter().any(|a| a.server == s),
        None => !login.access.is_empty(),
    }
}

async fn save(list: Vec<Login>) -> Result<()> {
    crate::core::fsutil::write_json(&file(), &list).await?;
    *LOGINS.lock().unwrap() = list;
    crate::remote::reshare();
    Ok(())
}

/// Sets (or with `role` None, takes away) what `id` may do on `server`. Pure, for [`set_access`] and the tests.
fn with_access(mut list: Vec<Login>, id: &str, username: &str, server: &str, role: Option<&str>, full_control: bool) -> Result<Vec<Login>> {
    if server.trim().is_empty() {
        bail!("Which server?");
    }
    if let Some(r) = role {
        if !ROLES.contains(&r) {
            bail!("Pick Viewer, Operator or Manager");
        }
    }
    let id = norm(id);
    let at = match list.iter().position(|l| l.id == id) {
        Some(i) => i,
        None => {
            list.push(Login { id: id.clone(), username: username.to_string(), access: Vec::new() });
            list.len() - 1
        }
    };
    let login = &mut list[at];
    login.access.retain(|a| a.server != server);
    if let Some(r) = role {
        login.access.push(Access { server: server.to_string(), role: r.to_string(), full_control });
    }
    Ok(list)
}

// ---------- The relay ----------

/// One call to the relay's console-login routes with the remote-control account's relay session.
async fn relay_call(method: &str, path: &str, body: Option<Value>) -> Result<Value> {
    if relay::settings().is_none() {
        bail!("This build has no ResinCraft Relay.");
    }
    let account = accounts::microsoft_account(None).await.ok_or_else(|| anyhow!("Sign in with a Microsoft account first: the web console uses it."))?;
    for retry in [false, true] {
        let (session, domain) = relay::session_token(&account).await?;
        let url = format!("https://{domain}/api/chat/console-logins{path}");
        let req = match method {
            "POST" => http().post(&url).json(&body.clone().unwrap_or_else(|| json!({}))),
            _ => http().get(&url),
        };
        let res = req.bearer_auth(&session).timeout(TIMEOUT).send().await.map_err(|_| anyhow!("ResinCraft Relay can't be reached right now. Try again in a minute."))?;
        let status = res.status().as_u16();
        let v: Value = res.json().await.unwrap_or(Value::Null);
        if (200..300).contains(&status) {
            return Ok(v);
        }
        // The relay session itself ran out: sign in to the relay again once.
        if status == 401 && !retry {
            relay::forget_session(&account).await;
            continue;
        }
        bail!("{}", v["error"].as_str().unwrap_or("ResinCraft Relay refused that."));
    }
    bail!("ResinCraft Relay refused that.")
}

/// The relay's logins with what each may do here. Logins the relay no longer has (deleted by an admin) are dropped.
async fn list() -> Result<Value> {
    let v = relay_call("GET", "", None).await?;
    let remote: Vec<Value> = v["logins"].as_array().cloned().unwrap_or_default();
    let ids: Vec<String> = remote.iter().filter_map(|l| l["id"].as_str().map(norm)).collect();
    let local = logins();
    let kept: Vec<Login> = local.iter().filter(|l| ids.contains(&l.id)).cloned().collect();
    if kept.len() != local.len() {
        save(kept.clone()).await?;
    }
    let rows: Vec<Value> = remote
        .into_iter()
        .map(|mut l| {
            let id = norm(l["id"].as_str().unwrap_or_default());
            l["access"] = json!(kept.iter().find(|k| k.id == id).map(|k| k.access.clone()).unwrap_or_default());
            l
        })
        .collect();
    let url = crate::remote::status().url;
    Ok(json!({ "owner": v["owner"], "consoleUrl": url, "logins": rows }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewLogin {
    username: String,
    password: String,
    #[serde(default = "yes")]
    must_change: bool,
    server: String,
    role: String,
    #[serde(default)]
    full_control: bool,
}

fn yes() -> bool {
    true
}

pub async fn handle(channel: &str, args: Args) -> Result<Value> {
    match channel {
        "remote:logins" => list().await,
        "remote:loginCreate" => {
            let n: NewLogin = args.get(0)?;
            if !ROLES.contains(&n.role.as_str()) {
                bail!("Pick Viewer, Operator or Manager");
            }
            if crate::remote::grants().len() + shared().len() >= crate::remote::MAX_GRANTS {
                bail!("You can let at most {} people in", crate::remote::MAX_GRANTS);
            }
            let made = relay_call("POST", "/create", Some(json!({ "username": n.username, "password": n.password, "mustChange": n.must_change }))).await?;
            let id = made["id"].as_str().ok_or_else(|| anyhow!("ResinCraft Relay didn't make the login."))?;
            let username = made["username"].as_str().unwrap_or(&n.username).to_string();
            save(with_access(logins(), id, &username, &n.server, Some(&n.role), n.full_control)?).await?;
            list().await
        }
        "remote:loginSetAccess" => {
            let (id, username, server): (String, String, String) = (args.get(0)?, args.get::<Option<String>>(1)?.unwrap_or_default(), args.get(2)?);
            let role: Option<String> = args.get(3)?;
            let full_control: bool = args.get::<Option<bool>>(4)?.unwrap_or(false);
            let adding = role.is_some() && login_of(&id).is_none_or(|l| l.access.is_empty());
            if adding && crate::remote::grants().len() + shared().len() >= crate::remote::MAX_GRANTS {
                bail!("You can let at most {} people in", crate::remote::MAX_GRANTS);
            }
            save(with_access(logins(), &id, &username, &server, role.as_deref(), full_control)?).await?;
            list().await
        }
        "remote:loginPassword" => {
            let (id, password, must_change): (String, String, Option<bool>) = (args.get(0)?, args.get(1)?, args.get(2)?);
            relay_call("POST", "/password", Some(json!({ "id": id, "password": password, "mustChange": must_change.unwrap_or(true) }))).await?;
            list().await
        }
        "remote:loginSignout" => {
            relay_call("POST", "/signout", Some(json!({ "id": args.get::<String>(0)? }))).await?;
            list().await
        }
        "remote:loginUnlock" => {
            relay_call("POST", "/unlock", Some(json!({ "id": args.get::<String>(0)? }))).await?;
            list().await
        }
        "remote:loginDelete" => {
            let id = norm(&args.get::<String>(0)?);
            // Gone from this PC first: even if the relay can't be reached, the login can't do anything here any more.
            save(logins().into_iter().filter(|l| l.id != id).collect()).await?;
            relay_call("POST", "/delete", Some(json!({ "id": id }))).await?;
            list().await
        }
        _ => bail!("Unknown request: {channel}"),
    }
}

#[cfg(test)]
pub(crate) fn set_for_test(list: Vec<Login>) {
    *LOGINS.lock().unwrap() = list;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn helper() -> Login {
        Login {
            id: "1f0c3a2b9d4e8a11b2c30123456789ab".into(),
            username: "helper".into(),
            access: vec![
                Access { server: "smp".into(), role: "operator".into(), full_control: false },
                Access { server: "creative".into(), role: "viewer".into(), full_control: true },
            ],
        }
    }

    #[test]
    fn each_server_has_its_own_role() {
        let l = helper();
        let smp = grant_for(&l, Some("smp")).unwrap();
        assert_eq!((smp.role.as_str(), smp.full_control, smp.servers.as_deref()), ("operator", false, Some(&["smp".to_string()][..])));
        let creative = grant_for(&l, Some("creative")).unwrap();
        assert_eq!((creative.role.as_str(), creative.full_control), ("viewer", true));
        assert!(grant_for(&l, Some("other")).is_none(), "a server it wasn't given");
        let any = grant_for(&l, None).unwrap();
        assert_eq!((any.role.as_str(), any.full_control), ("operator", true), "the list: its best role, over its servers");
        assert_eq!(any.servers.unwrap().len(), 2);
        assert!(grant_for(&Login { access: vec![], ..l.clone() }, None).is_none(), "no server: nothing");
        assert!(reaches(&l, Some("smp")) && !reaches(&l, Some("other")) && reaches(&l, None));
    }

    #[test]
    fn access_is_set_and_taken_away_per_server() {
        let list = with_access(vec![], "1F0C3A2B-9D4E-8A11-B2C3-0123456789AB", "helper", "smp", Some("manager"), true).unwrap();
        assert_eq!(list[0].id, "1f0c3a2b9d4e8a11b2c30123456789ab");
        assert_eq!(list[0].access, vec![Access { server: "smp".into(), role: "manager".into(), full_control: true }]);
        let list = with_access(list, "1f0c3a2b9d4e8a11b2c30123456789ab", "", "smp", Some("viewer"), false).unwrap();
        assert_eq!(list[0].access.len(), 1, "changed, not added twice");
        assert_eq!(list[0].access[0].role, "viewer");
        let list = with_access(list, "1f0c3a2b9d4e8a11b2c30123456789ab", "", "creative", Some("operator"), false).unwrap();
        let list = with_access(list, "1f0c3a2b9d4e8a11b2c30123456789ab", "", "smp", None, false).unwrap();
        assert_eq!(list[0].access, vec![Access { server: "creative".into(), role: "operator".into(), full_control: false }]);
        assert!(with_access(list.clone(), "x", "x", "smp", Some("owner"), false).is_err(), "only the three roles");
        assert!(with_access(list, "x", "x", " ", Some("viewer"), false).is_err());
    }
}
