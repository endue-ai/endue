//! The brain contract for Rust: the `Brain` trait, one method per operation of
//! `specs/brain/v0/openapi.yaml`, and the types generated from it. Clients (desk-brain-endue,
//! desk-brain-local) implement the trait; desk-core only talks to the trait.
pub const NAME: &str = env!("CARGO_PKG_NAME");

mod generated;
mod images;
pub use generated::*;
pub use images::{MAX_IMAGE_BYTES, SENT_AS_PICTURE, decode, decoded_len};

use std::fmt;

/// How the desk's own words before the person's line end (endue ADR 0109, ADR 0975). They are the
/// message's first part, hold for that line alone and are out of date by the next, so a brain that
/// keeps the conversation need not keep them.
pub const PERSON_SAYS: &str = "[The person says:]\n";

/// Why a brain call failed.
#[derive(Debug, Clone, PartialEq)]
pub enum BrainFailure {
    /// The brain answered with an error: lease conflicts, unknown sessions, invalid requests.
    Refused { status: u16, error: BrainError },
    /// The brain could not be reached, or the connection broke before the answer was complete.
    Unreachable(String),
    /// The brain answered something the contract does not allow.
    Protocol(String),
}

impl BrainFailure {
    /// The contract's error code, when the brain gave one.
    pub fn code(&self) -> Option<BrainErrorCode> {
        match self {
            Self::Refused { error, .. } => Some(error.code),
            _ => None,
        }
    }
}

impl fmt::Display for BrainFailure {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Refused { status, error } => {
                write!(f, "the brain refused ({status}): {}", error.message)
            }
            Self::Unreachable(why) => write!(f, "the brain is unreachable: {why}"),
            Self::Protocol(why) => write!(f, "the brain broke the contract: {why}"),
        }
    }
}

impl std::error::Error for BrainFailure {}

/// Why a brain does not answer this desk when the person can fix it: as endue AI says it (ADR
/// 0884), or because nobody is signed in to the program it runs (ADR 0902). The brain fails the
/// turn as `Unreachable` with `why()`, so the turn goes on to a brain that is here, and with none
/// the desk says what would fix it. Anything else that keeps a brain from answering stays a plain
/// `Unreachable`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unavailable {
    /// Nobody is signed in to endue, or the sign-in is no longer good.
    SignedOut,
    /// The account's plan does not include endue AI's models.
    Plan,
    /// The model chosen is not on the account's plan, or endue AI has none by that name.
    Model,
    /// The account has no credits left.
    Credits,
    /// Nobody is signed in to Codex on this computer, or the sign-in is no longer good.
    CodexSignedOut,
    /// Nobody is signed in to Claude Code on this computer, or the sign-in is no longer good.
    ClaudeSignedOut,
}

impl Unavailable {
    const ALL: [Self; 6] = [
        Self::SignedOut,
        Self::Plan,
        Self::Model,
        Self::Credits,
        Self::CodexSignedOut,
        Self::ClaudeSignedOut,
    ];

    /// The failure's text, for the desk's log as well.
    pub fn why(self) -> &'static str {
        match self {
            Self::SignedOut => "endue AI: nobody is signed in",
            Self::Plan => "endue AI: the plan does not include its models",
            Self::Model => "endue AI: the model chosen is not on the plan",
            Self::Credits => "endue AI: no credits left",
            Self::CodexSignedOut => "Codex: nobody is signed in",
            Self::ClaudeSignedOut => "Claude Code: nobody is signed in",
        }
    }

    /// The reason a failure's text names, when it is one of these.
    pub fn of(why: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|u| u.why() == why)
    }

    /// The failure a brain gives for it.
    pub fn failure(self) -> BrainFailure {
        BrainFailure::Unreachable(self.why().to_owned())
    }
}

/// The query of `list_agents`; `None` leaves a parameter out, so the brain's default applies.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct AgentQuery {
    /// Only agents in this space.
    pub space_id: Option<String>,
    /// Only agents with this status.
    pub status: Option<AgentStatus>,
    /// The page to read, from 1 (default 1).
    pub page: Option<u64>,
    /// Items per page, 1 to 100 (default 20).
    pub limit: Option<u64>,
}

/// The query of `list_a2a_tasks`; `None` leaves a parameter out, so the brain's default applies.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct TaskQuery {
    /// Only tasks this agent is doing.
    pub target_agent_id: Option<String>,
    /// Only tasks with this status.
    pub status: Option<A2ATaskStatus>,
    /// The page to read, from 1 (default 1).
    pub page: Option<u64>,
    /// Items per page, 1 to 100 (default 20).
    pub limit: Option<u64>,
}

/// With which of its calls a brain gives the words that end a turn, so that it is not asked once more
/// for them. Each takes in the ones before it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
pub enum Closes {
    /// With none: what it says is always an answer of its own.
    #[default]
    Never,
    /// With its check of the request, made once it read what every other call answered (ADR 0993).
    WithCheck,
    /// With the last act too, before it sees what came of that (ADR 0991).
    WithActs,
}

impl Closes {
    /// The one `DESK_ENDUE_CLOSING` names: with the check, where it is not set.
    pub fn named(word: Option<&str>) -> Self {
        match word {
            Some("on") => Self::WithActs,
            Some("off") => Self::Never,
            _ => Self::WithCheck,
        }
    }
}

/// A brain, as Desk sees it. Calls block until the brain answers; turn streams hand each event to
/// `on_event` as it arrives and return once the stream has ended.
pub trait Brain: Send + Sync {
    /// A line for it begins (ADR 0982): a brain that is asked over a network has a connection open by
    /// the time the line ends. Nothing of the line is known yet, and nobody waits for this or hears
    /// that it failed.
    fn ready(&self) {}

    fn create_session(&self, request: &CreateSessionRequest) -> Result<Session, BrainFailure>;

    fn get_session(&self, session_id: &str) -> Result<Session, BrainFailure>;

    /// Send a message. A turn.completed with stopReason tool_call waits for `submit_tool_result`.
    fn create_turn(
        &self,
        session_id: &str,
        request: &TurnRequest,
        on_event: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure>;

    /// Return a tool's result and stream the rest of the turn.
    fn submit_tool_result(
        &self,
        session_id: &str,
        turn_id: &str,
        request: &ToolResultRequest,
        on_event: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure>;

    /// With which of its calls the desk asks this brain for the words that end a turn (`end_turn`).
    fn closes(&self) -> Closes {
        Closes::Never
    }

    /// End the turn with `words`, which came with the call that `request` is the result of (ADR 0991):
    /// a brain that keeps the conversation itself keeps the result, then the words as its own answer,
    /// streams them as one, and asks no model. `false` when this turn does not end so: nothing was kept
    /// or streamed, and the result goes to the brain as ever (`submit_tool_result`).
    fn end_turn(
        &self,
        _session_id: &str,
        _turn_id: &str,
        _request: &ToolResultRequest,
        _words: &str,
        _on_event: &mut dyn FnMut(TurnEvent),
    ) -> Result<bool, BrainFailure> {
        Ok(false)
    }

    /// The last turn of `session_id` is over and nobody waits for its brain (ADR 1011): one that keeps
    /// the conversation itself may now make shorter what its model reads with every line, while the
    /// person already says the next one. What that took, when it asked its model for it.
    fn settle(&self, _session_id: &str) -> Option<TurnUsage> {
        None
    }

    /// The lease in force; `Refused` with status 404 when there is none.
    fn get_lease(&self, session_id: &str) -> Result<Lease, BrainFailure>;

    fn acquire_lease(
        &self,
        session_id: &str,
        request: &LeaseAcquireRequest,
    ) -> Result<Lease, BrainFailure>;

    fn renew_lease(
        &self,
        session_id: &str,
        lease_id: &str,
        request: &LeaseRenewRequest,
    ) -> Result<Lease, BrainFailure>;

    fn release_lease(&self, session_id: &str, lease_id: &str) -> Result<(), BrainFailure>;

    // The agent directory. The defaults are a brain without one (desk-brain-local): empty pages,
    // no spaces, and every agent unknown.

    /// One page of the caller's agents, newest first; a brain without agents answers an empty page.
    fn list_agents(&self, query: &AgentQuery) -> Result<AgentList, BrainFailure> {
        Ok(AgentList {
            items: Vec::new(),
            pagination: empty_page(query.page, query.limit),
        })
    }

    /// An agent's A2A card; `Refused` with status 404 for an unknown agent.
    fn get_agent_card(&self, agent_id: &str) -> Result<AgentCard, BrainFailure> {
        Err(BrainFailure::Refused {
            status: 404,
            error: BrainError {
                code: BrainErrorCode::NotFound,
                message: format!("There is no agent {agent_id}."),
                holder: None,
            },
        })
    }

    /// Every space the caller can open.
    fn list_spaces(&self) -> Result<SpaceList, BrainFailure> {
        Ok(SpaceList { items: Vec::new() })
    }

    /// One page of the tasks agents handed to each other, newest first.
    fn list_a2a_tasks(&self, query: &TaskQuery) -> Result<A2ATaskList, BrainFailure> {
        Ok(A2ATaskList {
            items: Vec::new(),
            pagination: empty_page(query.page, query.limit),
        })
    }
}

/// The pagination of an empty page, with the contract's defaults: page 1, 20 items per page.
fn empty_page(page: Option<u64>, limit: Option<u64>) -> Pagination {
    Pagination {
        total: 0,
        page: page.unwrap_or(1),
        limit: limit.unwrap_or(20),
        has_next_page: false,
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_reason_endue_ai_gives_comes_back_from_its_failure() {
        for reason in super::Unavailable::ALL {
            let super::BrainFailure::Unreachable(why) = reason.failure() else {
                panic!("{reason:?}")
            };
            assert_eq!(super::Unavailable::of(&why), Some(reason));
        }
        assert_eq!(super::Unavailable::of("connection refused"), None);
    }

    #[test]
    fn the_words_come_with_her_check_where_nothing_else_is_said() {
        use super::Closes::{Never, WithActs, WithCheck};
        assert!(Never < WithCheck && WithCheck < WithActs);
        for (word, closes) in [
            (None, WithCheck),
            (Some("check"), WithCheck),
            (Some("on"), WithActs),
            (Some("off"), Never),
        ] {
            assert_eq!(super::Closes::named(word), closes, "{word:?}");
        }
    }

    use super::*;

    /// A brain that implements only the conversation, as desk-brain-local does.
    struct NoDirectory;

    impl Brain for NoDirectory {
        fn create_session(&self, _: &CreateSessionRequest) -> Result<Session, BrainFailure> {
            unreachable!()
        }
        fn get_session(&self, _: &str) -> Result<Session, BrainFailure> {
            unreachable!()
        }
        fn create_turn(
            &self,
            _: &str,
            _: &TurnRequest,
            _: &mut dyn FnMut(TurnEvent),
        ) -> Result<(), BrainFailure> {
            unreachable!()
        }
        fn submit_tool_result(
            &self,
            _: &str,
            _: &str,
            _: &ToolResultRequest,
            _: &mut dyn FnMut(TurnEvent),
        ) -> Result<(), BrainFailure> {
            unreachable!()
        }
        fn get_lease(&self, _: &str) -> Result<Lease, BrainFailure> {
            unreachable!()
        }
        fn acquire_lease(&self, _: &str, _: &LeaseAcquireRequest) -> Result<Lease, BrainFailure> {
            unreachable!()
        }
        fn renew_lease(
            &self,
            _: &str,
            _: &str,
            _: &LeaseRenewRequest,
        ) -> Result<Lease, BrainFailure> {
            unreachable!()
        }
        fn release_lease(&self, _: &str, _: &str) -> Result<(), BrainFailure> {
            unreachable!()
        }
    }

    #[test]
    fn a_brain_without_a_directory_answers_empty_pages_and_no_cards() {
        let brain = NoDirectory;
        let agents = brain.list_agents(&AgentQuery::default()).unwrap();
        assert!(agents.items.is_empty());
        assert_eq!(agents.pagination, empty_page(Some(1), Some(20)));
        let query = TaskQuery {
            page: Some(3),
            limit: Some(5),
            ..TaskQuery::default()
        };
        let tasks = brain.list_a2a_tasks(&query).unwrap();
        assert!(tasks.items.is_empty());
        assert_eq!((tasks.pagination.page, tasks.pagination.limit), (3, 5));
        assert!(brain.list_spaces().unwrap().items.is_empty());
        let missing = brain.get_agent_card("mira").unwrap_err();
        assert_eq!(missing.code(), Some(BrainErrorCode::NotFound));
    }
}
