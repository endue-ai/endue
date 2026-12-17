//! One attempt at a conversation turn, including its tool calls and the check before she says a
//! task is done (`check.rs`, ADR 0671).
#[path = "batch.rs"]
mod batch;
#[path = "check.rs"]
mod check;

use std::collections::VecDeque;
use std::mem;
use std::sync::Weak;
use std::time::Instant;

use desk_brain::{
    BrainErrorCode, BrainFailure, ClientInfo, CreateSessionRequest, ToolCall, TurnRequest,
};

use batch::Giving;
use check::Check;

use super::images::Pictures;
use super::window::{Window, fit};
use super::{Conversation, Held, State, Stop};
use crate::conversation_sink::Sink;
use crate::desk_context::{self, Line};
use crate::eris_lines::{LAST_ANSWER, MAX_SAME_FAILURES, MAX_STEPS};
use crate::lease::LeaseError;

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
                sink.reached();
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
        sink.reached();

        let routed = self.tools.get().and_then(Weak::upgrade);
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
        // A turn beside another reads first what was said before it (ADR 0727), then the
        // requests still going, one of which it may follow (ADR 0779).
        let said = [line.primer, line.going, said.as_deref()]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>();
        let said = (!said.is_empty()).then(|| said.join("\n\n"));
        let request = TurnRequest {
            lease_id: lease_id.clone(),
            message: desk_context::message(
                line.text,
                said,
                pictures.attached(line.attached, self.brain.as_ref(), &session),
            ),
            tools: routed
                .as_ref()
                .and_then(|tools| tools.offer(sink.turn, line.desk, line.text)),
            tool_choice: None,
            context: crate::eris_context::reply_language(
                routed.as_ref().and_then(|tools| tools.context(line.text)),
                line.language,
            ),
            // The calls of one answer come at once, and run together where they may (ADR 0776).
            parallel_tool_calls: Some(true),
        };
        self.timed(sink.turn, "ready", ready);
        let asked = Instant::now();
        let answered = self
            .brain
            .create_turn(&session, &request, &mut |event| held.on(sink, event));
        self.timed(sink.turn, "answer", asked);
        answered.map_err(|f| stop(state, f))?;
        // Eris's agentic loop: each call runs on the desk and its result goes back to the brain,
        // until the brain answers in words or may call no more tools (ADR 0459). The calls of one
        // answer run in groups, at the same time where they may (ADR 0776). Once a call changes
        // something, she checks the task before her words reach the person (ADR 0671).
        let mut steps = 0;
        // The last call when it failed, and how often it has failed in a row.
        let mut failing: Option<(ToolCall, usize)> = None;
        let mut check = Check::new(request.tools.as_deref());
        let mut giving = Giving {
            session: &session,
            offered: request.tools.as_deref(),
            pictures: &mut pictures,
            window: &mut window,
        };
        loop {
            let mut queue: VecDeque<_> = mem::take(&mut sink.pending).into();
            while let Some((_, first)) = queue.front() {
                if sink.stopped() {
                    return Err(Stop::Stopped);
                }
                if steps == MAX_STEPS || failures(&failing, first) == MAX_SAME_FAILURES {
                    sink.unsay();
                    return self.last_answer(state, sink, held, &session, line);
                }
                let group = batch::next_group(&mut queue, routed.as_ref(), MAX_STEPS - steps);
                steps += group.len();
                let started = Instant::now();
                let ran = self.run_group(sink, &mut check, routed.as_ref(), &group);
                self.timed(sink.turn, "tools", started);
                if sink.stopped() {
                    return Err(Stop::Stopped);
                }
                for (call, ran) in group.iter().zip(ran) {
                    let (output, failed) = ran.unwrap_or_else(batch::not_run);
                    failing = failed.then(|| (call.1.clone(), failures(&failing, &call.1) + 1));
                    let turn = (&mut *state, &mut *sink, &mut *held);
                    self.give_back(turn, &mut giving, call, (output, failed))?;
                }
                // A brain that sends one call at a time sends the next one with a result.
                queue.extend(mem::take(&mut sink.pending));
            }
            let tools = request.tools.as_deref();
            if !check.due(sink) || self.met(routed.as_ref(), sink, line) {
                break;
            }
            if !self.ask_check(state, sink, held, &session, line, tools) {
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
    /// and what is left. Nothing here runs the turn again: its calls have been made.
    fn last_answer(
        &self,
        state: &mut State,
        sink: &mut Sink<'_>,
        held: &mut Held,
        session: &str,
        line: Line<'_>,
    ) -> Result<(), Stop> {
        let Ok(lease_id) = state.lease.ensure() else {
            return Err(Stop::TooMany);
        };
        let request = TurnRequest {
            lease_id,
            message: desk_context::message(line.text, Some(LAST_ANSWER.to_owned()), Vec::new()),
            tools: None,
            tool_choice: None,
            context: crate::eris_context::reply_language(None, line.language),
            parallel_tool_calls: None,
        };
        sink.answer.clear();
        let started = Instant::now();
        let asked = self
            .brain
            .create_turn(session, &request, &mut |event| held.on(sink, event));
        self.timed(sink.turn, "answer", started);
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
