//! The leased brain.say session, streamed turns and their desk tools (ADR 0088).
//! Turns wait while the brain is offline and report completion after memory (ADR 0096).

mod held;

use std::mem;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, Weak};
use std::thread;
use std::time::Duration;

use desk_brain::{
    Brain, BrainErrorCode, BrainFailure, ClientInfo, CreateSessionRequest, LeaseHolder,
    ToolResultRequest, TurnRequest,
};
use desk_bridge::{BrainDesk, BrainName, BrainTurnKind, BrainTurnReason, BrainTurnTool};

use crate::agent_tools::echo;
use crate::conversation_sink::Sink;
use crate::desk_context::{self, Line};
use crate::events::EventBus;
use crate::lease::{LeaseClient, LeaseError};
use crate::sessions::{SessionStore, Speaker};
use held::Held;

pub use crate::brain_options::{BrainMode, BrainOptions};
pub(crate) use crate::conversation_tools::Tools;
pub use crate::eris_lines::*;

pub(crate) struct Conversation {
    brain: Arc<dyn Brain>,
    events: EventBus,
    options: BrainOptions,
    /// This desk as other desks see it in lease conflicts; brain.ask's leases name it too.
    holder: LeaseHolder,
    state: Mutex<State>,
    /// Turn and ask numbers, shared by every brain a desk chooses from, so ids never repeat.
    turns: Arc<AtomicU64>,
    asks: Arc<AtomicU64>,
    tools: OnceLock<Weak<dyn Tools>>,
}

/// Where a turn goes when its brain cannot be reached (ADR 0094, amended for FT-01): the brains
/// after it in the desk's order, each tried once, and whether Eris has said so since the chosen
/// brain last answered.
#[derive(Clone)]
pub(crate) struct Fallback {
    pub chain: Vec<(BrainName, Arc<Conversation>)>,
    pub said: Arc<AtomicBool>,
    /// The chain of a brain that stands in: its answers do not mean the chosen one is back.
    pub standing_in: bool,
}

impl Fallback {
    /// The first brain of the chain that can answer now, and the chain after it.
    pub(crate) fn next(&self) -> Option<(BrainName, Arc<Conversation>, Fallback)> {
        let at = self.chain.iter().position(|(_, to)| to.reachable())?;
        let (name, to) = self.chain[at].clone();
        let rest = Fallback {
            chain: self.chain[at + 1..].to_vec(),
            said: Arc::clone(&self.said),
            standing_in: true,
        };
        Some((name, to, rest))
    }
}

struct State {
    store: SessionStore,
    lease: LeaseClient,
    /// Whether this run has opened its session yet: the first opening takes the lease over.
    opened: bool,
    /// What the brain said when it last refused or failed, for the log (never the person's line).
    why: Option<String>,
}

/// Why an attempt at a turn stopped.
enum Stop {
    Unreachable,
    ReadOnly,
    /// The session or lease is gone (the brain restarted, the lease expired): try again at once.
    Again,
    Failed,
    /// The brain called tools past `MAX_STEPS` in one turn.
    TooMany,
    /// The brain wants an endue ID token: nobody is signed in, or the token is no longer good.
    SignedOut,
    /// The person stopped the turn (brain.stop, ADR 0409), which said so already.
    Stopped,
}

impl Conversation {
    pub(crate) fn new(brain: Arc<dyn Brain>, events: EventBus, options: BrainOptions) -> Arc<Self> {
        Self::counted(brain, events, options, Arc::default(), Arc::default())
    }

    pub(crate) fn counted(
        brain: Arc<dyn Brain>,
        events: EventBus,
        options: BrainOptions,
        turns: Arc<AtomicU64>,
        asks: Arc<AtomicU64>,
    ) -> Arc<Self> {
        let store = SessionStore::open(options.state_file.clone());
        let holder = LeaseHolder {
            desk_id: store.desk_id().to_owned(),
            name: options.desk_name.clone(),
        };
        let lease = LeaseClient::new(brain.clone(), holder.clone(), options.ttl_seconds);
        Arc::new(Self {
            brain,
            events,
            options,
            holder,
            state: Mutex::new(State {
                store,
                lease,
                opened: false,
                why: None,
            }),
            turns,
            asks,
            tools: OnceLock::new(),
        })
    }

    /// Run the brain's tools through `tools` from now on. The first one set stays.
    pub(crate) fn route(&self, tools: Weak<dyn Tools>) {
        let _ = self.tools.set(tools);
    }

    /// Start a turn; its events follow as brain.turn with the returned id. `desk` is what the
    /// person sees (ADR 0109). While the brain cannot be reached, a reachable `fallback` answers.
    pub(crate) fn say(
        self: &Arc<Self>,
        text: &str,
        desk: Option<BrainDesk>,
        fallback: Option<Fallback>,
        person: bool,
    ) -> String {
        let turn = format!("t{}", self.turns.fetch_add(1, Ordering::Relaxed) + 1);
        let (this, id, text) = (Arc::clone(self), turn.clone(), text.to_owned());
        let spawned = thread::Builder::new()
            .name("desk-brain-turn".to_owned())
            .spawn(move || {
                crate::core_files_gesture::PERSON_TURN.set(person);
                let line = Line {
                    text: &text,
                    desk: desk.as_ref(),
                };
                this.run(&id, line, fallback.as_ref(), None);
                if let Some(tools) = this.tools.get().and_then(Weak::upgrade) {
                    tools.ended(&id);
                }
            });
        if spawned.is_err() {
            Sink::new(&self.events, &turn).publish(BrainTurnKind::Error, Some(FAILED_LINE));
        }
        turn
    }

    /// Open `session_id` on this desk, taking its lease over from any other desk.
    pub(crate) fn open(&self, session_id: &str) -> Result<(), LeaseError> {
        let mut state = self.lock();
        if state.store.session_id() != Some(session_id) {
            state.store.set_session(Some(session_id.to_owned()));
            if let Some(tools) = self.tools.get().and_then(Weak::upgrade) {
                tools.session_closed();
            }
        }
        state.lease.acquire(session_id, true)?;
        state.opened = true;
        Ok(())
    }

    pub(crate) fn session_id(&self) -> Option<String> {
        self.lock().store.session_id().map(str::to_owned)
    }

    pub(crate) fn brain(&self) -> &Arc<dyn Brain> {
        &self.brain
    }

    /// Whether the brain answers at all now: anything but `Unreachable` from its spaces.
    pub(crate) fn reachable(&self) -> bool {
        !matches!(self.brain.list_spaces(), Err(BrainFailure::Unreachable(_)))
    }

    pub(crate) fn mode(&self) -> &BrainMode {
        &self.options.mode
    }

    /// What brain.ask (core_ask) shares with the conversation: the bus, the options and the holder,
    /// none of them behind the session's lock.
    pub(crate) fn events(&self) -> &EventBus {
        &self.events
    }

    pub(crate) fn options(&self) -> &BrainOptions {
        &self.options
    }

    pub(crate) fn holder(&self) -> &LeaseHolder {
        &self.holder
    }

    /// The id of the next brain.ask turn: `a1`, `a2` and on, apart from brain.say's `t` turns.
    pub(crate) fn next_ask(&self) -> String {
        format!("a{}", self.asks.fetch_add(1, Ordering::Relaxed) + 1)
    }

    /// Run turn `turn`; `prefix` is said first, before the brain's answer.
    fn run(&self, turn: &str, line: Line<'_>, fallback: Option<&Fallback>, prefix: Option<&str>) {
        let mut state = self.lock();
        state.store.record(Speaker::Person, line.text);
        let mut sink = Sink::new(&self.events, turn);
        sink.prefix = prefix.map(str::to_owned);
        sink.stop = self
            .tools
            .get()
            .and_then(Weak::upgrade)
            .and_then(|tools| tools.stop(turn));
        let mut held = Held::default();
        let (mut wait, mut again) = (self.options.retry, 0);
        let mut waited = Duration::ZERO;
        loop {
            let attempt = match self.attempt(&mut state, &mut sink, &mut held, line) {
                Err(_) if sink.stopped() => Err(Stop::Stopped),
                attempt => attempt,
            };
            if matches!(attempt, Err(Stop::Stopped)) {
                // brain.stop ended the turn and said so; nothing of it is kept.
                return;
            }
            if attempt.is_err() {
                // A turn the brain completed and the desk still fails says both, as it always has.
                held.release(&sink);
            }
            match attempt {
                Ok(()) => {
                    let answer = mem::take(&mut sink.answer);
                    state.store.record(Speaker::Eris, &answer);
                    if let Some(tools) = self.tools.get().and_then(Weak::upgrade) {
                        tools.finished(line.text, &answer, mem::take(&mut sink.steps));
                    }
                    // Only now, with the episode kept, does the turn say completed (#575).
                    held.release(&sink);
                    if let Some(fallback) = fallback.filter(|f| !f.standing_in) {
                        fallback.said.store(false, Ordering::SeqCst);
                    }
                    return;
                }
                Err(Stop::Again) if again < 3 => again += 1,
                Err(Stop::Unreachable) => {
                    // The chosen brain is out of reach and a brain after it is not (ADR 0094,
                    // 0405). One look: each asks the brains again, so a second can answer otherwise.
                    if let Some((_, to, rest)) = fallback.and_then(Fallback::next) {
                        sink.reached();
                        drop(state);
                        let first = !rest.said.swap(true, Ordering::SeqCst);
                        to.run(turn, line, Some(&rest), first.then_some(FALLBACK_LINE));
                        return;
                    }
                    if !sink.offline {
                        sink.offline = true;
                        let reason = Some(BrainTurnReason::NoBrain);
                        sink.publish_why(BrainTurnKind::Offline, Some(OFFLINE_LINE), reason);
                    }
                    // No brain answers for this long: the turn ends and says so, once (FT-01).
                    if waited >= self.options.give_up {
                        self.failed(&mut state, &sink, BrainTurnReason::NoBrain, OFFLINE_LINE);
                        return;
                    }
                    // Wait without the lock, so other calls are not held up by an absent brain.
                    drop(state);
                    thread::sleep(wait);
                    if sink.stopped() {
                        return;
                    }
                    waited += wait;
                    wait = (wait * 2).min(self.options.max_retry);
                    state = self.lock();
                }
                Err(Stop::ReadOnly) => {
                    self.failed(&mut state, &sink, BrainTurnReason::ReadOnly, READ_ONLY_LINE);
                    return;
                }
                Err(Stop::TooMany) => {
                    self.failed(
                        &mut state,
                        &sink,
                        BrainTurnReason::TooManySteps,
                        TOO_MANY_LINE,
                    );
                    return;
                }
                Err(Stop::SignedOut) => {
                    self.failed(&mut state, &sink, BrainTurnReason::SignedOut, SIGN_IN_LINE);
                    return;
                }
                Err(Stop::Stopped) => return,
                Err(Stop::Again | Stop::Failed) => {
                    self.failed(&mut state, &sink, BrainTurnReason::Failed, FAILED_LINE);
                    return;
                }
            }
        }
    }

    /// End the turn with `line` and why, and keep why in the desk's log (never the person's line).
    /// Logged first, so whoever hears the end finds it in the log.
    fn failed(&self, state: &mut State, sink: &Sink<'_>, reason: BrainTurnReason, line: &str) {
        if let Some(tools) = self.tools.get().and_then(Weak::upgrade) {
            tools.failed(sink.turn, &self.options.mode, reason, state.why.take());
        }
        sink.publish_why(BrainTurnKind::Error, Some(line), Some(reason));
    }

    fn attempt(
        &self,
        state: &mut State,
        sink: &mut Sink<'_>,
        held: &mut Held,
        line: Line<'_>,
    ) -> Result<(), Stop> {
        let session = match state.store.session_id() {
            Some(id) => id.to_owned(),
            None => {
                let request = CreateSessionRequest {
                    title: None,
                    client: ClientInfo {
                        name: "endue".to_owned(),
                        version: env!("CARGO_PKG_VERSION").to_owned(),
                    },
                };
                let session = self
                    .brain
                    .create_session(&request)
                    .map_err(|f| stop(state, f))?;
                sink.reached();
                state.store.set_session(Some(session.id.clone()));
                state.opened = false;
                session.id
            }
        };
        let lease = if state.opened {
            state.lease.ensure()
        } else {
            state
                .lease
                .acquire(&session, true)
                .map(|lease| lease.lease_id.clone())
        };
        let lease_id = lease.map_err(|e| lease_stop(state, e))?;
        state.opened = true;
        sink.reached();

        let routed = self.tools.get().and_then(Weak::upgrade);
        if let Some(tools) = &routed {
            tools.session(sink.turn, &self.options.mode, &session);
        }
        let said = line.desk.map(|desk| match &routed {
            Some(tools) => tools.describe(desk),
            None => desk_context::render(desk, &|_| Vec::new()),
        });
        let request = TurnRequest {
            lease_id: lease_id.clone(),
            message: desk_context::message(line.text, said),
            tools: routed.as_ref().and_then(|tools| tools.offer(line.desk)),
            tool_choice: None,
            context: routed.as_ref().and_then(|tools| tools.context(line.text)),
        };
        self.brain
            .create_turn(&session, &request, &mut |event| held.on(sink, event))
            .map_err(|f| stop(state, f))?;
        // Eris's agentic loop: each call runs on the desk and its result goes back to the brain,
        // until the brain answers in words or the turn has made MAX_STEPS calls.
        let mut steps = 0;
        while let Some((turn_id, call)) = sink.pending.take() {
            if sink.stopped() {
                return Err(Stop::Stopped);
            }
            steps += 1;
            if steps > MAX_STEPS {
                return Err(Stop::TooMany);
            }
            let step = routed.as_ref().and_then(|tools| tools.step(&call));
            if let Some(tool) = &step {
                sink.step(BrainTurnKind::Tool, tool.clone());
            }
            let (output, failed) = routed
                .as_ref()
                .map_or_else(|| echo(&call), |tools| tools.run(sink.turn, &call));
            if let Some(tool) = step {
                let ok = Some(!failed);
                let message = failed.then(|| failure_line(&output)).flatten();
                sink.step(
                    BrainTurnKind::ToolResult,
                    BrainTurnTool {
                        ok,
                        message,
                        ..tool
                    },
                );
            }
            if sink.stopped() {
                return Err(Stop::Stopped);
            }
            let request = |lease_id| ToolResultRequest {
                lease_id,
                call_id: call.call_id.clone(),
                output: output.clone(),
                is_error: failed.then_some(true),
            };
            // A tool may wait for the person (a prompt, an approval) longer than the lease lasts:
            // its result then goes back under the lease acquired again, not by running the turn again.
            for again in [false, true] {
                let lease_id = state.lease.ensure().map_err(|e| lease_stop(state, e))?;
                match self.brain.submit_tool_result(
                    &session,
                    &turn_id,
                    &request(lease_id),
                    &mut |event| held.on(sink, event),
                ) {
                    Ok(_) => break,
                    Err(f) if !again && f.code() == Some(BrainErrorCode::LeaseExpired) => {
                        state.lease.refused(f);
                    }
                    Err(f) => return Err(stop(state, f)),
                }
            }
        }
        if sink.completed && !sink.failed {
            Ok(())
        } else {
            Err(Stop::Failed)
        }
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/// The first line of a failed call's error, for people (FT-06): at most 200 characters, never its
/// arguments or its result.
fn failure_line(output: &serde_json::Value) -> Option<String> {
    let error = output.get("error")?;
    let text = error
        .get("message")
        .and_then(|m| m.as_str())
        .or(error.as_str())?;
    let line = text.lines().map(str::trim).find(|l| !l.is_empty())?;
    Some(line.chars().take(200).collect())
}

/// Map a refused call onto what the turn does next.
fn stop(state: &mut State, failure: BrainFailure) -> Stop {
    state.why = Some(failure.to_string());
    match failure.code() {
        None if matches!(failure, BrainFailure::Unreachable(_)) => Stop::Unreachable,
        Some(BrainErrorCode::NotFound) => {
            // The brain no longer knows the session: start a new one.
            state.store.set_session(None);
            Stop::Again
        }
        Some(
            BrainErrorCode::LeaseHeld | BrainErrorCode::LeaseLost | BrainErrorCode::LeaseExpired,
        ) => {
            let error = state.lease.refused(failure);
            lease_stop(state, error)
        }
        Some(BrainErrorCode::Unauthorized) => Stop::SignedOut,
        _ => Stop::Failed,
    }
}

fn lease_stop(state: &mut State, error: LeaseError) -> Stop {
    match error {
        LeaseError::ReadOnly { .. } => Stop::ReadOnly,
        LeaseError::Expired | LeaseError::NoSession => Stop::Again,
        LeaseError::Brain(failure) => stop(state, failure),
    }
}
