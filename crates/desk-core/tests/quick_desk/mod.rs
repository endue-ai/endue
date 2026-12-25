//! A desk for the quick path's tests (ADR 0462, ADR 0472, ADR 0800): brain-echo is the brain, the
//! System app's commands are registered, and a fake decision model answers step three. `heard`
//! gives it a microphone and a recogniser, and keeps what each turn told the brain (ADR 0876).
#![allow(dead_code)]

mod heard;
// Only the tests that hear a line use it.
#[allow(unused_imports)]
pub use heard::*;

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

use desk_brain::Brain;
use desk_brain_endue::HttpBrain;
use desk_core::{BrainOptions, Core, Delivery};
use desk_intent::fake::FakeDecisions;
use desk_intent::{Scored, Thresholds};
use serde_json::{Value, json};

use super::common::Echo;
use super::support::*;

pub const SYSTEM: &str = "endue.system";
pub const MODEL: &str = "provider/model-1";

pub fn thresholds() -> Thresholds {
    let scored = Scored {
        model: MODEL.into(),
        threshold: 0.8,
        stricter: 0.9,
        false_acts: 0.0,
        acts: 0.8,
        examples: 40,
    };
    let langs = [
        ("en".to_owned(), Some(scored.clone())),
        ("ko".to_owned(), Some(scored)),
    ];
    Thresholds(BTreeMap::from(langs))
}

/// A desk on brain-echo with the System app's commands registered; `decisions` answers step three.
pub fn desk(
    tag: &str,
    echo: &Echo,
    decisions: Option<Arc<FakeDecisions>>,
) -> (Arc<Core>, Receiver<Delivery>) {
    desk_in(&home(tag), echo, decisions)
}

pub fn desk_in(
    home: &Path,
    echo: &Echo,
    decisions: Option<Arc<FakeDecisions>>,
) -> (Arc<Core>, Receiver<Delivery>) {
    desk_on(home, echo, decisions, false, |core| core)
}

/// As `desk`, but its turns go to another brain than endue AI's (ADR 0805).
pub fn desk_beside(
    tag: &str,
    echo: &Echo,
    decisions: Arc<FakeDecisions>,
) -> (Arc<Core>, Receiver<Delivery>) {
    desk_on(&home(tag), echo, Some(decisions), true, |core| core)
}

fn desk_on(
    home: &Path,
    echo: &Echo,
    decisions: Option<Arc<FakeDecisions>>,
    beside: bool,
    tune: impl FnOnce(Core) -> Core,
) -> (Arc<Core>, Receiver<Delivery>) {
    let brain: Arc<dyn Brain> = Arc::new(HttpBrain::new(echo.url()).unwrap());
    desk_with(home, brain, decisions, beside, tune)
}

/// The desk every other one here is: on `brain`, with what `tune` gives the core.
pub fn desk_with(
    home: &Path,
    brain: Arc<dyn Brain>,
    decisions: Option<Arc<FakeDecisions>>,
    beside: bool,
    tune: impl FnOnce(Core) -> Core,
) -> (Arc<Core>, Receiver<Delivery>) {
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let core = Core::new(roots(home))
        .with_prompter(NeverAsk)
        .with_brain(brain, options);
    let mut core = tune(core);
    core = match decisions {
        Some(decisions) if beside => core.with_decisions_beside(decisions, thresholds()),
        Some(decisions) => core.with_decisions(decisions, thresholds()),
        None => core,
    };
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
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/system");
    assert!(core.install_app(&app, true).built_in);
    set_enabled(&core, SYSTEM, true);
    for act in ["mute", "volume", "wifi", "lock", "appearance", "screenshot"] {
        let id = format!("{SYSTEM}.{act}");
        call(
            &core,
            SYSTEM,
            "cmd.register",
            json!({ "id": id, "title": act }),
        )
        .unwrap();
    }
    let deliveries = core.events().subscribe_addressed();
    // The brain's turns ask the core before the brain hears them.
    let core = Arc::new(core);
    core.route_tools();
    (core, deliveries)
}

/// What one turn did: the commands it invoked with their args, its tool steps and what was said.
#[derive(Debug, Default)]
pub struct Turn {
    pub invoked: Vec<(String, Value)>,
    pub tools: Vec<Value>,
    pub said: String,
    pub completed: bool,
}

/// Say `line`; whatever is invoked is done.
pub fn say(
    core: &Core,
    deliveries: &Receiver<Delivery>,
    line: &str,
    attachments: Option<Value>,
) -> Turn {
    let mut done = |_: &Value| json!({ "result": { "done": true }, "gist": "Done" });
    say_to(core, deliveries, line, attachments, &mut done)
}

/// Say `line`; `answer` says what the app a command is of answers to it, from the `cmd.invoked`.
pub fn say_to(
    core: &Core,
    deliveries: &Receiver<Delivery>,
    line: &str,
    attachments: Option<Value>,
    answer: &mut dyn FnMut(&Value) -> Value,
) -> Turn {
    let mut with = json!({});
    if let Some(attachments) = attachments {
        with["attachments"] = attachments;
    }
    say_with(core, deliveries, line, with, answer)
}

/// Say `line` with what is `with` it (`desk`, `attachments`), as `say_to`.
pub fn say_with(
    core: &Core,
    deliveries: &Receiver<Delivery>,
    line: &str,
    with: Value,
    answer: &mut dyn FnMut(&Value) -> Value,
) -> Turn {
    let mut params = with;
    params["text"] = json!(line);
    params["scope"] = json!({ "permission": "brain:converse" });
    let turn = call(core, "desk", "brain.say", params).unwrap()["turnId"]
        .as_str()
        .unwrap()
        .to_owned();
    let mut seen = Turn::default();
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("a delivery within 10 s");
        let event = serde_json::to_value(delivery.event).unwrap();
        let data = &event["data"];
        match event["event"].as_str().unwrap_or("") {
            "cmd.invoked" => {
                let id = data["id"].as_str().unwrap();
                seen.invoked.push((id.to_owned(), data["args"].clone()));
                // The desk's own commands are the runtime's; any other is its app's.
                let app = match id.starts_with("desk.") {
                    true => "desk",
                    false => id.rsplit_once('.').unwrap().0,
                };
                let mut answer = answer(data);
                answer["invocationId"] = data["invocationId"].clone();
                call(core, app, "cmd.answer", answer).unwrap();
            }
            "brain.turn" if data["turnId"] == turn.as_str() => match data["kind"].as_str().unwrap()
            {
                "tool" | "tool-result" => seen.tools.push(data["tool"].clone()),
                "delta" => seen.said.push_str(data["text"].as_str().unwrap_or("")),
                kind @ ("completed" | "error") => {
                    seen.completed = kind == "completed";
                    filed(core, &turn);
                    return seen;
                }
                _ => {}
            },
            _ => {}
        }
    }
}

/// Wait until her conversation holds the end of turn `turn`: a thread of its own files it once the turn
/// is over, and the next line may be the answer to what she said.
fn filed(core: &Core, turn: &str) {
    let ask = |method: &str, mut params: Value| {
        params["scope"] = json!({ "permission": "brain:converse" });
        call(core, "desk", method, params).unwrap()
    };
    let is_the_end = |line: &Value| {
        let kind = line["kind"].as_str().unwrap_or_default();
        line["turnId"] == turn && ["eris", "error"].contains(&kind)
    };
    let started = Instant::now();
    loop {
        let all = ask("brain.conversations.list", json!({}));
        let mut all = all["conversations"].as_array().unwrap().iter();
        let current = all.find(|one| one["current"] == true).unwrap();
        let id = &current["conversationId"];
        let got = ask("brain.conversations.get", json!({ "conversationId": id }));
        if got["lines"].as_array().unwrap().iter().any(is_the_end) {
            return;
        }
        assert!(
            started.elapsed() < Duration::from_secs(5),
            "{turn} is filed"
        );
        std::thread::sleep(Duration::from_millis(5));
    }
}

/// Set the desk's own setting `key` to `value`, as Settings does.
pub fn set_desk(core: &Core, key: &str, value: Value) {
    let params = json!({ "key": key, "value": value });
    call(core, "desk", "settings.set", params).unwrap();
}

/// The brain took the line: brain-echo said it back, and nothing ran.
pub fn went_to_brain(turn: &Turn, line: &str) {
    assert!(turn.completed, "{turn:?}");
    assert!(turn.invoked.is_empty(), "{line}: {turn:?}");
    assert!(
        turn.said.contains(line.trim()),
        "{line}: the brain answered {:?}",
        turn.said
    );
}
