//! Acceptance tests of #1677 (ADR 0805): while another brain than endue AI's answers Eris's turns,
//! the decision model is asked about a short line only when the person lets it be
//! (`brain.endue-decisions`), and never under `brain.local-only`. brain-echo stands for the other
//! brain: it answers with the line it heard.

mod common;
mod quick_desk;
mod support;

use std::sync::Arc;

use common::Echo;
use desk_intent::Decision;
use desk_intent::fake::FakeDecisions;
use quick_desk::*;
use serde_json::json;

const LINE: &str = "kill the wifi for a bit";

fn sure_wifi_off() -> Arc<FakeDecisions> {
    let answer = Decision::picked(
        MODEL,
        &[("action", "system.wifi", 0.95), ("on", "off", 0.93)],
    );
    Arc::new(FakeDecisions::answering(answer))
}

#[test]
fn another_brain_asks_no_model_until_the_person_lets_it() {
    let echo = Echo::start();
    let decisions = sure_wifi_off();
    let (core, deliveries) = desk_beside("quick-beside", &echo, Arc::clone(&decisions));

    went_to_brain(&say(&core, &deliveries, LINE, None), LINE);
    assert!(decisions.asked().is_empty(), "off by default");

    set_desk(&core, "brain.endue-decisions", json!(true));
    let turn = say(&core, &deliveries, LINE, None);
    assert!(turn.completed, "{turn:?}");
    assert_eq!(
        turn.invoked,
        vec![(format!("{SYSTEM}.wifi"), json!({ "on": false }))]
    );
    // What leaves the computer is what step three sends on endue AI's brain: the line and its
    // questions, nothing else.
    let asked = decisions.asked();
    assert_eq!(asked.len(), 1);
    let body = serde_json::to_value(&asked[0]).unwrap();
    let keys: Vec<&String> = body.as_object().unwrap().keys().collect();
    assert_eq!(keys, vec!["questions", "text"]);
    assert_eq!(body["text"], LINE);

    set_desk(&core, "brain.endue-decisions", json!(false));
    went_to_brain(&say(&core, &deliveries, LINE, None), LINE);
    assert_eq!(decisions.asked().len(), 1, "off again");
}

#[test]
fn only_on_this_computer_wins() {
    let echo = Echo::start();
    let decisions = sure_wifi_off();
    let (core, deliveries) = desk_beside("quick-beside-local", &echo, Arc::clone(&decisions));
    set_desk(&core, "brain.endue-decisions", json!(true));
    set_desk(&core, "brain.local-only", json!(true));

    went_to_brain(&say(&core, &deliveries, LINE, None), LINE);
    assert!(
        decisions.asked().is_empty(),
        "nothing leaves under local-only"
    );
    // The grammar is on this computer and still runs.
    let turn = say(&core, &deliveries, "lock screen", None);
    assert_eq!(turn.invoked, vec![(format!("{SYSTEM}.lock"), json!({}))]);
}
