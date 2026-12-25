//! endue AI's platform API (`/api/v1`), the subset specs/platform/v0 writes down: the person's endue
//! AI agents, what Studio shows of them, the agent catalog, the conversations of the Home board
//! (ADR 0122) and an agent's conversation read and written as endue.ai's thread does, its topics
//! and routines as the side of its window lists them, the spaces the person can open (ADR 0129), the person's own account settings (ADR
//! 0130), an agent's face and the rest of what Studio's board shows (ADR 0232), and the account's
//! connectors through the desk's own key (ADR 0407, `Connectors`), the decision relay (ADR 0462,
//! `decide`), and the relay that brings friends' Erises (ADR 0963, `Relay`). Every other call
//! carries the endue ID access token `Tokens` hands out, sends no Origin header, waits 15 s at most
//! and, after a 401, refreshes the token once and tries once more. The error envelope
//! `{ error: { code, message } }` becomes a typed `PlatformError`.

use std::sync::Arc;
use std::time::Duration;

mod abilities;
mod agents;
mod board;
mod catalog;
mod chat;
mod commands;
mod conditions;
mod connectors;
mod decisions;
mod error;
mod facets;
#[cfg(feature = "fake")]
pub mod fake;
mod find;
mod frames;
mod goals;
mod handoff;
mod http;
mod knowledge;
mod me;
mod media;
mod memories;
mod messages;
mod pictures;
mod question;
mod reach;
mod relay;
mod resources;
mod routines;
mod run;
mod schedule;
mod sheet;
pub mod space_community;
mod space_documents;
pub mod space_work;
mod spaces;
mod stream;
mod topics;
mod voice;
pub mod wire;
pub mod wire_account;
pub mod wire_board;
pub mod wire_catalog;
pub mod wire_chat;
pub mod wire_connectors;
pub mod wire_documents;
pub mod wire_side;
pub mod wire_spaces;
mod work;

pub use abilities::{InstalledSkill, TRAIT_KEYS};
pub use agents::Switch;
pub use board::MEMORIES;
pub use chat::{ChatConversation, ChatDone, ChatState, ChatTurn};
pub use commands::SkillCommand;
pub use conditions::{
    AgentModels, ApprovalLevel, Conditions, ConversationState, Environment, MAX_MODELS,
};
pub use connectors::{Answer, Connectors, KEY_REFUSED, RateLimit};
pub use decisions::{DECISION_HOLD, DECISION_WAIT};
pub use error::{DEFAULT_WAIT_SECS, ErrorKind, PlatformError, Result, SIGN_IN};
pub use find::{FIND_MAX, FIND_MIN, Found, FoundMessage, PinnedMessage};
pub use goals::{
    Autonomy, GOAL_MAX, GoalDefinition, GoalDraft, GoalJob, GoalJobError, GoalPart, GoalSpec,
};
pub use handoff::{HandoffCookie, WebLink};
pub use knowledge::{
    KnowledgeChange, KnowledgeCollection, KnowledgeDocument, KnowledgeVersion, MAX_KNOWLEDGE_TEXT,
    MAX_KNOWLEDGE_TITLE,
};
pub use media::{MAX_ATTACHMENTS, MAX_MEDIA, UPLOAD_TIMEOUT};
pub use memories::{
    MAX_MEMORIES, MAX_MEMORY_KEY, MAX_MEMORY_TEXT, MemoryChange, MemoryQuery, MemoryRow,
};
pub use messages::{ChatMessage, ChatRole, MAX_MESSAGES, MessagePage};
pub use pictures::{DRAWN_URL, Face, MAX_PICTURE, Picture};
pub use question::{
    Answered, PlanLine, Question, QuestionAnswer, QuestionKind, QuestionOption, QuestionPlan,
    QuestionStep, StepAnswer,
};
pub use reach::{AGENT_KEY_SCOPES, AgentKey, KEY_EXPIRIES};
pub use relay::{
    MAX_RELAY_TEXT, RELAY_WAIT, Relay, RelayAgent, RelayAgentMade, RelayFrom, RelayPending,
    RelaySent, RelayState, RelayTask,
};
pub use resources::{Connection, MAX_CONNECTIONS};
pub use routines::{MAX_ROUTINES, Routine, RoutinePage, RoutineRun, RoutineTrigger, TriggerKind};
pub use run::{ChatEvent, MAX_STREAM, RUN_CUT};
pub use sheet::{AgentFile, BUILTIN_WALLPAPERS, FILES_PAGE, FilePage};
pub use topics::{MAX_TOPICS, Topic};
pub use voice::{
    DESK_SURFACE, DICTATION_TIMEOUT, MAX_DICTATION_BASE64, MAX_DICTATION_MS, MAX_SPEECH_CHARS,
    MIN_DICTATION_BASE64, MIN_DICTATION_MS, SPEECH_TIMEOUT, VoiceAudio, VoiceLang, VoiceRefusal,
    dictation_fits, speech_chars, speech_fits, voice_closed, voice_refusal, voice_unsupported,
};
pub use work::{ChatWork, ChatWorkGroup, MAX_GROUPS};

pub const NAME: &str = env!("CARGO_PKG_NAME");
/// endue AI's platform.
pub const DEFAULT_URL: &str = desk_env::DESK_ENDUE_PLATFORM_URL.default();
/// How long a call may take.
pub const TIMEOUT: Duration = Duration::from_secs(15);
/// How long starting an agent from the catalog may take; endue.ai waits as long.
pub const USE_TIMEOUT: Duration = Duration::from_secs(30);
/// Agents a page when the client pages through them all, the platform's most.
pub const PAGE: u64 = 200;
/// Pages read before the list stops: 10 000 agents.
pub const MAX_PAGES: u64 = 50;

/// Where the access token comes from: the desk's endue ID account.
pub trait Tokens: Send + Sync {
    /// The token to send, refreshed first when it has expired; `None` while signed out.
    fn token(&self) -> Option<String>;
    /// A token to try again with after endue AI refused `rejected`; `None` (or `rejected` again)
    /// when there is none, and the call is `signed_out`.
    fn refresh(&self, rejected: &str) -> Option<String>;
}

/// The client: one base URL, the token source, and the deadline of each call.
#[derive(Clone)]
pub struct Platform {
    base: String,
    host: String,
    tokens: Arc<dyn Tokens>,
    timeout: Duration,
    /// Where the face of an agent without a picture is drawn (`DRAWN_URL`).
    drawn: String,
}

impl Platform {
    /// A client of the platform at `base_url` (`https://platform.endue.ai`, or an `http://` one for
    /// a platform on this machine).
    pub fn new(base_url: &str, tokens: Arc<dyn Tokens>) -> Result<Self> {
        let base = base_url.trim().trim_end_matches('/').to_owned();
        let rest = base
            .strip_prefix("https://")
            .or_else(|| base.strip_prefix("http://"))
            .ok_or_else(|| {
                PlatformError::new(ErrorKind::Failed, format!("not an http URL: {base}"))
            })?;
        let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
        let host = host.rsplit_once('@').map_or(host, |(_, host)| host);
        if host.is_empty() || base.contains(['?', '#']) {
            return Err(PlatformError::new(
                ErrorKind::Failed,
                format!("not a base URL: {base}"),
            ));
        }
        Ok(Self {
            host: host.to_ascii_lowercase(),
            base,
            tokens,
            timeout: TIMEOUT,
            drawn: DRAWN_URL.to_owned(),
        })
    }

    /// The platform `DESK_ENDUE_PLATFORM_URL` names, else endue AI's.
    pub fn from_env(tokens: Arc<dyn Tokens>) -> Result<Self> {
        let base = desk_env::DESK_ENDUE_PLATFORM_URL
            .get()
            .filter(|url| !url.trim().is_empty())
            .unwrap_or_else(|| DEFAULT_URL.to_owned());
        Self::new(&base, tokens)
    }

    /// Wait at most `timeout` for each call (`USE_TIMEOUT` stays as long, or longer).
    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }

    pub fn base_url(&self) -> &str {
        &self.base
    }
}
