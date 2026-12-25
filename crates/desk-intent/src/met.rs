//! Her loop's end check, asked of the decision model first (ADR 0801). A turn that changed
//! something and answered without checking is asked once more to check (ADR 0671): a whole turn of
//! the brain. One question to the decision model, with the person's line, the commands the turn ran
//! and her answer as `context`, says whether everything asked was done; only a sure yes spares the
//! brain's check.

use std::collections::BTreeMap;
use std::fmt::Write as _;

use crate::foresee::likely;
use crate::wire::{ChoiceQuestion, Decision, DecisionRequest};

pub const MET: &str = "met";
/// The `met` key of a request done in full.
pub const MET_YES: &str = "yes";
/// The `met` key of a request with something left or gone wrong.
pub const MET_NO: &str = "no";
/// From this probability on the request counts as met: a fixed figure (ADR 0801), tried on the turns
/// of `turns.json` by desk-platform's `score_ends`.
pub const MET_SURE: f64 = 0.9;
/// The longest context the relay takes, in characters (ADR 0798).
pub const MOST_CONTEXT: usize = 2000;
/// At most this many of the turn's last commands are named.
const MOST_STEPS: usize = 20;

/// Whether the person's `line` was met by the commands the turn ran (`steps`, each with whether it
/// succeeded, in order) and her `answer`: one question, the work as `context`.
pub fn met_request(line: &str, steps: &[(&str, bool)], answer: &str) -> DecisionRequest {
    let mut work = String::from("Commands the desk ran for it, in order:\n");
    let skipped = steps.len().saturating_sub(MOST_STEPS);
    if skipped > 0 {
        let _ = writeln!(work, "- ({skipped} earlier)");
    }
    for (command, ok) in &steps[skipped..] {
        let ran = if *ok { "done" } else { "failed" };
        let _ = writeln!(work, "- {command}: {ran}");
    }
    work.push_str("Her answer: ");
    let left = MOST_CONTEXT.saturating_sub(work.chars().count());
    work.extend(answer.trim().chars().take(left));
    let context: String = work.chars().take(MOST_CONTEXT).collect();
    let criteria: BTreeMap<String, String> = [
        (
            MET_YES,
            "Every part of what `message` asks was done: the commands it needs ran without failing, \
             and the answer says it is done",
        ),
        (
            MET_NO,
            "A part of `message` was not done, a command it needs failed or was not run, or the \
             answer says something is left, needs the person, or went wrong",
        ),
    ]
    .into_iter()
    .map(|(key, when)| (key.to_owned(), when.to_owned()))
    .collect();
    let question = ChoiceQuestion {
        instructions: "Whether the work in `context` did all that `message` asks".to_owned(),
        criteria,
    };
    DecisionRequest {
        text: line.to_owned(),
        context: Some(context),
        questions: BTreeMap::from([(MET.to_owned(), question)]),
    }
}

/// How likely the model holds the request met, 0 to 1; `None` when it did not answer that.
pub fn met(decision: &Decision) -> Option<f64> {
    likely(decision, MET, MET_YES, MET_NO)
}
