//! A brain.say turn's sink (conversation.rs): the brain's stream events as brain.turn events, the
//! answer so far, and the tool calls the turn waits on.

use std::mem;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use desk_brain::{StopReason, ToolCall, TurnCompletedEvent, TurnEvent, TurnUsage};
use desk_bridge::{
    BrainTurnData, BrainTurnEvent, BrainTurnKind, BrainTurnReason, BrainTurnTool, BridgeEvent,
    MemoryStep,
};

use crate::events::EventBus;

/// Turns brain stream events into brain.turn events for one turn.
pub(crate) struct Sink<'a> {
    events: &'a EventBus,
    pub(crate) turn: &'a str,
    pub(crate) offline: bool,
    /// The calls the brain asked for and the turn has not run yet, in order (ADR 0776).
    pub(crate) pending: Vec<(String, ToolCall)>,
    pub(crate) answer: String,
    pub(crate) completed: bool,
    pub(crate) failed: bool,
    /// Said first, once the brain starts its answer (the fallback line, ADR 0094).
    pub(crate) prefix: Option<&'static str>,
    /// The tokens the brain says the turn took so far (ADR 0893).
    pub(crate) tokens: u64,
    /// What the brain said its last answer took, until the log has it (ADR 0972).
    pub(crate) took: Option<TurnUsage>,
    /// The commands the turn's errands ran, for its episode (ADR 0096).
    pub(crate) steps: Vec<MemoryStep>,
    /// Raised by brain.stop (ADR 0409): the sink says nothing more and takes no further call.
    pub(crate) stop: Option<Arc<AtomicBool>>,
    /// Raised once the turn says completed or failed: it no longer counts as going (ADR 0779).
    pub(crate) done: Option<Arc<AtomicBool>>,
    /// Her words since the turn changed something, held until she checks it (ADR 0671).
    kept: Option<String>,
}

impl<'a> Sink<'a> {
    pub(crate) fn new(events: &'a EventBus, turn: &'a str) -> Self {
        Self {
            events,
            turn,
            offline: false,
            pending: Vec::new(),
            answer: String::new(),
            completed: false,
            failed: false,
            prefix: None,
            tokens: 0,
            took: None,
            steps: Vec::new(),
            stop: None,
            done: None,
            kept: None,
        }
    }

    /// Hold her words from now on, until `let_go` or `unsay` (ADR 0671).
    pub(crate) fn hold(&mut self) {
        self.kept.get_or_insert_with(String::new);
    }

    /// Say the words held back, and hold no more.
    pub(crate) fn let_go(&mut self) {
        if let Some(words) = self.kept.take().filter(|w| !w.is_empty()) {
            self.publish(BrainTurnKind::Delta, Some(&words));
        }
    }

    /// Take back the words held: they leave the answer unsaid. Answers them.
    pub(crate) fn unsay(&mut self) -> String {
        let words = self.kept.take().unwrap_or_default();
        let kept = self.answer.len().saturating_sub(words.len());
        if self.answer.is_char_boundary(kept) {
            self.answer.truncate(kept);
        }
        words
    }

    /// Say `words`, which she gave with her last act and the desk saw come true (ADR 0991), in place of
    /// the ones held back.
    pub(crate) fn close(&mut self, words: &str) {
        self.unsay();
        let on = self.answer.ends_with(|last: char| !last.is_whitespace());
        let words = if on { &format!(" {words}") } else { words };
        self.answer.push_str(words);
        self.publish(BrainTurnKind::Delta, Some(words));
    }

    /// Whether the person stopped the turn.
    pub(crate) fn stopped(&self) -> bool {
        self.stop.as_ref().is_some_and(|s| s.load(Ordering::SeqCst))
    }

    pub(crate) fn publish(&self, kind: BrainTurnKind, text: Option<&str>) {
        self.publish_why(kind, text, None);
    }

    /// An error or offline, with why (FT-01): the desk offers what fixes it.
    pub(crate) fn publish_why(
        &self,
        kind: BrainTurnKind,
        text: Option<&str>,
        reason: Option<BrainTurnReason>,
    ) {
        if self.stopped() {
            return;
        }
        // Ended before anyone hears it: a line said on its completed never finds it still going.
        let ends = matches!(kind, BrainTurnKind::Completed | BrainTurnKind::Error);
        if let Some(done) = self.done.as_ref().filter(|_| ends) {
            done.store(true, Ordering::SeqCst);
        }
        self.events.publish(BridgeEvent::BrainTurn(BrainTurnEvent {
            event: Default::default(),
            data: BrainTurnData {
                turn_id: self.turn.to_owned(),
                kind,
                text: text.map(str::to_owned),
                structured: None,
                tool: None,
                reason,
            },
        }));
    }

    /// A tool step: Eris hands work to a command (`Tool`), or its answer went back (`ToolResult`).
    pub(crate) fn step(&mut self, kind: BrainTurnKind, tool: BrainTurnTool) {
        if self.stopped() {
            return;
        }
        if kind == BrainTurnKind::ToolResult {
            let ok = tool.ok.unwrap_or(true);
            self.steps.push(MemoryStep {
                command: tool.command.clone(),
                ok,
            });
        }
        self.events.publish(BridgeEvent::BrainTurn(BrainTurnEvent {
            event: Default::default(),
            data: BrainTurnData {
                turn_id: self.turn.to_owned(),
                kind,
                text: None,
                structured: None,
                tool: Some(tool),
                reason: None,
            },
        }));
    }

    /// The brain answered: a turn that was waiting offline is back online.
    pub(crate) fn reached(&mut self) {
        if mem::take(&mut self.offline) {
            self.publish(BrainTurnKind::Online, None);
        }
    }

    /// A part of the turn is over: what the brain says it took.
    pub(crate) fn took(&mut self, part: &TurnCompletedEvent) {
        if let Some(used) = &part.usage {
            let both = used.input.saturating_add(used.output);
            self.tokens = self.tokens.saturating_add(both);
            self.took = Some(used.clone());
        }
    }

    pub(crate) fn on(&mut self, event: TurnEvent) {
        // What the brain still streams after a stop is dropped.
        if self.stopped() {
            return;
        }
        self.reached();
        match event {
            TurnEvent::TurnStarted(_) => {
                self.answer.clear();
                if let Some(kept) = &mut self.kept {
                    kept.clear();
                }
                self.publish(BrainTurnKind::Started, None);
                if let Some(prefix) = self.prefix.take() {
                    let said = format!("{prefix} ");
                    self.answer.push_str(&said);
                    self.publish(BrainTurnKind::Delta, Some(&said));
                }
            }
            TurnEvent::TextDelta(delta) => {
                self.answer.push_str(&delta.text);
                match &mut self.kept {
                    Some(kept) => kept.push_str(&delta.text),
                    None => self.publish(BrainTurnKind::Delta, Some(&delta.text)),
                }
            }
            TurnEvent::ToolCall(call) => self.pending.push((call.turn_id, call.call)),
            TurnEvent::TurnCompleted(done) => {
                self.took(&done);
                if done.stop_reason != StopReason::ToolCall {
                    self.completed = true;
                    self.publish(BrainTurnKind::Completed, None);
                }
            }
            TurnEvent::TurnError(_) => self.failed = true,
        }
    }
}

#[cfg(test)]
#[path = "conversation_sink_tests.rs"]
mod tests;
