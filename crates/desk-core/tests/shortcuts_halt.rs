//! Acceptance tests of #1313 (ADR 0642): "stop everything" (brain.halt, ADR 0620) also ends the
//! shortcut runs the desk started, whoever asked for them (Eris, an agent, a routine or the
//! person's own phrase), and its report names each one; while halted a run is refused and says
//! so, until the person resumes. desk-sys's `FakeShortcuts` holds a run until it is stopped, as a
//! slow shortcut would. brain-echo is the brain for the person's line.

mod common;
mod support;

use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

use common::Echo;
use desk_brain_endue::HttpBrain;
use desk_core::{BrainOptions, Core, Delivery};
use desk_sys::shortcuts::fake::FakeShortcuts;
use serde_json::{Value, json};
use support::*;

const APP: &str = "endue.shortcuts";
const ERIS: &str = "agent:eris";
const MOVIE: &str = "0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9";
const MOVIE_RUN: &str = "desk.shortcuts.run-0a1b2c3d";
const MORNING: &str = "11111111-2222-3333-4444-555555555555";
const MORNING_RUN: &str = "desk.shortcuts.run-11111111";

/// Shortcuts where a run of 영화 모드 goes on until it is stopped.
fn fake() -> Arc<FakeShortcuts> {
    let shortcuts = FakeShortcuts::new(&[(MOVIE, "영화 모드"), (MORNING, "Morning")]);
    shortcuts.holds(MOVIE);
    Arc::new(shortcuts)
}

/// A desk on brain-echo with both shortcuts chosen to run at once.
fn desk(tag: &str, echo: &Echo, shortcuts: &Arc<FakeShortcuts>) -> (Arc<Core>, Receiver<Delivery>) {
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let core = Core::new(roots(&home(tag)))
        .with_prompter(NeverAsk)
        .with_brain(Arc::new(HttpBrain::new(echo.url()).unwrap()), options)
        .with_shortcuts(Arc::clone(shortcuts) as _);
    // As desk-boot's grant_runtime: keys run commands for the person, whoever provides them.
    let invoke = json!({ "permission": "cmd:invoke", "ids": ["*"] });
    let converse = json!({ "permission": "brain:converse" });
    for permission in [manage(), app_manage(), converse, invoke] {
        grant(&core, "desk", permission);
    }
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/shortcuts");
    assert!(core.install_app(&app, true).built_in);
    let deliveries = core.events().subscribe_addressed();
    let core = Arc::new(core);
    core.route_tools();
    core.start_connectors();
    let chosen = json!([
        { "id": MOVIE, "name": "영화 모드", "tier": "now", "phrases": ["영화 모드 틀어"] },
        { "id": MORNING, "name": "Morning", "tier": "now", "phrases": [] }
    ]);
    let params = json!({ "key": "chosen", "value": chosen });
    call(&core, APP, "settings.set", params).unwrap();
    (core, deliveries)
}

fn invoke(core: &Core, caller: &str, id: &str) -> String {
    let params =
        json!({ "id": id, "args": {}, "scope": { "permission": "cmd:invoke", "ids": [id] } });
    let started = call(core, caller, "cmd.invoke", params).unwrap();
    started["invocationId"].as_str().unwrap().to_owned()
}

/// The answer to `invocation`, which the core gives on a thread of its own.
fn answered(deliveries: &Receiver<Delivery>, invocation: &str) -> Value {
    loop {
        let seen = wait_for(deliveries, "cmd.answered");
        if seen.data()["invocationId"] == invocation {
            return seen.data().clone();
        }
    }
}

/// Wait until the fake holds `n` runs going on.
fn running(shortcuts: &FakeShortcuts, n: usize) {
    let start = Instant::now();
    while shortcuts.running() != n {
        assert!(
            start.elapsed() < Duration::from_secs(10),
            "{} runs going on, not {n}",
            shortcuts.running()
        );
        std::thread::sleep(Duration::from_millis(5));
    }
}

fn halt(core: &Core) -> Value {
    call(core, "desk", "brain.halt", json!({})).unwrap()
}

#[test]
fn stop_everything_ends_a_running_shortcut_and_names_it() {
    let shortcuts = fake();
    let echo = Echo::start();
    let (core, deliveries) = desk("shortcuts-halt", &echo, &shortcuts);
    let invocation = invoke(&core, ERIS, MOVIE_RUN);
    running(&shortcuts, 1);

    let halted = halt(&core);
    assert_eq!(halted["halted"], true);
    assert_eq!(
        halted["stopped"]["shortcuts"],
        json!(["영화 모드"]),
        "{halted}"
    );
    let told = wait_for(&deliveries, "brain.halted");
    assert_eq!(told.data()["stopped"]["shortcuts"], json!(["영화 모드"]));

    let answer = answered(&deliveries, &invocation);
    assert_eq!(answer["ok"], false, "{answer}");
    let message = answer["error"]["message"].as_str().unwrap();
    assert!(message.contains("stopped"), "{message}");
    running(&shortcuts, 0);
}

#[test]
fn the_persons_own_phrase_run_is_stopped_too() {
    let shortcuts = fake();
    let echo = Echo::start();
    let (core, _deliveries) = desk("shortcuts-halt-phrase", &echo, &shortcuts);
    let params =
        json!({ "text": "영화 모드 틀어 줘", "scope": { "permission": "brain:converse" } });
    call(&core, "desk", "brain.say", params).unwrap();
    running(&shortcuts, 1);

    let halted = halt(&core);
    assert_eq!(
        halted["stopped"]["shortcuts"],
        json!(["영화 모드"]),
        "{halted}"
    );
    running(&shortcuts, 0);
}

#[test]
fn a_shortcut_run_while_halted_is_refused_and_says_so() {
    let shortcuts = fake();
    let echo = Echo::start();
    let (core, deliveries) = desk("shortcuts-halted", &echo, &shortcuts);
    let halted = halt(&core);
    assert!(
        halted["stopped"]
            .get("shortcuts")
            .is_none_or(|s| s == &json!([])),
        "nothing was running: {halted}"
    );

    for caller in [ERIS, "desk"] {
        let invocation = invoke(&core, caller, MORNING_RUN);
        let answer = answered(&deliveries, &invocation);
        assert_eq!(answer["ok"], false, "{answer}");
        let message = answer["error"]["message"].as_str().unwrap();
        assert!(message.contains("resume first"), "{message}");
    }
    assert!(shortcuts.runs().is_empty());

    call(&core, "desk", "brain.halt", json!({ "resume": true })).unwrap();
    let invocation = invoke(&core, ERIS, MORNING_RUN);
    assert_eq!(answered(&deliveries, &invocation)["ok"], true);
    assert_eq!(shortcuts.runs().len(), 1);
}
