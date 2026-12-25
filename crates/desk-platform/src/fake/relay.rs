//! A fake of endue AI's local agents (`specs/platform/v0/local-agents.openapi.yaml`, ADR 0963) for
//! any number of accounts, on a server of its own: two desks' tests write to each other through it.
//! An access token names its account (`person-a`), an agent's token its agent. A poll and a sent
//! message are held as the relay holds them, for the waits the test gives.

use std::collections::BTreeMap;
use std::io::BufReader;
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::routes::{Answer, data, error, ok};
use super::{Seen, read_request, write_answer};

/// One local agent.
#[derive(Debug, Clone, Default)]
pub struct FakeAgent {
    pub account: String,
    pub id: String,
    pub name: String,
    pub handle: String,
    /// None once it is stopped.
    pub token: Option<String>,
    pub accepted: Vec<String>,
    pub rejected: Vec<String>,
    /// Another computer reads its messages.
    pub connected: bool,
}

impl FakeAgent {
    pub fn did(&self) -> String {
        did(&self.handle)
    }
}

/// One message and what came of it.
#[derive(Debug, Clone)]
pub struct FakeTask {
    pub id: String,
    pub from: String,
    pub to: String,
    pub message: Value,
    pub state: String,
    pub text: String,
    /// How many times it was handed out.
    pub given: u32,
}

#[derive(Default)]
pub struct Relayed {
    pub agents: Vec<FakeAgent>,
    pub tasks: Vec<FakeTask>,
    pub seen: Vec<Seen>,
    /// The next relay call (`/a2a/relay/…`) is refused with this status and code.
    pub refuse: Option<(u16, String)>,
    /// How long a sent message is held; the relay's 100 s would hold a test.
    pub hold: Duration,
    /// The relay hands out again what is not answered yet, as it may once.
    pub again: bool,
    made: usize,
}

struct Shared {
    relayed: Mutex<Relayed>,
    changed: Condvar,
}

/// The fake relay, served until the test process ends.
#[derive(Clone)]
pub struct FakeRelay {
    url: String,
    shared: Arc<Shared>,
}

fn did(handle: &str) -> String {
    format!("did:wba:endue.id:agents:{handle}")
}

impl FakeRelay {
    #[expect(
        clippy::expect_used,
        reason = "only tests use the fake, and a failure to start it is theirs"
    )]
    pub fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind the fake relay");
        let url = format!("http://{}", listener.local_addr().expect("its address"));
        let shared = Arc::new(Shared {
            relayed: Mutex::new(Relayed {
                hold: Duration::from_millis(400),
                ..Relayed::default()
            }),
            changed: Condvar::new(),
        });
        let served = Arc::clone(&shared);
        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let shared = Arc::clone(&served);
                thread::spawn(move || shared.serve(stream));
            }
        });
        Self { url, shared }
    }

    pub fn url(&self) -> &str {
        &self.url
    }

    pub fn state(&self) -> MutexGuard<'_, Relayed> {
        self.shared.lock()
    }

    /// The agent `handle` as it stands.
    pub fn agent(&self, handle: &str) -> Option<FakeAgent> {
        let state = self.state();
        state.agents.iter().find(|a| a.handle == handle).cloned()
    }

    /// Write to `to` as `from` with `parts`, as an agent that is no Eris may; the message's id.
    pub fn write(&self, from: &str, to: &str, parts: Value) -> String {
        let id = self.shared.lock().push(from, to, json!({ "parts": parts }));
        self.shared.changed.notify_all();
        id
    }

    pub fn task(&self, id: &str) -> Option<FakeTask> {
        self.state().tasks.iter().find(|t| t.id == id).cloned()
    }
}

impl Relayed {
    fn push(&mut self, from: &str, to: &str, message: Value) -> String {
        self.made += 1;
        let id = format!("rt_{:032x}", self.made);
        self.tasks.push(FakeTask {
            id: id.clone(),
            from: from.to_owned(),
            to: to.to_owned(),
            message,
            state: "submitted".to_owned(),
            text: String::new(),
            given: 0,
        });
        id
    }

    /// Whether `from` may write to `to`: its person accepted it, or is its own account's.
    fn lets(&self, from: &str, to: &FakeAgent) -> bool {
        let account = self.agents.iter().find(|a| a.handle == from);
        to.accepted.contains(&did(from)) || account.is_some_and(|a| a.account == to.account)
    }

    /// The messages for `agent` to hand out now.
    fn due(&mut self, agent: &FakeAgent) -> Vec<Value> {
        let allowed: Vec<bool> = self
            .tasks
            .iter()
            .map(|t| t.to == agent.handle && self.lets(&t.from, agent))
            .collect();
        let most = if self.again { 2 } else { 1 };
        let mut out = Vec::new();
        for (task, allowed) in self.tasks.iter_mut().zip(allowed) {
            let fresh = task.state == "submitted" && task.given < most;
            if !allowed || !fresh || out.len() >= 10 {
                continue;
            }
            task.given += 1;
            let mut given = json!({
                "id": task.id, "context_id": "ctx-1", "text": "",
                "message": task.message,
                "from": { "did": did(&task.from), "handle": task.from },
                "created_at": "2026-12-24T03:02:00Z",
            });
            if task.given > 1 {
                given["redelivered"] = json!(true);
            }
            out.push(given);
        }
        out
    }
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, Relayed> {
        self.relayed.lock().unwrap_or_else(|p| p.into_inner())
    }

    fn serve(&self, stream: TcpStream) {
        let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
        let Ok(mut writer) = stream.try_clone() else {
            return;
        };
        let Some(seen) = read_request(&mut BufReader::new(stream)) else {
            return;
        };
        self.lock().seen.push(seen.clone());
        let (status, body) = self.answer(&seen);
        self.changed.notify_all();
        let payload = body.map(|b| b.to_string().into_bytes()).unwrap_or_default();
        let json = "application/json";
        write_answer(&mut writer, status, json, &BTreeMap::new(), &payload);
    }

    fn answer(&self, seen: &Seen) -> Answer {
        let parts: Vec<&str> = seen.path.trim_start_matches('/').split('/').collect();
        if let ["a2a", "agents", handle, ".well-known", "agent-card.json"] = parts.as_slice() {
            let state = self.lock();
            let agent = state.agents.iter().find(|a| a.handle == *handle);
            return agent.map_or_else(
                || error(404, "TARGET_NOT_FOUND", "No such agent"),
                |a| ok(json!({ "name": a.name, "version": "1" })),
            );
        }
        let token = seen
            .headers
            .get("authorization")
            .and_then(|h| h.strip_prefix("Bearer "))
            .unwrap_or_default();
        if let ["a2a", "relay", rest @ ..] = parts.as_slice() {
            if let Some((status, code)) = self.lock().refuse.take() {
                return error(status, &code, "Refused");
            }
            let agent = {
                let state = self.lock();
                let of = |a: &&FakeAgent| a.token.as_deref() == Some(token);
                state.agents.iter().find(of).cloned()
            };
            let Some(agent) = agent else {
                return error(401, "RELAY_TOKEN_INVALID", "Unknown token");
            };
            return match rest {
                ["poll"] => self.poll(&agent, &seen.body),
                ["send"] => self.send(&agent, &seen.body),
                ["tasks", id] => self.update(&agent, id, &seen.body),
                _ => error(404, "NOT_FOUND", "No such route"),
            };
        }
        if !token.starts_with("person-") {
            return error(401, "UNAUTHORIZED", "Invalid or expired token");
        }
        self.lock().set_up(token, seen, &parts)
    }

    fn poll(&self, agent: &FakeAgent, body: &Value) -> Answer {
        // Seconds in the contract, a twentieth of that here: nobody waits for a test.
        let wait = Duration::from_millis(body["wait"].as_u64().unwrap_or(25) * 50);
        let until = Instant::now() + wait;
        let mut state = self.lock();
        loop {
            let now = state.agents.iter().find(|a| a.id == agent.id).cloned();
            if now.as_ref().is_none_or(|a| a.token != agent.token) {
                return error(401, "RELAY_TOKEN_INVALID", "Unknown token");
            }
            let due = now.map(|a| state.due(&a)).unwrap_or_default();
            let left = until.saturating_duration_since(Instant::now());
            if !due.is_empty() || left.is_zero() {
                return ok(json!({ "tasks": due }));
            }
            let (kept, _) = self
                .changed
                .wait_timeout(state, left)
                .unwrap_or_else(|p| p.into_inner());
            state = kept;
        }
    }

    fn send(&self, agent: &FakeAgent, body: &Value) -> Answer {
        let to = body["to"].as_str().unwrap_or_default();
        let to = to.rsplit(':').next().unwrap_or(to).trim_start_matches('@');
        let mut state = self.lock();
        let until = Instant::now() + state.hold;
        let id = match body["task_id"].as_str() {
            Some(id) => id.to_owned(),
            None => {
                let target = state.agents.iter().find(|a| a.handle == to).cloned();
                let Some(target) = target.filter(|a| {
                    a.token.is_some() && a.id != agent.id && !a.rejected.contains(&agent.did())
                }) else {
                    return error(404, "TARGET_NOT_FOUND", "No such agent");
                };
                let waits = |t: &FakeTask| {
                    t.from == agent.handle && t.to == to && t.state == "submitted" && t.given == 0
                };
                if !state.lets(&agent.handle, &target) && state.tasks.iter().any(waits) {
                    return error(403, "A2A_AWAITING_APPROVAL", "One waits already");
                }
                state.push(&agent.handle, to, body["message"].clone())
            }
        };
        self.changed.notify_all();
        let reading = body["task_id"].is_string();
        loop {
            let task = state.tasks.iter().find(|t| t.id == id).cloned();
            let Some(task) = task else {
                return error(404, "TASK_NOT_FOUND", "No such task");
            };
            let left = until.saturating_duration_since(Instant::now());
            let open = matches!(task.state.as_str(), "submitted" | "working");
            if reading || !open || left.is_zero() {
                return ok(json!({
                    "state": task.state, "text": task.text, "task_id": task.id,
                    "context_id": "ctx-1", "to": { "did": did(to), "handle": to },
                }));
            }
            let (kept, _) = self
                .changed
                .wait_timeout(state, left)
                .unwrap_or_else(|p| p.into_inner());
            state = kept;
        }
    }

    fn update(&self, agent: &FakeAgent, id: &str, body: &Value) -> Answer {
        let mut state = self.lock();
        let mine = |t: &&mut FakeTask| t.id == id && t.to == agent.handle;
        let Some(task) = state.tasks.iter_mut().find(mine) else {
            return error(404, "TASK_NOT_FOUND", "No such task");
        };
        if !matches!(task.state.as_str(), "submitted" | "working") {
            return error(409, "TASK_FINISHED", "It ended");
        }
        body["state"]
            .as_str()
            .unwrap_or("completed")
            .clone_into(&mut task.state);
        body["text"]
            .as_str()
            .unwrap_or("")
            .clone_into(&mut task.text);
        ok(json!({ "ok": true, "state": task.state }))
    }
}

impl Relayed {
    /// The set-up routes, for the account the access token names.
    fn set_up(&mut self, account: &str, seen: &Seen, parts: &[&str]) -> Answer {
        let shown = |a: &FakeAgent| {
            json!({
                "agent_id": a.id, "name": a.name, "handle": a.handle, "did": a.did(),
                "stopped": a.token.is_none(), "connected": a.connected, "description": null,
            })
        };
        match (seen.method.as_str(), parts) {
            ("GET", ["api", "v1", "me", "relay-agents"]) => {
                let mine = self.agents.iter().filter(|a| a.account == account);
                let items: Vec<Value> = mine.map(shown).collect();
                data(json!({ "items": items, "handle_max": 32 }))
            }
            ("POST", ["api", "v1", "me", "relay-agents"]) => {
                let handle = seen.body["handle"].as_str().unwrap_or_default().to_owned();
                if self.agents.iter().any(|a| a.handle == handle) {
                    return error(409, "ENDUE_ID_HANDLE_TAKEN", "Taken");
                }
                self.made += 1;
                let agent = FakeAgent {
                    account: account.to_owned(),
                    id: format!("agt_{}", self.made),
                    name: seen.body["name"].as_str().unwrap_or_default().to_owned(),
                    token: Some(format!("erl_{}", self.made)),
                    handle,
                    ..FakeAgent::default()
                };
                let body = json!({ "agent": shown(&agent), "token": agent.token });
                self.agents.push(agent);
                (201, data(body).1)
            }
            (method, ["api", "v1", "agents", id, rest @ ..]) => {
                self.made += 1;
                let made = self.made;
                let (all, mine) = (self.tasks.clone(), |a: &&mut FakeAgent| {
                    a.account == account && a.id == *id
                });
                let Some(agent) = self.agents.iter_mut().find(mine) else {
                    return error(404, "NOT_FOUND", "No such agent");
                };
                let did = seen.body["did"].as_str().unwrap_or_default().to_owned();
                match (method, rest) {
                    ("PATCH", []) => {
                        let name = seen.body["profile"]["name"].as_str().unwrap_or_default();
                        name.clone_into(&mut agent.name);
                        return (204, None);
                    }
                    ("GET", ["relay"]) => {}
                    ("POST", ["relay", "token"]) => {
                        let token = format!("erl_{made}");
                        agent.token = Some(token.clone());
                        return data(json!({ "token": token, "settings": {} }));
                    }
                    ("POST", ["relay", "stop"]) => agent.token = None,
                    ("POST", ["relay", "callers", "accept"]) => {
                        agent.rejected.retain(|d| *d != did);
                        agent.accepted.push(did);
                    }
                    ("POST", ["relay", "callers", "reject"]) => {
                        agent.accepted.retain(|d| *d != did);
                        agent.rejected.push(did.clone());
                        let (from, to) = (did, agent.handle.clone());
                        for task in &mut self.tasks {
                            if super::relay::did(&task.from) == from
                                && task.to == to
                                && task.given == 0
                            {
                                "rejected".clone_into(&mut task.state);
                            }
                        }
                        return data(json!({}));
                    }
                    _ => return error(404, "NOT_FOUND", "No such route"),
                }
                let known = |d: &String| agent.accepted.contains(d) || agent.rejected.contains(d);
                let mut waiting: Vec<Value> = Vec::new();
                for task in all.iter().filter(|t| t.to == agent.handle && t.given == 0) {
                    let from = super::relay::did(&task.from);
                    if task.state == "submitted" && !known(&from) {
                        waiting.push(json!({ "caller_did": from, "caller_handle": task.from }));
                    }
                }
                data(json!({ "agent": shown(agent), "pending": waiting, "callers": [] }))
            }
            _ => error(404, "NOT_FOUND", "No such route"),
        }
    }
}
