//! What a short line for Eris asks (ADR 0462). The desk holds the choices: a [`Catalogue`] of agent
//! commands, each with one English sentence saying when to choose it, the values it needs and
//! example lines. [`There`] is what a line may mean of the apps and sites there are (ADR 0988), and
//! [`Own`] what it asks for in the desk's own windows (ADR 0999).
//! [`questions`] asks endue AI's decision model at most five questions at once, and
//! [`foresight`] one more about a line still being said (ADR 0800); [`read`] turns its answer into
//! a [`Pick`] to run, or a [`Reason`] the line goes to the brain. [`met_request`] asks whether a
//! turn did all its line asked, before the brain is asked to check (ADR 0801), and
//! [`which_control`] which control of a window a step means (ADR 0971), [`which_control_again`] once more
//! among the likeliest of a large one (ADR 1007). [`which_tool`] asks which tool of the app in front a
//! line means; the desk does not ask that yet.
//! [`rules`] sends a line to the brain before any model is asked. [`score`] makes the thresholds from
//! recorded answers to the examples, and [`tried`] says how a fixed limit did on [`ends`] and [`turns`].
//! No network here: [`Decide`] is the client, [`fake`] its fake, and [`ask_within`] waits for it only
//! so long while the call runs to its end.

mod among;
mod catalogue;
mod controls;
pub mod fake;
mod foresee;
mod hints;
mod met;
mod ours;
mod questions;
mod read;
mod rules;
mod score;
mod there;
mod tools;
mod tried;
mod wire;
mod within;

pub use among::{NONE, Picked};
pub use catalogue::{Catalogue, Example, Need, OPEN, Row, SITE, Values};
pub use controls::{
    ControlExample, ControlSet, ControlThresholds, ControlWindow, MOST_CONTROLS, RecordedControl,
    picked_control, score_controls, which_control, which_control_again,
};
pub use foresee::{DONE, FINISHED, FINISHED_SURE, MORE, finished, foresight, line_key};
pub use hints::{DEPTH_SURE, Depth, Hint, LIKELY, MOST, TALK, WORDS_SURE, hint};
pub use met::{MET, MET_NO, MET_SURE, MET_YES, MOST_CONTEXT, met, met_request};
pub use ours::{Counted, Counts, Meant, OURS, Own, OwnNeed};
pub use questions::{
    ACTION, APP, CHAT, DEPTH, DEPTHS, MOST_APPS, ON, THINGS, WAY, WORDS, questions,
};
pub use read::{Pick, Reason, Scored, Thresholds, Way, number_in, read};
pub use rules::{Facts, MOST_CHARS, rules};
pub use score::{Act, MAX_FALSE_ACTS, Recorded, score};
pub use there::There;
pub use tools::{
    MOST_TOOLS, RecordedTool, Tool, ToolExample, ToolSet, ToolWindow, likely_tools, picked_tool,
    score_tools, which_tool,
};
pub use tried::{EndExample, Tried, TurnExample, ends, tried, turns};
pub use wire::{
    ChoiceAnswer, ChoiceQuestion, Decided, Decision, DecisionRequest, UNSERVED, Undecided,
};
pub use within::{Asked, ask_within};

/// Asks the decision model; endue AI's relay in the app, [`fake::FakeDecisions`] in tests. An
/// error is a turn of the brain, as an undecided answer is.
pub trait Decide: Send + Sync {
    fn decide(&self, request: &DecisionRequest) -> Result<Decision, String>;

    /// A line begins (ADR 0982): have a connection open by the time it ends, for a question late by
    /// what opening one takes is not waited for.
    fn ready(&self) {}
}
