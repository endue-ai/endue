//! The local agent runs of a turn of Eris's (ADR 0409): those its calls asked for stop with the turn,
//! or with the routine it is a run of. A run the person starts while she waits is theirs, and one a
//! task she handed on starts is the task's: both go on.
#![cfg(unix)]

mod common;
mod eris_brain;
mod support;

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use common::Echo;
use desk_core::{Core, Delivery};
use eris_brain::runs::{ask_codex, end, let_mail_ask, slow_codex, state_of, until_stopped};
use eris_brain::*;
use serde_json::{Value, json};
use support::*;

const ERIS: &str = "agent:eris";

/// A core whose turns call the mail app's command, which waits for its answer.
fn desk(name: &str) -> (Echo, PathBuf, Arc<Core>, Receiver<Delivery>) {
    let echo = Echo::start();
    let home = home(name);
    let bin = slow_codex(&home);
    let (core, deliveries) = core_with(errands(&echo, 1), &home, Some(bin));
    let_mail_ask(&core);
    (echo, home, core, deliveries)
}

/// The next call of the mail app's command: its invocation.
fn invoked(deliveries: &Receiver<Delivery>) -> Value {
    wait_for(deliveries, "cmd.invoked").data()["invocationId"].clone()
}

fn stop(core: &Core, turn: &str) -> Value {
    let params = json!({ "turnId": turn, "scope": { "permission": "brain:converse" } });
    call(core, "desk", "brain.stop", params).unwrap()["stopped"].clone()
}

#[test]
fn a_stopped_turn_stops_the_runs_its_call_asked_for_and_no_other() {
    let (_echo, _home, core, deliveries) = desk("turn-runs");
    let turn = say(&core, "Ask Codex to rename the loader");
    let call_of_hers = invoked(&deliveries);
    // One call may ask for several runs, as desk.agents.dispatch does.
    let hers = [(); 2].map(|()| ask_codex(&core, MAIL, Some(&call_of_hers)));
    assert_eq!(hers[0]["caller"], ERIS);
    // Meanwhile the person asks Codex themself, and a task she handed on before starts its run:
    // the desk calls the command for her, outside the turn.
    let theirs = ask_codex(&core, "desk", None);
    let scope = json!({ "permission": "cmd:invoke", "ids": [LATEST] });
    grant(&core, "desk", scope.clone());
    let handed = json!({ "id": LATEST, "args": {}, "onBehalfOf": ERIS, "scope": scope });
    let handed = call(&core, "desk", "cmd.invoke", handed).unwrap()["invocationId"].clone();
    let task = ask_codex(&core, MAIL, Some(&handed));
    assert_eq!(task["caller"], ERIS);
    // Long enough for the wait on her call to have heard of every run.
    std::thread::sleep(Duration::from_millis(300));

    assert_eq!(stop(&core, &turn), true);
    for run in &hers {
        until_stopped(&core, run);
    }
    assert_eq!(state_of(&core, &theirs), "running", "the person's own");
    assert_eq!(state_of(&core, &task), "running", "the task's");
    end(&core, &theirs);
    end(&core, &task);
}

#[test]
fn a_run_asked_for_once_the_turn_was_stopped_stops_at_once() {
    let (_echo, _home, core, deliveries) = desk("turn-runs-late");
    let turn = say(&core, "Ask Codex to rename the loader");
    let call_of_hers = invoked(&deliveries);
    assert_eq!(stop(&core, &turn), true);
    // The command was sent and cannot be taken back; what it starts is stopped all the same.
    let late = ask_codex(&core, MAIL, Some(&call_of_hers));
    assert_eq!(late["state"], "stopped");
    until_stopped(&core, &late);
}

#[test]
fn a_stopped_routine_stops_the_run_its_call_asked_for() {
    let (_echo, _home, core, deliveries) = desk("turn-runs-routine");
    let routine = json!({ "id": "mail", "name": "Mail", "when": { "every": 5 },
        "line": "Check my latest mail.", "allow": ["example.mail.*"],
        "output": "notice", "missed": "skip", "enabled": true });
    call(&core, "desk", "routines.set", json!({ "routine": routine })).unwrap();
    call(&core, "desk", "routines.run", json!({ "id": "mail" })).unwrap();
    let hers = ask_codex(&core, MAIL, Some(&invoked(&deliveries)));
    let theirs = ask_codex(&core, "desk", None);
    let stopped = call(&core, "desk", "routines.stop", json!({ "id": "mail" })).unwrap();
    assert_eq!(stopped["stopped"], true);
    until_stopped(&core, &hers);
    assert_eq!(state_of(&core, &theirs), "running", "the person's own");
    end(&core, &theirs);
}
