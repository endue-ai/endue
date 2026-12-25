//! Turns side by side (ADR 0727): a turn that comes while another holds the conversation's session
//! (here, waiting on a tool the app has not answered) runs on a session of its own and ends first,
//! having read what was said before it; the first ends once its tool answers.

mod common;
mod eris_brain;
mod support;

use std::sync::mpsc::Receiver;
use std::time::Duration;

use common::Echo;
use desk_core::{Core, Delivery};
use serde_json::{Value, json};
use support::*;

use eris_brain::*;

/// The next cmd.invoked's invocation id, unanswered.
fn invoked(deliveries: &Receiver<Delivery>) -> String {
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("a delivery within 10 s");
        let seen = serde_json::to_value(&delivery.event).unwrap();
        if seen["event"] == "cmd.invoked" {
            return seen["data"]["invocationId"].as_str().unwrap().to_owned();
        }
    }
}

/// Wait for turn `turn`'s completed or error, and return its kind.
fn ended(deliveries: &Receiver<Delivery>, turn: &str) -> String {
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("a delivery within 10 s");
        let seen = serde_json::to_value(&delivery.event).unwrap();
        let data = &seen["data"];
        if seen["event"] == "brain.turn" && data["turnId"] == turn {
            let kind = data["kind"].as_str().unwrap();
            if kind == "completed" || kind == "error" {
                return kind.to_owned();
            }
        }
    }
}

fn answer(core: &Core, invocation: &str) {
    let messages = json!({ "messages": [{ "subject": "Lunch?" }] });
    let answered = json!({ "invocationId": invocation, "result": messages });
    call(core, MAIL, "cmd.answer", answered).unwrap();
}

#[test]
fn a_turn_that_comes_while_another_waits_runs_beside_it() {
    let echo = Echo::start();
    let home = home("eris-lanes");
    let brain = errands(&echo, 1);
    let (core, deliveries) = core_on(brain.clone(), &home);
    let first = say(&core, "Check my latest mail");
    // The first turn's call waits: the mail app has not answered it.
    let held = invoked(&deliveries);
    let second = say(&core, "What is new in the calendar?");
    let steps = play(&core, &deliveries, &second);
    assert_eq!(steps.last().unwrap()["kind"], "completed");
    // The second read first what was said before it, the first line among it.
    let asked = brain.asked.lock().unwrap().clone();
    assert_eq!(asked.len(), 2);
    let message = serde_json::to_string(&asked[1].message).unwrap();
    assert!(message.contains("in a session of its own"), "{message}");
    assert!(message.contains("Check my latest mail"), "{message}");
    // The first turn's own message carries no such line.
    let first_message = serde_json::to_string(&asked[0].message).unwrap();
    assert!(!first_message.contains("in a session of its own"));
    // Its tool answers, and it ends too.
    answer(&core, &held);
    assert_eq!(ended(&deliveries, &first), "completed");
}

#[test]
fn a_finished_lane_is_recorded_and_the_desk_can_speak_again_before_the_first_tool_answers() {
    let echo = Echo::start();
    let (core, deliveries) = core_on(errands(&echo, 1), &home("eris-lanes-record"));
    let first = say(&core, "Check my latest mail");
    let held = invoked(&deliveries);
    let second = say(&core, "What is new in the calendar?");
    assert_eq!(
        play(&core, &deliveries, &second).last().unwrap()["kind"],
        "completed"
    );

    // The recorder receives the same completion asynchronously. Bound even a blocked read
    // and answer the first tool on timeout so a regression cannot hang the suite.
    let (send, recv) = std::sync::mpsc::channel();
    let reader = core.clone();
    let check = std::thread::spawn(move || {
        let scope = json!({ "permission": "brain:converse" });
        let list = call(
            &reader,
            "desk",
            "brain.conversations.list",
            json!({ "scope": scope }),
        )
        .unwrap();
        let id = &list["conversations"][0]["conversationId"];
        let params = json!({ "scope": scope, "conversationId": id });
        loop {
            let history = call(&reader, "desk", "brain.conversations.get", params.clone()).unwrap();
            if history["lines"]
                .as_array()
                .unwrap()
                .iter()
                .any(|line| line["turnId"] == second && line["kind"] == "eris")
            {
                let _ = send.send(say(&reader, "Only show this week"));
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
    });
    let ready = recv.recv_timeout(Duration::from_secs(5));
    if ready.is_err() {
        answer(&core, &held);
    }
    let third = ready.expect("a lane's answer and the next instruction must not wait for mail");
    check.join().unwrap();
    assert_eq!(
        play(&core, &deliveries, &third).last().unwrap()["kind"],
        "completed"
    );
    answer(&core, &held);
    assert_eq!(ended(&deliveries, &first), "completed");
}

#[test]
fn a_turn_after_the_session_is_free_takes_it_again() {
    let echo = Echo::start();
    let home = home("eris-lanes-free");
    let brain = errands(&echo, 1);
    let (core, deliveries) = core_on(brain.clone(), &home);
    let first = say(&core, "Check my latest mail");
    assert_eq!(
        play(&core, &deliveries, &first).last().unwrap()["kind"],
        "completed"
    );
    let second = say(&core, "And again");
    assert_eq!(
        play(&core, &deliveries, &second).last().unwrap()["kind"],
        "completed"
    );
    let asked: Vec<Value> = brain
        .asked
        .lock()
        .unwrap()
        .iter()
        .map(|r| serde_json::to_value(&r.message).unwrap())
        .collect();
    assert!(!asked[1].to_string().contains("in a session of its own"));
}
