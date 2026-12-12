//! Acceptance tests of #1287 (ADR 0640): the person's own words for a shortcut they chose run it
//! from the talk line and from voice, as their own act and without a turn of the brain: a phrase
//! they gave it, or its name with a word that runs it. Such words mean the shortcut before the
//! grammar, in hands-free use too. A line two shortcuts claim, or none, reaches the brain.
//! brain-echo is the brain: a turn it took answers with the line it heard.

mod common;
// The fixture the computer.* tests share; this file uses part of it.
#[allow(dead_code)]
#[path = "computer/fake.rs"]
mod fake;
mod support;

use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use common::Echo;
use desk_brain_endue::HttpBrain;
use desk_core::{BrainOptions, Core, Delivery};
use desk_sys::shortcuts::fake::{FakeShortcuts, Run};
use desk_sys::system::fake::FakeSystem;
use serde_json::{Value, json};
use support::*;

const APP: &str = "endue.shortcuts";
const MOVIE: &str = "0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9";
const MOVIE_RUN: &str = "desk.shortcuts.run-0a1b2c3d";
const MORNING: &str = "11111111-2222-3333-4444-555555555555";
const MORNING_RUN: &str = "desk.shortcuts.run-11111111";
const WEATHER: &str = "33333333-2222-3333-4444-555555555555";

fn fake_shortcuts() -> Arc<FakeShortcuts> {
    let shortcuts = FakeShortcuts::new(&[
        (MOVIE, "영화 모드"),
        (MORNING, "Morning"),
        (WEATHER, "날씨"),
    ]);
    shortcuts.prints(WEATHER, "맑음, 3도예요.");
    Arc::new(shortcuts)
}

fn chosen() -> Value {
    json!([
        { "id": MOVIE, "name": "영화 모드", "tier": "ask", "phrases": ["영화 모드 틀어", "소리 줄여"] },
        { "id": MORNING, "name": "Morning", "tier": "ask", "phrases": ["아침이야"] },
        { "id": WEATHER, "name": "날씨", "tier": "now", "phrases": ["밖에 어때", "아침이야"] }
    ])
}

/// The person's choice, as the Shortcuts app saves it.
fn choose(core: &Core) {
    let params = json!({ "key": "chosen", "value": chosen() });
    call(core, APP, "settings.set", params).unwrap();
}

fn install(core: &Core) {
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/shortcuts");
    assert!(core.install_app(&app, true).built_in);
}

/// A desk on brain-echo with the person's shortcuts chosen.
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
    for permission in [
        manage(),
        app_manage(),
        json!({ "permission": "brain:converse" }),
        invoke,
    ] {
        grant(&core, "desk", permission);
    }
    install(&core);
    let deliveries = core.events().subscribe_addressed();
    let core = Arc::new(core);
    core.route_tools();
    core.start_connectors();
    choose(&core);
    (core, deliveries)
}

/// What one turn did: its tool steps' commands and what was said.
#[derive(Debug, Default)]
struct Turn {
    commands: Vec<String>,
    said: String,
    completed: bool,
}

fn say(core: &Core, deliveries: &Receiver<Delivery>, line: &str) -> Turn {
    let params = json!({ "text": line, "scope": { "permission": "brain:converse" } });
    let turn = call(core, "desk", "brain.say", params).unwrap()["turnId"]
        .as_str()
        .unwrap()
        .to_owned();
    let mut seen = Turn::default();
    loop {
        let seen_now = wait_for(deliveries, "brain.turn");
        let data = seen_now.data();
        if data["turnId"] != turn.as_str() {
            continue;
        }
        match data["kind"].as_str().unwrap() {
            "tool" => seen
                .commands
                .push(data["tool"]["command"].as_str().unwrap().to_owned()),
            "delta" => seen.said.push_str(data["text"].as_str().unwrap_or("")),
            "completed" => {
                seen.completed = true;
                return seen;
            }
            "error" => return seen,
            _ => {}
        }
    }
}

fn ran(id: &str) -> Run {
    Run {
        id: id.to_owned(),
        input: None,
    }
}

#[test]
fn a_phrase_the_person_mapped_runs_its_shortcut_without_the_brain() {
    let (echo, shortcuts) = (Echo::start(), fake_shortcuts());
    let (core, deliveries) = desk("phrase-runs", &echo, &shortcuts);

    // An ask shortcut: the person's own words are their yes.
    let turn = say(&core, &deliveries, "영화 모드 틀어 줘");
    assert!(turn.completed, "{turn:?}");
    assert_eq!(turn.commands, [MOVIE_RUN]);
    assert_eq!(turn.said, "‘영화 모드’ 단축어를 실행했어요.");
    assert_eq!(shortcuts.runs(), [ran(MOVIE)]);
    assert!(named(&deliveries, "perm.approval").is_empty());

    // The person's phrase wins over the grammar's "turn it down".
    let turn = say(&core, &deliveries, "소리 좀 줄여");
    assert_eq!(turn.commands, [MOVIE_RUN], "{turn:?}");
    assert_eq!(shortcuts.runs().len(), 2);
}

#[test]
fn the_shortcuts_own_name_with_a_run_word_runs_it() {
    let (echo, shortcuts) = (Echo::start(), fake_shortcuts());
    let (core, deliveries) = desk("phrase-name", &echo, &shortcuts);
    for line in ["Morning 실행해 줘", "run morning", "Morning."] {
        let turn = say(&core, &deliveries, line);
        assert_eq!(turn.commands, [MORNING_RUN], "{line}: {turn:?}");
    }
    let turn = say(&core, &deliveries, "run morning");
    assert_eq!(turn.said, "Ran the shortcut “Morning”.");
    assert_eq!(shortcuts.runs(), vec![ran(MORNING); 4]);
}

#[test]
fn what_the_shortcut_prints_is_what_eris_says() {
    let (echo, shortcuts) = (Echo::start(), fake_shortcuts());
    let (core, deliveries) = desk("phrase-output", &echo, &shortcuts);
    let turn = say(&core, &deliveries, "밖에 어때?");
    assert!(turn.completed, "{turn:?}");
    assert_eq!(turn.said, "맑음, 3도예요.");
}

#[test]
fn a_line_two_shortcuts_claim_or_none_goes_to_the_brain() {
    let (echo, shortcuts) = (Echo::start(), fake_shortcuts());
    let (core, deliveries) = desk("phrase-brain", &echo, &shortcuts);
    for line in ["아침이야", "오늘 회의 몇 시야"] {
        let turn = say(&core, &deliveries, line);
        assert!(turn.completed, "{line}: {turn:?}");
        assert!(turn.commands.is_empty(), "{line}: {turn:?}");
        assert!(
            turn.said.contains(line),
            "{line}: the brain answered {:?}",
            turn.said
        );
    }
    assert!(shortcuts.runs().is_empty());
}

#[test]
fn a_hands_free_phrase_goes_to_eris_before_the_grammar() {
    let home = home("phrase-hands-free");
    let (computer, shortcuts) = (fake::fake(), fake_shortcuts());
    let system = Arc::new(FakeSystem::new());
    let core = fake::core(&home, &computer)
        .with_system(system.clone())
        .with_shortcuts(Arc::clone(&shortcuts) as _);
    grant(&core, "desk", app_manage());
    install(&core);
    let core = Arc::new(core);
    core.start_connectors();
    choose(&core);

    let hear = |text: &str| {
        let params = json!({ "text": text, "final": true, "lang": "ko" });
        call(&core, "desk", "voice.hear", params).unwrap()
    };
    // "소리 줄여" is the grammar's too: the person's phrase goes to Eris instead.
    let heard = hear("소리 줄여");
    assert_eq!(heard["heard"], "eris", "{heard}");
    assert_eq!(heard["text"], "소리 줄여");
    assert!(system.calls().is_empty(), "{:?}", system.calls());
    // Not the person's words: the grammar's, as before.
    hear("볼륨 줄여");
    assert_eq!(system.calls().len(), 1);
    assert!(
        shortcuts.runs().is_empty(),
        "hands-free runs nothing itself"
    );
}
