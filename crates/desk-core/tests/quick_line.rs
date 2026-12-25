//! Acceptance tests of #1132 (ADR 0462, ADR 0472): a short line for Eris takes the cheapest path
//! first. The grammar's commands and a sure pick of the decision model run as the person with no
//! turn of the brain; anything else reaches the brain with the same words. brain-echo is the
//! brain: it answers with the line it heard, so a turn it took shows the line as its answer.

mod common;
mod quick_desk;
mod support;

use std::fs;
use std::sync::Arc;
use std::time::Duration;

use common::Echo;
use desk_intent::Decision;
use desk_intent::fake::FakeDecisions;
use quick_desk::*;
use serde_json::json;
use support::*;

#[test]
fn a_grammar_line_runs_as_the_person_without_the_brain() {
    let echo = Echo::start();
    let decisions = Arc::new(FakeDecisions::failing());
    let (core, deliveries) = desk("quick-grammar", &echo, Some(Arc::clone(&decisions)));

    let turn = say(&core, &deliveries, "sound off", None);
    assert!(turn.completed, "{turn:?}");
    assert_eq!(
        turn.invoked,
        vec![(format!("{SYSTEM}.mute"), json!({ "muted": true }))]
    );
    assert_eq!(turn.tools.len(), 2, "the step and its result: {turn:?}");
    assert_eq!(turn.tools[1]["ok"], true);
    // What the answer showed rides on the result step, never on the call's (ADR 0760).
    assert_eq!(turn.tools[1]["gist"], "Done");
    assert!(turn.tools[0].get("gist").is_none());
    assert_eq!(turn.said, "Muted the sound.");

    let turn = say(&core, &deliveries, "소리 줄여", None);
    assert_eq!(
        turn.invoked,
        vec![(format!("{SYSTEM}.volume"), json!({ "change": -10 }))]
    );
    assert_eq!(turn.said, "소리를 줄였어요.");
    assert!(decisions.asked().is_empty(), "the grammar asks no model");
}

#[test]
fn a_screenshot_line_runs_without_the_brain() {
    // #1259: the grammar's screenshot, however it was said, has a row of its own.
    let echo = Echo::start();
    let (core, deliveries) = desk("quick-screenshot", &echo, None);
    for (line, said) in [
        ("스크린샷", "스크린샷을 클립보드에 담았어요."),
        ("스크린샷 찍어 줘", "스크린샷을 클립보드에 담았어요."),
        ("take a screenshot", "Took a screenshot to the clipboard."),
    ] {
        let turn = say(&core, &deliveries, line, None);
        assert!(turn.completed, "{line}: {turn:?}");
        assert_eq!(
            turn.invoked,
            vec![(format!("{SYSTEM}.screenshot"), json!({}))],
            "{line}"
        );
        assert_eq!(turn.said, said, "{line}");
    }
}

#[test]
fn a_sure_pick_runs_without_the_brain() {
    let echo = Echo::start();
    let answer = Decision::picked(
        MODEL,
        &[("action", "system.wifi", 0.95), ("on", "off", 0.93)],
    );
    let decisions = Arc::new(FakeDecisions::answering(answer));
    let (core, deliveries) = desk("quick-pick", &echo, Some(Arc::clone(&decisions)));
    let turn = say(&core, &deliveries, "kill the wifi for a bit", None);
    assert!(turn.completed, "{turn:?}");
    assert_eq!(
        turn.invoked,
        vec![(format!("{SYSTEM}.wifi"), json!({ "on": false }))]
    );
    assert!(!turn.said.contains("kill the wifi"));

    // The request carries the line and its questions, nothing else.
    let asked = decisions.asked();
    assert_eq!(asked.len(), 1);
    let body = serde_json::to_value(&asked[0]).unwrap();
    let keys: Vec<&String> = body.as_object().unwrap().keys().collect();
    assert_eq!(keys, vec!["questions", "text"]);
    assert_eq!(body["text"], "kill the wifi for a bit");
}

#[test]
fn every_other_line_reaches_the_brain_with_the_same_words() {
    let echo = Echo::start();
    let decisions = Arc::new(FakeDecisions::answering(Decision::undecided("timeout")));
    let home = home("quick-brain");
    let (core, deliveries) = desk_in(&home, &echo, Some(Arc::clone(&decisions)));
    let cases = [
        (
            "below the threshold",
            Decision::picked(MODEL, &[("action", "system.lock", 0.6)]),
        ),
        (
            "missing its value",
            Decision::picked(
                MODEL,
                &[("action", "system.wifi", 0.95), ("on", "none", 0.95)],
            ),
        ),
        (
            "another model under its stricter threshold",
            Decision::picked("provider/model-2", &[("action", "system.lock", 0.85)]),
        ),
        (
            "just chatting",
            Decision::picked(MODEL, &[("action", "chat", 0.99)]),
        ),
        ("undecided", Decision::undecided("error")),
    ];
    for (line, answer) in cases {
        decisions.set(answer);
        went_to_brain(&say(&core, &deliveries, line, None), line);
    }

    // Over 500 characters: no model is asked.
    let asked = decisions.asked().len();
    let long = "lock the screen ".repeat(40);
    went_to_brain(&say(&core, &deliveries, &long, None), &long);
    // With a file handed over: no model is asked either.
    fs::write(home.join("Documents/note.txt"), "a note").unwrap();
    let attached = json!([{ "path": "~/Documents/note.txt" }]);
    let turn = say(&core, &deliveries, "lock the screen", Some(attached));
    assert!(turn.invoked.is_empty(), "{turn:?}");
    assert_eq!(decisions.asked().len(), asked);
}

#[test]
fn a_late_answer_reaches_the_brain() {
    let echo = Echo::start();
    let answer = Decision::picked(MODEL, &[("action", "system.lock", 0.99)]);
    let decisions = Arc::new(FakeDecisions::answering(answer).after(Duration::from_millis(1500)));
    let (core, deliveries) = desk("quick-late", &echo, Some(decisions));
    went_to_brain(&say(&core, &deliveries, "lock it up", None), "lock it up");
}

#[test]
fn a_desk_without_a_decision_client_asks_the_brain() {
    let echo = Echo::start();
    let (core, deliveries) = desk("quick-none", &echo, None);
    went_to_brain(&say(&core, &deliveries, "lock it up", None), "lock it up");
    // The grammar still runs.
    let turn = say(&core, &deliveries, "lock screen", None);
    assert_eq!(turn.invoked, vec![(format!("{SYSTEM}.lock"), json!({}))]);
}

#[test]
fn an_endue_ai_without_the_relay_is_left_alone_for_a_while() {
    // #1679: endue AI answered that it serves no relay (a 404 read as `unserved`): the next lines
    // go straight to the brain, with no wait for a model.
    let echo = Echo::start();
    let decisions = Arc::new(FakeDecisions::answering(Decision::undecided(
        desk_intent::UNSERVED,
    )));
    let (core, deliveries) = desk("quick-unserved", &echo, Some(Arc::clone(&decisions)));
    went_to_brain(&say(&core, &deliveries, "lock it up", None), "lock it up");
    assert_eq!(decisions.asked().len(), 1);
    // Even a sure answer now would not be asked for.
    decisions.set(Decision::picked(MODEL, &[("action", "system.lock", 0.99)]));
    went_to_brain(&say(&core, &deliveries, "lock it up", None), "lock it up");
    assert_eq!(decisions.asked().len(), 1, "not asked again");
    // The grammar is the desk's own and still runs.
    let turn = say(&core, &deliveries, "lock screen", None);
    assert_eq!(turn.invoked, vec![(format!("{SYSTEM}.lock"), json!({}))]);
}
