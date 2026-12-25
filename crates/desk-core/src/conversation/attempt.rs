//! One attempt at a conversation turn, including its tool calls and the check before she says a
//! task is done (`check.rs`, ADR 0671).
#[path = "batch.rs"]
mod batch;
#[path = "chain.rs"]
mod chain;
#[path = "check.rs"]
mod check;
#[path = "closing.rs"]
mod closing;

use std::mem;
use std::sync::{Arc, Weak};
use std::time::Instant;

use desk_brain::{
    BrainErrorCode, BrainFailure, ClientInfo, CreateSessionRequest, ToolCall, TurnRequest,
};
use desk_bridge::BrainTurnReason;

use batch::Giving;
use chain::Chain;
use check::Check;
use closing::Closing;

use super::begun::told;
use super::images::Pictures;
use super::limits::{End, Pace};
use super::window::{Window, fit};
use super::{Conversation, Held, State};
use crate::conversation_sink::Sink;
use crate::conversation_tools::Tools;
use crate::desk_context::{self, Line};
use crate::eris_lines::{
    FAILED_LINE, MAX_SAME_FAILURES, READ_ONLY_LINE, SIGN_IN_LINE, TOO_MANY_LINE, limit_message,
};
use crate::lease::LeaseError;
use crate::work::with_work;

/// Why an attempt at a turn stopped.
pub(super) enum Stop {
    Unreachable,
    ReadOnly,
    /// The session or lease is gone (the brain restarted, the lease expired): try again at once.
    Again,
    Failed,
    /// The turn may call no more tools, and the brain did not say what it did (ADR 0459).
    TooMany,
    /// The brain wants an endue ID token: nobody is signed in, or the token is no longer good.
    SignedOut,
    /// The person stopped the turn (brain.stop, ADR 0409), which said so already.
    Stopped,
}

impl Stop {
    /// Whether a brain standing in leaves the turn to the one it stands in for (ADR 0902): it is
    /// out of reach, or it failed before it said or did anything. A limit's own words say when it
    /// is over, and are for the person.
    pub(super) fn goes_back(&self, sink: &Sink<'_>, why: Option<&BrainFailure>) -> bool {
        match self {
            Stop::Unreachable => true,
            Stop::Again | Stop::Failed | Stop::SignedOut => {
                sink.answer.is_empty()
                    && sink.steps.is_empty()
                    && why.and_then(limit_message).is_none()
            }
            Stop::ReadOnly | Stop::TooMany | Stop::Stopped => false,
        }
    }

    /// What the person reads when it ends the turn, and why.
    pub(super) fn said(&self) -> (&'static str, BrainTurnReason) {
        match self {
            Stop::ReadOnly => (READ_ONLY_LINE, BrainTurnReason::ReadOnly),
            Stop::TooMany => (TOO_MANY_LINE, BrainTurnReason::TooManySteps),
            Stop::SignedOut => (SIGN_IN_LINE, BrainTurnReason::SignedOut),
            _ => (FAILED_LINE, BrainTurnReason::Failed),
        }
    }
}

impl Conversation {
    /// The next turn opens a new session: the person went on in another conversation (ADR 0506).
    pub(crate) fn fresh(&self) {
        let mut state = self.lock();
        state.store.set_session(None);
        state.opened = false;
        drop(state);
        if let Some(tools) = self.tools.get().and_then(Weak::upgrade) {
            tools.session_closed();
        }
    }

    /// Part `part` of turn `turn` took the time since `from`, in the desk's log (ADR 0794).
    pub(super) fn timed(&self, turn: &str, part: &str, from: Instant) {
        if let Some(tools) = self.tools.get().and_then(Weak::upgrade) {
            tools.timed(turn, part, from.elapsed());
        }
    }

    /// The brain answered part `part` of the sink's turn, asked at `from`: how long it took and, when
    /// it says, how many tokens (ADR 0972).
    pub(super) fn answered(&self, sink: &mut Sink<'_>, part: &str, from: Instant) {
        self.timed(sink.turn, part, from);
        let took = sink.took.take();
        if let Some((took, tools)) = took.zip(self.tools.get().and_then(Weak::upgrade)) {
            tools.took(sink.turn, part, &took);
        }
    }

    pub(super) fn attempt(
        &self,
        state: &mut State,
        sink: &mut Sink<'_>,
        held: &mut Held,
        line: Line<'_>,
    ) -> Result<(), Stop> {
        let ready = Instant::now();
        // A session created now says whether it takes pictures and how much it holds (ADR 0487);
        // an older one is asked when it matters.
        let mut pictures = Pictures::new(None);
        let mut window = Window::new(None);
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
                let takes = session.capabilities.as_ref().and_then(|c| c.images);
                pictures = Pictures::new(Some(takes == Some(true)));
                window = Window::new(Some(session.capabilities.as_ref().and_then(|c| c.window)));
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

        let routed = self.tools.get().and_then(Weak::upgrade);
        let mut pace = Pace::new(routed.as_ref(), sink.turn);
        if let Some(tools) = &routed {
            tools.session(
                sink.turn,
                &self.options.mode,
                &self.conversation_session(&session),
            );
            tools.heard(sink.turn, line.text);
        }
        let said = line.desk.map(|desk| match &routed {
            Some(tools) => tools.describe(desk),
            None => desk_context::render(desk, &|_| Vec::new()),
        });
        // The desk did some of what the line asks for, or tried to: the turn begins with it (ADR 0977).
        let begun = routed.as_ref().and_then(|tools| tools.did(sink.turn));
        let (begun, shown) = begun
            .map(|begun| {
                let holds = (&mut pictures, &mut window);
                told(begun, holds, (self.brain.as_ref(), &session))
            })
            .unzip();
        // A turn beside another reads first what was said before it (ADR 0727), then the
        // requests still going, one of which it may follow (ADR 0779).
        let said = [line.primer, line.going, begun.as_deref(), said.as_deref()]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>();
        let said = (!said.is_empty()).then(|| said.join("\n\n"));
        // What it is offered and told of the folder it works in is what it is now (ADR 0892).
        let closing = Closing::new(self.brain.as_ref());
        // Her check may end the turn, unless the decision model may spare it (ADR 0801).
        let judges = |tools: &Arc<dyn Tools>| tools.judges(sink.turn, line.text);
        let leads = closing.with_check() && !routed.as_ref().is_some_and(judges);
        let told = routed.as_ref().map(|tools| {
            tools.work_changed(sink.turn);
            let offered = closing.offered(tools.offer(sink.turn, line.desk, line.text));
            (offered, tools.work(sink.turn), tools.context(line.text))
        });
        let (offered, work, context) = told.unwrap_or_default();
        let context = crate::eris_context::for_line(context, &line);
        let mut parts = pictures.attached(line.attached, self.brain.as_ref(), &session);
        parts.extend(shown.unwrap_or_default());
        let request = TurnRequest {
            lease_id: lease_id.clone(),
            message: desk_context::message(line.text, said, parts),
            tools: offered.clone(),
            tool_choice: None,
            context: with_work(context.clone(), work.clone()),
            // The calls of one answer come at once, and run together where they may (ADR 0776).
            parallel_tool_calls: Some(true),
        };
        self.timed(sink.turn, "ready", ready);
        let asked = Instant::now();
        let answered = self
            .brain
            .create_turn(&session, &request, &mut |event| held.on(sink, event));
        self.answered(sink, "answer", asked);
        answered.map_err(|f| stop(state, f))?;
        // Eris's agentic loop: each call runs on the desk and its result goes back to the brain,
        // until the brain answers in words or may call no more tools (ADR 0459, ADR 0893). The calls
        // of one answer run in groups, at the same time where they may (ADR 0776), and an act on the
        // screen only after the ones before it worked (ADR 0899). Once a call changes something, she
        // checks the task before her words reach the person (ADR 0671).
        let mut chain = Chain::default();
        // The last call when it failed, and how often it has failed in a row.
        let mut failing: Option<(ToolCall, usize)> = None;
        let mut giving = Giving {
            session: &session,
            line,
            check: Check::new(offered.as_deref(), leads),
            offered,
            context,
            work,
            pictures: &mut pictures,
            window: &mut window,
            note: None,
            closing,
        };
        let acts = |call: &ToolCall| routed.as_ref().is_some_and(|tools| tools.acted(call));
        loop {
            let mut queue = giving.closing.takes(mem::take(&mut sink.pending), acts);
            while let Some((_, first)) = queue.front() {
                if sink.stopped() {
                    return Err(Stop::Stopped);
                }
                let end = if failures(&failing, first) == MAX_SAME_FAILURES {
                    Some(End::Failing)
                } else {
                    pace.end(sink.tokens)
                };
                if let Some(end) = end {
                    sink.unsay();
                    let words = pace.last_words(end);
                    return self.last_answer((state, sink, held), &giving, words);
                }
                let on_screen = routed.as_ref().is_some_and(|tools| tools.on_screen(first));
                if let Some(output) = chain.held(on_screen) {
                    if let Some(call) = queue.pop_front() {
                        let turn = (&mut *state, &mut *sink, &mut *held);
                        self.give_back(turn, &mut giving, &call, (output, true))?;
                    }
                } else {
                    let group = batch::next_group(&mut queue, routed.as_ref(), pace.room());
                    pace.made(group.len());
                    giving.measure(self.brain.as_ref(), routed.as_ref(), sink.turn, &group);
                    let started = Instant::now();
                    let last = batch::nothing_more(&queue);
                    let ran = self.run_group(sink, &mut giving, routed.as_ref(), &group, last);
                    self.timed(sink.turn, "tools", started);
                    if sink.stopped() {
                        return Err(Stop::Stopped);
                    }
                    for (at, (call, ran)) in group.iter().zip(ran).enumerate() {
                        let (output, failed) = ran.unwrap_or_else(batch::not_run);
                        failing = failed.then(|| (call.1.clone(), failures(&failing, &call.1) + 1));
                        chain.ran(on_screen, &output, failed);
                        if at + 1 == group.len() {
                            giving.note = pace.warning(sink.tokens);
                        }
                        let turn = (&mut *state, &mut *sink, &mut *held);
                        self.give_back(turn, &mut giving, call, (output, failed))?;
                    }
                }
                if queue.is_empty() {
                    chain.answered();
                }
                giving.check.offers(giving.offered.as_deref());
                // A brain that sends one call at a time sends the next one with a result.
                queue.extend(giving.closing.takes(mem::take(&mut sink.pending), acts));
            }
            // Her closing words ended the turn (ADR 0991, ADR 0993), or she needs no check.
            let over = giving.closing.over;
            if over || !giving.check.due(sink) || self.met(routed.as_ref(), sink, line) {
                break;
            }
            if !self.ask_check((state, sink, held), &giving) {
                break;
            }
        }
        sink.let_go();
        if sink.completed && !sink.failed {
            Ok(())
        } else {
            Err(Stop::Failed)
        }
    }

    /// The turn may call no more tools: the brain is asked once more, with none, for what it did
    /// and what is left, in `words`. Nothing here runs the turn again: its calls have been made.
    fn last_answer(
        &self,
        (state, sink, held): (&mut State, &mut Sink<'_>, &mut Held),
        giving: &Giving<'_>,
        words: String,
    ) -> Result<(), Stop> {
        let Ok(lease_id) = state.lease.ensure() else {
            return Err(Stop::TooMany);
        };
        let request = TurnRequest {
            lease_id,
            message: desk_context::message(giving.line.text, Some(words), Vec::new()),
            tools: None,
            tool_choice: None,
            context: giving.context.clone(),
            parallel_tool_calls: None,
        };
        sink.answer.clear();
        let started = Instant::now();
        let asked = self
            .brain
            .create_turn(giving.session, &request, &mut |event| held.on(sink, event));
        self.answered(sink, "answer", started);
        if let Err(failure) = asked {
            state.why = Some(failure);
        }
        let answered = sink.completed && !sink.failed && sink.pending.is_empty();
        if answered && !sink.answer.trim().is_empty() {
            return Ok(());
        }
        *held = Held::default();
        Err(Stop::TooMany)
    }
}

/// Whether two calls ask for the same thing.
fn same(one: &ToolCall, other: &ToolCall) -> bool {
    one.name == other.name && one.arguments == other.arguments && one.agent_id == other.agent_id
}

/// How often `call` has failed in a row, when it is the last call and it failed.
fn failures(failing: &Option<(ToolCall, usize)>, call: &ToolCall) -> usize {
    match failing {
        Some((last, times)) if same(last, call) => *times,
        _ => 0,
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
pub(super) fn stop(state: &mut State, failure: BrainFailure) -> Stop {
    state.why = Some(failure.clone());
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

pub(super) fn lease_stop(state: &mut State, error: LeaseError) -> Stop {
    match error {
        LeaseError::ReadOnly { .. } => Stop::ReadOnly,
        LeaseError::Expired | LeaseError::NoSession => Stop::Again,
        LeaseError::Brain(failure) => stop(state, failure),
    }
}
