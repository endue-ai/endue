//! The calls of one answer of the brain, run in groups (ADR 0776): calls that only read go
//! together, and so do calls of one command for several targets, at most `MOST_AT_ONCE` at a time;
//! a call the core keeps alone runs by itself, in its place. Each call's step shows as it starts and
//! as it ends, and the results go back to the brain in the order of the calls.

use std::collections::VecDeque;
use std::sync::Arc;
use std::time::Instant;

use desk_brain::{
    Brain, BrainErrorCode, BrainFailure, ToolCall, ToolDefinition, ToolResultRequest, TurnContext,
    TurnEvent, WorkContext,
};
use desk_bridge::{BrainTurnKind, BrainTurnTool};
use serde_json::{Value, json};

use super::check::Check;
use super::closing::{Closing, PROGRESS, unsaid};
use super::{
    Conversation, Held, Pictures, State, Stop, Window, failure_line, fit, lease_stop, stop,
};
use crate::agent_tools_group::echo;
use crate::answer_shown::Shown;
use crate::conversation_sink::Sink;
use crate::conversation_tools::{GroupEvent, Ran, Tools, result_step};
use crate::desk_context::Line;
use crate::work::is_work_tool;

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

/// Whether the calls left in `queue` do nothing: her brain goes on from what ran before them.
pub(super) fn nothing_more(queue: &VecDeque<(String, ToolCall)>) -> bool {
    queue.iter().all(|(_, call)| call.name == PROGRESS)
}

/// What the results of a turn's calls go back with: its session, the line, what it offers and
/// the folder it works in now, how it fits pictures and long answers, what she is to read with
/// the next one, where her check stands, and the words that may end it.
pub(super) struct Giving<'g> {
    pub(super) session: &'g str,
    pub(super) line: Line<'g>,
    pub(super) offered: Option<Vec<ToolDefinition>>,
    /// What the brain was told as the line began, which the turn's later requests on it tell again.
    pub(super) context: Option<TurnContext>,
    pub(super) work: Option<WorkContext>,
    pub(super) pictures: &'g mut Pictures,
    pub(super) window: &'g mut Window,
    pub(super) note: Option<String>,
    pub(super) check: Check,
    pub(super) closing: Closing,
}

impl Giving<'_> {
    /// Before `group` runs: how much of one answer on the folder goes to `brain` whole, for the
    /// calls of `turn` there.
    pub(super) fn measure(
        &mut self,
        brain: &dyn Brain,
        tools: Option<&Arc<dyn Tools>>,
        turn: &str,
        group: &[(String, ToolCall)],
    ) {
        if let Some(tools) = tools
            && group.iter().any(|(_, call)| is_work_tool(&call.name))
        {
            tools.holds(turn, self.window.cap(brain, self.session, true));
        }
    }
}

impl Conversation {
    /// Run `group`'s calls of the turn, each step shown as it starts and as it ends, and answer
    /// their outputs in order: whether each failed, or none for a call a stop kept from starting. Where
    /// nothing more is done in this answer (`last`), what its last call led to is told with it (ADR 0996).
    pub(super) fn run_group(
        &self,
        sink: &mut Sink<'_>,
        giving: &mut Giving<'_>,
        routed: Option<&Arc<dyn Tools>>,
        group: &[(String, ToolCall)],
        last: bool,
    ) -> Vec<Option<(Value, bool)>> {
        let calls: Vec<ToolCall> = group.iter().map(|(_, call)| call.clone()).collect();
        let mut steps: Vec<Option<BrainTurnTool>> = Vec::with_capacity(calls.len());
        for call in &calls {
            let step = routed.and_then(|tools| tools.step(call));
            let acted = routed.is_some_and(|tools| tools.acted(call));
            let command = step.as_ref().map(|tool| tool.command.as_str());
            giving
                .check
                .saw(sink, acted, command, giving.closing.waits());
            steps.push(step);
        }
        let mut ran: Vec<Option<(Value, bool)>> = vec![None; calls.len()];
        let turn = sink.turn;
        let ending = calls.last().filter(|_| last);
        let led = ending.and_then(|call| routed?.leads(turn, call));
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
        if let (Some(led), Some(Some((output, _)))) = (led, ran.last_mut()) {
            let started = Instant::now();
            led(output);
            self.timed(turn, "led", started);
        }
        ran
    }

    /// Send call `call`'s result of brain turn `turn_id` back to the brain, in its place.
    pub(super) fn give_back(
        &self,
        (state, sink, held): (&mut State, &mut Sink<'_>, &mut Held),
        giving: &mut Giving<'_>,
        (turn_id, call): &(String, ToolCall),
        (mut output, failed): (Value, bool),
    ) -> Result<(), Stop> {
        let session = giving.session;
        let closes = giving.closing.ran(call, &mut output, failed);
        // A picture in the answer goes as a part, never as text (ADR 0466).
        let (output, content) = giving.pictures.lift(output, self.brain.as_ref(), session);
        // An answer past the turn's share of the window is cut on a line (ADR 0487), and kept whole
        // where the call cannot page (ADR 0893).
        let tools = self.tools();
        let cap = (giving.window).cap(self.brain.as_ref(), session, is_work_tool(&call.name));
        let mut offered = giving.offered.iter().flatten();
        let definition = offered.find(|t| t.name == call.name);
        let output = fit(output, cap, definition, |text| {
            tools.as_ref()?.keep(sink.turn, text, cap)
        });
        let output = if failed || closes.is_some() {
            output
        } else {
            let acted = tools.as_ref().is_some_and(|tools| tools.acted(call));
            giving.check.tells(output, acted, giving.closing.answered())
        };
        let output = match giving.note.take_if(|_| closes.is_none()) {
            Some(note) => noted(output, &note),
            None => output,
        };
        // Given another folder meanwhile, or none any more, it is told so with the result, and
        // offered what it may do there (ADR 0892), or what reads on in this one.
        let news = tools.filter(|tools| tools.work_changed(sink.turn));
        if let Some(tools) = &news {
            let line = giving.line;
            let offered = tools.offer(sink.turn, line.desk, line.text);
            giving.offered = giving.closing.offered(offered);
            giving.work = tools.work(sink.turn);
        }
        let (tools, work) = match &news {
            Some(_) => (giving.offered.clone(), giving.work.clone()),
            None => (None, None),
        };
        let request = |lease_id| ToolResultRequest {
            lease_id,
            call_id: call.call_id.clone(),
            output: output.clone(),
            content: content.clone(),
            is_error: failed.then_some(true),
            tools: tools.clone(),
            work: work.clone(),
        };
        // A tool may wait for the person (a prompt, an approval) longer than the lease lasts: its
        // result then goes back under the lease acquired again, not by running the turn again.
        for again in [false, true] {
            let lease_id = state.lease.ensure().map_err(|e| lease_stop(state, e))?;
            let started = Instant::now();
            let mut request = request(lease_id);
            let ended = match &closes {
                Some(words) => self.end((sink, held), (session, turn_id), &request, words),
                None => Ok(false),
            };
            let answered = match ended {
                Ok(true) => {
                    self.timed(sink.turn, "closed", started);
                    giving.closing.over = true;
                    return Ok(());
                }
                Ok(false) => {
                    if closes.is_some() {
                        unsaid(&mut request.output);
                    }
                    // Checked, and her words did not end the turn: she says what she held back.
                    if giving.check.called && !giving.closing.waits() {
                        sink.let_go();
                    }
                    let mut on = |event| held.on(sink, event);
                    let answered =
                        (self.brain).submit_tool_result(session, turn_id, &request, &mut on);
                    self.answered(sink, "answer", started);
                    answered
                }
                Err(failure) => Err(failure),
            };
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

    /// End brain turn `turn_id` with `words`, given with the call `request` is the result of (ADR
    /// 0991). `false`: the brain keeps none, and the result goes to it as ever.
    fn end(
        &self,
        (sink, held): (&mut Sink<'_>, &mut Held),
        (session, turn_id): (&str, &str),
        request: &ToolResultRequest,
        words: &str,
    ) -> Result<bool, BrainFailure> {
        let mut on = |event| match event {
            TurnEvent::TextDelta(said) => sink.close(&said.text),
            event => held.on(sink, event),
        };
        (self.brain).end_turn(session, turn_id, request, words, &mut on)
    }
}

/// `output` with `note` under it.
pub(super) fn noted(output: Value, note: &str) -> Value {
    let text = match output {
        Value::String(text) => text,
        other => other.to_string(),
    };
    Value::String(format!("{}\n\n{note}", text.trim_end()))
}

/// The output of a call the turn did not run.
pub(super) fn not_run() -> (Value, bool) {
    (json!({ "error": "the call did not run" }), true)
}
