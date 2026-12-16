//! Local brain adapter: `LocalBrain` implements `desk_brain::Brain` on Ollama's `/api/chat`, so a
//! desk works without endue AI, on the person's own Claude Code asked without its tools (ADR
//! 0109), or on an OpenAI-compatible server (`OpenAiCompatible`, #1410). Sessions and leases live here, kept in one JSON file in a folder the caller chooses;
//! every turn streams the events of `specs/brain/v0`.
pub const NAME: &str = env!("CARGO_PKG_NAME");

mod claude;
mod claude_prompt;
mod claude_stream;
mod codex;
mod context;
mod events;
mod find;
mod http;
mod model;
mod ollama;
mod openai;
mod openai_wire;
mod options;
mod pictures;
mod program;
mod store;
mod time;
mod tools;
mod window;

pub use claude::{ClaudeCodeOptions, find_claude};
pub use codex::{CodexOptions, find_codex};
pub use model::{Answer, Call, Model, Piece};
pub use ollama::ANY_MODEL;
pub use openai::{Checked, KeySource, OpenAiCompatible, OpenAiOptions};
pub use options::{DEFAULT_BASE_URL, DEFAULT_WINDOW, LocalBrainOptions};
pub use store::STATE_FILE;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, SessionCapabilities, SpaceList, StopReason, ToolCall, ToolResultRequest, TurnEvent,
    TurnRequest,
};
use serde_json::Value;

use crate::events::{completed, delta, started, tool_call};
use crate::http::Endpoint;
use crate::ollama::Ollama;
use crate::store::{State, Waiting, check_ttl, invalid, not_found};
use crate::time::rfc3339;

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
}

/// What a tool result leads to.
enum Step {
    /// Another call of the same answer goes out; none when they all went out at once (ADR 0776).
    Next(Option<ToolCall>),
    /// Every result is in: these messages go to the model with the turn's tools (`None`: the
    /// brain's own) and whether the client runs calls together, and `prefix` joins the conversation.
    Ask {
        prefix: Vec<Value>,
        messages: Vec<Value>,
        tools: (Option<Vec<Value>>, bool),
    },
}

impl LocalBrain {
    /// The brain whose state lives in `folder` (created when missing), in `STATE_FILE`.
    pub fn open(folder: impl AsRef<Path>, options: LocalBrainOptions) -> Result<Self, String> {
        if options.model.trim().is_empty() {
            return Err("LocalBrainOptions names no model".to_owned());
        }
        let endpoint = Endpoint::parse(&options.base_url)?;
        options.check_agent()?;
        let model = options.model.clone();
        let ollama = Ollama::new(endpoint, model, options.window);
        Self::with_backend(folder.as_ref().to_path_buf(), Box::new(ollama), options)
    }

    /// The brain whose answers come from the person's Claude Code (`claude -p`, without its own
    /// tools, ADR 0109) and whose state lives in `folder`, which is also the program's folder.
    pub fn claude_code(
        folder: impl AsRef<Path>,
        claude: ClaudeCodeOptions,
    ) -> Result<Self, String> {
        let folder = folder.as_ref().to_path_buf();
        let options = LocalBrainOptions::new(claude.model.as_deref().unwrap_or("claude"));
        let backend = claude::ClaudeCode::new(claude, folder.clone());
        Self::with_backend(folder, Box::new(backend), options)
    }

    /// The brain whose answers come from the person's Codex CLI (`codex exec` in a read-only
    /// sandbox, the recipe of ADR 0109) and whose state lives in `folder`, also the program's.
    pub fn codex(folder: impl AsRef<Path>, codex: CodexOptions) -> Result<Self, String> {
        let folder = folder.as_ref().to_path_buf();
        let options = LocalBrainOptions::new(codex.model.as_deref().unwrap_or("codex"));
        let backend = codex::Codex::new(codex, folder.clone());
        Self::with_backend(folder, Box::new(backend), options)
    }

    /// The brain whose answers come from `model`, named `name`, its state in `folder`: a model
    /// another crate brings (the desk's endue AI Eris, desk-boot).
    pub fn with_model(
        folder: impl AsRef<Path>,
        name: &str,
        model: Box<dyn Model>,
    ) -> Result<Self, String> {
        let folder = folder.as_ref().to_path_buf();
        Self::with_backend(folder, model, LocalBrainOptions::new(name))
    }

    fn with_backend(
        folder: PathBuf,
        backend: Box<dyn Model>,
        options: LocalBrainOptions,
    ) -> Result<Self, String> {
        fs::create_dir_all(&folder)
            .map_err(|e| format!("{} cannot be created: {e}", folder.display()))?;
        let state = State::load(&folder)?;
        Ok(Self {
            backend,
            model: options.model,
            tools: options.tools,
            agent: options.agent,
            folder,
            state: Mutex::new(state),
            clock: Box::new(time::now_ms),
        })
    }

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
            window: self.backend.window(),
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

    /// Ask the model, without holding the state, streaming its text as `text.delta`.
    fn ask(
        &self,
        messages: &[Value],
        (tools, required): (&[Value], bool),
        turn_id: &str,
        start: bool,
        on_event: &mut dyn FnMut(TurnEvent),
    ) -> Result<Answer, BrainFailure> {
        // Past its share of the window, the oldest results go as digests (ADR 0487).
        let messages = window::fit(messages, self.backend.window());
        self.backend
            .chat(tools, required, &messages, &mut |piece| match piece {
                Piece::Opened if start => on_event(started(turn_id)),
                Piece::Opened => {}
                Piece::Text(text) => on_event(delta(turn_id, text)),
            })
    }

    /// Keep what the model answered and end this part of the turn: with the first tool call when
    /// it asked for tools, or every call when the client runs them together (ADR 0776), otherwise
    /// with its stop reason. `tools` are the turn's, for its rest, and whether calls go together.
    fn finish(
        &self,
        (session_id, turn_id): (&str, &str),
        prefix: Vec<Value>,
        answer: Answer,
        (tools, together): (Option<Vec<Value>>, bool),
        on_event: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        let out = self.change(|state, now| {
            let calls: Vec<ToolCall> = answer
                .calls
                .iter()
                .map(|call| ToolCall {
                    call_id: state.id("call"),
                    name: call.name.clone(),
                    arguments: call.arguments.clone(),
                    // The agent the person named for the model; with none, Desk runs only echo.
                    agent_id: self.agent.clone(),
                })
                .collect();
            let stored = state.session_mut(session_id)?;
            stored.keep(prefix);
            stored.updated_at = rfc3339(now);
            if calls.is_empty() {
                stored.messages.push(ollama::assistant(&answer.text, &[]));
                stored.waiting = None;
                return Ok(calls);
            }
            let out = calls[..if together { calls.len() } else { 1 }].to_vec();
            stored.waiting = Some(Waiting {
                turn_id: turn_id.to_owned(),
                assistant: ollama::assistant(&answer.text, &answer.calls),
                calls,
                results: Vec::new(),
                tools,
                together,
            });
            Ok(out)
        })?;
        let ended = out.is_empty();
        for call in out {
            on_event(tool_call(turn_id, call));
        }
        on_event(completed(turn_id, answer.stop));
        if ended {
            // A quiet moment: the turn is over, and a long conversation is folded (ADR 0487).
            self.fold(session_id);
        }
        Ok(())
    }
}

impl Brain for LocalBrain {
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
        let offer = tools::for_turn(&self.tools, request)?;
        let (turn_id, mut messages) = self.change(|state, now| {
            state.session(session_id)?.writer(&request.lease_id, now)?;
            let turn_id = state.id("turn");
            let stored = state.session_mut(session_id)?;
            // A new turn leaves behind a tool call that was still waiting.
            stored.waiting = None;
            stored.updated_at = rfc3339(now);
            let mut messages = stored.messages.clone();
            messages.push(user.clone());
            Ok((turn_id, messages))
        })?;
        // The desk's background (ADR 0096) and the line that asks for a tool go with this request only.
        if let Some(background) = context::message(request.context.as_ref()) {
            messages.insert(messages.len() - 1, background);
        }
        messages.splice(0..0, offer.system);
        let asked = (offer.tools.as_slice(), offer.required);
        let answer = self.ask(&messages, asked, &turn_id, true, on_event)?;
        let tools = request.tools.is_some().then_some(offer.tools);
        let together = request.parallel_tool_calls == Some(true);
        let tools = (tools, together);
        self.finish((session_id, &turn_id), vec![user], answer, tools, on_event)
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
            stored.writer(&request.lease_id, now)?;
            let waiting = stored
                .waiting
                .as_mut()
                .filter(|waiting| waiting.turn_id == turn_id)
                .ok_or_else(|| {
                    not_found(format!("Turn {turn_id} is not waiting for a tool result."))
                })?;
            let expected = &waiting.calls[waiting.results.len()];
            if expected.call_id != request.call_id {
                return Err(not_found(format!(
                    "Turn {turn_id} waits for {}, not {}.",
                    expected.call_id, request.call_id
                )));
            }
            let result = pictures::tool(
                &expected.name,
                &request.output,
                request.is_error == Some(true),
                request.content.as_deref(),
                self.backend.images(),
            );
            if waiting.results.len() + 1 < waiting.calls.len() {
                waiting.results.push(result);
                let next = waiting.calls[waiting.results.len()].clone();
                stored.updated_at = rfc3339(now);
                return Ok(Step::Next((!waiting.together).then_some(next)));
            }
            // The last result stays out of the state until the model has answered, so a failed
            // request can be retried with the same result.
            let mut prefix = vec![waiting.assistant.clone()];
            prefix.extend(waiting.results.iter().cloned());
            prefix.push(result);
            let mut messages = stored.messages.clone();
            messages.extend(prefix.iter().cloned());
            let tools = (waiting.tools.clone(), waiting.together);
            Ok(Step::Ask {
                prefix,
                messages,
                tools,
            })
        })?;
        match step {
            Step::Next(call) => {
                if let Some(call) = call {
                    on_event(tool_call(turn_id, call));
                }
                on_event(completed(turn_id, StopReason::ToolCall));
                Ok(())
            }
            Step::Ask {
                prefix,
                messages,
                tools,
            } => {
                let offered = tools.0.as_deref().unwrap_or(&self.tools);
                let answer = self.ask(&messages, (offered, false), turn_id, false, on_event)?;
                self.finish((session_id, turn_id), prefix, answer, tools, on_event)
            }
        }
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
