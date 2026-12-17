//! Eris's check before she says a task is done (ADR 0671). Once a call of her turn changes
//! something, her words are held until she calls the runtime's `desk.eris.check`, which lets them
//! go. A brain that answers without checking is asked once more, in the same session and with the
//! same tools, to check each part against what its tools answered; the words it answered first are
//! never said. Only a turn that offers the check tool is checked: the runtime registers it, and the
//! person can turn it off. Before the brain is asked, the decision model is (ADR 0801): when it is
//! sure the line was met, her words go as she said them.

use std::sync::Arc;

use desk_brain::{ToolDefinition, TurnRequest};
use desk_bridge::BrainTurnKind;

use super::super::{Conversation, Held, State};
use crate::conversation_sink::Sink;
use crate::conversation_tools::Tools;
use crate::desk_context::{self, Line};
use crate::eris_lines::{CHECK_COMMAND, CHECK_LINE};

/// Where a turn's check stands.
pub(super) struct Check {
    /// The turn offers the check tool.
    offered: bool,
    /// A call changed something before her check.
    acted: bool,
    /// She called the check.
    called: bool,
    /// The desk asked her to check.
    asked: bool,
}

impl Check {
    pub(super) fn new(tools: Option<&[ToolDefinition]>) -> Self {
        let name = CHECK_COMMAND.replace('.', "_");
        Self {
            offered: tools.is_some_and(|tools| tools.iter().any(|t| t.name == name)),
            acted: false,
            called: false,
            asked: false,
        }
    }

    /// A call of the turn: one that changes something holds her words from now on; her check lets
    /// them go, and nothing is held after it. `command` is what the call runs, when it runs one.
    pub(super) fn saw(&mut self, sink: &mut Sink<'_>, acted: bool, command: Option<&str>) {
        if !self.offered || self.called {
            return;
        }
        if command == Some(CHECK_COMMAND) {
            self.called = true;
            sink.let_go();
        } else if acted {
            self.acted = true;
            sink.hold();
        }
    }

    /// Whether the brain answered after a change without checking, and is to be asked: once.
    pub(super) fn due(&mut self, sink: &Sink<'_>) -> bool {
        let due = self.acted && !self.called && !self.asked;
        let answered = sink.completed && !sink.failed && sink.pending.is_empty();
        self.asked |= due && answered && !sink.stopped();
        due && answered && !sink.stopped()
    }
}

impl Conversation {
    /// Whether the decision model is sure the turn did all `line` asked, so the brain is not asked
    /// to check (ADR 0801); its time is the turn's `met` part.
    pub(super) fn met(
        &self,
        tools: Option<&Arc<dyn Tools>>,
        sink: &Sink<'_>,
        line: Line<'_>,
    ) -> bool {
        let Some(tools) = tools else {
            return false;
        };
        let started = std::time::Instant::now();
        let met = tools.met(sink.turn, line.text, &sink.steps, &sink.answer);
        self.timed(sink.turn, "met", started);
        met
    }

    /// Ask the brain once more, with the turn's `tools`, to check the line before it says it is
    /// done. The words it answered are taken back; when the brain cannot be asked they stand, and
    /// the turn ends with them. True when the brain was asked and goes on.
    pub(super) fn ask_check(
        &self,
        state: &mut State,
        sink: &mut Sink<'_>,
        held: &mut Held,
        session: &str,
        line: Line<'_>,
        tools: Option<&[ToolDefinition]>,
    ) -> bool {
        let said = sink.unsay();
        let asked = state.lease.ensure().ok().map(|lease_id| {
            let request = TurnRequest {
                lease_id,
                message: desk_context::message(line.text, Some(CHECK_LINE.to_owned()), Vec::new()),
                tools: tools.map(<[ToolDefinition]>::to_vec),
                tool_choice: None,
                context: crate::eris_context::reply_language(None, line.language),
                parallel_tool_calls: Some(true),
            };
            sink.completed = false;
            let started = std::time::Instant::now();
            let asked = self
                .brain
                .create_turn(session, &request, &mut |event| held.on(sink, event));
            self.timed(sink.turn, "check", started);
            asked
        });
        if matches!(asked, Some(Ok(()))) && !sink.failed {
            return true;
        }
        // Her words stand as she said them.
        sink.pending.clear();
        sink.failed = false;
        sink.completed = true;
        if !said.is_empty() {
            sink.publish(BrainTurnKind::Delta, Some(&said));
        }
        sink.answer = said;
        false
    }
}
