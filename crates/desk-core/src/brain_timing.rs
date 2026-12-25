//! What the desk's log says of a turn's brains (ADR 0794): the brain a turn with the desk's tools
//! was handed to when the chosen one answers in words only, the brain that stood in for one out of
//! reach and why the last one asked could not (ADR 0902), how long each part of a turn took
//! (readying it, each answer of the brain, the tool calls between them and the check), so a slow
//! answer shows where its time went, how many tokens an answer took and how many of them came from the
//! provider's cache (ADR 0972), and what a call to a brain met. Never the person's line.

use std::time::Duration;

use desk_brain::{BrainFailure, TurnUsage};
use desk_bridge::{BrainName, LogLevel};
use serde_json::{Map, Value, json};

use crate::conversation::BrainMode;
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

    /// `answering` was asked for turn `turn`: the brain before it, in `mode`, failed for `why`.
    pub(crate) fn log_stood_in(
        &self,
        turn: &str,
        mode: &BrainMode,
        answering: BrainName,
        why: Option<BrainFailure>,
    ) {
        let mut fields = turn_fields(turn, mode, why);
        let answering = serde_json::to_value(answering).unwrap_or(Value::Null);
        fields.insert("answering".to_owned(), answering.clone());
        let message = format!(
            "Eris's brain could not be reached: {} answers in its place",
            answering.as_str().unwrap_or("another brain")
        );
        self.append("brain", LogLevel::Warn, message, Some(fields));
    }

    /// `asked`, the last brain asked for turn `turn` in another's place, failed too, for `why`.
    pub(crate) fn log_stood_down(
        &self,
        turn: &str,
        mode: &BrainMode,
        asked: BrainName,
        why: Option<BrainFailure>,
    ) {
        let mut fields = turn_fields(turn, mode, why);
        let asked = serde_json::to_value(asked).unwrap_or(Value::Null);
        fields.insert("asked".to_owned(), asked.clone());
        let message = format!(
            "{} could not answer in its place either",
            asked.as_str().unwrap_or("another brain")
        );
        self.append("brain", LogLevel::Warn, message, Some(fields));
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

    /// The brain's answer in part `part` of turn `turn` took `took`: whether its provider found what
    /// it had read before shows in `cached` (ADR 0972).
    pub(crate) fn log_took(&self, turn: &str, part: &str, took: &TurnUsage) {
        let (input, output) = (took.input, took.output);
        let cached = match took.cached {
            Some(cached) => format!(", {cached} of them from the cache,"),
            None => String::new(),
        };
        let message = format!("turn {turn}: {part} read {input} tokens{cached} and wrote {output}");
        let mut fields = fields(&[
            ("turn", json!(turn)),
            ("part", json!(part)),
            ("input", json!(input)),
            ("output", json!(output)),
        ]);
        if let Some(cached) = took.cached {
            fields.insert("cached".to_owned(), json!(cached));
        }
        self.append("brain", LogLevel::Debug, message, Some(fields));
    }
}

fn fields(pairs: &[(&str, Value)]) -> Map<String, Value> {
    pairs
        .iter()
        .map(|(key, value)| ((*key).to_owned(), value.clone()))
        .collect()
}

/// What the log keeps of a turn's brain: the turn, the brain's mode and what its call met (its
/// kind, and a refusal's status and code), never the brain's own words or the person's line.
pub(crate) fn turn_fields(
    turn: &str,
    mode: &BrainMode,
    why: Option<BrainFailure>,
) -> Map<String, Value> {
    let mut fields = Map::new();
    fields.insert("turn".to_owned(), json!(turn));
    let mode = match mode {
        BrainMode::Cloud => json!({ "mode": "cloud" }),
        BrainMode::Local { model } => json!({ "mode": "local", "model": model }),
    };
    fields.insert("brain".to_owned(), mode);
    if let Some(why) = why {
        let kind = match why {
            BrainFailure::Refused { status, error } => {
                fields.insert("status".to_owned(), json!(status));
                fields.insert("code".to_owned(), json!(error.code));
                "refused"
            }
            BrainFailure::Protocol(_) => "protocol",
            BrainFailure::Unreachable(why) => {
                // What kept it out of reach, so the log says why (ADR 0794).
                let why: String = why.chars().take(200).collect();
                fields.insert("why".to_owned(), json!(why));
                "unreachable"
            }
        };
        fields.insert("kind".to_owned(), json!(kind));
    }
    fields
}
