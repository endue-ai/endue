//! Command lines in the folder, for the tests that run them: a desk that may, the calls, what the
//! core tells of a program, and a line that shows whether it still runs.

use std::fs;
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

use desk_core::Delivery;
use serde_json::{Value, json};

use super::super::support::*;
use super::{APP, Desk, desk};

pub const RUN: &str = "desk_work_run";
pub const OUTPUT: &str = "desk_work_output";
pub const SEND: &str = "desk_work_send";
pub const STOP: &str = "desk_work_stop";
/// Whether this computer keeps programs to the folder.
pub const CONFINED: bool = cfg!(target_os = "macos");

/// A desk whose conversation may change `~/Project/app` and run what `rules` let.
pub fn working(tag: &str, rules: &str) -> Desk {
    let desk = desk(tag);
    desk.give(APP, "edit");
    let rules = json!({ "key": "eris.work-rules", "value": rules });
    call(&desk.core, "desk", "settings.set", rules).unwrap();
    desk
}

pub fn line(command: &str) -> Value {
    json!({ "command": command })
}

pub fn with(command: &str, more: Value) -> Value {
    let mut args = line(command);
    for (name, value) in more.as_object().unwrap() {
        args[name] = value.clone();
    }
    args
}

/// Whether `path` in the folder is written to while this looks.
pub fn beats(desk: &Desk, path: &str) -> bool {
    let read = || fs::read_to_string(desk.app().join(path)).unwrap_or_default();
    let before = read();
    let started = Instant::now();
    while started.elapsed() < Duration::from_millis(600) {
        if read() != before {
            return true;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    false
}

/// A line that writes to `beat` in the folder until it is ended.
pub const BEATS: &str = "i=0; while :; do i=$((i+1)); echo $i > beat; sleep 0.05; done";

/// What the next `work.run` of `kind` says.
pub fn told(events: &Receiver<Delivery>, kind: &str) -> Value {
    loop {
        let seen = wait_for(events, "work.run");
        assert_eq!(seen.to, strings(&["desk"]));
        if seen.data()["kind"] == kind {
            return seen.data().clone();
        }
    }
}

/// Answer the next approval as the person at the desk; what it said.
pub fn answer(desk: &Desk, events: &Receiver<Delivery>, answer: &str) -> Value {
    let data = wait_for(events, "perm.approval").data().clone();
    let params = json!({ "approvalId": data["approvalId"], "answer": answer, "scope": manage() });
    call(&desk.core, "desk", "perm.approve", params).unwrap();
    data
}
