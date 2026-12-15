//! Acceptance tests of #1132 (ADR 0462, ADR 0472): a short line for Eris takes the cheapest path
//! first. The grammar's commands and a sure pick of the decision model run as the person with no
//! turn of the brain; anything else reaches the brain with the same words. brain-echo is the
//! brain: it answers with the line it heard, so a turn it took shows the line as its answer.

mod common;
mod support;

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use common::Echo;
use desk_brain_endue::HttpBrain;
use desk_core::{BrainOptions, Core, Delivery};
use desk_intent::fake::FakeDecisions;
use desk_intent::{Decision, Scored, Thresholds};
use serde_json::{Value, json};
use support::*;

const SYSTEM: &str = "endue.system";
const MODEL: &str = "provider/model-1";

fn thresholds() -> Thresholds {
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
fn desk(
    tag: &str,
    echo: &Echo,
    decisions: Option<Arc<FakeDecisions>>,
) -> (Arc<Core>, Receiver<Delivery>) {
    desk_in(&home(tag), echo, decisions)
}

fn desk_in(
    home: &Path,
    echo: &Echo,
    decisions: Option<Arc<FakeDecisions>>,
) -> (Arc<Core>, Receiver<Delivery>) {
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let mut core = Core::new(roots(home))
        .with_prompter(NeverAsk)
        .with_brain(Arc::new(HttpBrain::new(echo.url()).unwrap()), options);
    if let Some(decisions) = decisions {
        core = core.with_decisions(decisions, thresholds());
    }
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
struct Turn {
    invoked: Vec<(String, Value)>,
    tools: Vec<Value>,
    said: String,
    completed: bool,
}

fn say(
    core: &Core,
    deliveries: &Receiver<Delivery>,
    line: &str,
    attachments: Option<Value>,
) -> Turn {
    let mut params = json!({ "text": line, "scope": { "permission": "brain:converse" } });
    if let Some(attachments) = attachments {
        params["attachments"] = attachments;
    }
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
                seen.invoked.push((
                    data["id"].as_str().unwrap().to_owned(),
                    data["args"].clone(),
                ));
                let answer = json!({ "invocationId": data["invocationId"],
                    "result": { "done": true }, "gist": "Done" });
                call(core, SYSTEM, "cmd.answer", answer).unwrap();
            }
            "brain.turn" if data["turnId"] == turn.as_str() => match data["kind"].as_str().unwrap()
            {
                "tool" | "tool-result" => seen.tools.push(data["tool"].clone()),
                "delta" => seen.said.push_str(data["text"].as_str().unwrap_or("")),
                "completed" => {
                    seen.completed = true;
                    return seen;
                }
                "error" => return seen,
                _ => {}
            },
            _ => {}
        }
    }
}

/// The brain took the line: brain-echo said it back, and nothing ran.
fn went_to_brain(turn: &Turn, line: &str) {
    assert!(turn.completed, "{turn:?}");
    assert!(turn.invoked.is_empty(), "{line}: {turn:?}");
    assert!(
        turn.said.contains(line.trim()),
        "{line}: the brain answered {:?}",
        turn.said
    );
}

#[test]
fn a_grammar_line_runs_as_the_person_without_the_brain() {
    let echo = Echo::start();
    let decisions = Arc::new(FakeDecisions::failing());
    let (core, deliveries) = desk("quick-grammar", &echo, Some(Arc::clone(&decisions)));

    let turn = say(&core, &deliveries, "sound off", None);
    assert!(turn.completed, "{turn:?}");
    assert_eq!(
        turn.invoked,
        vec![(format!("{SYSTEM}.mute"), json!({ "muted": true }))]
    );
    assert_eq!(turn.tools.len(), 2, "the step and its result: {turn:?}");
    assert_eq!(turn.tools[1]["ok"], true);
    // What the answer showed rides on the result step, never on the call's (ADR 0760).
    assert_eq!(turn.tools[1]["gist"], "Done");
    assert!(turn.tools[0].get("gist").is_none());
    assert_eq!(turn.said, "Muted the sound.");

    let turn = say(&core, &deliveries, "소리 줄여", None);
    assert_eq!(
        turn.invoked,
        vec![(format!("{SYSTEM}.volume"), json!({ "change": -10 }))]
    );
    assert_eq!(turn.said, "소리를 줄였어요.");
    assert!(decisions.asked().is_empty(), "the grammar asks no model");
}

#[test]
fn a_screenshot_line_runs_without_the_brain() {
    // #1259: the grammar's screenshot, however it was said, has a row of its own.
    let echo = Echo::start();
    let (core, deliveries) = desk("quick-screenshot", &echo, None);
    for (line, said) in [
        ("스크린샷", "스크린샷을 클립보드에 담았어요."),
        ("스크린샷 찍어 줘", "스크린샷을 클립보드에 담았어요."),
        ("take a screenshot", "Took a screenshot to the clipboard."),
    ] {
        let turn = say(&core, &deliveries, line, None);
        assert!(turn.completed, "{line}: {turn:?}");
        assert_eq!(
            turn.invoked,
            vec![(format!("{SYSTEM}.screenshot"), json!({}))],
            "{line}"
        );
        assert_eq!(turn.said, said, "{line}");
    }
}

#[test]
fn a_sure_pick_runs_without_the_brain() {
    let echo = Echo::start();
    let answer = Decision::picked(
        MODEL,
        &[("action", "system.wifi", 0.95), ("on", "off", 0.93)],
    );
    let decisions = Arc::new(FakeDecisions::answering(answer));
    let (core, deliveries) = desk("quick-pick", &echo, Some(Arc::clone(&decisions)));
    let turn = say(&core, &deliveries, "kill the wifi for a bit", None);
    assert!(turn.completed, "{turn:?}");
    assert_eq!(
        turn.invoked,
        vec![(format!("{SYSTEM}.wifi"), json!({ "on": false }))]
    );
    assert!(!turn.said.contains("kill the wifi"));

    // The request carries the line and its questions, nothing else.
    let asked = decisions.asked();
    assert_eq!(asked.len(), 1);
    let body = serde_json::to_value(&asked[0]).unwrap();
    let keys: Vec<&String> = body.as_object().unwrap().keys().collect();
    assert_eq!(keys, vec!["questions", "text"]);
    assert_eq!(body["text"], "kill the wifi for a bit");
}

#[test]
fn every_other_line_reaches_the_brain_with_the_same_words() {
    let echo = Echo::start();
    let decisions = Arc::new(FakeDecisions::answering(Decision::undecided("timeout")));
    let home = home("quick-brain");
    let (core, deliveries) = desk_in(&home, &echo, Some(Arc::clone(&decisions)));
    let cases = [
        (
            "below the threshold",
            Decision::picked(MODEL, &[("action", "system.lock", 0.6)]),
        ),
        (
            "missing its value",
            Decision::picked(
                MODEL,
                &[("action", "system.wifi", 0.95), ("on", "none", 0.95)],
            ),
        ),
        (
            "another model under its stricter threshold",
            Decision::picked("provider/model-2", &[("action", "system.lock", 0.85)]),
        ),
        (
            "just chatting",
            Decision::picked(MODEL, &[("action", "chat", 0.99)]),
        ),
        ("undecided", Decision::undecided("error")),
    ];
    for (line, answer) in cases {
        decisions.set(answer);
        went_to_brain(&say(&core, &deliveries, line, None), line);
    }

    // Over 500 characters: no model is asked.
    let asked = decisions.asked().len();
    let long = "lock the screen ".repeat(40);
    went_to_brain(&say(&core, &deliveries, &long, None), &long);
    // With a file handed over: no model is asked either.
    fs::write(home.join("Documents/note.txt"), "a note").unwrap();
    let attached = json!([{ "path": "~/Documents/note.txt" }]);
    let turn = say(&core, &deliveries, "lock the screen", Some(attached));
    assert!(turn.invoked.is_empty(), "{turn:?}");
    assert_eq!(decisions.asked().len(), asked);
}

#[test]
fn a_late_answer_reaches_the_brain() {
    let echo = Echo::start();
    let answer = Decision::picked(MODEL, &[("action", "system.lock", 0.99)]);
    let decisions = Arc::new(FakeDecisions::answering(answer).after(Duration::from_millis(1500)));
    let (core, deliveries) = desk("quick-late", &echo, Some(decisions));
    went_to_brain(&say(&core, &deliveries, "lock it up", None), "lock it up");
}

#[test]
fn a_desk_without_a_decision_client_asks_the_brain() {
    let echo = Echo::start();
    let (core, deliveries) = desk("quick-none", &echo, None);
    went_to_brain(&say(&core, &deliveries, "lock it up", None), "lock it up");
    // The grammar still runs.
    let turn = say(&core, &deliveries, "lock screen", None);
    assert_eq!(turn.invoked, vec![(format!("{SYSTEM}.lock"), json!({}))]);
}
