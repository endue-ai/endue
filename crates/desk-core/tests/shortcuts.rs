//! Acceptance tests of #1287 (ADR 0640): the shortcuts the person chose in the Shortcuts app are
//! commands of `desk.shortcuts`, each in the tier the person gave it. An agent's call of an `ask`
//! shortcut waits for the person; of a `now` shortcut it runs. A desk without shortcuts (Windows,
//! Linux) answers its list honestly. Everything runs on desk-sys's `FakeShortcuts`.

mod support;

use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use desk_core::{Core, Delivery};
use desk_sys::shortcuts::fake::{FakeShortcuts, Run};
use serde_json::{Value, json};
use support::*;

const APP: &str = "endue.shortcuts";
const ERIS: &str = "agent:eris";
const MOVIE: &str = "0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9";
const MOVIE_RUN: &str = "desk.shortcuts.run-0a1b2c3d";
const MORNING: &str = "11111111-2222-3333-4444-555555555555";
const MORNING_RUN: &str = "desk.shortcuts.run-11111111";
const LIST: &str = "desk.shortcuts.list";

fn fake() -> Arc<FakeShortcuts> {
    Arc::new(FakeShortcuts::new(&[
        (MOVIE, "영화 모드"),
        (MORNING, "Morning"),
    ]))
}

/// A desk with the built-in Shortcuts app, on `shortcuts` when given, started.
fn desk(tag: &str, shortcuts: Option<&Arc<FakeShortcuts>>) -> (Arc<Core>, Receiver<Delivery>) {
    let home = home(tag);
    let mut core = Core::new(roots(&home)).with_prompter(NeverAsk);
    if let Some(shortcuts) = shortcuts {
        core = core.with_shortcuts(Arc::clone(shortcuts) as _);
    }
    for permission in [manage(), app_manage()] {
        grant(&core, "desk", permission);
    }
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/shortcuts");
    assert!(core.install_app(&app, true).built_in);
    let deliveries = core.events().subscribe_addressed();
    let core = Arc::new(core);
    core.start_connectors();
    (core, deliveries)
}

/// The person's choice, as the Shortcuts app saves it.
fn choose(core: &Core, chosen: Value) {
    let params = json!({ "key": "chosen", "value": chosen });
    call(core, APP, "settings.set", params).unwrap();
}

fn both() -> Value {
    json!([
        { "id": MOVIE, "name": "영화 모드", "tier": "ask", "phrases": ["영화 모드 틀어"] },
        { "id": MORNING, "name": "Morning", "tier": "now", "phrases": [] }
    ])
}

/// The registered command `id`, as cmd.list shows it to the desk.
fn command(core: &Core, id: &str) -> Option<Value> {
    let scope = json!({ "permission": "cmd:invoke", "ids": ["*"] });
    grant(core, "desk", scope.clone());
    let listed = call(core, "desk", "cmd.list", json!({ "scope": scope })).unwrap();
    let commands = listed["commands"].as_array().unwrap().clone();
    commands.into_iter().find(|c| c["id"] == id)
}

fn invoke(core: &Core, caller: &str, id: &str) -> Result<String, desk_bridge::BridgeError> {
    let params =
        json!({ "id": id, "args": {}, "scope": { "permission": "cmd:invoke", "ids": [id] } });
    let started = call(core, caller, "cmd.invoke", params)?;
    Ok(started["invocationId"].as_str().unwrap().to_owned())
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

#[test]
fn a_chosen_shortcut_is_a_command_in_its_tier() {
    let shortcuts = fake();
    let (core, _) = desk("shortcuts-tier", Some(&shortcuts));
    assert!(command(&core, MOVIE_RUN).is_none());
    choose(&core, both());

    let movie = command(&core, MOVIE_RUN).expect("the ask shortcut is a command");
    assert_eq!(movie["provider"], "desk.shortcuts");
    assert_eq!(movie["title"], "Shortcut: 영화 모드");
    assert_eq!(movie["agent"], true);
    assert_eq!(movie["irreversible"], true);
    assert_eq!(movie["risk"], "runs");
    let keywords = movie["keywords"].as_array().unwrap();
    assert!(keywords.contains(&json!("영화 모드 틀어")), "{keywords:?}");

    let morning = command(&core, MORNING_RUN).expect("the now shortcut is a command");
    assert_eq!(morning["agent"], true);
    assert!(morning.get("irreversible").is_none(), "{morning}");
    assert!(morning.get("risk").is_none(), "{morning}");
}

#[test]
fn a_shortcut_taken_off_the_choice_is_no_command() {
    let shortcuts = fake();
    let (core, _) = desk("shortcuts-off", Some(&shortcuts));
    choose(&core, both());
    assert!(command(&core, MORNING_RUN).is_some());
    choose(
        &core,
        json!([{ "id": MOVIE, "name": "영화 모드", "tier": "now" }]),
    );
    assert!(command(&core, MORNING_RUN).is_none());
    let movie = command(&core, MOVIE_RUN).unwrap();
    assert!(
        movie.get("irreversible").is_none(),
        "the tier changed: {movie}"
    );
    // What is not a shortcut's identifier is no command.
    choose(
        &core,
        json!([{ "id": "../../bin/sh", "name": "x" }, "Morning"]),
    );
    assert!(command(&core, MOVIE_RUN).is_none());
}

#[test]
fn the_list_answers_every_shortcut_with_the_persons_choice() {
    let shortcuts = fake();
    let (core, deliveries) = desk("shortcuts-list", Some(&shortcuts));
    choose(&core, json!([both()[0].clone()]));
    let invocation = invoke(&core, ERIS, LIST).unwrap();
    let answer = answered(&deliveries, &invocation);
    assert_eq!(answer["ok"], true, "{answer}");
    let listed = &answer["result"]["shortcuts"];
    assert_eq!(listed[0]["name"], "영화 모드");
    assert_eq!(listed[0]["command"], MOVIE_RUN);
    assert_eq!(listed[0]["tier"], "ask");
    assert_eq!(listed[0]["phrases"], json!(["영화 모드 틀어"]));
    assert_eq!(listed[1], json!({ "id": MORNING, "name": "Morning" }));
    assert!(shortcuts.runs().is_empty());
}

#[test]
fn an_agents_call_waits_only_for_an_ask_shortcut() {
    let shortcuts = fake();
    shortcuts.prints(MORNING, "Good morning");
    let (core, deliveries) = desk("shortcuts-agent", Some(&shortcuts));
    choose(&core, both());

    // Now: it runs with no card, and answers what the shortcut printed.
    let invocation = invoke(&core, ERIS, MORNING_RUN).unwrap();
    let answer = answered(&deliveries, &invocation);
    assert_eq!(
        answer["result"],
        json!({ "shortcut": "Morning", "output": "Good morning" })
    );
    assert!(named(&deliveries, "perm.approval").is_empty());

    // Ask: it waits for the person, and runs once they allow it.
    let (approval, invoked) = held(&core, &deliveries, "once", || {
        invoke(&core, ERIS, MOVIE_RUN)
    });
    assert_eq!(approval.data()["target"], MOVIE_RUN);
    answered(&deliveries, &invoked.unwrap());
    let ran = |id: &str| Run {
        id: id.to_owned(),
        input: None,
    };
    assert_eq!(shortcuts.runs(), vec![ran(MORNING), ran(MOVIE)]);

    // Denied: it never runs.
    let (_, denied) = held(&core, &deliveries, "deny", || {
        invoke(&core, ERIS, MOVIE_RUN)
    });
    assert!(denied.is_err());
    std::thread::sleep(Duration::from_millis(50));
    assert_eq!(shortcuts.runs().len(), 2);
}

#[test]
fn without_shortcuts_the_list_answers_honestly() {
    let (core, deliveries) = desk("shortcuts-none", None);
    choose(&core, both());
    assert!(command(&core, MOVIE_RUN).is_none());
    assert!(command(&core, MORNING_RUN).is_none());
    let invocation = invoke(&core, ERIS, LIST).unwrap();
    let answer = answered(&deliveries, &invocation);
    assert_eq!(answer["ok"], false, "{answer}");
    let message = answer["error"]["message"].as_str().unwrap();
    assert!(message.contains("Home Assistant"), "{message}");
}
