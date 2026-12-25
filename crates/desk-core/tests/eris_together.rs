//! Eris's calls of one answer run together (ADR 0776): the brain gets `parallelToolCalls`, the
//! desk starts calls of one changing command for several targets together, ten at most at a time,
//! and an irreversible call alone, in its place; the results go back in the order of the calls.
//! The brain is examples/brain-echo for sessions and leases, with a scripted turn.

mod common;
mod fan_brain;
mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use common::Echo;
use desk_brain::Brain;
use desk_core::{BrainOptions, Core, Delivery};
use fan_brain::*;
use serde_json::{Value, json};
use support::*;

const APP: &str = "example.windows";
const CLOSE: &str = "example.windows.close";
const PURGE: &str = "example.windows.purge";

/// A shared core on `brain` with example.windows installed: a close that changes something and a
/// purge that cannot be undone, both tools of hers. `desk` answers approvals.
fn core_on(brain: Arc<dyn Brain>, home: &Path) -> (Arc<Core>, Receiver<Delivery>) {
    let dir = home.join("apps/windows");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>windows</p>").unwrap();
    let args = json!({ "type": "object", "properties": { "window": { "type": "string" } } });
    let manifest = json!({ "id": APP, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "contributes": { "commands": [
            { "id": CLOSE, "title": "Close window", "agent": true, "args": args,
                "description": "Close one window." },
            { "id": PURGE, "title": "Purge windows", "agent": true, "irreversible": true,
                "description": "Forget every closed window." },
        ] } });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let core = Core::new(roots(home))
        .with_prompter(SayYes)
        .with_brain(brain, options);
    core.install_app(&dir, false);
    let core = Arc::new(core);
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    grant(&core, "desk", manage());
    for (id, title) in [(CLOSE, "Close window"), (PURGE, "Purge windows")] {
        call(
            &core,
            APP,
            "cmd.register",
            json!({ "id": id, "title": title }),
        )
        .unwrap();
    }
    let deliveries = core.events().subscribe_addressed();
    (core, deliveries)
}

/// What one turn did: the windows each round of invocations named (the calls running at once,
/// answered once nothing more started), and the turn's steps up to its end.
struct Played {
    rounds: Vec<Vec<String>>,
    steps: Vec<Value>,
}

/// Say `line`, approve what waits, and answer the invocations running at once, last first.
fn play(core: &Core, deliveries: &Receiver<Delivery>, line: &str) -> Played {
    let params = json!({ "text": line, "scope": { "permission": "brain:converse" } });
    let said = call(core, "desk", "brain.say", params).unwrap();
    let turn = said["turnId"].as_str().unwrap().to_owned();
    let (mut rounds, mut steps, mut running) = (Vec::new(), Vec::new(), Vec::new());
    loop {
        let Ok(delivery) = deliveries.recv_timeout(Duration::from_millis(400)) else {
            assert!(!running.is_empty(), "the turn stalled: {steps:#?}");
            let round: Vec<(Value, String)> = std::mem::take(&mut running);
            for (invocation, _) in round.iter().rev() {
                let answer = json!({ "invocationId": invocation, "result": { "ok": true } });
                call(core, APP, "cmd.answer", answer).unwrap();
            }
            rounds.push(round.into_iter().map(|(_, window)| window).collect());
            continue;
        };
        let event = serde_json::to_value(&delivery.event).unwrap();
        let seen = Seen {
            to: delivery.to,
            event,
        };
        let data = seen.data().clone();
        match seen.name() {
            "cmd.invoked" => {
                assert_eq!(data["caller"], "agent:eris");
                let window = data["args"]["window"].as_str().unwrap_or("purge");
                running.push((data["invocationId"].clone(), window.to_owned()));
            }
            "perm.approval" => approve_as_desk(core, &seen, "once"),
            "brain.turn" if data["turnId"] == turn.as_str() => {
                let kind = data["kind"].as_str().unwrap().to_owned();
                steps.push(data);
                if kind == "completed" || kind == "error" {
                    return Played { rounds, steps };
                }
            }
            _ => {}
        }
    }
}

fn close(window: &str) -> (&'static str, Value) {
    ("example_windows_close", json!({ "window": window }))
}

#[test]
fn calls_of_one_command_run_ten_at_a_time_and_answer_in_order() {
    let echo = Echo::start();
    let home = home("eris-together");
    let windows: Vec<String> = (1..=12).map(|n| format!("w{n}")).collect();
    let brain = fan(&echo, windows.iter().map(|w| close(w)).collect());
    let (core, deliveries) = core_on(brain.clone(), &home);

    let played = play(&core, &deliveries, "Close every window");

    assert_eq!(
        brain.asked.lock().unwrap()[0].parallel_tool_calls,
        Some(true)
    );
    let sizes: Vec<usize> = played.rounds.iter().map(Vec::len).collect();
    assert_eq!(sizes, [10, 2], "ten run at once, then the rest");
    assert_eq!(
        played.rounds.concat(),
        windows,
        "they start in the brain's order"
    );
    let results = brain.results.lock().unwrap();
    let order: Vec<&str> = results.iter().map(|(id, _)| id.as_str()).collect();
    let calls: Vec<String> = (1..=12).map(|n| format!("call{n}")).collect();
    assert_eq!(order, calls, "results go back in the order of the calls");
    // Every step of the first ten went out before any came back.
    let kinds: Vec<&str> = played
        .steps
        .iter()
        .map(|s| s["kind"].as_str().unwrap())
        .collect();
    let first_back = kinds.iter().position(|k| *k == "tool-result").unwrap();
    assert_eq!(
        kinds[..first_back].iter().filter(|k| **k == "tool").count(),
        10
    );
    let back = played.steps.iter().filter(|s| s["kind"] == "tool-result");
    assert!(
        back.clone().all(|s| s["tool"]["ok"] == true),
        "{:#?}",
        played.steps
    );
    assert_eq!(back.count(), 12);
    assert_eq!(played.steps.last().unwrap()["kind"], "completed");
}

#[test]
fn a_call_that_cannot_be_undone_runs_alone_in_its_place() {
    let echo = Echo::start();
    let home = home("eris-together-alone");
    let purge = ("example_windows_purge", json!({}));
    let script = vec![close("a"), close("b"), purge, close("c")];
    let brain = fan(&echo, script);
    let (core, deliveries) = core_on(brain.clone(), &home);

    let played = play(&core, &deliveries, "Close a and b, purge, then close c");

    let rounds: Vec<Vec<&str>> = played
        .rounds
        .iter()
        .map(|r| r.iter().map(String::as_str).collect())
        .collect();
    assert_eq!(rounds, [vec!["a", "b"], vec!["purge"], vec!["c"]]);
    let results = brain.results.lock().unwrap();
    let order: Vec<&str> = results.iter().map(|(id, _)| id.as_str()).collect();
    assert_eq!(order, ["call1", "call2", "call3", "call4"]);
}
