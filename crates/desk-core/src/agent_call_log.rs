//! What became of an agent's call (ADR 0463): when a command an agent asked for ends, one line in
//! the `perm` channel says whether it worked (`outcome`: `done`, `failed` or `cancelled`), how long
//! it ran after any approval (`durationMs`), the turn it was part of, its arguments as the log keeps
//! them and, when it did not work, why (`error`). The gate's line before it says what was decided;
//! this one says what the call did, so `desk perm log` tells a failed call from a good one. The
//! desk's log is kept on disk, so the line outlives the runs list and a restart.
//!
//! What is kept of the arguments: each text cut to 200 characters, a URL without its query and
//! fragment, a text carrying a secret (`Bearer …`, `password=…`, `token: …`) masked whole, lists
//! cut to 20 items; fields named like secrets are masked when the entry is appended. Results are
//! not kept: they hold whatever the command read.

use std::time::{Duration, SystemTime};

use desk_bridge::LogLevel;
use serde_json::{Map, Value, json};

use crate::agent_runs::clip;
use crate::approvals::current_task;
use crate::handler::Core;
use crate::log::{MASK, SECRET_NAMES};
use crate::perm_log::PERM_CHANNEL;

/// The longest text an argument keeps.
const ARG_TEXT: usize = 200;
/// The most items an argument's list keeps.
const ARG_ITEMS: usize = 20;
/// The longest reason a call that did not work keeps, as a run keeps its result.
const ERROR_MAX: usize = 500;

/// An agent's call from its start to its end.
pub(crate) struct Call {
    caller: String,
    command: String,
    turn: Option<String>,
    args: Option<Value>,
    /// When it was asked for, and again when it went on after the gate.
    started: SystemTime,
}

impl Core {
    /// `caller`, an agent, asked for the command `id` as the run `run`.
    pub(crate) fn call_started(
        &self,
        run: &str,
        caller: &str,
        id: &str,
        args: Option<&Map<String, Value>>,
    ) {
        let call = Call {
            caller: caller.to_owned(),
            command: id.to_owned(),
            turn: current_task(),
            args: args.map(|args| kept(Value::Object(args.clone()))),
            started: self.clock.now(),
        };
        self.runs().calls.insert(run.to_owned(), call);
    }

    /// The run's call passed the gate: from now on it runs.
    pub(crate) fn call_went_on(&self, run: &str) {
        let now = self.clock.now();
        if let Some(call) = self.runs().calls.get_mut(run) {
            call.started = now;
        }
    }

    /// The run's call ended: worked (`None`), or was cancelled (`true`) or failed, and why.
    pub(crate) fn call_ended(&self, run: &str, failure: Option<(bool, &str)>) {
        let Some(call) = self.runs().calls.remove(run) else {
            return;
        };
        let took = self
            .clock
            .now()
            .duration_since(call.started)
            .unwrap_or(Duration::ZERO);
        let outcome = match failure {
            None => "done",
            Some((true, _)) => "cancelled",
            Some((false, _)) => "failed",
        };
        let mut message = format!("{} {outcome} {}", call.caller, call.command);
        let mut fields = Map::new();
        fields.insert("caller".to_owned(), json!(call.caller));
        fields.insert("command".to_owned(), json!(call.command));
        fields.insert("outcome".to_owned(), json!(outcome));
        let millis = u64::try_from(took.as_millis()).unwrap_or(u64::MAX);
        fields.insert("durationMs".to_owned(), json!(millis));
        if let Some(turn) = call.turn {
            fields.insert("turn".to_owned(), json!(turn));
        }
        if let Some(args) = call.args {
            fields.insert("args".to_owned(), args);
        }
        if let Some((_, why)) = failure {
            let why = clip(why, ERROR_MAX);
            message.push_str(&format!(": {why}"));
            fields.insert("error".to_owned(), json!(why));
        }
        let level = if outcome == "failed" {
            LogLevel::Warn
        } else {
            LogLevel::Info
        };
        self.append(PERM_CHANNEL, level, message, Some(fields));
    }
}

/// An argument as the log keeps it.
fn kept(value: Value) -> Value {
    match value {
        Value::String(text) => match without_query(&text) {
            text if carries_secret(text) => Value::String(MASK.to_owned()),
            text => Value::String(clip(text, ARG_TEXT)),
        },
        Value::Array(items) => Value::Array(items.into_iter().take(ARG_ITEMS).map(kept).collect()),
        Value::Object(fields) => Value::Object(
            fields
                .into_iter()
                .map(|(name, value)| (name, kept(value)))
                .collect(),
        ),
        other => other,
    }
}

/// Text that carries a secret: `Bearer …`, or a secret's name followed by `=` or `:`
/// (`--password=…`, `Authorization: …`, `access_token=…`).
fn carries_secret(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    lower.contains("bearer ")
        || SECRET_NAMES.iter().any(|name| {
            lower.match_indices(name).any(|(at, _)| {
                let after = lower[at + name.len()..].trim_start_matches(['"', '\'', ' ']);
                after.starts_with('=') || after.starts_with(':')
            })
        })
}

/// A URL without its query and fragment, where tokens and personal data are carried; other text as
/// it is.
fn without_query(text: &str) -> &str {
    if text.starts_with("http://") || text.starts_with("https://") {
        text.split(['?', '#']).next().unwrap_or_default()
    } else {
        text
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_argument_keeps_short_text_and_loses_secrets_queries_and_length() {
        let args = json!({
            "command": "curl",
            "args": ["-H", "Authorization: Bearer abc", "--password=hunter2", "https://example.com/a?token=x#f"],
            "prompt": "count the tokens in this note",
            "text": "x".repeat(300),
            "items": (0..30).collect::<Vec<_>>(),
            "count": 3,
        });
        let kept = kept(args);
        assert_eq!(kept["command"], "curl");
        assert_eq!(
            kept["args"],
            json!(["-H", MASK, MASK, "https://example.com/a"])
        );
        assert_eq!(kept["prompt"], "count the tokens in this note");
        assert_eq!(kept["text"].as_str().unwrap().chars().count(), ARG_TEXT);
        assert_eq!(kept["items"].as_array().unwrap().len(), ARG_ITEMS);
        assert_eq!(kept["count"], 3);
    }
}
