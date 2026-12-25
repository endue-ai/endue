//! The acts on the screen in one answer of the brain stand on one another (ADR 0899): once one of them
//! failed, changed nothing or may not have gone through, the ones after it are not run and the brain
//! hears why; a look and an act elsewhere still run, and the next answer starts afresh.

mod common;
mod fan_brain;
mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use common::Echo;
use desk_core::{BrainOptions, Core, Delivery};
use fan_brain::*;
use serde_json::{Value, json};
use support::*;

const COMPUTER: &str = "endue.computer";
const NOTES: &str = "example.notes";

/// A core on `brain` with the computer app and example.notes, whose one command writes a note.
fn core_on(brain: Arc<Fan>, home: &Path) -> (Arc<Core>, Receiver<Delivery>) {
    let dir = home.join("apps/notes");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>notes</p>").unwrap();
    let manifest = json!({ "id": NOTES, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "contributes": { "commands": [{ "id": "example.notes.add", "title": "Add a note",
            "agent": true, "description": "Write a note." }] } });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let core = Core::new(roots(home))
        .with_prompter(SayYes)
        .with_brain(brain, options);
    core.install_app(&dir, false);
    let computer = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
    assert!(core.install_app(&computer, true).built_in);
    let core = Arc::new(core);
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    grant(&core, "desk", manage());
    grant(&core, "desk", app_manage());
    set_enabled(&core, COMPUTER, true);
    for (app, id) in [
        (COMPUTER, "endue.computer.click"),
        (COMPUTER, "endue.computer.look"),
        (NOTES, "example.notes.add"),
    ] {
        let params = json!({ "id": id, "title": id });
        call(&core, app, "cmd.register", params).unwrap();
    }
    let deliveries = core.events().subscribe_addressed();
    (core, deliveries)
}

/// Say a line and answer what is invoked, a click with `clicked` (`Err`: it failed); what was
/// invoked, in order, a click by its number.
fn play(
    core: &Core,
    deliveries: &Receiver<Delivery>,
    clicked: &dyn Fn(u64) -> Result<Value, &'static str>,
) -> Vec<String> {
    let params = json!({ "text": "저장해 줘", "scope": { "permission": "brain:converse" } });
    let said = call(core, "desk", "brain.say", params).unwrap();
    let mut invoked = Vec::new();
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("a delivery within 10 s");
        let event = serde_json::to_value(&delivery.event).unwrap();
        let data = &event["data"];
        if event["event"] == "brain.turn" && data["turnId"] == said["turnId"] {
            match data["kind"].as_str() {
                Some("completed") => return invoked,
                Some("error") => panic!("the turn failed: {data}"),
                _ => {}
            }
        }
        if event["event"] != "cmd.invoked" {
            continue;
        }
        let id = data["id"].as_str().unwrap();
        let app = if id == "example.notes.add" {
            NOTES
        } else {
            COMPUTER
        };
        let mut answer = json!({ "invocationId": data["invocationId"] });
        match data["args"]["n"].as_u64() {
            Some(n) => {
                invoked.push(format!("click {n}"));
                match clicked(n) {
                    Ok(result) => answer["result"] = result,
                    Err(why) => answer["error"] = json!({ "code": "failed", "message": why }),
                }
            }
            None => {
                invoked.push(id.rsplit('.').next().unwrap().to_owned());
                answer["result"] = json!({ "ok": true });
            }
        }
        call(core, app, "cmd.answer", answer).unwrap();
    }
}

fn click(n: u64) -> (&'static str, Value) {
    ("endue_computer_click", json!({ "n": n }))
}

fn came_to(outcome: &str) -> Value {
    json!({ "summary": "click", "outcome": outcome })
}

fn script() -> Calls {
    vec![
        click(1),
        click(2),
        ("endue_computer_look", json!({})),
        click(3),
        ("example_notes_add", json!({})),
    ]
}

#[test]
fn the_acts_after_one_that_did_nothing_are_not_run() {
    type Clicked = fn(u64) -> Result<Value, &'static str>;
    let cases: [(&str, Clicked, &str); 3] = [
        ("failed", |_| Err("a link is there now"), "failed"),
        ("same", |_| Ok(came_to("same")), "changed nothing"),
        ("unsure", |_| Ok(came_to("unsure")), "may not have gone"),
    ];
    for (name, clicked, says) in cases {
        let echo = Echo::start();
        let brain = fan(&echo, script());
        let (core, deliveries) = core_on(brain.clone(), &home(&format!("eris-chain-{name}")));
        let invoked = play(&core, &deliveries, &clicked);
        assert_eq!(invoked, ["click 1", "look", "add"], "{name}");
        let results = brain.results.lock().unwrap();
        let order: Vec<&str> = results.iter().map(|(id, _)| id.as_str()).collect();
        assert_eq!(order, ["call1", "call2", "call3", "call4", "call5"]);
        for held in [1, 3] {
            let told = results[held].1["error"].as_str().unwrap();
            assert!(told.starts_with("not run") && told.contains(says), "{told}");
        }
        assert_eq!(results[4].1["ok"], true);
    }
}

#[test]
fn the_next_answer_was_given_what_came_of_the_last_and_starts_afresh() {
    let echo = Echo::start();
    let brain = fan_out(
        &echo,
        vec![vec![click(1), click(2)], vec![click(3), click(4)]],
    );
    let (core, deliveries) = core_on(brain.clone(), &home("eris-chain-next"));
    let invoked = play(&core, &deliveries, &|n| match n {
        1 => Ok(came_to("same")),
        _ => Ok(came_to("changed")),
    });
    assert_eq!(invoked, ["click 1", "click 3", "click 4"]);
    assert_eq!(brain.results.lock().unwrap().len(), 4);
}

#[test]
fn acts_that_worked_go_on_and_one_in_the_middle_holds_the_rest() {
    let echo = Echo::start();
    let brain = fan(&echo, script());
    let (core, deliveries) = core_on(brain.clone(), &home("eris-chain-middle"));
    let invoked = play(&core, &deliveries, &|_| Ok(came_to("changed")));
    assert_eq!(invoked, ["click 1", "click 2", "look", "click 3", "add"]);

    let echo = Echo::start();
    let brain = fan(&echo, script());
    let (core, deliveries) = core_on(brain.clone(), &home("eris-chain-second"));
    let invoked = play(&core, &deliveries, &|n| match n {
        // An act that says nothing of what it changed (a copy) holds nothing.
        1 => Ok(json!({ "summary": "press cmd+c" })),
        _ => Ok(came_to("same")),
    });
    assert_eq!(invoked, ["click 1", "click 2", "look", "add"]);
}
