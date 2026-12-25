//! Approvals for the brain's tool calls (ADR 0078), against examples/brain-echo: a message of several
//! `tool <name> as <agent>: <arguments>` lines makes one turn with one call per line, so "Allow for
//! this task" can be seen letting the rest of the turn, and of the conversation, through. The writes replace existing files
//! on a core without history, so they still wait under a grant (ADR 0373).

mod common;
mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use common::Echo;
use desk_brain::{Brain, ClientInfo, CreateSessionRequest};
use desk_brain_endue::HttpBrain;
use desk_core::{BrainOptions, Core, Delivery};
use desk_sys::system::fake::FakeSystem;
use serde_json::{Value, json};
use support::*;

const MIRA_ALLOWS: &str = "agents:\n  mira:\n    allow:\n      - { permission: fs:write, paths: [\"~/Notes/**\"] }\n      - { permission: system:control, groups: [power] }\n";

/// A shared core on brain-echo that routes its tool calls, with `desk` talking to the brain and
/// answering approvals, and `agent:mira` holding session grants for `~/Notes/**` and restarting.
fn core(echo: &Echo, home: &Path) -> (Arc<Core>, Receiver<Delivery>) {
    fs::create_dir_all(home.join("Notes")).unwrap();
    for name in ["a.md", "b.md", "c.md"] {
        fs::write(home.join("Notes").join(name), "original").unwrap();
    }
    let file = home.join("init.yaml");
    fs::write(&file, MIRA_ALLOWS).unwrap();
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let brain = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let core = Core::new(roots(home))
        .with_prompter(NeverAsk)
        .with_init_file(file)
        .with_system(Arc::new(FakeSystem::new()) as _)
        .with_brain(brain, options);
    let core = Arc::new(core);
    core.route_tools();
    for permission in ["brain:converse", "perm:manage"] {
        grant(&core, "desk", json!({ "permission": permission }));
    }
    let notes = json!({ "permission": "fs:write", "paths": ["~/Notes/**"] });
    grant(&core, "agent:mira", notes);
    let power = json!({ "permission": "system:control", "groups": ["power"] });
    grant(&core, "agent:mira", power);
    let deliveries = core.events().subscribe_addressed();
    (core, deliveries)
}

fn say(core: &Core, text: &str) -> String {
    let said = call(
        core,
        "desk",
        "brain.say",
        json!({ "text": text, "scope": { "permission": "brain:converse" } }),
    );
    said.unwrap()["turnId"].as_str().unwrap().to_owned()
}

/// `tool fs.write as mira:` writing `text` to `~/Notes/<name>`.
fn write_line(name: &str, text: &str) -> String {
    let arguments = json!({ "path": format!("~/Notes/{name}"), "content": text,
        "createDirs": true, "scope": { "permission": "fs:write", "paths": ["~/Notes/**"] } });
    format!("tool fs.write as mira: {arguments}")
}

fn approve(core: &Core, approval: &Seen, answer: &str) {
    let params = json!({ "approvalId": approval.data()["approvalId"], "answer": answer,
        "scope": manage() });
    call(core, "desk", "perm.approve", params).unwrap();
}

/// The turn's answer once it completes; other deliveries on the way are kept in `seen`.
fn answer(deliveries: &Receiver<Delivery>, turn: &str, seen: &mut Vec<Seen>) -> String {
    let mut text = String::new();
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("a delivery within 10 s");
        let delivery = Seen {
            to: delivery.to,
            event: serde_json::to_value(delivery.event).unwrap(),
        };
        let data = delivery.data().clone();
        if delivery.name() != "brain.turn" || data["turnId"] != turn {
            seen.push(delivery);
            continue;
        }
        match data["kind"].as_str().unwrap() {
            "delta" => text.push_str(data["text"].as_str().unwrap()),
            "completed" => return text,
            "error" => panic!("the turn failed: {data}"),
            _ => {}
        }
    }
}

#[test]
fn allow_for_this_task_lets_the_rest_of_the_conversation_through() {
    let echo = Echo::start();
    let home = home("approve-task-turn");
    let (core, deliveries) = core(&echo, &home);
    let two = format!(
        "{}\n{}",
        write_line("a.md", "first"),
        write_line("b.md", "second")
    );
    let turn = say(&core, &two);

    let approval = wait_for(&deliveries, "perm.approval");
    assert_eq!(approval.data()["caller"], "agent:mira");
    assert_eq!(approval.data()["target"], "~/Notes/a.md");
    assert_eq!(approval.data()["task"], turn.as_str());
    approve(&core, &approval, "task");
    let mut seen = Vec::new();
    let said = answer(&deliveries, &turn, &mut seen);
    assert!(
        seen.iter().all(|d| d.name() != "perm.approval"),
        "the second write is not asked about: {seen:?}"
    );
    assert_eq!(said.matches("The fs.write tool said:").count(), 2, "{said}");
    assert_eq!(
        fs::read_to_string(home.join("Notes/a.md")).unwrap(),
        "first"
    );
    assert_eq!(
        fs::read_to_string(home.join("Notes/b.md")).unwrap(),
        "second"
    );

    // The answer lasts while the conversation goes on (ADR 0464): its next turn is not asked about.
    let next = say(&core, &write_line("c.md", "third"));
    let mut seen = Vec::new();
    answer(&deliveries, &next, &mut seen);
    assert!(
        seen.iter().all(|d| d.name() != "perm.approval"),
        "the next turn of the conversation is not asked about: {seen:?}"
    );
    assert_eq!(
        fs::read_to_string(home.join("Notes/c.md")).unwrap(),
        "third"
    );

    // Another conversation asks again.
    let request = CreateSessionRequest {
        title: None,
        client: ClientInfo {
            name: "test".to_owned(),
            version: "0".to_owned(),
        },
    };
    let brain = HttpBrain::new(echo.url()).unwrap();
    let another = brain.create_session(&request).unwrap();
    core.open_session(&another.id).unwrap();
    let other = say(&core, &write_line("a.md", "fourth"));
    let approval = wait_for(&deliveries, "perm.approval");
    assert_eq!(approval.data()["task"], other.as_str());
    approve(&core, &approval, "once");
    answer(&deliveries, &other, &mut Vec::new());
    assert_eq!(
        fs::read_to_string(home.join("Notes/a.md")).unwrap(),
        "fourth"
    );
}

#[test]
fn a_denied_tool_call_tells_the_brain_why() {
    let echo = Echo::start();
    let home = home("approve-tool-deny");
    let (core, deliveries) = core(&echo, &home);
    let turn = say(&core, &write_line("a.md", "nope"));
    let approval = wait_for(&deliveries, "perm.approval");
    approve(&core, &approval, "deny");
    let said = answer(&deliveries, &turn, &mut Vec::new());
    assert!(said.contains("The fs.write tool failed:"), "{said}");
    assert!(said.contains("not-approved"), "{said}");
    assert_eq!(
        fs::read_to_string(home.join("Notes/a.md")).unwrap(),
        "original"
    );
}

#[test]
fn a_card_answered_after_the_lease_ran_out_does_not_run_the_turn_again() {
    let echo = Echo::start();
    let home = home("approve-slow");
    let (core, deliveries) = core(&echo, &home);
    let turn = say(&core, &write_line("a.md", "slow"));
    let approval = wait_for(&deliveries, "perm.approval");
    // brain-echo's lease second is 20 ms: the desk's 60 s lease runs out while the person reads.
    std::thread::sleep(Duration::from_millis(1500));
    approve(&core, &approval, "once");
    let mut seen = Vec::new();
    let said = answer(&deliveries, &turn, &mut seen);
    assert!(said.contains("The fs.write tool said:"), "{said}");
    assert!(
        seen.iter().all(|d| d.name() != "perm.approval"),
        "the call is not asked about again: {seen:?}"
    );
    assert_eq!(fs::read_to_string(home.join("Notes/a.md")).unwrap(), "slow");
}

#[test]
fn a_call_asked_every_time_still_names_the_turn_that_waits_on_it() {
    let echo = Echo::start();
    let home = home("approve-turn-every-time");
    let (core, deliveries) = core(&echo, &home);
    // A restart is asked at every call: no task answer is offered for it (ADR 0367), yet the turn
    // waits on it, and the desk shows the question as that turn's.
    let arguments = json!({ "act": "restart", "scope": { "permission": "system:control", "groups": ["power"] } });
    let turn = say(&core, &format!("tool system.act as mira: {arguments}"));
    let approval = wait_for(&deliveries, "perm.approval");
    assert_eq!(
        approval.data()["target"],
        "restart",
        "{:?}",
        approval.data()
    );
    assert_eq!(
        approval.data()["task"],
        Value::Null,
        "no task answer is offered"
    );
    assert_eq!(approval.data()["turn"], turn.as_str());
    approve(&core, &approval, "deny");
    let said = answer(&deliveries, &turn, &mut Vec::new());
    assert!(said.contains("The system.act tool failed:"), "{said}");

    // A call that takes a task answer names its turn both ways.
    let next = say(&core, &write_line("a.md", "first"));
    let approval = wait_for(&deliveries, "perm.approval");
    assert_eq!(approval.data()["task"], next.as_str());
    assert_eq!(approval.data()["turn"], next.as_str());
    approve(&core, &approval, "deny");
    answer(&deliveries, &next, &mut Vec::new());
}
