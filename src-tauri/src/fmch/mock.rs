//! A stand-in for FMCH's API until it exists: the launcher's FMCH screens are built and tested against this. State is
//! kept in memory only (a restart starts fresh), servers move through their states on a timer, and addresses use the
//! reserved `.invalid` domain so nothing ever connects anywhere.
//!
//! `RESIN_FMCH_MOCK` picks a case to try: `banned` (this IP is banned on FMCH's network), `token` (link with a
//! pasted token instead of an authorize page), `down` (FMCH unreachable).

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use super::client::*;

const START_TIME: Duration = Duration::from_secs(3);
const STOP_TIME: Duration = Duration::from_secs(2);
const CREATE_TIME: Duration = Duration::from_secs(3);
const FREE_SERVERS: usize = 2;
const MAX_LINES: usize = 500;

struct Server {
    info: FmchServer,
    since: Instant,
    log: Vec<ConsoleLine>,
}

#[derive(Default)]
struct State {
    /// Pending authorize states.
    pending: Vec<String>,
    /// token → account
    accounts: HashMap<String, FmchAccount>,
    /// account id → servers
    servers: HashMap<String, Vec<Server>>,
    next: u64,
}

pub struct MockClient {
    state: Mutex<State>,
    case: String,
}

impl Default for MockClient {
    fn default() -> Self {
        Self::with_case(&std::env::var("RESIN_FMCH_MOCK").unwrap_or_default())
    }
}

impl MockClient {
    pub fn with_case(case: &str) -> Self {
        MockClient { state: Mutex::new(State::default()), case: case.trim().to_ascii_lowercase() }
    }

    fn gate(&self) -> FmchResult<()> {
        match self.case.as_str() {
            "banned" => Err(FmchError::BannedIp),
            "down" => Err(FmchError::Unreachable),
            _ => Ok(()),
        }
    }

    fn with<T>(&self, token: &str, f: impl FnOnce(&mut State, &FmchAccount) -> FmchResult<T>) -> FmchResult<T> {
        self.gate()?;
        let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let acc = st.accounts.get(token).cloned().ok_or(FmchError::NotLinked)?;
        f(&mut st, &acc)
    }
}

fn push(s: &mut Server, text: &str) {
    let seq = s.log.last().map_or(1, |l| l.seq + 1);
    s.log.push(ConsoleLine { seq, text: text.to_string() });
    if s.log.len() > MAX_LINES {
        let cut = s.log.len() - MAX_LINES;
        s.log.drain(..cut);
    }
}

/// Moves a server on from a busy state once its time has passed, writing what a real server would print.
fn settle(s: &mut Server) {
    let after = s.since.elapsed();
    let (next, lines): (ServerStatus, &[&str]) = match s.info.status {
        ServerStatus::Creating if after >= CREATE_TIME => (ServerStatus::Offline, &["[FMCH] Server created."]),
        ServerStatus::Starting if after >= START_TIME => (
            ServerStatus::Online,
            &["[Server thread/INFO]: Preparing level \"world\"", "[Server thread/INFO]: Done (2.913s)! For help, type \"help\""],
        ),
        ServerStatus::Stopping if after >= STOP_TIME => (ServerStatus::Offline, &["[Server thread/INFO]: Saving worlds", "[FMCH] Server stopped."]),
        _ => return,
    };
    s.info.status = next;
    s.since = Instant::now();
    for l in lines {
        push(s, l);
    }
}

fn find<'a>(st: &'a mut State, acc: &FmchAccount, id: &str) -> FmchResult<&'a mut Server> {
    let s = st.servers.get_mut(&acc.id).and_then(|v| v.iter_mut().find(|s| s.info.id == id)).ok_or(FmchError::NotFound)?;
    settle(s);
    Ok(s)
}

impl FmchClient for MockClient {
    async fn create_account(&self, resincraft_id: &str, name: &str) -> FmchResult<Linked> {
        self.gate()?;
        let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let id = format!("acc_mock_{resincraft_id}");
        // The same ResinCraft identity always gets the same FMCH account.
        let account = FmchAccount { id, name: name.to_string() };
        let token = format!("mock-token-{resincraft_id}");
        st.accounts.insert(token.clone(), account.clone());
        Ok(Linked { token, account })
    }

    async fn start_link(&self) -> FmchResult<LinkStart> {
        self.gate()?;
        let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
        st.next += 1;
        if self.case == "token" {
            return Ok(LinkStart { method: LinkMethod::Token, url: "https://fmch.invalid/account/link".into(), state: String::new() });
        }
        let state = format!("mock-state-{}", st.next);
        st.pending.push(state.clone());
        Ok(LinkStart { method: LinkMethod::Authorize, url: format!("https://fmch.invalid/authorize?state={state}"), state })
    }

    async fn finish_link(&self, state_or_token: &str) -> FmchResult<Linked> {
        self.gate()?;
        let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let given = state_or_token.trim();
        let ok = if self.case == "token" { given.len() >= 6 } else { st.pending.iter().any(|p| p == given) };
        if !ok {
            return Err(FmchError::Api { code: "invalidLink".into(), message: "That link code isn't valid or has expired.".into() });
        }
        st.pending.retain(|p| p != given);
        st.next += 1;
        let account = FmchAccount { id: format!("acc_mock{}", st.next), name: "MockPlayer".into() };
        let token = format!("mock-token-{}", st.next);
        st.accounts.insert(token.clone(), account.clone());
        Ok(Linked { token, account })
    }

    async fn unlink(&self, token: &str) -> FmchResult<()> {
        self.gate()?;
        self.state.lock().unwrap_or_else(|e| e.into_inner()).accounts.remove(token);
        Ok(())
    }

    async fn account(&self, token: &str) -> FmchResult<FmchAccount> {
        self.with(token, |_, acc| Ok(acc.clone()))
    }

    async fn servers(&self, token: &str) -> FmchResult<Vec<FmchServer>> {
        self.with(token, |st, acc| {
            let list = st.servers.entry(acc.id.clone()).or_default();
            Ok(list
                .iter_mut()
                .map(|s| {
                    settle(s);
                    s.info.clone()
                })
                .collect())
        })
    }

    async fn server(&self, token: &str, id: &str) -> FmchResult<FmchServer> {
        self.with(token, |st, acc| Ok(find(st, acc, id)?.info.clone()))
    }

    async fn create_server(&self, token: &str, req: &CreateServer) -> FmchResult<FmchServer> {
        self.with(token, |st, acc| {
            let name = req.name.trim();
            if name.is_empty() || name.len() > 32 {
                return Err(FmchError::Api { code: "invalidName".into(), message: "A server name is 1 to 32 characters.".into() });
            }
            if st.servers.get(&acc.id).map_or(0, |v| v.len()) >= FREE_SERVERS {
                return Err(FmchError::NotEnoughCredits);
            }
            st.next += 1;
            let n = st.next;
            let info = FmchServer {
                id: format!("srv_mock{n}"),
                name: name.to_string(),
                status: ServerStatus::Creating,
                address: Some("free.fmch.invalid".into()),
                port: Some(25565 + (n % 100) as u16),
                minecraft_version: req.minecraft_version.clone(),
                software: req.software.clone(),
                tier: "free".into(),
                players_online: 0,
                max_players: 10,
            };
            let mut s = Server { info: info.clone(), since: Instant::now(), log: Vec::new() };
            push(&mut s, "[FMCH] Creating server…");
            st.servers.entry(acc.id.clone()).or_default().push(s);
            Ok(info)
        })
    }

    async fn start(&self, token: &str, id: &str) -> FmchResult<()> {
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            if s.info.status == ServerStatus::Offline {
                s.info.status = ServerStatus::Starting;
                s.since = Instant::now();
                push(s, "[FMCH] Starting server…");
            }
            Ok(())
        })
    }

    async fn stop(&self, token: &str, id: &str) -> FmchResult<()> {
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            if matches!(s.info.status, ServerStatus::Online | ServerStatus::Starting) {
                s.info.status = ServerStatus::Stopping;
                s.since = Instant::now();
                push(s, "[Server thread/INFO]: Stopping the server");
            }
            Ok(())
        })
    }

    async fn console(&self, token: &str, id: &str, after: u64) -> FmchResult<Vec<ConsoleLine>> {
        self.with(token, |st, acc| Ok(find(st, acc, id)?.log.iter().filter(|l| l.seq > after).cloned().collect()))
    }

    async fn command(&self, token: &str, id: &str, command: &str) -> FmchResult<()> {
        self.with(token, |st, acc| {
            let s = find(st, acc, id)?;
            if s.info.status != ServerStatus::Online {
                return Err(FmchError::Api { code: "offline".into(), message: "The server isn't running.".into() });
            }
            push(s, &format!("> {}", command.trim()));
            push(s, &format!("[Server thread/INFO]: (mock) ran {}", command.trim()));
            Ok(())
        })
    }

    async fn credits(&self, token: &str) -> FmchResult<Credits> {
        self.with(token, |_, _| Ok(Credits { balance: 120 }))
    }

    async fn earn_link(&self, token: &str) -> FmchResult<String> {
        self.with(token, |st, _| {
            st.next += 1;
            Ok(format!("https://fmch.invalid/rewards?login=mock-{}", st.next))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn linked(c: &MockClient) -> String {
        let start = c.start_link().await.unwrap();
        c.finish_link(&start.state).await.unwrap().token
    }

    #[tokio::test]
    async fn link_create_start_and_stop() {
        let c = MockClient::with_case("");
        let tok = linked(&c).await;
        let s = c.create_server(&tok, &CreateServer { name: "Test".into(), software: "paper".into(), minecraft_version: "1.21.1".into() }).await.unwrap();
        assert_eq!(s.status, ServerStatus::Creating);
        assert!(s.join_address().unwrap().ends_with(".invalid") || s.join_address().unwrap().contains(".invalid:"));
        // Creating finishes on a timer: let it pass without sleeping by moving the clock back.
        {
            let mut st = c.state.lock().unwrap();
            for v in st.servers.values_mut() {
                for s in v {
                    s.since -= CREATE_TIME;
                }
            }
        }
        assert_eq!(c.server(&tok, &s.id).await.unwrap().status, ServerStatus::Offline);
        c.start(&tok, &s.id).await.unwrap();
        assert_eq!(c.server(&tok, &s.id).await.unwrap().status, ServerStatus::Starting);
        let lines = c.console(&tok, &s.id, 0).await.unwrap();
        assert!(lines.iter().any(|l| l.text.contains("Starting")));
        let last = lines.last().unwrap().seq;
        assert!(c.console(&tok, &s.id, last).await.unwrap().is_empty(), "only new lines after the cursor");
        c.stop(&tok, &s.id).await.unwrap();
        assert_eq!(c.server(&tok, &s.id).await.unwrap().status, ServerStatus::Stopping);
    }

    #[tokio::test]
    async fn free_servers_are_limited() {
        let c = MockClient::with_case("");
        let tok = linked(&c).await;
        let req = CreateServer { name: "A".into(), software: "vanilla".into(), minecraft_version: "1.21.1".into() };
        c.create_server(&tok, &req).await.unwrap();
        c.create_server(&tok, &req).await.unwrap();
        assert_eq!(c.create_server(&tok, &req).await.unwrap_err(), FmchError::NotEnoughCredits);
    }

    #[tokio::test]
    async fn a_banned_ip_gets_the_banned_error_everywhere() {
        let c = MockClient::with_case("banned");
        assert_eq!(c.start_link().await.unwrap_err(), FmchError::BannedIp);
        assert_eq!(c.servers("x").await.unwrap_err(), FmchError::BannedIp);
    }

    #[tokio::test]
    async fn a_microsoft_player_gets_one_account_made_for_them() {
        let c = MockClient::with_case("");
        let a = c.create_account("abc123", "Steve").await.unwrap();
        let b = c.create_account("abc123", "Steve").await.unwrap();
        assert_eq!(a.account, b.account, "made once, the same account after");
        assert!(c.earn_link(&a.token).await.unwrap().starts_with("https://fmch.invalid/"));
    }

    #[tokio::test]
    async fn token_linking_and_unlinking() {
        let c = MockClient::with_case("token");
        let start = c.start_link().await.unwrap();
        assert_eq!(start.method, LinkMethod::Token);
        assert!(c.finish_link("abc").await.is_err(), "too short to be a token");
        let linked = c.finish_link("ABCDEF12").await.unwrap();
        assert_eq!(c.credits(&linked.token).await.unwrap().balance, 120);
        c.unlink(&linked.token).await.unwrap();
        assert_eq!(c.servers(&linked.token).await.unwrap_err(), FmchError::NotLinked);
    }
}
