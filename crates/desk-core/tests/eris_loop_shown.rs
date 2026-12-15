//! ADR 0760: what a provider's `cmd.answer` shows (where the answer lies in its window, and one
//! line of it) rides on the turn's `tool-result` step for that call, so the desk can draw a thread
//! to the place and say the line. A failed answer keeps its place but shows no line.

mod common;
mod eris_brain;
mod support;

use std::sync::mpsc::Receiver;
use std::time::Duration;

use common::Echo;
use desk_core::Delivery;
use serde_json::{Value, json};
use support::*;

use eris_brain::*;

fn focus() -> Value {
    json!({ "surface": "inbox", "regions": [
        { "x": 12.5, "y": 146.5, "width": 324.5, "height": 27.5, "kind": "read" }
    ] })
}

#[test]
fn an_answer_shows_where_it_lies_and_its_line_on_the_result_step() {
    let echo = Echo::start();
    let home = home("eris-shown");
    let (core, deliveries) = core_on(errands(&echo, 1), &home);
    let turn = say(&core, "Check my latest mail");
    let call = next(&deliveries, "brain.turn", &turn, &["tool"]);
    assert!(call["tool"].get("focus").is_none());
    let invoked = next(&deliveries, "cmd.invoked", &turn, &[]);
    let answered = json!({ "invocationId": invoked["invocationId"],
        "result": { "messages": 3 }, "focus": focus(), "gist": "3 new messages" });
    call_answer(&core, answered);
    let back = next(&deliveries, "brain.turn", &turn, &["tool-result"]);
    assert_eq!(back["tool"]["ok"], true);
    assert_eq!(back["tool"]["focus"], focus());
    assert_eq!(back["tool"]["gist"], "3 new messages");
}

#[test]
fn a_failed_answer_keeps_its_place_but_says_no_line() {
    let echo = Echo::start();
    let home = home("eris-shown-failed");
    let (core, deliveries) = core_on(errands(&echo, 1), &home);
    let turn = say(&core, "Check my latest mail");
    let invoked = next(&deliveries, "cmd.invoked", &turn, &[]);
    let failure = json!({ "code": "failed", "message": "The inbox is not reachable" });
    let answered = json!({ "invocationId": invoked["invocationId"], "error": failure,
        "focus": focus(), "gist": "nothing read" });
    call_answer(&core, answered);
    let back = next(&deliveries, "brain.turn", &turn, &["tool-result"]);
    assert_eq!(back["tool"]["ok"], false);
    assert_eq!(back["tool"]["focus"], focus());
    assert!(back["tool"].get("gist").is_none(), "{back}");
}

#[test]
fn an_answer_that_shows_nothing_leaves_the_step_bare() {
    let echo = Echo::start();
    let home = home("eris-shown-bare");
    let (core, deliveries) = core_on(errands(&echo, 1), &home);
    let turn = say(&core, "Check my latest mail");
    let invoked = next(&deliveries, "cmd.invoked", &turn, &[]);
    let answered = json!({ "invocationId": invoked["invocationId"], "result": { "messages": 0 } });
    call_answer(&core, answered);
    let back = next(&deliveries, "brain.turn", &turn, &["tool-result"]);
    assert_eq!(back["tool"]["ok"], true);
    assert!(back["tool"].get("focus").is_none(), "{back}");
    assert!(back["tool"].get("gist").is_none(), "{back}");
}

fn call_answer(core: &desk_core::Core, answered: Value) {
    call(core, MAIL, "cmd.answer", answered).unwrap();
}

/// The data of the next event named `event` (and, for brain.turn, of `turn` and one of `kinds`).
fn next(deliveries: &Receiver<Delivery>, event: &str, turn: &str, kinds: &[&str]) -> Value {
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("a delivery within 10 s");
        let seen = serde_json::to_value(&delivery.event).unwrap();
        let data = seen["data"].clone();
        let kind = data["kind"].as_str().unwrap_or_default();
        let ours = event != "brain.turn" || (data["turnId"] == turn && kinds.contains(&kind));
        if seen["event"] == event && ours {
            return data;
        }
    }
}
