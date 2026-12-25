//! Claude Code's usage limits reach the person through brain.say and brain.ask, with diagnostic
//! metadata in desk.log and no transcript or raw model output in the log.
#![cfg(unix)]

mod support;

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use desk_brain_local::{ClaudeCodeOptions, LocalBrain};
use desk_core::{BrainOptions, Core, Delivery, FAILED_LINE};
use serde_json::{Value, json};
use support::{call, grant, home, roots};

const LIMIT: &str = "You've hit your model limit; resets tomorrow at 6pm. Choose another model.";
const PROMPT: &str = "private conversation text";

struct Fixture {
    core: Arc<Core>,
    home: PathBuf,
    deliveries: Receiver<Delivery>,
}

impl Fixture {
    fn new(reply: Value, first: Option<Value>) -> Self {
        let home = home("brain-failures");
        let bin = home.join("claude");
        fs::write(home.join("reply.json"), reply.to_string()).unwrap();
        if let Some(first) = first {
            fs::write(home.join("first.json"), first.to_string()).unwrap();
        }
        fs::write(
            &bin,
            r#"#!/bin/sh
dir="$(dirname "$0")"
if [ "$1" = "--version" ]; then echo "9.9.9 (Claude Code)"; exit 0; fi
cat >/dev/null
if [ -f "$dir/first.json" ] && [ ! -f "$dir/seen" ]; then
    touch "$dir/seen"
    cat "$dir/first.json"
else
    cat "$dir/reply.json"
fi
"#,
        )
        .unwrap();
        fs::set_permissions(&bin, fs::Permissions::from_mode(0o755)).unwrap();
        let brain = LocalBrain::claude_code(
            home.join("brain"),
            ClaudeCodeOptions::new(bin).with_stream(false),
        )
        .unwrap();
        let core = Arc::new(
            Core::new(roots(&home))
                .with_log_dir(home.join("logs"))
                .with_brain(Arc::new(brain), BrainOptions::default()),
        );
        core.route_tools();
        for permission in ["brain:converse", "brain:ask", "log:read"] {
            grant(&core, "desk", json!({ "permission": permission }));
        }
        let deliveries = core.events().subscribe_addressed();
        Self {
            core,
            home,
            deliveries,
        }
    }

    fn start(&self, method: &str) -> String {
        let params = if method == "brain.ask" {
            json!({ "prompt": PROMPT, "scope": { "permission": "brain:ask" },
                "tool": { "name": "answer", "description": "The answer.",
                    "schema": { "type": "object" } } })
        } else {
            json!({ "text": PROMPT, "scope": { "permission": "brain:converse" } })
        };
        call(&self.core, "desk", method, params).unwrap()["turnId"]
            .as_str()
            .unwrap()
            .to_owned()
    }

    /// The error of `turn`. The program was only just written: its first start alone can take a busy
    /// Mac, which looks at each new one, more than five seconds.
    fn error(&self, turn: &str) -> Delivery {
        loop {
            let delivery = self
                .deliveries
                .recv_timeout(Duration::from_secs(20))
                .expect("a terminal error, without retrying a usage limit");
            let event = serde_json::to_value(&delivery.event).unwrap();
            if event["event"] == "brain.turn" && event["data"]["turnId"] == turn {
                assert_ne!(event["data"]["kind"], "offline");
                assert_ne!(event["data"]["kind"], "completed");
                if event["data"]["kind"] == "error" {
                    return delivery;
                }
            }
        }
    }

    fn logged(&self, turn: &str) -> Value {
        let result = call(
            &self.core,
            "desk",
            "log.tail",
            json!({ "channel": "brain", "scope": { "permission": "log:read" } }),
        )
        .unwrap();
        let entries = result["entries"].as_array().unwrap();
        // The turn's other lines (how long its parts took, ADR 0794) are debug.
        let entry = entries
            .iter()
            .find(|entry| entry["fields"]["turn"] == turn && entry["level"] != "debug")
            .expect("the failed brain request is logged");
        assert_eq!(entry["level"], "warn");
        let disk = fs::read_to_string(self.home.join("logs/desk.log")).unwrap();
        assert!(!disk.contains(PROMPT));
        assert!(!disk.contains("raw private model output"));
        entry.clone()
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.home).unwrap();
    }
}

fn limited(message: &str) -> Value {
    json!({ "type": "result", "is_error": true, "api_error_status": 429,
        "api_error": "usage_limit_reached", "result": message })
}

fn error_text(delivery: &Delivery) -> String {
    serde_json::to_value(&delivery.event).unwrap()["data"]["text"]
        .as_str()
        .unwrap()
        .to_owned()
}

#[test]
fn a_usage_limit_keeps_the_providers_reset_and_model_guidance_in_brain_say() {
    let fixture = Fixture::new(limited(LIMIT), None);
    let turn = fixture.start("brain.say");
    assert_eq!(error_text(&fixture.error(&turn)), LIMIT);
    let entry = fixture.logged(&turn);
    assert_eq!(entry["fields"]["kind"], "refused");
    assert_eq!(entry["fields"]["status"], 429);
    assert_eq!(entry["fields"]["code"], "rate_limited");
}

#[test]
fn a_usage_limit_reaches_only_the_brain_ask_caller_and_is_logged() {
    let fixture = Fixture::new(limited(LIMIT), None);
    let turn = fixture.start("brain.ask");
    let delivery = fixture.error(&turn);
    assert_eq!(error_text(&delivery), LIMIT);
    assert_eq!(delivery.to, Some(vec!["desk".to_owned()]));
    assert_eq!(fixture.logged(&turn)["fields"]["status"], 429);
}

#[test]
fn a_usage_limit_after_a_tool_result_keeps_the_same_guidance() {
    let first = json!({ "type": "result", "is_error": false, "result": "",
        "structured_output": { "say": "", "calls": [
            { "tool": "desk-tools", "arguments": {} } ] } });
    let fixture = Fixture::new(limited(LIMIT), Some(first));
    call(
        &fixture.core,
        "desk",
        "cmd.register",
        json!({ "id": "desk.example", "title": "Example", "description": "Only reads.",
            "agent": true, "readOnly": true }),
    )
    .unwrap();
    let turn = fixture.start("brain.say");
    assert_eq!(error_text(&fixture.error(&turn)), LIMIT);
    assert_eq!(fixture.logged(&turn)["fields"]["status"], 429);
}

#[test]
fn a_usage_limit_without_details_still_explains_the_limit() {
    let fixture = Fixture::new(limited("  "), None);
    let turn = fixture.start("brain.say");
    let text = error_text(&fixture.error(&turn));
    assert!(text.contains("limit"), "{text}");
    assert_ne!(text, FAILED_LINE);
    assert_eq!(fixture.logged(&turn)["fields"]["code"], "rate_limited");
}

#[test]
fn a_protocol_failure_stays_generic_and_logs_metadata_without_the_raw_output() {
    let fixture = Fixture::new(
        json!({ "is_error": false, "result": "", "debug": "raw private model output" }),
        None,
    );
    let turn = fixture.start("brain.say");
    assert_eq!(error_text(&fixture.error(&turn)), FAILED_LINE);
    assert_eq!(fixture.logged(&turn)["fields"]["kind"], "protocol");
}
