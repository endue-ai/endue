//! The person stops Eris while a command of hers goes on by itself (ADR 0976). A command that makes
//! several acts cannot be taken back, so each act it still has to make is refused: one that would
//! have asked, one the task already allowed, and one that waits for the person's hands to rest.

use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

use desk_brain_endue::HttpBrain;
use desk_bridge::{BridgeError, ErrorCode};
use desk_computer::SystemClock;
use desk_computer::fake::FakeComputer;
use desk_core::{BrainOptions, Core, Delivery};
use serde_json::{Value, json};

use super::app_approvals::{complete, say};
use super::common::Echo;
use super::fake::*;
use super::support::*;

/// A desk whose brain has an agent run the command of `example.computer`, which acts for it.
fn desk(tag: &str, fake: &Arc<FakeComputer>, echo: &Echo) -> Arc<Core> {
    let brain = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let home = home(tag);
    let core = Arc::new(core(&home, fake).with_brain(brain, options));
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    computer_app(&core, &home);
    let ids = json!({ "permission": "cmd:invoke", "ids": ["example.computer.click"] });
    for agent in [MIRA, "agent:eris"] {
        grant(&core, agent, ids.clone());
    }
    core
}

/// A turn in which `agent` runs the command: the turn, and the invocation, not answered yet.
fn runs_it(core: &Core, deliveries: &Receiver<Delivery>, agent: &str) -> (Value, Value) {
    let line = format!("tool example_computer_click as {agent}: {{}}");
    let turn = say(core, vec![line]);
    let invoked = wait_for(deliveries, "cmd.invoked");
    (turn, invoked.data()["invocationId"].clone())
}

/// A click of the app's for the agent of `invocation`.
fn clicks(core: &Core, invocation: &Value) -> Result<Value, BridgeError> {
    let act = json!({ "x": 100.0, "y": 100.0, "invocationId": invocation, "scope": control(None) });
    call(core, APP, "computer.input.click", act)
}

fn stop(core: &Core, turn: &Value) {
    let params = json!({ "turnId": turn, "scope": { "permission": "brain:converse" } });
    let stopped = call(core, "desk", "brain.stop", params).unwrap();
    assert_eq!(stopped["stopped"], true);
}

/// A drag of the app's for the agent of `invocation`.
fn drags(core: &Core, invocation: &Value) -> Result<Value, BridgeError> {
    let (from, to) = (
        json!({ "x": 100.0, "y": 200.0 }),
        json!({ "x": 300.0, "y": 200.0 }),
    );
    let act = json!({
        "from": from, "to": to, "invocationId": invocation, "scope": control(None),
    });
    call(core, APP, "computer.input.drag", act)
}

/// `done` was refused because the person stopped the request.
fn refused(done: Result<Value, BridgeError>) {
    let refused = done.unwrap_err();
    assert_eq!(refused.code, ErrorCode::Cancelled);
    assert!(refused.message.contains("stopped"), "{}", refused.message);
}

#[test]
fn a_stopped_request_makes_none_of_the_acts_it_still_had_to_make() {
    let echo = Echo::start();
    let fake = fake();
    let core = desk("computer-stopped", &fake, &echo);
    let deliveries = core.events().subscribe_addressed();
    // After `once` its next act would ask, after `task` it would run at once.
    for (answer, posted) in [("once", 3), ("task", 6)] {
        let (turn, invocation) = runs_it(&core, &deliveries, "mira");
        let (_, first) = held(&core, &deliveries, answer, || clicks(&core, &invocation));
        first.unwrap();
        assert_eq!(fake.posted().len(), posted, "the first click");
        stop(&core, &turn);
        // Its command still runs: nobody took it back, and the app goes on to its next act.
        for _ in 0..2 {
            refused(clicks(&core, &invocation));
        }
        assert_eq!(fake.posted().len(), posted, "nothing more");
        assert!(named(&deliveries, "perm.approval").is_empty(), "no card");
    }

    // The next request is another one.
    let (turn, invocation) = runs_it(&core, &deliveries, "mira");
    let done = clicks(&core, &invocation).unwrap();
    let answer = json!({ "invocationId": invocation, "result": done });
    call(&core, APP, "cmd.answer", answer).unwrap();
    complete(&deliveries, &turn);
    assert_eq!(fake.posted().len(), 9);
}

#[test]
fn an_act_that_waits_for_the_persons_hands_is_not_made_once_they_stopped_her() {
    let echo = Echo::start();
    let fake = Arc::new(fake_computer().with_clock(Arc::new(SystemClock::new())));
    let core = desk("computer-stopped-hands", &fake, &echo);
    let deliveries = core.events().subscribe_addressed();
    let (turn, invocation) = runs_it(&core, &deliveries, "eris");
    // Past the keys they asked with, which are no work of theirs (ADR 0954).
    std::thread::sleep(Duration::from_millis(500));
    fake.touch();
    let waits =
        |seen: Seen| seen.name() == "computer.activity" && seen.data()["state"] == "waiting";
    let until = Instant::now() + Duration::from_secs(10);
    let done = std::thread::scope(|s| {
        let acting = s.spawn(|| clicks(&core, &invocation));
        while !drain(&deliveries).into_iter().any(waits) {
            assert!(Instant::now() < until, "she never waited");
            std::thread::sleep(Duration::from_millis(10));
            // Their hand is on its way to the stop.
            fake.touch();
        }
        stop(&core, &turn);
        acting.join().unwrap()
    });
    refused(done);
    assert!(fake.posted().is_empty(), "{:?}", fake.posted());
}

#[test]
fn a_stopped_request_gives_back_the_pointer_it_was_lent() {
    let echo = Echo::start();
    let there = fake_computer().with_clock(Arc::new(SystemClock::new()));
    let fake = Arc::new(there.posting_inside());
    let core = desk("computer-stopped-lent", &fake, &echo);
    let deliveries = core.events().subscribe_addressed();
    fake.touch();
    let (turn, invocation) = runs_it(&core, &deliveries, "eris");
    let (_, first) = held(&core, &deliveries, "once", || drags(&core, &invocation));
    first.unwrap();
    drags(&core, &invocation).unwrap();
    assert!(named(&deliveries, "perm.approval").is_empty(), "lent on");
    let sent = fake.posted().len();
    stop(&core, &turn);
    refused(drags(&core, &invocation));
    let (_, next) = runs_it(&core, &deliveries, "eris");
    let (card, no) = held(&core, &deliveries, "deny", || drags(&core, &next));
    let said = card.data()["preview"]["text"].as_str().unwrap_or_default();
    assert!(said.starts_with("borrow your mouse and keyboard"), "{said}");
    assert_eq!(no.unwrap_err().code, ErrorCode::PermissionDenied);
    assert_eq!(fake.posted().len(), sent, "nothing more");
}
