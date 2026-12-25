//! Lines that follow a turn (ADR 0779): a line said after a turn that goes on waits for it, then
//! runs in the session that turn ran in, a lane's among them, so it hears all that turn did; one
//! stopped while it waits never runs; a line that follows none hears the requests still going.

mod common;
mod eris_brain;
mod support;

use std::sync::atomic::Ordering;
use std::sync::mpsc::Receiver;
use std::thread;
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

fn say_after(core: &Core, text: &str, after: &str) -> String {
    let scope = json!({ "permission": "brain:converse" });
    let params = json!({ "text": text, "after": after, "scope": scope });
    let said = call(core, "desk", "brain.say", params).unwrap();
    said["turnId"].as_str().unwrap().to_owned()
}

fn message(brain: &Errands, at: usize) -> String {
    serde_json::to_string(&brain.asked.lock().unwrap()[at].message).unwrap()
}

/// How many turns the brain was asked for, after a moment for any that would start.
fn asked_after_a_moment(brain: &Errands) -> usize {
    thread::sleep(Duration::from_millis(400));
    brain.asked.lock().unwrap().len()
}

#[test]
fn a_line_after_a_turn_on_a_lane_waits_and_runs_in_that_lane() {
    let echo = Echo::start();
    let home = home("eris-follow-lane");
    let brain = errands(&echo, 1);
    let (core, deliveries) = core_on(brain.clone(), &home);
    // The first request holds the conversation's session: its call is not answered yet.
    let first = say(&core, "Check my latest mail");
    let held = invoked(&deliveries);
    // The second runs beside it, on a lane, and its call waits too.
    let second = say(&core, "What is new in the calendar?");
    let beside = invoked(&deliveries);
    // The third follows the second: nothing of it starts while the second goes on.
    let third = say_after(&core, "Then tell me who wrote", &second);
    assert_eq!(asked_after_a_moment(&brain), 2);
    // The second ends; the third runs in the second's session, not the first's.
    answer(&core, &beside);
    assert_eq!(ended(&deliveries, &second), "completed");
    let steps = play(&core, &deliveries, &third);
    assert_eq!(steps.last().unwrap()["kind"], "completed");
    let sessions = brain.sessions.lock().unwrap().clone();
    assert_eq!(sessions.len(), 3);
    assert_eq!(
        sessions[2], sessions[1],
        "the line runs where the turn it follows ran"
    );
    assert_ne!(sessions[2], sessions[0]);
    // That session heard it all: the line reads nothing first.
    let third_message = message(&brain, 2);
    assert!(
        !third_message.contains("in a session of its own"),
        "{third_message}"
    );
    assert!(!third_message.contains("still running"), "{third_message}");
    answer(&core, &held);
    assert_eq!(ended(&deliveries, &first), "completed");
}

#[test]
fn a_line_after_a_turn_on_the_session_takes_the_session_once_it_ends() {
    let echo = Echo::start();
    let home = home("eris-follow-session");
    let brain = errands(&echo, 1);
    let (core, deliveries) = core_on(brain.clone(), &home);
    let first = say(&core, "Check my latest mail");
    let held = invoked(&deliveries);
    let second = say_after(&core, "Then tell me who wrote", &first);
    assert_eq!(asked_after_a_moment(&brain), 1);
    answer(&core, &held);
    assert_eq!(ended(&deliveries, &first), "completed");
    let steps = play(&core, &deliveries, &second);
    assert_eq!(steps.last().unwrap()["kind"], "completed");
    let sessions = brain.sessions.lock().unwrap().clone();
    assert_eq!(sessions[1], sessions[0]);
}

#[test]
fn a_line_stopped_while_it_waits_never_runs() {
    let echo = Echo::start();
    let home = home("eris-follow-stopped");
    let brain = errands(&echo, 1);
    let (core, deliveries) = core_on(brain.clone(), &home);
    let first = say(&core, "Check my latest mail");
    let held = invoked(&deliveries);
    let second = say_after(&core, "Then tell me who wrote", &first);
    let scope = json!({ "permission": "brain:converse" });
    let stopped = call(
        &core,
        "desk",
        "brain.stop",
        json!({ "turnId": second, "scope": scope }),
    )
    .unwrap();
    assert_eq!(stopped["stopped"], true);
    assert_eq!(ended(&deliveries, &second), "error");
    answer(&core, &held);
    assert_eq!(ended(&deliveries, &first), "completed");
    assert_eq!(
        asked_after_a_moment(&brain),
        1,
        "the stopped line never reached the brain"
    );
    // The session is free again for the next line.
    let third = say(&core, "And again");
    let steps = play(&core, &deliveries, &third);
    assert_eq!(steps.last().unwrap()["kind"], "completed");
}

#[test]
fn a_line_that_follows_none_hears_the_requests_still_going() {
    let echo = Echo::start();
    let home = home("eris-follow-going");
    let brain = errands(&echo, 1);
    let (core, deliveries) = core_on(brain.clone(), &home);
    let first = say(&core, "Check my latest mail");
    let held = invoked(&deliveries);
    let second = say(&core, "Summarise the important ones");
    let beside = invoked(&deliveries);
    let heard = message(&brain, 1);
    assert!(heard.contains("still running"), "{heard}");
    assert!(
        heard.contains(&format!("{first} \\\"Check my latest mail\\\"")),
        "{heard}"
    );
    assert!(heard.contains("desk.eris.after"), "{heard}");
    // The first line heard of none: nothing else went on.
    assert!(!message(&brain, 0).contains("still running"));
    for (invocation, turn) in [(beside, &second), (held, &first)] {
        answer(&core, &invocation);
        assert_eq!(ended(&deliveries, turn), "completed");
    }
}

/// The desk writes down what goes with a line before its turn starts, or a turn that is over sooner
/// would stay in the list of those still going. The files handed over make the writing take longer.
#[test]
fn a_line_whose_turn_failed_at_once_is_not_told_as_still_running() {
    let echo = Echo::start();
    let home = home("eris-follow-failed-at-once");
    let brain = errands(&echo, 1);
    let (core, deliveries) = core_on(brain.clone(), &home);
    brain.fails.store(true, Ordering::SeqCst);
    let file = |n: usize| json!({ "path": format!("/nowhere/{n}.txt") });
    let files: Vec<Value> = (0..3_000).map(file).collect();
    let scope = json!({ "permission": "brain:converse" });
    let params = json!({ "text": "Read these", "attachments": files, "scope": scope });
    let first = call(&core, "desk", "brain.say", params).unwrap();
    let first = first["turnId"].as_str().unwrap();
    assert_eq!(ended(&deliveries, first), "error");
    brain.fails.store(false, Ordering::SeqCst);
    let second = say(&core, "Check my latest mail");
    let steps = play(&core, &deliveries, &second);
    assert_eq!(steps.last().unwrap()["kind"], "completed");
    let heard = message(&brain, 0);
    assert!(!heard.contains("still running"), "{heard}");
}

/// A line naming a turn another caller said, or one that is not going, runs as any other.
#[test]
fn a_line_after_a_turn_gone_runs_at_once() {
    let echo = Echo::start();
    let home = home("eris-follow-gone");
    let brain = errands(&echo, 1);
    let (core, deliveries) = core_on(brain.clone(), &home);
    let first = say(&core, "Check my latest mail");
    let steps: Vec<Value> = play(&core, &deliveries, &first);
    assert_eq!(steps.last().unwrap()["kind"], "completed");
    let second = say_after(&core, "Then tell me who wrote", &first);
    let steps = play(&core, &deliveries, &second);
    assert_eq!(steps.last().unwrap()["kind"], "completed");
}
