//! What the fake platform keeps: tokens it accepts, agents with their facets, the catalog,
//! conversations, topics and routines, a failure to answer next, a delay, and the requests it saw.

use std::collections::{BTreeMap, BTreeSet};
use std::time::Duration;

use serde_json::{Value, json};

use super::Seen;
use super::account::FakeAccount;
use super::connectors::FakeConnectors;
use super::spaces::FakeSpace;

/// One agent and its facets.
#[derive(Debug, Clone, PartialEq)]
pub struct FakeAgent {
    pub id: String,
    pub slug: String,
    pub name: String,
    pub status: String,
    /// Another person's agent: every call about it is 403.
    pub foreign: bool,
    pub description: Option<String>,
    pub role: String,
    pub languages: Vec<String>,
    pub personality: Value,
    pub personal_color: Option<String>,
    pub source_catalog: Option<Value>,
    pub created_at: String,
    pub updated_at: String,
    /// Every revision, oldest first: `{ rev, content, source, restored_from_rev?, created_at }`.
    pub revisions: Vec<Value>,
    pub active_rev: Option<u64>,
    pub visibility: String,
    pub model: Option<String>,
    pub skills: Vec<Value>,
    pub connectors: Vec<Value>,
    pub traits: Vec<Value>,
    /// The built-in tool groups the agent may not use.
    pub disabled_tool_groups: Vec<String>,
    /// Further keys of the agent's own answer (`avatar_url`, `character_image_url`,
    /// `live_enabled`, `mcp_enabled`), as an object.
    pub more: Value,
}

#[derive(Debug)]
pub struct State {
    pub seen: Vec<Seen>,
    pub tokens: BTreeSet<String>,
    pub agents: Vec<FakeAgent>,
    pub catalog: Vec<Value>,
    pub conversations: Vec<Value>,
    /// Conversation IDs and their bound agent for the fake run endpoints.
    pub chat_conversations: BTreeMap<String, String>,
    /// What every conversation run streams (`POST …/runs`), frame by frame.
    pub chat_stream: String,
    /// What `GET …/attach` streams; `None` answers 204, as when no run is in flight.
    pub attach_stream: Option<String>,
    /// How long the fake waits between the frames of a stream.
    pub chat_gap: Option<Duration>,
    /// How long a stream stays open after its last frame: to the end of it, or until the run is
    /// cancelled (`POST …/cancel`), when it ends with a `RUN_CANCELLED` error event.
    pub chat_hold: Option<Duration>,
    /// Each conversation's message rows, oldest first, as `GET …/messages` answers them.
    pub messages: BTreeMap<String, Vec<Value>>,
    /// When the person last read each conversation (`last_read_at`); `POST …/read` sets it.
    pub read_at: BTreeMap<String, String>,
    /// Conversations whose stream is open now, and the cancels asked while it was.
    pub(super) streaming: BTreeSet<String>,
    pub(super) cancelled: BTreeSet<String>,
    /// The person's Eris on endue AI (`GET /api/v1/ai/secretary`): her agent and conversation;
    /// `None` answers that the account has none.
    pub eris: Option<(String, String)>,
    /// Agents' topics, as endue AI answers them (`agent_id` names each one's agent), the latest
    /// activity first (`fake/side.rs`).
    pub topics: Vec<Value>,
    /// The person's routines, whole: prompt, webhook address and all, as endue AI keeps them.
    pub routines: Vec<Value>,
    /// The person's installed skills (`GET /api/v1/me/skills`), as endue AI answers each one.
    pub installed_skills: Vec<Value>,
    /// The person's connections to services (`GET /api/v1/connections`).
    pub connections: Vec<Value>,
    /// The endue OS devices attached to agents (`agent_id` names each one's agent).
    pub os_devices: Vec<Value>,
    /// Agents' channel pairings (`agent_id` names each one's agent, `fake/reach.rs`).
    pub pairings: Vec<Value>,
    /// Files agents made (`agent_id` names each one's agent), and themes kept, by agent
    /// (`fake/sheet.rs`).
    pub files: Vec<Value>,
    pub themes: BTreeMap<String, Value>,
    /// Goal drafts, the newest first, and the agents they drafted; whether endue AI has goal
    /// drafts off; the code the next new draft is refused with (`fake/goals.rs`).
    pub goal_jobs: Vec<Value>,
    pub goal_definitions: Vec<Value>,
    pub goals_off: bool,
    pub goal_refusal: Option<String>,
    /// Each agent's skills as its runs resolve them (`fake/commands.rs`).
    pub resolved: BTreeMap<String, Value>,
    /// The routines whose run started now is still going (`fake/routines.rs`).
    pub running: BTreeSet<String>,
    /// Agents' document collections, documents and their versions (`fake/knowledge.rs`).
    pub knowledge_collections: Vec<Value>,
    pub knowledge_documents: Vec<Value>,
    pub knowledge_versions: Vec<Value>,
    /// Text already added, by its idempotency key: what was answered.
    pub(super) knowledge_keys: BTreeMap<String, Value>,
    /// Agents' memories, as endue AI keeps them (`agent_id` names each one's agent), the
    /// newest first (`fake/memories.rs`).
    pub memories: Vec<Value>,
    /// The spaces, in the order the list answers them.
    pub spaces: Vec<FakeSpace>,
    /// The signed-in person's account, preferences and notification channels.
    pub account: FakeAccount,
    /// The desk's keys and the account's connectors (ADR 0407).
    pub connectors: FakeConnectors,
    /// The next answer, whatever is asked: status, code and message of an error envelope.
    pub fail_next: Option<(u16, String, String)>,
    /// The `details` of the next failure's envelope, if it has any.
    pub fail_details: Option<Value>,
    /// Paths (without query) answered with an error envelope every time: status, code, message.
    pub fail_at: BTreeMap<String, (u16, String, String)>,
    /// How long every answer waits.
    pub delay: Option<Duration>,
    /// Pictures served without a token, by path: the media type and the bytes.
    pub pictures: BTreeMap<String, (String, Vec<u8>)>,
    /// Bodies the board's reads answer, by path (`fake/board.rs`); a path without one answers
    /// what endue AI answers for an agent with nothing of the kind.
    pub answers: BTreeMap<String, Value>,
    /// Authenticated responses keyed by HTTP verb and gateway path.
    pub(super) replies: BTreeMap<(String, String), Value>,
    /// Each conversation's approval level, by id, as a new conversation or a change set it.
    pub levels: BTreeMap<String, String>,
    /// The words a dictation answers (`fake/voice.rs`).
    pub voice_words: String,
    /// The voice a speech says it was read in (`fake/voice.rs`): none leaves `tts.voice` out.
    pub speech_voice: Option<String>,
    pub(super) clock: u64,
}

impl State {
    pub(super) fn new() -> Self {
        Self {
            seen: Vec::new(),
            tokens: BTreeSet::from(["token-1".to_owned()]),
            agents: Vec::new(),
            catalog: vec![catalog_agent()],
            conversations: Vec::new(),
            chat_conversations: BTreeMap::new(),
            eris: None,
            chat_stream: concat!(
                "event: delta\ndata: {\"run_id\":\"run_fixture\",\"content\":\"Partial\"}\n\n",
                "event: done\ndata: {\"run_id\":\"run_fixture\",\"stop_reason\":\"final\",",
                "\"message\":{\"role\":\"assistant\",\"content\":\"The outline is ready.\"}}\n\n"
            )
            .to_owned(),
            attach_stream: None,
            chat_gap: None,
            chat_hold: None,
            messages: BTreeMap::new(),
            read_at: BTreeMap::new(),
            streaming: BTreeSet::new(),
            cancelled: BTreeSet::new(),
            topics: Vec::new(),
            routines: Vec::new(),
            memories: Vec::new(),
            installed_skills: Vec::new(),
            connections: Vec::new(),
            os_devices: Vec::new(),
            pairings: Vec::new(),
            files: Vec::new(),
            themes: BTreeMap::new(),
            goal_jobs: Vec::new(),
            goal_definitions: Vec::new(),
            goals_off: false,
            goal_refusal: None,
            resolved: BTreeMap::new(),
            running: BTreeSet::new(),
            knowledge_collections: Vec::new(),
            knowledge_documents: Vec::new(),
            knowledge_versions: Vec::new(),
            knowledge_keys: BTreeMap::new(),
            spaces: Vec::new(),
            account: FakeAccount::default(),
            connectors: FakeConnectors::default(),
            fail_next: None,
            fail_details: None,
            fail_at: BTreeMap::new(),
            delay: None,
            pictures: BTreeMap::new(),
            answers: BTreeMap::new(),
            replies: BTreeMap::new(),
            levels: BTreeMap::new(),
            voice_words: String::new(),
            speech_voice: Some("fake-voice".to_owned()),
            clock: 0,
        }
    }

    /// A timestamp later than every one before it.
    pub(super) fn tick(&mut self) -> String {
        self.clock += 1;
        let (minute, second) = (self.clock / 60 % 60, self.clock % 60);
        format!("2026-11-01T09:{minute:02}:{second:02}Z")
    }

    /// Accept `token` from now on.
    pub fn accept(&mut self, token: &str) {
        self.tokens.insert(token.to_owned());
    }

    /// Accept no token any more, as when endue ID revoked them.
    pub fn refuse(&mut self, token: &str) {
        self.tokens.remove(token);
    }

    /// Answer the next request with an error envelope.
    pub fn fail_next(&mut self, status: u16, code: &str, message: &str) {
        self.fail_next = Some((status, code.to_owned(), message.to_owned()));
    }

    /// Answer the next request with an error envelope that carries `details`.
    pub fn fail_next_with(&mut self, status: u16, code: &str, details: Value) {
        self.fail_next(status, code, code);
        self.fail_details = Some(details);
    }

    /// Answer every request to `path` with an error envelope from now on.
    pub fn fail_at(&mut self, path: &str, status: u16, code: &str, message: &str) {
        let error = (status, code.to_owned(), message.to_owned());
        self.fail_at.insert(path.to_owned(), error);
    }

    /// Supply a successful response for one authenticated verb and path.
    pub fn reply_to(&mut self, method: &str, path: &str, body: Value) {
        self.replies
            .insert((method.to_owned(), path.to_owned()), body);
    }

    /// Answer a GET of `path` (without query) with `body`, as endue AI would.
    pub fn answer_at(&mut self, path: &str, body: Value) {
        self.answers.insert(path.to_owned(), body);
    }

    /// Seed an agent of the person's with `name` and role; its id.
    pub fn add_agent(&mut self, name: &str, role: &str) -> String {
        let id = format!("ag_{:026}", self.agents.len() + 1);
        let at = self.tick();
        let slug = slug_of(name, self.agents.len() + 1);
        self.agents.push(FakeAgent {
            id: id.clone(),
            slug,
            name: name.to_owned(),
            status: "active".to_owned(),
            foreign: false,
            description: None,
            role: role.to_owned(),
            languages: vec!["en".to_owned()],
            personality: json!({
                "v": "1.0", "tone": 0.7, "agency": 0.3, "thinking": 0.2, "rigor": 0.85,
                "expression": 0.7, "humor": 0.15, "integrity": 0.85, "epistemic_humility": 0.65
            }),
            personal_color: Some("#B6A3F5".to_owned()),
            source_catalog: None,
            created_at: at.clone(),
            updated_at: at,
            revisions: Vec::new(),
            active_rev: None,
            visibility: "private".to_owned(),
            model: None,
            skills: Vec::new(),
            connectors: Vec::new(),
            traits: Vec::new(),
            disabled_tool_groups: Vec::new(),
            more: Value::Null,
        });
        id
    }

    /// Seed another person's agent; its id.
    pub fn add_foreign_agent(&mut self, name: &str) -> String {
        let id = self.add_agent(name, "someone else's");
        if let Some(agent) = self.agents.last_mut() {
            agent.foreign = true;
        }
        id
    }

    pub fn agent(&self, id: &str) -> Option<&FakeAgent> {
        self.agents.iter().find(|a| a.id == id)
    }

    pub(super) fn agent_mut(&mut self, id: &str) -> Option<&mut FakeAgent> {
        self.agents.iter_mut().find(|a| a.id == id)
    }

    /// Seed a conversation with `agent_id`: its last run's status and whether it waits; its id.
    pub fn add_conversation(
        &mut self,
        agent_id: &str,
        title: &str,
        run: Option<&str>,
        awaiting: bool,
    ) -> String {
        let id = format!("cnv_{}", self.conversations.len() + 1);
        let at = self.tick();
        let mut conversation = json!({
            "id": id, "agent_id": agent_id, "owner_id": "usr_1", "title": title,
            "status": "active", "message_count": 2, "last_message_at": at,
            "last_message_preview": format!("About {title}"), "awaiting_input": awaiting,
            "created_at": at, "updated_at": at, "space_id": null
        });
        if let Some(run) = run {
            conversation["last_run_status"] = json!(run);
            if run == "failed" {
                conversation["last_run_error_code"] = json!("LLM_TIMEOUT");
            }
        }
        // The most recently active first, as endue AI sorts them.
        self.conversations.insert(0, conversation);
        id
    }
}

impl State {
    /// The agent a conversation is bound to: one created through the fake, or a seeded one.
    pub(super) fn agent_of(&self, conversation: &str) -> Option<String> {
        self.chat_conversations
            .get(conversation)
            .cloned()
            .or_else(|| {
                self.conversations
                    .iter()
                    .find(|c| c["id"] == conversation)
                    .and_then(|c| c["agent_id"].as_str().map(str::to_owned))
            })
    }

    /// Seed a message row of `conversation` (`role`, `content`, `run_id`, `tool_calls`, …): `row`
    /// with an id and a time added when it has none; its id.
    pub fn add_message(&mut self, conversation: &str, mut row: Value) -> String {
        let rows = self.messages.get(conversation).map_or(0, Vec::len);
        let id = row["id"]
            .as_str()
            .map_or_else(|| format!("msg_{}", rows + 1), str::to_owned);
        row["id"] = json!(id);
        if row.get("created_at").is_none() {
            row["created_at"] = json!(self.tick());
        }
        self.messages
            .entry(conversation.to_owned())
            .or_default()
            .push(row);
        id
    }
}

/// The slug endue AI derives from a name.
pub(super) fn slug_of(name: &str, n: usize) -> String {
    let slug: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let slug = slug.trim_matches('-').to_owned();
    if slug.is_empty() {
        format!("agent-{n}")
    } else {
        slug
    }
}

fn catalog_agent() -> Value {
    let l10n = |en: &str, ko: &str| json!({ "en": en, "ko": ko });
    json!({
        "id": "cat_support_mail", "slug": "support-mail", "category": "support", "tags": ["mail"],
        "featured": true, "publisher": { "kind": "official", "name": "endue" }, "version": 3,
        "manifest": {
            "identity": {
                "name": "Mailie", "role": l10n("Support mail", "고객 메일"),
                "avatar_url": "https://cdn.endue.ai/c/mailie.png"
            },
            "tagline": l10n("Answers support mail", "고객 문의 메일에 답해요"),
            "description": l10n("Reads and answers.", "읽고 답해요."),
            "strengths": [l10n("Fast", "빨라요")],
            "use_cases": [{
                "title": l10n("Refunds", "환불"),
                "example": l10n("Answer this refund mail", "이 환불 메일에 답해 줘")
            }],
            "connectors": [{ "type": "gmail", "required": true }],
            "channels": ["web", "slack"],
            "preset": { "traits": ["personality"], "skills": ["mail-triage"], "model": null }
        },
        "published_at": "2026-10-01T00:00:00Z"
    })
}
