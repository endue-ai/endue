//! One attempt at a conversation turn, including its tool calls and the check before she says a
//! task is done (`check.rs`, ADR 0671).
#[path = "check.rs"]
mod check;

use std::sync::Weak;

use desk_brain::{
    BrainErrorCode, BrainFailure, ClientInfo, CreateSessionRequest, ToolCall, ToolResultRequest,
    TurnRequest,
};
use desk_bridge::{BrainTurnKind, BrainTurnTool};

use check::Check;

use super::images::Pictures;
use super::window::{Window, fit};
use super::{Conversation, Held, State, Stop};
use crate::agent_tools::echo;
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

    pub(super) fn attempt(
        &self,
        state: &mut State,
        sink: &mut Sink<'_>,
        held: &mut Held,
        line: Line<'_>,
    ) -> Result<(), Stop> {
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
        // A turn beside another reads first what was said before it (ADR 0727).
        let said = match (line.primer, said) {
            (Some(primer), Some(desk)) => Some(format!("{primer}\n\n{desk}")),
            (Some(primer), None) => Some(primer.to_owned()),
            (None, said) => said,
        };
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
        };
        self.brain
            .create_turn(&session, &request, &mut |event| held.on(sink, event))
            .map_err(|f| stop(state, f))?;
        // Eris's agentic loop: each call runs on the desk and its result goes back to the brain,
        // until the brain answers in words or may call no more tools (ADR 0459). Once a call
        // changes something, she checks the task before her words reach the person (ADR 0671).
        let mut steps = 0;
        // The last call when it failed, and how often it has failed in a row.
        let mut failing: Option<(ToolCall, usize)> = None;
        let mut check = Check::new(request.tools.as_deref());
        loop {
            while let Some((turn_id, call)) = sink.pending.take() {
                if sink.stopped() {
                    return Err(Stop::Stopped);
                }
                let failures = match &failing {
                    Some((last, times)) if same(last, &call) => *times,
                    _ => 0,
                };
                if steps == MAX_STEPS || failures == MAX_SAME_FAILURES {
                    sink.unsay();
                    return self.last_answer(state, sink, held, &session, line);
                }
                steps += 1;
                let step = routed.as_ref().and_then(|tools| tools.step(&call));
                let acted = routed.as_ref().is_some_and(|tools| tools.acted(&call));
                check.saw(sink, acted, step.as_ref().map(|tool| tool.command.as_str()));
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
                failing = failed.then(|| (call.clone(), failures + 1));
                // A picture in the answer goes as a part, never as text (ADR 0466).
                let (output, content) = pictures.lift(output, self.brain.as_ref(), &session);
                // An answer past the turn's share of the window is cut on a line (ADR 0487).
                let offered = request.tools.iter().flatten().find(|t| t.name == call.name);
                let output = fit(output, window.cap(self.brain.as_ref(), &session), offered);
                if sink.stopped() {
                    return Err(Stop::Stopped);
                }
                let request = |lease_id| ToolResultRequest {
                    lease_id,
                    call_id: call.call_id.clone(),
                    output: output.clone(),
                    content: content.clone(),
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
            let tools = request.tools.as_deref();
            if !check.due(sink) || !self.ask_check(state, sink, held, &session, line, tools) {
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
        };
        sink.answer.clear();
        let asked = self
            .brain
            .create_turn(session, &request, &mut |event| held.on(sink, event));
        if let Err(failure) = asked {
            state.why = Some(failure);
        }
        let answered = sink.completed && !sink.failed && sink.pending.is_none();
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
