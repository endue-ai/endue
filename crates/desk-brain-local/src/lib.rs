//! Local brain adapter: `LocalBrain` implements `desk_brain::Brain` on Ollama's `/api/chat`, so a
//! desk works without endue AI, on the person's own Claude Code asked without its tools (ADR
//! 0109), or on an OpenAI-compatible server (`OpenAiCompatible`, #1410). Sessions and leases live
//! here, kept in one JSON file in a folder the caller chooses; every turn streams the events of
//! `specs/brain/v0`.
pub const NAME: &str = env!("CARGO_PKG_NAME");

mod ask;
mod claude;
mod claude_prompt;
mod claude_stream;
mod closing;
mod codex;
mod context;
mod desk_words;
mod endue_model;
mod events;
mod find;
mod forced;
mod looks;
mod model;
mod notes;
mod ollama;
mod once;
mod open;
mod openai;
mod openai_options;
mod openai_wire;
mod options;
mod overflow;
mod pictures;
mod program;
mod prompt_cache;
mod reach;
mod room;
mod rules;
mod settle;
mod store;
mod time;
mod told;
mod tools;
mod window;
mod work;

pub use claude::{ClaudeCodeOptions, find_claude};
pub use codex::{CodexOptions, find_codex};
pub use endue_model::{ENDUE_MODEL_API, EndueModel};
pub use model::{Answer, Call, Model, Piece, Used};
pub use ollama::ANY_MODEL;
pub use once::{Held, OllamaOnce, Unanswered, held};
pub use openai::{Checked, OpenAiCompatible};
pub use openai_options::{KeySource, OpenAiOptions, Refusals};
pub use options::{DEFAULT_BASE_URL, DEFAULT_WINDOW, LocalBrainOptions, window_for};
pub use store::STATE_FILE;

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};

use desk_brain::{
    Brain, BrainFailure, Closes, CreateSessionRequest, Lease, LeaseAcquireRequest,
    LeaseRenewRequest, Session, SessionCapabilities, SpaceList, StopReason, ToolCall,
    ToolResultRequest, TurnEvent, TurnRequest, TurnUsage,
};
use serde_json::Value;

use crate::ask::Asking;
use crate::events::{completed, tool_call};
use crate::store::{State, check_ttl, invalid, not_found};
use crate::time::rfc3339;
use crate::told::{Rest, Told};
use crate::window::Learned;

/// A brain on this machine: Ollama or Claude Code for the answers, a JSON file for everything else.
pub struct LocalBrain {
    backend: Box<dyn Model>,
    model: String,
    tools: Vec<Value>,
    /// The agent the model speaks for, when the desk runs its tool calls (`with_agent`).
    agent: Option<String>,
    folder: PathBuf,
    state: Mutex<State>,
    clock: Box<dyn Fn() -> u64 + Send + Sync>,
    /// What the model proved to hold (ADR 0893).
    learned: Learned,
    /// With which of its calls the model gives the words that end a turn (`with_closes`).
    closes: Closes,
    /// Held while a conversation is made shorter after its turn (`settle`): how often in a row the
    /// model wrote no notes for it.
    settling: Mutex<usize>,
}

/// What a tool result leads to.
enum Step {
    /// Another call of the same answer goes out; none when they all went out at once (ADR 0776).
    Next(Option<ToolCall>),
    /// Every result is in: the model is asked with `prefix`, which joins the conversation, and with
    /// what the turn goes on with, `fresh` when that changed.
    Ask {
        prefix: Vec<Value>,
        rest: Box<Rest>,
        fresh: bool,
    },
}

impl LocalBrain {
    /// Read the time from `clock` (milliseconds since the Unix epoch) instead of the system clock.
    pub fn with_clock(mut self, clock: impl Fn() -> u64 + Send + Sync + 'static) -> Self {
        self.clock = Box::new(clock);
        self
    }

    /// Where the answers come from: Ollama's URL, or the Claude Code program.
    pub fn base_url(&self) -> String {
        self.backend.address()
    }

    pub fn model(&self) -> &str {
        &self.model
    }

    /// The session as the contract shows it, with whether its model reads pictures.
    fn shown(&self, mut session: Session) -> Session {
        session.capabilities = Some(SessionCapabilities {
            images: Some(self.backend.images()),
            window: self.learned.known(self.backend.as_ref()),
        });
        session
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn read<T>(
        &self,
        read: impl FnOnce(&State, u64) -> Result<T, BrainFailure>,
    ) -> Result<T, BrainFailure> {
        read(&self.lock(), (self.clock)())
    }

    /// Apply `change` to a copy of the state, and keep the copy only once it is written to disk.
    fn change<T>(
        &self,
        change: impl FnOnce(&mut State, u64) -> Result<T, BrainFailure>,
    ) -> Result<T, BrainFailure> {
        let now = (self.clock)();
        let mut state = self.lock();
        let mut next = state.clone();
        let out = change(&mut next, now)?;
        state.replace(next, &self.folder)?;
        Ok(out)
    }
}

impl Brain for LocalBrain {
    fn ready(&self) {
        self.backend.ready();
    }

    fn create_session(&self, request: &CreateSessionRequest) -> Result<Session, BrainFailure> {
        if request.client.name.is_empty() || request.client.version.is_empty() {
            return Err(invalid("The client needs a name and a version."));
        }
        let session =
            self.change(|state, now| Ok(state.create_session(request.title.clone(), now)));
        session.map(|s| self.shown(s))
    }

    fn get_session(&self, session_id: &str) -> Result<Session, BrainFailure> {
        let session = self.read(|state, now| Ok(state.session(session_id)?.session(now)));
        session.map(|s| self.shown(s))
    }

    fn create_turn(
        &self,
        session_id: &str,
        request: &TurnRequest,
        on_event: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        if request.lease_id.is_empty() || request.message.content.is_empty() {
            return Err(invalid(
                "A turn needs a lease and at least one message part.",
            ));
        }
        let user = pictures::user(&request.message.content, self.backend.images());
        let user = desk_words::said_now(user, request.context.as_ref());
        let offer = tools::for_turn(&self.tools, request)?;
        let turn_id = self.change(|state, now| {
            state.session(session_id)?.writer(&request.lease_id, now)?;
            let turn_id = state.id("turn");
            let stored = state.session_mut(session_id)?;
            // A new turn leaves behind a tool call that was still waiting, and the desk as it was.
            stored.waiting = None;
            desk_words::past(&mut stored.messages, &user);
            stored.updated_at = rfc3339(now);
            Ok(turn_id)
        })?;
        // The line that leads it (`rules`) and the desk's background go with each request (`told`).
        let told = Told::new(&offer.tools, offer.asks.is_some(), request.context.clone());
        let next = vec![user];
        let asking = Asking {
            session: session_id,
            turn: &turn_id,
            next: &next,
            told: &told.asking(offer.asks.as_deref()),
            first: true,
            fresh: true,
            tools: &offer.tools,
            required: offer.required,
        };
        let answer = self.ask(&asking, on_event)?;
        let rest = Rest {
            tools: request.tools.is_some().then_some(offer.tools),
            together: request.parallel_tool_calls == Some(true),
            told,
        };
        self.finish((session_id, &turn_id), next, answer, rest, on_event)
    }

    fn submit_tool_result(
        &self,
        session_id: &str,
        turn_id: &str,
        request: &ToolResultRequest,
        on_event: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        if request.lease_id.is_empty() || request.call_id.is_empty() {
            return Err(invalid("A tool result needs a lease and a call id."));
        }
        let step = self.change(|state, now| {
            let stored = state.session_mut(session_id)?;
            let waiting = stored.waits_for(turn_id, request, now)?;
            let result = self.result(waiting, request);
            waiting.fresh |= waiting.rest.change(&self.tools, request)?;
            if !waiting.last() {
                waiting.results.push(result);
                let next = waiting.calls[waiting.results.len()].clone();
                let next = (!waiting.rest.together).then_some(next);
                stored.updated_at = rfc3339(now);
                return Ok(Step::Next(next));
            }
            // The last result stays out of the state until the model has answered, so a failed
            // request can be retried with the same result.
            Ok(Step::Ask {
                prefix: waiting.answered(result),
                rest: Box::new(waiting.rest.clone()),
                fresh: waiting.fresh,
            })
        })?;
        match step {
            Step::Next(call) => {
                if let Some(call) = call {
                    on_event(tool_call(turn_id, call));
                }
                on_event(completed(turn_id, StopReason::ToolCall, None));
                Ok(())
            }
            Step::Ask {
                prefix,
                rest,
                fresh,
            } => {
                let asking = Asking {
                    session: session_id,
                    turn: turn_id,
                    next: &prefix,
                    told: &rest.told,
                    first: false,
                    fresh,
                    tools: rest.tools.as_deref().unwrap_or(&self.tools),
                    required: false,
                };
                let answer = self.ask(&asking, on_event)?;
                self.finish((session_id, turn_id), prefix, answer, *rest, on_event)
            }
        }
    }

    fn closes(&self) -> Closes {
        self.closes
    }

    fn end_turn(
        &self,
        session_id: &str,
        turn_id: &str,
        request: &ToolResultRequest,
        words: &str,
        on_event: &mut dyn FnMut(TurnEvent),
    ) -> Result<bool, BrainFailure> {
        self.ends_with((session_id, turn_id), request, words, on_event)
    }

    fn settle(&self, session_id: &str) -> Option<TurnUsage> {
        self.settled(session_id)
    }

    fn get_lease(&self, session_id: &str) -> Result<Lease, BrainFailure> {
        self.read(|state, now| {
            state
                .session(session_id)?
                .current(now)
                .cloned()
                .ok_or_else(|| not_found(format!("Session {session_id} has no lease in force.")))
        })
    }

    fn acquire_lease(
        &self,
        session_id: &str,
        request: &LeaseAcquireRequest,
    ) -> Result<Lease, BrainFailure> {
        if request.holder.desk_id.is_empty() {
            return Err(invalid("A lease holder needs a deskId."));
        }
        check_ttl(request.ttl_seconds)?;
        let takeover = request.takeover == Some(true);
        self.change(|state, now| {
            state.acquire(
                session_id,
                &request.holder,
                request.ttl_seconds,
                takeover,
                now,
            )
        })
    }

    fn renew_lease(
        &self,
        session_id: &str,
        lease_id: &str,
        request: &LeaseRenewRequest,
    ) -> Result<Lease, BrainFailure> {
        if let Some(ttl) = request.ttl_seconds {
            check_ttl(ttl)?;
        }
        self.change(|state, now| {
            state
                .session_mut(session_id)?
                .renew(lease_id, request.ttl_seconds, now)
        })
    }

    fn release_lease(&self, session_id: &str, lease_id: &str) -> Result<(), BrainFailure> {
        self.change(|state, now| state.session_mut(session_id)?.release(lease_id, now))
    }

    /// No spaces on this machine, but asking reaches the model: `Unreachable` while it does not
    /// answer, which is how the desk knows whether the local brain can stand in (ADR 0094).
    fn list_spaces(&self) -> Result<SpaceList, BrainFailure> {
        self.backend.reachable()?;
        Ok(SpaceList { items: Vec::new() })
    }
}
