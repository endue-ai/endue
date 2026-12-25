//! The words that end a request, given with a call of it, so that her brain is not asked once more for
//! them. The desk takes them off the call, runs it, and says them as soon as its answer bears them out:
//! the turn is then over. They come with her check, made once she has read what every other call
//! answered, and stand when it finds no part missing (ADR 0993). A brain that is asked for it gives them
//! with its last steps on the screen too, before it sees what came of those: they stand when every step
//! came out and the window asks for nothing and tells of no trouble, and no check of hers comes after
//! (ADR 0991). In doubt the words are not said, the brain is told so with the result, and the turn goes
//! on as ever.

use std::collections::VecDeque;
use std::mem;

use desk_brain::{Brain, Closes, ToolCall, ToolDefinition};
use serde_json::{Value, json};

use crate::core_files_gesture::PERSON_TURN;

/// The argument the words come in. A brain reads a tool's arguments in the order of their names, and may
/// write them so: this one comes after the parts and the steps the words tell of.
const WORDS: &str = "thenSay";
/// Her check, as a brain names it, and the steps on the screen.
const CHECK: &str = "desk_eris_check";
const STEPS: &str = "endue_computer_steps";
/// A word on the way: it does nothing the closing words could tell of.
pub(super) const PROGRESS: &str = "desk_eris_progress";

/// A call that takes closing words.
struct Way {
    /// The tool, as a brain names it.
    tool: &'static str,
    /// The brains that are asked for words with it.
    with: Closes,
    /// It has to be the only call of its answer: its words tell of what the others answered. Else those
    /// before it may be calls that change something.
    alone: bool,
    /// The longest words asked for, in characters.
    longest: u32,
    /// What the tool says of them after its own description, and what their argument says.
    tool_says: &'static str,
    words_say: &'static str,
}

static WAYS: [Way; 2] = [
    Way {
        tool: CHECK,
        with: Closes::WithCheck,
        alone: true,
        longest: 1_000,
        tool_says: " With thenSay it is your answer too: when no part is missing the desk says it, \
and the request is over with no further answer from you.",
        words_say: "Your answer to the person, which the desk says as soon as the check finds no part \
missing; the request is then over. Write what you would have answered after the check: what you did, in \
their language, and at the end one short sentence on what you checked. Call the check alone, once every \
other call has answered: beside another call it is not said. Nor is it the first time a part is missing: \
do that part and check again, or, where it can't be done, name it plainly here.",
    },
    Way {
        tool: STEPS,
        with: Closes::WithActs,
        alone: false,
        longest: 300,
        tool_says: " With thenSay it is also the way to do a single act that ends the request.",
        words_say: "Your answer to the person, given with the last steps of their request so that \
they need not wait for another from you: one or two short sentences in their language on what is done by \
then. The desk says it as soon as every step came out and nothing in the window asks for more or tells of \
trouble, and the request is over, with no check of yours. Otherwise it is not said, and you go on from \
what the steps answer. Give it whenever you know now what you would say then. Leave it out when only the \
screen can tell, as whether a sign-in, a form or a payment went through or what a page or a search says, \
and when more of the request is left to do.",
    },
];
/// What the brain reads with the result of a call whose words were not said.
const NOT_SAID: &str = "not said: see what came of this, then go on or answer";

fn way(tool: &str) -> Option<&'static Way> {
    WAYS.iter().find(|way| way.tool == tool)
}

/// Where the closing words of a turn stand.
#[derive(Default)]
pub(super) struct Closing {
    /// With which calls the brain gives them in this turn, which is on a line of the person.
    with: Closes,
    /// How many results the brain's answer still waits for.
    left: usize,
    /// The words that may end the turn with the call they came with, and the calls that came with any.
    words: Option<(String, String)>,
    given: Vec<String>,
    /// All that the answer did stands so far.
    good: bool,
    /// A check of the turn found a part missing.
    missed: bool,
    /// The turn ended with the words.
    pub(super) over: bool,
}

impl Closing {
    pub(super) fn new(brain: &dyn Brain) -> Self {
        let with = if PERSON_TURN.get() {
            brain.closes()
        } else {
            Closes::Never
        };
        Self {
            with,
            ..Self::default()
        }
    }

    /// Whether her check may end this turn.
    pub(super) fn with_check(&self) -> bool {
        self.with >= Closes::WithCheck
    }

    /// `tools` as this turn offers them: those that take her closing words say so.
    pub(super) fn offered(
        &self,
        tools: Option<Vec<ToolDefinition>>,
    ) -> Option<Vec<ToolDefinition>> {
        let mut tools = tools?;
        for tool in &mut tools {
            let way = way(&tool.name).filter(|way| self.with >= way.with);
            if let Some(way) = way
                && let Some(Value::Object(properties)) = tool.schema.get_mut("properties")
            {
                tool.description.push_str(way.tool_says);
                let words = json!({ "type": "string", "minLength": 1, "maxLength": way.longest,
                    "description": way.words_say });
                properties.insert(WORDS.to_owned(), words);
            }
        }
        Some(tools)
    }

    /// The calls the brain asked for, as they run: closing words are no part of what a command takes.
    /// Those that came with the answer's last call may end the turn, where it is the only one, or, with
    /// the steps, where all before it change something too, as `acts` tells: a brain that reads something
    /// beside them wants to see it.
    pub(super) fn takes(
        &mut self,
        mut calls: Vec<(String, ToolCall)>,
        acts: impl Fn(&ToolCall) -> bool,
    ) -> VecDeque<(String, ToolCall)> {
        let first = self.left == 0;
        if first {
            (self.words, self.good) = (None, true);
            self.given.clear();
        }
        self.left += calls.len();
        let last = calls.iter().rposition(|(_, call)| call.name != PROGRESS);
        let mut before = calls[..last.unwrap_or_default()]
            .iter()
            .map(|(_, call)| call)
            .filter(|call| call.name != PROGRESS)
            .peekable();
        let alone = first && before.peek().is_none();
        let acting = before.all(&acts);
        for (at, (_, call)) in calls.iter_mut().enumerate() {
            let Some(way) = way(&call.name) else {
                continue;
            };
            let Some(Value::String(words)) = call.arguments.remove(WORDS) else {
                continue;
            };
            let words = words.trim();
            if !words.is_empty() {
                self.given.push(call.call_id.clone());
                let ends = if way.alone { alone } else { acting };
                if ends && last == Some(at) && self.with >= way.with {
                    self.words = Some((call.call_id.clone(), words.to_owned()));
                }
            }
        }
        calls.into()
    }

    /// `call` answered `output`, or it `failed`: the words that end the turn now, once every call of
    /// the answer is back and all it did stands. Where words came with the call and will not be said,
    /// `output` says so.
    pub(super) fn ran(
        &mut self,
        call: &ToolCall,
        output: &mut Value,
        failed: bool,
    ) -> Option<String> {
        self.left = self.left.saturating_sub(1);
        if call.name != PROGRESS {
            self.good &= !failed && self.stands(call, output);
        }
        let words = self.words.take_if(|_| !self.good || self.left == 0);
        if self.good && words.is_some() {
            return words.map(|(_, words)| words);
        }
        let waits = self.words.as_ref().map(|(id, _)| id) == Some(&call.call_id);
        if !waits && self.given.contains(&call.call_id) {
            unsaid(output);
        }
        None
    }

    /// Whether what `call` answered bears closing words out. A check that finds a part missing does not,
    /// so that she does it; from the second one on her words tell of what could not be done.
    fn stands(&mut self, call: &ToolCall, output: &Value) -> bool {
        match call.name.as_str() {
            STEPS => output.get("settled") == Some(&Value::Bool(true)),
            CHECK => match misses(output) {
                Some(true) => mem::replace(&mut self.missed, true),
                missing => missing.is_some(),
            },
            _ => true,
        }
    }

    /// Whether every call of the brain's answer is back.
    pub(super) fn answered(&self) -> bool {
        self.left == 0
    }

    /// Whether words wait for the results of the answer they came with.
    pub(super) fn waits(&self) -> bool {
        self.words.is_some()
    }
}

/// Whether the check that answered `output` found a part missing; none when it was given no part.
fn misses(output: &Value) -> Option<bool> {
    let parts = output.get("parts").and_then(Value::as_u64)?;
    let missing = output.get("missing").and_then(Value::as_array)?;
    (parts > 0).then_some(!missing.is_empty())
}

/// Have `output` say that the words which came with the call were not said.
pub(super) fn unsaid(output: &mut Value) {
    if let Value::Object(output) = output {
        output.insert(WORDS.to_owned(), json!(NOT_SAID));
    }
}

#[cfg(test)]
#[path = "closing_tests.rs"]
mod tests;
