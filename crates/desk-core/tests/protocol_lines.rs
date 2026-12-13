//! Acceptance tests of #1275 (ADR 0622): before the desk keeps a phrase the person taught Eris, it
//! asks the core whether the phrase is a built-in spoken command or a chosen shortcut's phrase
//! (`desk.voice.knows`, answered for the desk alone). A phrase the person let win over such a
//! command goes to Eris before the grammar; one that did not leaves the grammar as it was.

// The fixture the computer.* tests share; this file uses part of it.
#[allow(dead_code)]
#[path = "computer/fake.rs"]
mod fake;
mod support;

use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;

use desk_core::{Core, Delivery};
use desk_sys::shortcuts::fake::FakeShortcuts;
use desk_sys::system::fake::FakeSystem;
use serde_json::{Value, json};
use support::*;

const KNOWS: &str = "desk.voice.knows";
const MOVIE: &str = "0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9";

/// A desk with the person's shortcut "영화 모드" ("영화 틀어") chosen, started.
fn desk(tag: &str) -> (Arc<Core>, Receiver<Delivery>, Arc<FakeSystem>) {
    let home = home(tag);
    let computer = fake::fake();
    let system = Arc::new(FakeSystem::new());
    let shortcuts = Arc::new(FakeShortcuts::new(&[(MOVIE, "영화 모드")]));
    let core = fake::core(&home, &computer)
        .with_system(system.clone())
        .with_shortcuts(shortcuts as _);
    grant(&core, "desk", app_manage());
    grant(
        &core,
        "desk",
        json!({ "permission": "cmd:invoke", "ids": ["*"] }),
    );
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/shortcuts");
    assert!(core.install_app(&app, true).built_in);
    let deliveries = core.events().subscribe_addressed();
    let core = Arc::new(core);
    core.start_connectors();
    let chosen = json!([
        { "id": MOVIE, "name": "영화 모드", "tier": "now", "phrases": ["영화 틀어"] }
    ]);
    let params = json!({ "key": "chosen", "value": chosen });
    call(&core, "endue.shortcuts", "settings.set", params).unwrap();
    (core, deliveries, system)
}

/// What the core answers `caller` asking about `text` said in `lang`: the result, or the error.
fn knows(
    core: &Core,
    deliveries: &Receiver<Delivery>,
    caller: &str,
    text: &str,
    lang: &str,
) -> Value {
    let params = json!({
        "id": KNOWS,
        "args": { "text": text, "lang": lang },
        "scope": { "permission": "cmd:invoke", "ids": [KNOWS] }
    });
    let started = call(core, caller, "cmd.invoke", params).unwrap();
    let invocation = started["invocationId"].as_str().unwrap().to_owned();
    loop {
        let seen = wait_for(deliveries, "cmd.answered");
        if seen.data()["invocationId"] == invocation.as_str() {
            let data = seen.data().clone();
            return data
                .get("result")
                .cloned()
                .unwrap_or_else(|| data["error"].clone());
        }
    }
}

fn hear(core: &Core, text: &str) -> Value {
    let params = json!({ "text": text, "final": true, "lang": "ko" });
    call(core, "desk", "voice.hear", params).unwrap()
}

#[test]
fn the_desk_hears_whether_a_phrase_is_a_command_or_a_shortcut() {
    let (core, deliveries, _) = desk("protocol-knows");
    let asked = |text: &str, lang: &str| knows(&core, &deliveries, "desk", text, lang);

    let screenshot = asked("화면 찍어", "ko");
    assert_eq!(screenshot["command"], true, "{screenshot}");
    assert!(screenshot.get("shortcut").is_none(), "{screenshot}");
    assert_eq!(asked("lock the screen", "en")["command"], true);

    let phrase = asked("영화 틀어", "ko");
    assert_eq!(phrase["shortcut"], "영화 모드", "{phrase}");
    assert_eq!(asked("영화 모드", "ko")["shortcut"], "영화 모드");

    let free = asked("작업 모드", "ko");
    assert_eq!(free["command"], false, "{free}");
    assert!(free.get("shortcut").is_none(), "{free}");
    assert_eq!(asked("work mode", "en")["command"], false);
}

#[test]
fn only_the_desk_asks_what_a_phrase_means() {
    let (core, deliveries, _) = desk("protocol-knows-desk");
    let scope = json!({ "permission": "cmd:invoke", "ids": ["*"] });
    let listed = call(&core, "desk", "cmd.list", json!({ "scope": scope })).unwrap();
    let command = listed["commands"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["id"] == KNOWS)
        .cloned()
        .expect("the core registers desk.voice.knows");
    assert_eq!(command["provider"], "desk.voice");
    assert_eq!(command["agent"], false, "{command}");
    assert_eq!(command["readOnly"], true, "{command}");

    grant(
        &core,
        "agent:eris",
        json!({ "permission": "cmd:invoke", "ids": [KNOWS] }),
    );
    let refused = knows(&core, &deliveries, "agent:eris", "화면 찍어", "ko");
    assert!(refused.get("command").is_none(), "{refused}");
    assert!(
        refused["message"]
            .as_str()
            .is_some_and(|m| m.contains("desk")),
        "{refused}"
    );
}

#[test]
fn a_phrase_that_wins_goes_to_eris_before_the_grammar() {
    let (core, _, system) = desk("protocol-wins");
    let protocols = json!([
        { "phrase": "볼륨 줄여", "steps": [{ "kind": "line", "text": "음악 꺼" }], "wins": true },
        { "phrase": "소리 줄여", "steps": [{ "kind": "line", "text": "음악 꺼" }] }
    ]);
    let params = json!({ "key": "eris.protocols", "value": protocols });
    call(&core, "desk", "settings.set", params).unwrap();

    for said in ["볼륨 줄여", "볼륨 줄여."] {
        let heard = hear(&core, said);
        assert_eq!(heard["heard"], "eris", "{said}: {heard}");
        assert_eq!(heard["text"], said);
    }
    assert!(system.calls().is_empty(), "{:?}", system.calls());

    // Kept without winning: the grammar's, as before.
    hear(&core, "소리 줄여");
    assert_eq!(system.calls().len(), 1, "{:?}", system.calls());
}
