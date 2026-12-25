//! What is done for a line before her brain hears it, as its turn shows it (ADR 0472, ADR 0977): each act
//! is a step, and at the end she says what came of them, of one or of several (ADR 0992). Where an act
//! comes to nothing the turn is her brain's. It is told what is done and what was tried, so that it does
//! the rest and nothing twice. A turn that ends here is kept in her record as the desk's (ADR 0995).

use std::mem;

use desk_bridge::{BrainTurnKind, BrainTurnReason};
use desk_intent::Reason;
use serde_json::{Map, Value, json};

use crate::conversation_sink::Sink;
use crate::handler::Core;

/// A command that ran for a line, and what it was asked.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Ran {
    pub(crate) command: String,
    pub(crate) args: Map<String, Value>,
}

/// What was done for a line before her brain took its turn over.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Begun {
    /// What is done, in its order, each with whether the screen showed it.
    pub(crate) done: Vec<(Ran, bool)>,
    /// What came to nothing after that, and what it answered.
    pub(crate) tried: Option<(Ran, Value)>,
}

/// What came of an act, or of all a line asks for, with what she says of it.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Went {
    /// It is done.
    Done(String),
    /// It is done, and there is more to say of it: the page went no further.
    Noted(String),
    /// Whether it did anything, the screen does not show.
    Unsure(String),
    /// It did not do what it was for: what it closes is still open.
    Short(String),
    /// The person said no to it.
    Refused(String),
    /// An act of the person's own failed.
    Failed(String),
    /// The person stopped the turn, which is over.
    Stopped,
}

/// The turn of a line whose acts are made before her brain hears it.
pub(crate) struct Doing<'a> {
    core: &'a Core,
    pub(crate) turn: &'a str,
    line: &'a str,
    pub(crate) sink: Sink<'a>,
    started: bool,
    /// The keys of the acts it showed.
    shown: Vec<String>,
    pub(crate) begun: Begun,
}

impl<'a> Doing<'a> {
    pub(crate) fn new(core: &'a Core, turn: &'a str, line: &'a str) -> Self {
        let mut sink = Sink::new(core.events(), turn);
        sink.stop = Some(core.turn_stops.flag(turn));
        sink.done = Some(core.turn_stops.done_flag(turn));
        Self {
            core,
            turn,
            line,
            sink,
            started: false,
            shown: Vec::new(),
            begun: Begun::default(),
        }
    }

    /// The person sees at once that something is done for the line.
    pub(crate) fn starts(&mut self) {
        if !mem::replace(&mut self.started, true) {
            self.sink.publish(BrainTurnKind::Started, None);
        }
    }

    /// The id of the step that shows the act `key`, one of its own for each act.
    pub(crate) fn step_id(&mut self, key: &str) -> String {
        let before = self.shown.iter().filter(|shown| *shown == key).count();
        self.shown.push(key.to_owned());
        match before {
            0 => format!("{}-{key}", self.turn),
            _ => format!("{}-{key}-{}", self.turn, before + 1),
        }
    }

    /// Keep what came of `ran`, for her brain if it takes the turn over.
    pub(crate) fn keeps(&mut self, ran: Ran, went: &Went) {
        match went {
            Went::Done(_) | Went::Noted(_) => self.begun.done.push((ran, true)),
            Went::Unsure(_) => self.begun.done.push((ran, false)),
            Went::Short(said) => self.begun.tried = Some((ran, json!(said))),
            Went::Refused(_) | Went::Failed(_) | Went::Stopped => {}
        }
    }

    /// End the turn with what came of its line, or answer why it is her brain's.
    pub(crate) fn ends(mut self, went: Result<Went, Reason>) -> Result<(), Reason> {
        match went {
            Ok(
                Went::Done(said)
                | Went::Noted(said)
                | Went::Unsure(said)
                | Went::Short(said)
                | Went::Refused(said),
            ) => {
                // She begins to say it, then it is kept: what is heard waits for no file.
                self.sink.publish(BrainTurnKind::Delta, Some(&said));
                self.is_kept(&said);
                self.sink.publish(BrainTurnKind::Completed, None);
            }
            Ok(Went::Failed(said)) => {
                self.is_kept(&said);
                let why = Some(BrainTurnReason::Failed);
                self.sink
                    .publish_why(BrainTurnKind::Error, Some(&said), why);
            }
            Ok(Went::Stopped) => {}
            Err(reason) => {
                if self.begun != Begun::default() {
                    self.core.quick.presses.keep(self.turn, self.begun);
                }
                return Err(reason);
            }
        }
        Ok(())
    }

    /// Keep the turn in her record, unless the person stopped it.
    fn is_kept(&mut self, said: &str) {
        if !self.sink.stopped() {
            let steps = mem::take(&mut self.sink.steps);
            self.core.keep_act(self.line, said, steps);
        }
    }
}
