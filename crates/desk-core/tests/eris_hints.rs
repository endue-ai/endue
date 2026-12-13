//! ADR 0730: what the decision model said of a line it picked nothing for shapes the brain's turn.
//! A line it takes for plain talk is offered only the desk's own two tools; a line it is unsure of
//! is offered its likeliest commands among the rest, as before.

mod common;
mod eris_brain;
mod support;

use std::collections::BTreeMap;
use std::sync::Arc;

use common::Echo;
use desk_intent::fake::FakeDecisions;
use desk_intent::{Decision, Scored, Thresholds};
use support::*;

use eris_brain::*;

const MODEL: &str = "provider/model-1";

fn thresholds() -> Thresholds {
    let scored = Scored {
        model: MODEL.into(),
        threshold: 0.8,
        stricter: 0.9,
        false_acts: 0.0,
        acts: 0.8,
        examples: 40,
    };
    Thresholds(BTreeMap::from([("en".to_owned(), Some(scored))]))
}

fn offered(answer: Decision, line: &str) -> Vec<String> {
    let echo = Echo::start();
    let home = home("eris-hints");
    let brain = errands_saying(&echo, 1, Some("Here you are."));
    let decisions = Arc::new(FakeDecisions::answering(answer));
    let (core, deliveries) = core_deciding(brain.clone(), &home, decisions, thresholds());
    let turn = say(&core, line);
    play(&core, &deliveries, &turn);
    let asked = brain.asked.lock().unwrap().remove(0);
    let tools = asked.tools.unwrap_or_default();
    tools.into_iter().map(|t| t.name).collect()
}

#[test]
fn a_line_plainly_talk_is_offered_only_the_desks_own_tools() {
    let talk = Decision::picked(MODEL, &[("action", "chat", 0.95)]);
    assert_eq!(
        offered(talk, "tell me something nice"),
        ["desk-tools", "desk-run"]
    );
}

#[test]
fn a_line_it_is_unsure_of_is_offered_the_commands_as_before() {
    let unsure = Decision::picked(MODEL, &[("action", "chat", 0.6)]);
    let names = offered(unsure, "what is new in my inbox");
    assert_eq!(names, ["desk-tools", "desk-run", "example_mail_latest"]);
}
