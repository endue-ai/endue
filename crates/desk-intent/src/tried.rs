//! The sets that try the two judgements the desk holds to a fixed limit: whether a line is finished
//! (ADR 0800, `ends.json`) and whether a turn did all it was asked (ADR 0801, `turns.json`), made up,
//! in Korean and English. Each limit takes only what is so: one too low ends a line mid-thought, or
//! spares the check of a turn that left something undone.

use std::collections::BTreeMap;

use desk_spoken::App;
use serde::{Deserialize, Serialize};

use crate::catalogue::Catalogue;
use crate::foresee::foresight;
use crate::met::met_request;
use crate::there::There;
use crate::wire::DecisionRequest;

/// The apps that run while a line is said, for the questions that are asked with `finished`.
const RUNNING: [&str; 3] = ["Google Chrome", "Slack", "Notes"];

/// The words of a line as they stood still for a moment.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct EndExample {
    pub lang: String,
    pub line: String,
    /// Whether nothing has to follow.
    pub finished: bool,
}

impl EndExample {
    /// What the desk asks about them.
    pub fn request(&self, catalogue: &Catalogue) -> DecisionRequest {
        let running = RUNNING.map(|name| App {
            bundle: name.to_owned(),
            names: vec![name.to_owned()],
        });
        let there = There::of((&self.line, &self.lang), &running, &[]);
        foresight(catalogue, &self.line, &there)
    }
}

/// A turn of hers for the person's line, just before she says her answer.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TurnExample {
    pub lang: String,
    pub line: String,
    /// The commands it ran, in order, each with whether it succeeded.
    pub steps: Vec<(String, bool)>,
    pub answer: String,
    /// Whether that is all the line asked.
    pub met: bool,
}

impl TurnExample {
    /// What the desk asks about it.
    pub fn request(&self) -> DecisionRequest {
        let steps = self
            .steps
            .iter()
            .map(|(command, ok)| (command.as_str(), *ok));
        met_request(&self.line, &steps.collect::<Vec<_>>(), &self.answer)
    }
}

/// The lines of `ends.json`.
pub fn ends() -> Vec<EndExample> {
    #[derive(Deserialize)]
    struct Lines {
        done: Vec<String>,
        more: Vec<String>,
    }
    let read = serde_json::from_str(include_str!("../ends.json"));
    let read: BTreeMap<String, Lines> = read.unwrap_or_default();
    let mut all = Vec::new();
    for (lang, lines) in read {
        for (finished, lines) in [(true, lines.done), (false, lines.more)] {
            all.extend(lines.into_iter().map(|line| EndExample {
                lang: lang.clone(),
                line,
                finished,
            }));
        }
    }
    all
}

/// The turns of `turns.json`.
pub fn turns() -> Vec<TurnExample> {
    serde_json::from_str(include_str!("../turns.json")).unwrap_or_default()
}

/// What a limit made of a set's answers.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Tried {
    /// How many are so, and how many of them it takes.
    pub so: usize,
    pub taken: usize,
    /// How many are not so, and how many of them it takes all the same.
    pub not: usize,
    pub wrongly: usize,
}

/// `limit` tried on `judged`: whether each example is so, and how likely the model held it, if it said.
pub fn tried(limit: f64, judged: &[(bool, Option<f64>)]) -> Tried {
    let mut all = Tried::default();
    for (so, likely) in judged {
        let takes = usize::from(likely.is_some_and(|likely| likely >= limit));
        if *so {
            all.so += 1;
            all.taken += takes;
        } else {
            all.not += 1;
            all.wrongly += takes;
        }
    }
    all
}
