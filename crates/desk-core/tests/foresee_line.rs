//! Her line read while the person says it (ADR 0800). brain.foresee asks the decision model about
//! the words so far on a thread of its own and tells the runtime with brain.foreseen; the quick
//! path at the line's end takes that decision for the same line, or waits for it within its
//! deadline, instead of asking again. Only where step three is on, only for the runtime.

mod common;
mod quick_desk;
mod support;

use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use common::Echo;
use desk_core::{Core, Delivery};
use desk_intent::Decision;
use desk_intent::fake::FakeDecisions;
use quick_desk::*;
use serde_json::{Value, json};
use support::*;

const LINE: &str = "kill the wifi for a bit";

/// The wifi off, sure, and the line finished.
fn wifi_off() -> Decision {
    let answers = [
        ("action", "system.wifi", 0.95),
        ("on", "off", 0.93),
        ("finished", "done", 0.94),
    ];
    Decision::picked(MODEL, &answers)
}

fn foresee(core: &Core, text: &str) -> bool {
    let answer = call(core, "desk", "brain.foresee", json!({ "text": text })).unwrap();
    answer["asked"].as_bool().unwrap()
}

/// The next brain.foreseen the runtime is told.
fn foreseen(deliveries: &Receiver<Delivery>) -> Value {
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(5))
            .expect("brain.foreseen within 5 s");
        let to = delivery.to.clone();
        let event = serde_json::to_value(delivery.event).unwrap();
        if event["event"] == "brain.foreseen" {
            assert_eq!(
                to,
                Some(vec!["desk".to_owned()]),
                "the runtime alone is told"
            );
            return event["data"].clone();
        }
    }
}

fn wifi_ran(turn: &Turn) {
    assert!(turn.completed, "{turn:?}");
    let off = (format!("{SYSTEM}.wifi"), json!({ "on": false }));
    assert_eq!(turn.invoked, vec![off]);
}

#[test]
fn a_line_read_while_said_is_not_asked_again_at_its_end() {
    let echo = Echo::start();
    let decisions = Arc::new(FakeDecisions::answering(wifi_off()));
    let (core, deliveries) = desk("foresee-taken", &echo, Some(Arc::clone(&decisions)));
    assert!(foresee(&core, LINE));
    let told = foreseen(&deliveries);
    assert_eq!(told["text"], LINE);
    assert!((told["finished"].as_f64().unwrap() - 0.94).abs() < 1e-9);
    // The same line, spaces and punctuation aside, is not asked again.
    assert!(foresee(&core, "kill the wifi,  for a bit"));
    let asked = decisions.asked();
    assert_eq!(asked.len(), 1);
    assert!(asked[0].questions.contains_key("finished"));
    assert!(asked[0].questions.contains_key("action"));
    // The final words take that decision: the pick runs, and nothing more is asked.
    wifi_ran(&say(&core, &deliveries, "Kill the wifi for a bit.", None));
    assert_eq!(decisions.asked().len(), 1);
}

#[test]
fn a_decision_still_coming_at_the_lines_end_is_waited_for() {
    let echo = Echo::start();
    let slow = FakeDecisions::answering(wifi_off()).after(Duration::from_millis(300));
    let decisions = Arc::new(slow);
    let (core, deliveries) = desk("foresee-waited", &echo, Some(Arc::clone(&decisions)));
    assert!(foresee(&core, LINE));
    wifi_ran(&say(&core, &deliveries, LINE, None));
    assert_eq!(decisions.asked().len(), 1);
}

#[test]
fn a_decision_too_late_for_the_lines_end_sends_it_to_the_brain() {
    let echo = Echo::start();
    let slow = FakeDecisions::answering(wifi_off()).after(Duration::from_millis(1500));
    let decisions = Arc::new(slow);
    let (core, deliveries) = desk("foresee-late", &echo, Some(Arc::clone(&decisions)));
    assert!(foresee(&core, LINE));
    went_to_brain(&say(&core, &deliveries, LINE, None), LINE);
    assert_eq!(decisions.asked().len(), 1);
}

#[test]
fn other_words_are_asked_afresh() {
    let echo = Echo::start();
    let decisions = Arc::new(FakeDecisions::answering(wifi_off()));
    let (core, deliveries) = desk("foresee-other", &echo, Some(Arc::clone(&decisions)));
    assert!(foresee(&core, "kill the wifi"));
    foreseen(&deliveries);
    wifi_ran(&say(&core, &deliveries, LINE, None));
    let asked = decisions.asked();
    assert_eq!(asked.len(), 2);
    assert!(!asked[1].questions.contains_key("finished"));
}

#[test]
fn only_the_runtime_reads_a_line_and_only_where_step_three_is_on() {
    let echo = Echo::start();
    let decisions = Arc::new(FakeDecisions::answering(wifi_off()));
    let (core, _deliveries) = desk("foresee-who", &echo, Some(Arc::clone(&decisions)));
    let denied = call(&core, SYSTEM, "brain.foresee", json!({ "text": LINE })).unwrap_err();
    assert_eq!(denied.code, desk_bridge::ErrorCode::PermissionDenied);
    // Words with no letter, and a line over 500 characters, are not read.
    assert!(!foresee(&core, "..."));
    assert!(!foresee(&core, &"lock the screen ".repeat(40)));
    assert!(decisions.asked().is_empty());
    // A desk with no decision model reads nothing.
    let (plain, _) = desk("foresee-off", &echo, None);
    assert!(!foresee(&plain, LINE));
}
