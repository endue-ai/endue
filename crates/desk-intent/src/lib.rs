//! What a short line for Eris asks (ADR 0462). The desk holds the choices: a [`Catalogue`] of agent
//! commands, each with one English sentence saying when to choose it, the values it needs and
//! example lines. [`questions`] asks endue AI's decision model at most five questions at once, and
//! [`foresight`] one more about a line still being said (ADR 0800); [`read`] turns its answer into
//! a [`Pick`] to run, or a [`Reason`] the line goes to the brain. [`met_request`] asks whether a
//! turn did all its line asked, before the brain is asked to check (ADR 0801).
//! [`rules`] sends a line to the brain before any model is asked. [`score`] makes the thresholds from
//! recorded answers to the examples. No network here: [`Decide`] is the client, [`fake`] its fake,
//! and [`ask_within`] waits for it only so long while the call runs to its end.

mod catalogue;
pub mod fake;
mod foresee;
mod hints;
mod met;
mod questions;
mod read;
mod rules;
mod score;
mod wire;
mod within;

pub use catalogue::{Catalogue, Example, Need, Row};
pub use foresee::{DONE, FINISHED, FINISHED_SURE, MORE, finished, foresight, line_key};
pub use hints::{DEPTH_SURE, Depth, Hint, LIKELY, MOST, TALK, WORDS_SURE, hint};
pub use met::{MET, MET_NO, MET_SURE, MET_YES, MOST_CONTEXT, met, met_request};
pub use questions::{
    ACTION, APP, CHAT, DEPTH, DEPTHS, MOST_APPS, ON, THINGS, WAY, WORDS, questions,
};
pub use read::{Pick, Reason, Scored, Thresholds, Way, language_of, number_in, read};
pub use rules::{Facts, MOST_CHARS, rules};
pub use score::{MAX_FALSE_ACTS, Recorded, score};
pub use wire::{
    ChoiceAnswer, ChoiceQuestion, Decided, Decision, DecisionRequest, UNSERVED, Undecided,
};
pub use within::{Asked, ask_within};

/// Asks the decision model; endue AI's relay in the app, [`fake::FakeDecisions`] in tests. An
/// error is a turn of the brain, as an undecided answer is.
pub trait Decide: Send + Sync {
    fn decide(&self, request: &DecisionRequest) -> Result<Decision, String>;
}
