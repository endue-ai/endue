//! The calls of one answer of the brain, run in groups (ADR 0776): calls that only read go
//! together, and so do calls of one command for several targets, at most `MOST_AT_ONCE` at a time;
//! a call the core keeps alone runs by itself, in its place. Each call's step shows as it starts and
//! as it ends, and the results go back to the brain in the order of the calls.

use std::collections::VecDeque;
use std::sync::Arc;

use desk_brain::{BrainErrorCode, ToolCall, ToolDefinition, ToolResultRequest};
use desk_bridge::{BrainTurnKind, BrainTurnTool};
use serde_json::{Value, json};

use super::check::Check;
use super::{
    Conversation, Held, Pictures, State, Stop, Window, failure_line, fit, lease_stop, stop,
};
use crate::agent_tools::echo;
use crate::answer_shown::Shown;
use crate::conversation_sink::Sink;
use crate::conversation_tools::{GroupEvent, Ran, Tools, result_step};

/// How many calls of one answer run at the same time, at most.
pub(super) const MOST_AT_ONCE: usize = 10;

/// The next group of `queue`: its first call, and the calls right after it that may run beside it
/// (the same key, `Tools::together`), `room` calls at most.
pub(super) fn next_group(
    queue: &mut VecDeque<(String, ToolCall)>,
    tools: Option<&Arc<dyn Tools>>,
    room: usize,
) -> Vec<(String, ToolCall)> {
    let Some(first) = queue.pop_front() else {
        return Vec::new();
    };
    let key = tools.and_then(|tools| tools.together(&first.1));
    let mut group = vec![first];
    if let Some(key) = key {
        while group.len() < room
            && queue.front().is_some_and(|(_, call)| {
                tools.and_then(|tools| tools.together(call)).as_ref() == Some(&key)
            })
        {
            group.extend(queue.pop_front());
        }
    }
    group
}

/// What the results of a turn's calls go back with: its session, what it offered and how it
/// fits pictures and long answers.
pub(super) struct Giving<'g> {
    pub(super) session: &'g str,
    pub(super) offered: Option<&'g [ToolDefinition]>,
    pub(super) pictures: &'g mut Pictures,
    pub(super) window: &'g mut Window,
}

impl Conversation {
    /// Run `group`'s calls of the turn, each step shown as it starts and as it ends, and answer
    /// their outputs in order: whether each failed, or none for a call a stop kept from starting.
    pub(super) fn run_group(
        &self,
        sink: &mut Sink<'_>,
        check: &mut Check,
        routed: Option<&Arc<dyn Tools>>,
        group: &[(String, ToolCall)],
    ) -> Vec<Option<(Value, bool)>> {
        let calls: Vec<ToolCall> = group.iter().map(|(_, call)| call.clone()).collect();
        let mut steps: Vec<Option<BrainTurnTool>> = Vec::with_capacity(calls.len());
        for call in &calls {
            let step = routed.and_then(|tools| tools.step(call));
            let acted = routed.is_some_and(|tools| tools.acted(call));
            check.saw(sink, acted, step.as_ref().map(|tool| tool.command.as_str()));
            steps.push(step);
        }
        let mut ran: Vec<Option<(Value, bool)>> = vec![None; calls.len()];
        let turn = sink.turn;
        let mut on = |event: GroupEvent| match event {
            GroupEvent::Started(at) => {
                if let Some(tool) = &steps[at] {
                    sink.step(BrainTurnKind::Tool, tool.clone());
                }
            }
            GroupEvent::Done(at, done) => {
                if let Some(tool) = steps[at].take() {
                    let message = done.failed.then(|| failure_line(&done.output)).flatten();
                    let tool = result_step(tool, done.failed, message, done.shown);
                    sink.step(BrainTurnKind::ToolResult, tool);
                }
                ran[at] = Some((done.output, done.failed));
            }
        };
        match routed {
            Some(tools) => tools.run_group(turn, &calls, MOST_AT_ONCE, &mut on),
            None => {
                for (at, call) in calls.iter().enumerate() {
                    on(GroupEvent::Started(at));
                    let (output, failed) = echo(call);
                    let shown = Shown::default();
                    on(GroupEvent::Done(
                        at,
                        Ran {
                            output,
                            failed,
                            shown,
                        },
                    ));
                }
            }
        }
        ran
    }

    /// Send call `call`'s result of brain turn `turn_id` back to the brain, in its place.
    pub(super) fn give_back(
        &self,
        (state, sink, held): (&mut State, &mut Sink<'_>, &mut Held),
        giving: &mut Giving<'_>,
        (turn_id, call): &(String, ToolCall),
        (output, failed): (Value, bool),
    ) -> Result<(), Stop> {
        let session = giving.session;
        // A picture in the answer goes as a part, never as text (ADR 0466).
        let (output, content) = giving.pictures.lift(output, self.brain.as_ref(), session);
        // An answer past the turn's share of the window is cut on a line (ADR 0487).
        let offered = giving
            .offered
            .into_iter()
            .flatten()
            .find(|t| t.name == call.name);
        let output = fit(
            output,
            giving.window.cap(self.brain.as_ref(), session),
            offered,
        );
        let request = |lease_id| ToolResultRequest {
            lease_id,
            call_id: call.call_id.clone(),
            output: output.clone(),
            content: content.clone(),
            is_error: failed.then_some(true),
        };
        // A tool may wait for the person (a prompt, an approval) longer than the lease lasts: its
        // result then goes back under the lease acquired again, not by running the turn again.
        for again in [false, true] {
            let lease_id = state.lease.ensure().map_err(|e| lease_stop(state, e))?;
            let started = std::time::Instant::now();
            let answered =
                self.brain
                    .submit_tool_result(session, turn_id, &request(lease_id), &mut |event| {
                        held.on(sink, event)
                    });
            self.timed(sink.turn, "answer", started);
            match answered {
                Ok(_) => return Ok(()),
                Err(f) if !again && f.code() == Some(BrainErrorCode::LeaseExpired) => {
                    state.lease.refused(f);
                }
                Err(f) => return Err(stop(state, f)),
            }
        }
        Ok(())
    }
}

/// The output of a call the turn did not run.
pub(super) fn not_run() -> (Value, bool) {
    (json!({ "error": "the call did not run" }), true)
}
