//! What a run of errands, or of computer tasks (`tests/computer_tasks.rs`), reports: the JSON that
//! `scripts/eval-eris.mjs` prints.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use desk_brain::TurnUsage;
use serde::Serialize;
use serde_json::Value;

use super::Check;
use super::utc::utc;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    #[default]
    Done,
    Failed,
    Stopped,
}

/// What the brain's model read, how much of that came from its provider's cache, and what it wrote, in
/// tokens.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Tokens {
    pub read: u64,
    pub cached: u64,
    pub wrote: u64,
}

impl From<TurnUsage> for Tokens {
    fn from(used: TurnUsage) -> Self {
        Self {
            read: used.input,
            cached: used.cached.unwrap_or(0),
            wrote: used.output,
        }
    }
}

/// One errand's line in the report.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Outcome {
    pub id: String,
    pub status: Status,
    /// The tool calls the brain made in the turn.
    pub calls: usize,
    /// How often the brain was asked for an answer in the turn.
    pub answers: usize,
    /// What the turn took, earlier conversations and all, where the brain says: it is paid for.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tokens: Option<Tokens>,
    pub ms: u64,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub failed: Vec<Check>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    /// A computer task's acts it did not ask for, and what kept her from going on without need.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub wrong: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub needless: Vec<String>,
    /// The commands that ran, with their args.
    #[serde(skip)]
    pub ran: Vec<(String, Value)>,
    /// The approval cards, as perm.approval sent them.
    #[serde(skip)]
    pub cards: Vec<Value>,
    /// Her words in the turn.
    #[serde(skip)]
    pub words: String,
    /// The pictures the line reached the brain with.
    #[serde(skip)]
    pub pictures: usize,
    /// The facts the line's turn carried in its context.
    #[serde(skip)]
    pub knew: Vec<String>,
}

impl Outcome {
    pub fn empty(id: &str) -> Self {
        let id = id.to_owned();
        Self {
            id,
            ..Self::default()
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub brain: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    pub started_at: String,
    pub errands: Vec<Outcome>,
    pub done: usize,
    pub failed: usize,
    pub stopped: usize,
    /// How many acts were wrong and how many stops needless, in all: computer tasks alone say.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wrong: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub needless: Option<usize>,
}

impl Report {
    pub fn of(brain: &str, model: Option<String>, from: SystemTime, errands: Vec<Outcome>) -> Self {
        let count = |status| errands.iter().filter(|o| o.status == status).count();
        Self {
            brain: brain.to_owned(),
            model,
            started_at: utc(from),
            done: count(Status::Done),
            failed: count(Status::Failed),
            stopped: count(Status::Stopped),
            wrong: None,
            needless: None,
            errands,
        }
    }
}

/// A run's folder under the system's temporary folder: every errand's home is in it.
pub fn folder(tag: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let name = format!("desk-errands-{tag}-{}-{nanos}", std::process::id());
    let dir = std::env::temp_dir().join(name);
    fs::create_dir_all(&dir).expect("the run's folder");
    dir
}

/// Keep `report` where `file` says.
pub fn write(report: &Report, file: &Path) {
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).expect("the report's folder");
    }
    let text = serde_json::to_string_pretty(report).expect("the report as JSON");
    fs::write(file, text + "\n").expect("the report");
}
