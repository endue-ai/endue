//! What the desk's log says of a turn's brains (ADR 0794): the brain a turn with the desk's tools
//! was handed to when the chosen one answers in words only, and how long each part of a turn took
//! (readying it, each answer of the brain, the tool calls between them and the check), so a slow
//! answer shows where its time went. Never the person's line.

use std::time::Duration;

use desk_bridge::{BrainName, LogLevel};
use serde_json::{Map, Value, json};

use crate::handler::Core;

/// Parts quicker than this are left out of the log: a result kept by the brain on this computer.
const QUIET: Duration = Duration::from_millis(20);

impl Core {
    /// Whether a turn offers the brain any of the desk's tools: a command an agent may run, or
    /// her memory (as `Core::offer` decides).
    pub(crate) fn offers_tools(&self) -> bool {
        self.memory().is_some() || !self.turn_commands(self.agent_commands()).is_empty()
    }

    /// Turn `turn` went to `to` before it began: the chosen brain answers in words only.
    pub(crate) fn log_handed(&self, turn: &str, to: BrainName) {
        let to = serde_json::to_value(to).unwrap_or(Value::Null);
        let message = format!(
            "a turn with the desk's tools goes to {}: the chosen brain answers in words only",
            to.as_str().unwrap_or("the next brain")
        );
        let fields = fields(&[("turn", json!(turn)), ("to", to)]);
        self.append("brain", LogLevel::Debug, message, Some(fields));
    }

    /// Part `part` of turn `turn` took `took`.
    pub(crate) fn log_timed(&self, turn: &str, part: &str, took: Duration) {
        if took < QUIET {
            return;
        }
        let ms = u64::try_from(took.as_millis()).unwrap_or(u64::MAX);
        let message = format!("turn {turn}: {part} took {ms} ms");
        let fields = fields(&[
            ("turn", json!(turn)),
            ("part", json!(part)),
            ("ms", json!(ms)),
        ]);
        self.append("brain", LogLevel::Debug, message, Some(fields));
    }
}

fn fields(pairs: &[(&str, Value)]) -> Map<String, Value> {
    pairs
        .iter()
        .map(|(key, value)| ((*key).to_owned(), value.clone()))
        .collect()
}
