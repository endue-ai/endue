//! What goes with a turn beside the conversation: the line that leads it (`rules`), put first, and
//! the desk's background (Desk ADR 0096), put before the person's line; the person's earlier lines go
//! with when they were said (Desk ADR 1011). The conversation never keeps any of it.
//! Every request of the turn carries them, word for word as its first did: the answer that ends the
//! turn, after its last tool result, must still know who she is, the person's language, how long to
//! speak and whether it is heard, and that what a tool answers is data. A later request then begins
//! with all the earlier one held, which a server that keeps what it has read reads once.

use desk_brain::{BrainFailure, ToolResultRequest, TurnContext};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::desk_words::{self, AT, DESK};
use crate::rules::{self, LEAD};
use crate::{context, tools};

/// Marks a line an earlier request of the same turn carried, for a program that has read it
/// (`claude_prompt::more`).
pub const AGAIN: &str = "again";

/// `message` without the marks, for a server that reads every message anew.
pub fn plain(message: &Value) -> Value {
    let mut message = message.clone();
    if let Some(fields) = message.as_object_mut() {
        fields.remove(AGAIN);
        fields.remove(LEAD);
        fields.remove(DESK);
        fields.remove(AT);
    }
    message
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Told {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    system: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    context: Option<TurnContext>,
}

/// What a turn goes on with after its first answer.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Rest {
    /// The tools the turn offers, in Ollama's form; `None` offers the brain's own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tools: Option<Vec<Value>>,
    /// Every call goes out at once, and the client runs them together (ADR 0776).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub together: bool,
    #[serde(default)]
    pub told: Told,
}

impl Told {
    /// What a turn offering `tools` is told; `asked` when it asks for a call of one of them.
    pub fn new(tools: &[Value], asked: bool, context: Option<TurnContext>) -> Self {
        let system = rules::lead(tools, asked, context.as_ref());
        Self { system, context }
    }

    /// The same for the turn's first request, which `asks` for a call when the turn's choice does:
    /// once that call is answered, nothing asks for it again.
    pub fn asking(&self, asks: Option<&str>) -> Self {
        let mut first = self.clone();
        if let (Some(asks), Some(system)) = (asks, first.system.as_mut()) {
            let line = system["content"].as_str().unwrap_or_default();
            system["content"] = format!("{line} {asks}").into();
        }
        first
    }

    /// `messages`, the conversation up to the turn's first line, as its first request sends them.
    pub fn first(&self, messages: Vec<Value>, window: Option<u64>) -> Vec<Value> {
        self.with(messages, window, false)
    }

    /// `messages` as a later request of the turn sends them: `fresh` when what it is told changed
    /// since the last one.
    pub fn later(&self, messages: Vec<Value>, window: Option<u64>, fresh: bool) -> Vec<Value> {
        self.with(messages, window, !fresh)
    }

    fn with(&self, mut messages: Vec<Value>, window: Option<u64>, again: bool) -> Vec<Value> {
        let mark = |mut line: Value| {
            if again {
                line[AGAIN] = true.into();
            }
            line
        };
        let person = messages.iter().rposition(|m| m["role"] == "user");
        let (earlier, _) = messages.split_at_mut(person.unwrap_or(0));
        for line in earlier.iter_mut().filter(|m| m["role"] == "user") {
            *line = desk_words::dated(line);
        }
        if let Some(background) = context::message(self.context.as_ref(), window) {
            messages.insert(person.unwrap_or(0), mark(background));
        }
        messages.splice(0..0, self.system.clone().map(mark));
        messages
    }
}

impl Rest {
    /// The turn's tools and folder are others from this result on: whether they are.
    pub fn change(
        &mut self,
        own: &[Value],
        result: &ToolResultRequest,
    ) -> Result<bool, BrainFailure> {
        let Some(offered) = result.tools.as_deref() else {
            return Ok(false);
        };
        let offer = tools::offer(own, Some(offered), None)?;
        let work = result.work.clone();
        let context = self.told.context.get_or_insert(TurnContext {
            facts: None,
            episodes: None,
            working: None,
            work: None,
        });
        context.work = work;
        self.told = Told::new(&offer.tools, false, self.told.context.take());
        self.tools = Some(offer.tools);
        Ok(true)
    }
}
