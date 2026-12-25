//! The line while the person still says it (ADR 0800). The desk asks the decision model the line's
//! usual questions about the words so far, and one more: whether the line is finished. A line the
//! model is sure is finished ends after a short quiet; one it is sure is not waits for the rest. The
//! same answer serves the line's end when the final words are the same words: [`line_key`] keeps
//! letters and digits alone, lower-cased, since a recogniser's final words often differ from its
//! words so far only in spaces and punctuation.

use std::collections::BTreeMap;

use crate::catalogue::Catalogue;
use crate::questions::questions;
use crate::there::There;
use crate::wire::{ChoiceQuestion, Decision, DecisionRequest};

pub const FINISHED: &str = "finished";
/// The `finished` key of a whole line.
pub const DONE: &str = "done";
/// The `finished` key of a line that stops mid-thought.
pub const MORE: &str = "more";
/// From this probability on the model's reading of a line's end is kept, either way: a fixed figure
/// (ADR 0800), tried on the lines of `ends.json` by desk-platform's `score_ends`.
pub const FINISHED_SURE: f64 = 0.9;

/// What to ask about `line` said so far, `there` being what it may mean: [`questions`] and `finished`,
/// at most six.
pub fn foresight(catalogue: &Catalogue, line: &str, there: &There) -> DecisionRequest {
    let mut request = questions(catalogue, line, there);
    let criteria: BTreeMap<String, String> = [
        (
            DONE,
            "`message` is a whole request, question or remark: nothing has to follow for it to \
             make sense",
        ),
        (
            MORE,
            "`message` stops mid-thought: it ends on a word that wants more, or names only part \
             of what it asks",
        ),
    ]
    .into_iter()
    .map(|(key, when)| (key.to_owned(), when.to_owned()))
    .collect();
    let instructions = "Whether the person finished saying `message`; they may still be speaking";
    let question = ChoiceQuestion {
        instructions: instructions.to_owned(),
        criteria,
    };
    request.questions.insert(FINISHED.to_owned(), question);
    request
}

/// How likely the model holds the line finished, 0 to 1; `None` when it did not answer that.
pub fn finished(decision: &Decision) -> Option<f64> {
    likely(decision, FINISHED, DONE, MORE)
}

/// How likely the model holds `question`'s answer to be `yes` rather than `no`, 0 to 1, from its
/// probabilities or its confidence in its choice; `None` when it did not answer `question`.
pub(crate) fn likely(decision: &Decision, question: &str, yes: &str, no: &str) -> Option<f64> {
    let Decision::Decided(decided) = decision else {
        return None;
    };
    let answer = decided.answers.get(question)?;
    let given = answer.probabilities.as_ref().and_then(|p| p.get(yes));
    let likely = match (given, answer.confidence) {
        (Some(yes), _) => *yes,
        (None, Some(sure)) if answer.choice == yes => sure,
        (None, Some(sure)) if answer.choice == no => 1.0 - sure,
        _ => return None,
    };
    Some(likely.clamp(0.0, 1.0))
}

/// What two lines must share to be the same line: their letters and digits, lower-cased.
pub fn line_key(line: &str) -> String {
    let kept = line.chars().filter(|c| c.is_alphanumeric());
    kept.flat_map(char::to_lowercase).collect()
}
