//! brain.run (ED-16, ADR 0496): an agent other than Eris runs a line through the desk's loop, in a
//! conversation of its own. Its tool calls run as that agent whatever agent the brain names; it
//! reads and keeps nothing of Eris's (memory, episodes, the desk's session) and is offered no
//! desk-remember; the caller leaving stops it, as brain.stop does.

mod common;
mod support;

use std::fs;
use std::path::Path;
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use common::Echo;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;
use desk_bridge::{BridgeEvent, ErrorCode, MemoryKind};
use desk_core::{BrainOptions, Core};
use serde_json::{Value, json};
use support::*;

const CI: &str = "agent:ci";
const NOTES: &str = "example.notes";

/// brain-echo, keeping the names of the tools each turn offers.
struct Recording {
    inner: HttpBrain,
    offered: Mutex<Vec<Vec<String>>>,
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

impl Brain for Recording {
    pass! {
        create_session(request: &CreateSessionRequest) -> Session;
        get_session(session: &str) -> Session;
        get_lease(session: &str) -> Lease;
        acquire_lease(session: &str, request: &LeaseAcquireRequest) -> Lease;
        renew_lease(session: &str, lease: &str, request: &LeaseRenewRequest) -> Lease;
        release_lease(session: &str, lease: &str) -> ();
    }
    fn create_turn(
        &self,
        session: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        let tools = request.tools.as_deref().unwrap_or_default();
        let names = tools.iter().map(|t| t.name.clone()).collect();
        self.offered.lock().unwrap().push(names);
        self.inner.create_turn(session, request, on)
    }
    fn submit_tool_result(
        &self,
        session: &str,
        turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.inner.submit_tool_result(session, turn, request, on)
    }
}

fn desk(echo: &Echo, home: &Path) -> (Arc<Core>, Arc<Recording>) {
    let brain = Arc::new(Recording {
        inner: HttpBrain::new(echo.url()).unwrap(),
        offered: Mutex::new(Vec::new()),
    });
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let core = Core::new(roots(home))
        .with_prompter(SayYes)
        .with_memory_dir(home.join("memory"))
        .with_brain(brain.clone(), options);
    let core = Arc::new(core);
    core.route_tools();
    let dir = home.join("apps/notes");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>notes</p>").unwrap();
    let manifest = json!({ "id": NOTES, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "contributes": { "commands": [
            { "id": "example.notes.append", "title": "Notes: append",
              "description": "Add text at the end of the shopping note.", "agent": true } ] } });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    core.install_app(&dir, false);
    let registered = json!({ "id": "example.notes.append", "title": "Notes: append" });
    call(&core, NOTES, "cmd.register", registered).unwrap();
    (core, brain)
}

fn run(core: &Core, caller: &str, text: &str) -> Result<String, desk_bridge::BridgeError> {
    let params = json!({ "text": text, "scope": { "permission": "brain:converse" } });
    let ran = call(core, caller, "brain.run", params)?;
    Ok(ran["turnId"].as_str().unwrap().to_owned())
}

/// The turn's last event, its kind and data; every cmd.invoked is answered with `answer`, when
/// there is one, and its caller kept in `callers`.
fn end(
    core: &Core,
    events: &Receiver<BridgeEvent>,
    turn: &str,
    answer: Option<Value>,
    callers: &mut Vec<String>,
) -> Value {
    loop {
        let event = events
            .recv_timeout(Duration::from_secs(10))
            .expect("an event");
        let event = serde_json::to_value(event).unwrap();
        let data = event["data"].clone();
        if event["event"] == "cmd.invoked" {
            callers.push(data["caller"].as_str().unwrap().to_owned());
            if let Some(result) = &answer {
                let answered = json!({ "invocationId": data["invocationId"], "result": result });
                call(core, NOTES, "cmd.answer", answered).unwrap();
            }
        }
        let last = matches!(data["kind"].as_str(), Some("completed" | "error"));
        if event["event"] == "brain.turn" && data["turnId"] == turn && last {
            return data;
        }
    }
}

#[test]
fn brain_run_is_an_agents_own_turn() {
    let echo = Echo::start();
    let home = home("brain-run-own");
    let (core, brain) = desk(&echo, &home);
    let refused = run(&core, "desk", "hello").unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    let eris = run(&core, "agent:eris", "hello").unwrap_err();
    assert_eq!(eris.code, ErrorCode::PermissionDenied);

    let events = core.events().subscribe();
    let line = r#"tool example_notes_append as eris: {"text": "milk"}"#;
    let turn = run(&core, CI, line).expect("an agent runs a line");
    let mut callers = Vec::new();
    let ended = end(
        &core,
        &events,
        &turn,
        Some(json!({ "ok": true })),
        &mut callers,
    );
    assert_eq!(ended["kind"], "completed", "{ended}");
    assert_eq!(callers, [CI], "the call runs as the caller, never as Eris");

    let offered = brain.offered.lock().unwrap().clone();
    assert!(
        offered[0].contains(&"example_notes_append".to_owned()),
        "{offered:?}"
    );
    assert!(
        !offered[0].contains(&"desk-remember".to_owned()),
        "{offered:?}"
    );
    let memory = core.memory().expect("a desk with memory");
    let episodes = memory.list(Some(MemoryKind::Episode), 10, None).unwrap();
    assert!(episodes.entries.is_empty(), "nothing kept as Eris's");
    assert_eq!(
        core.brain_session(),
        None,
        "the desk's session is untouched"
    );
}

#[test]
fn a_caller_that_leaves_stops_its_turn() {
    let echo = Echo::start();
    let home = home("brain-run-left");
    let (core, _) = desk(&echo, &home);
    let events = core.events().subscribe();
    let line = r#"tool example_notes_append: {"text": "eggs"}"#;
    let turn = run(&core, CI, line).expect("an agent runs a line");
    let waiter = {
        let core = Arc::clone(&core);
        let turn = turn.clone();
        std::thread::spawn(move || end(&core, &events, &turn, None, &mut Vec::new()))
    };
    std::thread::sleep(Duration::from_millis(500));
    core.caller_left(CI);
    let ended = waiter.join().unwrap();
    assert_eq!(ended["kind"], "error", "{ended}");
    assert_eq!(ended["reason"], "stopped", "{ended}");
}
