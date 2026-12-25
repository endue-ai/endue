//! endue AI's local agents (`specs/platform/v0/local-agents.openapi.yaml`, ADR 0963): the agent the
//! person's Eris is for others, made and answered for with the session, and the relay that carries
//! its messages with the agent's own token and never the session's.

use std::fmt;
use std::sync::Arc;
use std::time::Duration;

use desk_sys::net::Method;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::http::encode;
use crate::{Platform, Result, Tokens};

/// The longest one poll waits for a message, in seconds.
pub const RELAY_WAIT: u64 = 25;
/// The longest a sent message's call is held; the relay lets go after 100 s.
const HELD: Duration = Duration::from_secs(120);
/// How much longer than its own wait a poll may take.
const SLACK: Duration = Duration::from_secs(15);
/// The most of an answer that reaches the agent that wrote, in characters.
pub const MAX_RELAY_TEXT: usize = 6000;

const MINE: &str = "/api/v1/me/relay-agents";

/// A local agent of the account.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct RelayAgent {
    pub agent_id: String,
    pub name: String,
    pub handle: String,
    pub did: String,
    #[serde(default)]
    pub stopped: bool,
    /// Something reads its messages now.
    #[serde(default)]
    pub connected: bool,
}

#[derive(Deserialize)]
struct Items {
    items: Vec<RelayAgent>,
}

/// An agent just made, and its token, which endue AI shows this once.
#[derive(Clone, PartialEq, Eq, Deserialize)]
pub struct RelayAgentMade {
    pub agent: RelayAgent,
    pub token: String,
}

impl fmt::Debug for RelayAgentMade {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("RelayAgentMade")
            .field("agent", &self.agent)
            .finish_non_exhaustive()
    }
}

/// An agent whose first message waits for the person.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct RelayPending {
    pub caller_did: String,
    #[serde(default)]
    pub caller_handle: Option<String>,
}

#[derive(Deserialize)]
struct Callers {
    #[serde(default)]
    pending: Option<Vec<RelayPending>>,
}

#[derive(Deserialize)]
struct Token {
    token: String,
}

#[derive(Deserialize)]
struct Card {
    name: String,
}

impl Platform {
    /// The account's local agents, the newest first.
    pub fn relay_agents(&self) -> Result<Vec<RelayAgent>> {
        let read: Items = self.read(Method::Get, MINE, None, "local agents")?;
        Ok(read.items)
    }

    /// Register a local agent. Its handle is its address for good.
    pub fn make_relay_agent(&self, name: &str, handle: &str) -> Result<RelayAgentMade> {
        let body = json!({ "name": name, "handle": handle });
        self.read(Method::Post, MINE, Some(&body), "the local agent")
    }

    /// Give the local agent `id` another name.
    pub fn name_relay_agent(&self, id: &str, name: &str) -> Result<()> {
        let path = format!("/api/v1/agents/{}", encode(id));
        let body = json!({ "profile": { "name": name } });
        self.send(Method::Patch, &path, Some(&body))
    }

    /// The agents that wait for the person's yes to write to `id`.
    pub fn relay_pending(&self, id: &str) -> Result<Vec<RelayPending>> {
        let read: Callers = self.read(Method::Get, &of(id, ""), None, "who waits")?;
        Ok(read.pending.unwrap_or_default())
    }

    /// A new token for `id`, which takes messages again if it was stopped; the one before ends.
    pub fn relay_token(&self, id: &str) -> Result<String> {
        let body = json!({ "enable": true });
        let read: Token = self.read(Method::Post, &of(id, "/token"), Some(&body), "the token")?;
        Ok(read.token)
    }

    /// End the token of `id` and every message under way.
    pub fn stop_relay(&self, id: &str) -> Result<()> {
        self.send(Method::Post, &of(id, "/stop"), Some(&json!({})))
    }

    /// Let `did` write to `id`, before it asks or after, or turn it away.
    pub fn answer_relay_caller(&self, id: &str, did: &str, accept: bool) -> Result<()> {
        let what = if accept { "accept" } else { "reject" };
        let path = of(id, &format!("/callers/{what}"));
        self.send(Method::Post, &path, Some(&json!({ "did": did })))
    }

    /// The name on the public card of the agent `handle`; `NotFound` when there is none.
    pub fn relay_card(&self, handle: &str) -> Result<String> {
        let path = format!("/a2a/agents/{}/.well-known/agent-card.json", encode(handle));
        let card: Card = self.read(Method::Get, &path, None, "the agent's card")?;
        Ok(card.name)
    }

    /// The relay at this platform, for the agent whose `token` it is.
    pub fn relay(&self, token: &str) -> Relay {
        Relay(Self {
            tokens: Arc::new(Own(token.to_owned())),
            ..self.clone()
        })
    }
}

fn of(id: &str, rest: &str) -> String {
    format!("/api/v1/agents/{}/relay{rest}", encode(id))
}

/// The agent's own token: there is no other to try after a refusal.
struct Own(String);

impl Tokens for Own {
    fn token(&self) -> Option<String> {
        Some(self.0.clone())
    }

    fn refresh(&self, _: &str) -> Option<String> {
        None
    }
}

/// Who wrote.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct RelayFrom {
    #[serde(default)]
    pub did: String,
    #[serde(default)]
    pub handle: Option<String>,
}

/// A message to answer.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct RelayTask {
    pub id: String,
    pub from: RelayFrom,
    /// The A2A message, as it came.
    #[serde(default)]
    pub message: Value,
}

impl RelayTask {
    /// Its first data part, if it has one.
    pub fn data(&self) -> Option<&Value> {
        let parts = self.message.get("parts")?.as_array()?;
        parts.iter().find_map(|part| part.get("data"))
    }
}

#[derive(Deserialize)]
struct Tasks {
    tasks: Vec<Value>,
}

/// How a sent message stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RelayState {
    /// Not picked up yet, or their person has not accepted this agent.
    Submitted,
    Working,
    Completed,
    Failed,
    Canceled,
    /// Their person turned this agent away.
    Rejected,
    /// The agent asks back, or something this client does not know.
    #[serde(other)]
    InputRequired,
}

/// What came of a sent message so far.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct RelaySent {
    pub state: RelayState,
    #[serde(default)]
    pub text: String,
    pub task_id: String,
}

/// The relay as one local agent: its `Debug` leaves the token out.
#[derive(Clone)]
pub struct Relay(Platform);

impl fmt::Debug for Relay {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_tuple("Relay").field(&self.0.base).finish()
    }
}

impl Relay {
    /// The messages that wait, or the first that comes within `wait` seconds (`RELAY_WAIT` at most).
    pub fn poll(&self, wait: u64) -> Result<Vec<RelayTask>> {
        let body = json!({ "wait": wait });
        let within = Duration::from_secs(wait) + SLACK;
        let read: Tasks = self.0.read_within(
            Method::Post,
            "/a2a/relay/poll",
            Some(&body),
            "messages",
            within,
        )?;
        // One that does not read as a message leaves the others.
        let tasks = read.tasks.into_iter();
        Ok(tasks
            .filter_map(|task| serde_json::from_value(task).ok())
            .collect())
    }

    /// Write to `to`: `text` for any agent, `data` for one that knows its shape. Held until the
    /// answer, or until the relay lets go; a call that failed may still have been delivered.
    pub fn send(&self, to: &str, text: &str, data: &Value) -> Result<RelaySent> {
        let body = json!({
            "to": to,
            "message": { "parts": [{ "text": text }, { "data": data }] },
        });
        self.sent(&body, HELD)
    }

    /// How the message `task` to `to` stands now.
    pub fn read(&self, to: &str, task: &str) -> Result<RelaySent> {
        self.sent(&json!({ "to": to, "task_id": task }), self.0.timeout)
    }

    fn sent(&self, body: &Value, within: Duration) -> Result<RelaySent> {
        let path = "/a2a/relay/send";
        self.0
            .read_within(Method::Post, path, Some(body), "the message", within)
    }

    /// Answer `task` for good; the agent that wrote reads the text alone.
    pub fn answer(&self, task: &str, text: &str) -> Result<()> {
        self.update(task, &json!({ "text": text }))
    }

    /// `task` is being seen to: it is not handed out again, and has a day.
    pub fn working(&self, task: &str, text: &str) -> Result<()> {
        self.update(task, &json!({ "state": "working", "text": text }))
    }

    /// `task` will not be done; `text` says why.
    pub fn fail(&self, task: &str, text: &str) -> Result<()> {
        self.update(task, &json!({ "state": "failed", "text": text }))
    }

    fn update(&self, task: &str, body: &Value) -> Result<()> {
        let path = format!("/a2a/relay/tasks/{}", encode(task));
        self.0.send(Method::Post, &path, Some(body))
    }
}
