//! The desk of the closing words' tests (`closing_words.rs`, `closing_check.rs`) and of where her acts lead
//! (`eris_led.rs`): the computer app's commands and Eris's check, answered by the test, and what the person
//! hears of a turn. It is not a test file itself.
#![allow(dead_code)]

use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use desk_core::{BrainOptions, CHECK_COMMAND, CHECK_LINE, Core, Delivery};
use serde_json::{Value, json};

use super::fan_brain::Fan;
use super::support::*;

pub const COMPUTER: &str = "endue.computer";
pub const STEPS: &str = "endue_computer_steps";
pub const CHECK: &str = "desk_eris_check";
/// The argument her closing words come in.
pub const WORDS: &str = "thenSay";
pub const SAVED: &str = "회의록을 저장했어요.";
pub const LINE: &str = "회의록 저장해 줘";

/// A core on `brain` with the computer app and Eris's check.
pub fn core_on(brain: Arc<Fan>, home: &Path) -> (Arc<Core>, Receiver<Delivery>) {
    core_with(brain, home, &["steps", "look", "click"], |core| core)
}

/// As `core_on`, with these of the computer app's `commands`, `tune` giving it what else it has.
pub fn core_with(
    brain: Arc<Fan>,
    home: &Path,
    commands: &[&str],
    tune: impl FnOnce(Core) -> Core,
) -> (Arc<Core>, Receiver<Delivery>) {
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let core = tune(Core::new(roots(home)))
        .with_prompter(SayYes)
        .with_brain(brain, options);
    let computer = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
    assert!(core.install_app(&computer, true).built_in);
    let core = Arc::new(core);
    core.route_tools();
    for permission in [
        json!({ "permission": "brain:converse" }),
        manage(),
        app_manage(),
    ] {
        grant(&core, "desk", permission);
    }
    set_enabled(&core, COMPUTER, true);
    for id in commands {
        let id = format!("{COMPUTER}.{id}");
        let params = json!({ "id": id, "title": id });
        call(&core, COMPUTER, "cmd.register", params).unwrap();
    }
    let parts = json!({ "type": "object", "properties": { "parts": { "type": "array" } },
        "required": ["parts"], "additionalProperties": false });
    let check = json!({ "id": CHECK_COMMAND, "title": "Check", "agent": true, "readOnly": true,
        "description": "Check it.", "argsSchema": parts });
    call(&core, "desk", "cmd.register", check).unwrap();
    let deliveries = core.events().subscribe_addressed();
    (core, deliveries)
}

/// A turn on `LINE`: what the person heard of it, in order, and what was invoked with its arguments.
pub struct Turn {
    pub heard: Vec<String>,
    pub invoked: Vec<(String, Value)>,
}

impl Turn {
    pub fn words(&self) -> String {
        let said = self
            .heard
            .iter()
            .filter_map(|heard| heard.strip_prefix("says "));
        said.collect()
    }
}

/// Say `LINE` and answer what is invoked with `answers` (`Err`: it failed), until the turn ends.
pub fn play(
    (core, deliveries): &(Arc<Core>, Receiver<Delivery>),
    answers: &dyn Fn(&str, &Value) -> Result<Value, &'static str>,
) -> Turn {
    let params = json!({ "text": LINE, "scope": { "permission": "brain:converse" } });
    let said = call(core, "desk", "brain.say", params).unwrap();
    until_over((core, deliveries), &said, answers)
}

/// Answer what the turn `said` invokes with `answers`, until it ends.
pub fn until_over(
    (core, deliveries): (&Core, &Receiver<Delivery>),
    said: &Value,
    answers: &dyn Fn(&str, &Value) -> Result<Value, &'static str>,
) -> Turn {
    let (mut heard, mut invoked) = (Vec::new(), Vec::new());
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("a delivery within 10 s");
        let event = serde_json::to_value(&delivery.event).unwrap();
        let data = &event["data"];
        if event["event"] == "brain.turn" && data["turnId"] == said["turnId"] {
            match data["kind"].as_str().unwrap() {
                "delta" => heard.push(format!("says {}", data["text"].as_str().unwrap())),
                "completed" => {
                    heard.push("ends".to_owned());
                    return Turn { heard, invoked };
                }
                "error" => {
                    heard.push("fails".to_owned());
                    return Turn { heard, invoked };
                }
                "tool-result" => heard.push("did".to_owned()),
                _ => {}
            }
        }
        if event["event"] != "cmd.invoked" {
            continue;
        }
        let id = data["id"].as_str().unwrap().to_owned();
        let args = data.get("args").cloned().unwrap_or(json!({}));
        let mut answer = json!({ "invocationId": data["invocationId"] });
        match answers(&id, &args) {
            Ok(result) => answer["result"] = result,
            Err(why) => answer["error"] = json!({ "code": "failed", "message": why }),
        }
        let app = if id.starts_with("desk.") {
            "desk"
        } else {
            COMPUTER
        };
        invoked.push((id, args));
        call(core, app, "cmd.answer", answer).unwrap();
    }
}

/// Steps that press "저장", with `words` to end the request.
pub fn steps(words: &str) -> (&'static str, Value) {
    let args = json!({ "steps": [{ "press": "저장" }], WORDS: words });
    (STEPS, args)
}

/// A click, which changes something and takes no words.
pub fn click() -> (&'static str, Value) {
    ("endue_computer_click", json!({ "n": 3 }))
}

/// Her check of the line's one part, which is `state`, with `words` to end the request.
pub fn check(state: &str, words: impl Into<Value>) -> (&'static str, Value) {
    let args = json!({ "parts": [{ "part": LINE, "state": state }], WORDS: words.into() });
    (CHECK, args)
}

pub fn came(settled: bool) -> Value {
    let mut answer = json!({ "about": "all steps done", "outcome": "changed" });
    if settled {
        answer["settled"] = json!(true);
    }
    answer
}

/// Every act comes out and stands, and the check answers as the runtime's does.
pub fn stands(id: &str, args: &Value) -> Result<Value, &'static str> {
    Ok(if id == CHECK_COMMAND {
        checked(args)
    } else {
        came(true)
    })
}

/// How often the brain was asked to check (ADR 0671).
pub fn asked_to_check(brain: &Fan) -> usize {
    let asked = brain.asked.lock().unwrap();
    let texts = asked.iter().flat_map(|turn| &turn.message.content);
    texts.filter(|part| part.text == CHECK_LINE).count()
}

/// How often the brain was asked to answer: for the line, for its check and with a result.
pub fn answers(brain: &Fan) -> usize {
    brain.asked.lock().unwrap().len() + brain.results.lock().unwrap().len()
}
