//! Acceptance test of #1498 (ADR 0765): a turn in which Eris read the person's Mail keeps no
//! answer in its episode, as one that looked people up in the contacts keeps none (ADR 0482). The
//! brain had the messages, marked as from Mail; memory keeps only that Mail answered.

mod common;
mod layer;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use common::Echo;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;
use desk_core::{BrainOptions, RefuseAll};
use desk_sys::scripting::MAIL_FIND;
use desk_sys::scripting::fake::FakeScripting;
use layer::Desk;
use serde_json::{Value, json};

const FIND: &str = "desk.apple-mail.find";

/// brain-echo, except that every turn runs desk.apple-mail.find through desk-run, then says what
/// came back.
struct ReadsMail {
    inner: HttpBrain,
    results: Mutex<Vec<Value>>,
}

fn event(value: Value) -> TurnEvent {
    serde_json::from_value(value).unwrap()
}

impl Brain for ReadsMail {
    fn create_session(&self, r: &CreateSessionRequest) -> Result<Session, BrainFailure> {
        self.inner.create_session(r)
    }
    fn get_session(&self, s: &str) -> Result<Session, BrainFailure> {
        self.inner.get_session(s)
    }
    fn get_lease(&self, s: &str) -> Result<Lease, BrainFailure> {
        self.inner.get_lease(s)
    }
    fn acquire_lease(&self, s: &str, r: &LeaseAcquireRequest) -> Result<Lease, BrainFailure> {
        self.inner.acquire_lease(s, r)
    }
    fn renew_lease(&self, s: &str, l: &str, r: &LeaseRenewRequest) -> Result<Lease, BrainFailure> {
        self.inner.renew_lease(s, l, r)
    }
    fn release_lease(&self, s: &str, l: &str) -> Result<(), BrainFailure> {
        self.inner.release_lease(s, l)
    }
    fn create_turn(
        &self,
        _: &str,
        _: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        on(event(json!({ "type": "turn.started", "turnId": "turn1" })));
        on(event(
            json!({ "type": "tool.call", "turnId": "turn1", "call": {
            "callId": "c1", "name": "desk-run",
            "arguments": { "command": FIND, "args": { "unread": true } } } }),
        ));
        on(event(
            json!({ "type": "turn.completed", "turnId": "turn1", "stopReason": "tool_call" }),
        ));
        Ok(())
    }
    fn submit_tool_result(
        &self,
        _: &str,
        turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.results.lock().unwrap().push(request.output.clone());
        let output = serde_json::to_string(&request.output).unwrap();
        let said = format!("Here: {output}");
        on(event(
            json!({ "type": "text.delta", "turnId": turn, "text": said }),
        ));
        on(event(
            json!({ "type": "turn.completed", "turnId": turn, "stopReason": "end_turn" }),
        ));
        Ok(())
    }
}

#[test]
fn a_turn_that_read_mail_keeps_no_answer_in_its_episode() {
    let echo = Echo::start();
    let brain = Arc::new(ReadsMail {
        inner: HttpBrain::new(echo.url()).unwrap(),
        results: Mutex::default(),
    });
    let messages = json!({ "messages": [{ "id": 101, "subject": "Salary review",
        "from": "Mina <mina@ledger.example>", "source": "mail:101" }], "more": 0 });
    let fake = Arc::new(FakeScripting::new().answering(&MAIL_FIND, messages));
    let reads_mail: Arc<dyn Brain> = brain.clone();
    let desk = Desk::built("scripting-episode", |core, data| {
        let options = BrainOptions {
            retry: Duration::from_millis(50),
            ..BrainOptions::default()
        };
        core.with_scripting(fake)
            .with_prompter(RefuseAll)
            .with_memory_dir(data.join("memory"))
            .with_brain(reads_mail, options)
    });
    desk.core.route_tools();
    for permission in ["brain:converse", "memory:read"] {
        desk.grant("desk", json!({ "permission": permission }));
    }

    let params = json!({ "text": "any unread mail?", "scope": { "permission": "brain:converse" } });
    let turn = desk.ok("desk", "brain.say", params)["turnId"].clone();
    loop {
        let (_, data) = desk.wait_for("brain.turn");
        let ended = ["completed", "error"].contains(&data["kind"].as_str().unwrap_or_default());
        if data["turnId"] == turn && ended {
            assert_eq!(data["kind"], "completed", "{data}");
            break;
        }
    }
    // The brain had the messages, marked as from Mail.
    let said = serde_json::to_string(&*brain.results.lock().unwrap()).unwrap();
    assert!(said.contains("Salary review"), "{said}");
    assert!(said.contains(r#""from":"mail""#), "{said}");

    let params = json!({ "kind": "episode", "scope": { "permission": "memory:read" } });
    let episodes = desk.ok("desk", "memory.list", params)["entries"].clone();
    assert_eq!(episodes.as_array().unwrap().len(), 1, "{episodes}");
    let episode = &episodes[0];
    assert_eq!(episode["asked"], "any unread mail?");
    assert_eq!(episode["answered"], "(answered from Mail)");
    assert_eq!(episode["steps"][0]["command"], FIND, "{episode}");
    assert!(!episode.to_string().contains("Salary"), "{episode}");
    assert!(!episode.to_string().contains("ledger"), "{episode}");
}
