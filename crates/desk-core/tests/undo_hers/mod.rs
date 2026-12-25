//! What the undo-hers tests share (JV-19, ADR 0655): a scripted brain whose turns call example.tidy's
//! tools in a given order, a core with example.tidy installed (two undoable commands, one that cannot
//! be undone, one that changes nothing lasting, one that only reads, and their restore), and the
//! loop that plays a turn: it answers every invocation and approves every held call.
#![allow(dead_code)]

use std::collections::VecDeque;
use std::fs;
use std::path::Path;
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use super::common::Echo;
use super::support::*;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, StopReason, TextDeltaEvent, ToolCall, ToolCallEvent, ToolResultRequest,
    TurnCompletedEvent, TurnEvent, TurnRequest, TurnStartedEvent,
};
use desk_brain_endue::HttpBrain;
use desk_computer::Computer;
use desk_computer::fake::FakeComputer;
use desk_core::{BrainOptions, Core, Delivery};
use serde_json::{Value, json};

pub const TIDY: &str = "example.tidy";
pub const TILE: &str = "example.tidy.tile";
pub const TINT: &str = "example.tidy.tint";
pub const SEND: &str = "example.tidy.send";
pub const SHOW: &str = "example.tidy.show";
pub const PEEK: &str = "example.tidy.peek";
pub const RESTORE: &str = "example.tidy.restore";

/// brain-echo for sessions and leases; each turn calls the tools of the next script in order, one
/// call per step, and then says "Done.".
pub struct Script {
    inner: HttpBrain,
    turns: Mutex<VecDeque<Vec<&'static str>>>,
    left: Mutex<VecDeque<&'static str>>,
    count: Mutex<usize>,
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

/// The tool name a command goes by.
fn tool(command: &str) -> String {
    command.replace('.', "_")
}

fn call_tool(turn: &str, n: usize, command: &str, on: &mut dyn FnMut(TurnEvent)) {
    let call = ToolCall {
        call_id: format!("call{n}"),
        name: tool(command),
        arguments: json!({ "what": command }).as_object().cloned().unwrap(),
        agent_id: None,
    };
    on(TurnEvent::ToolCall(ToolCallEvent {
        r#type: Default::default(),
        turn_id: turn.to_owned(),
        call,
    }));
    on(TurnEvent::TurnCompleted(TurnCompletedEvent {
        r#type: Default::default(),
        turn_id: turn.to_owned(),
        stop_reason: StopReason::ToolCall,
        usage: None,
    }));
}

fn done(turn: &str, on: &mut dyn FnMut(TurnEvent)) {
    on(TurnEvent::TextDelta(TextDeltaEvent {
        r#type: Default::default(),
        turn_id: turn.to_owned(),
        text: "Done.".to_owned(),
    }));
    on(TurnEvent::TurnCompleted(TurnCompletedEvent {
        r#type: Default::default(),
        turn_id: turn.to_owned(),
        stop_reason: StopReason::EndTurn,
        usage: None,
    }));
}

impl Script {
    fn next(&self, turn: &str, on: &mut dyn FnMut(TurnEvent)) {
        let mut count = self.count.lock().unwrap();
        *count += 1;
        match self.left.lock().unwrap().pop_front() {
            Some(command) => call_tool(turn, *count, command, on),
            None => done(turn, on),
        }
    }
}

impl Brain for Script {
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
        _session: &str,
        _request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        let script = self.turns.lock().unwrap().pop_front().unwrap_or_default();
        *self.left.lock().unwrap() = script.into();
        let turn = format!("brain-turn{}", *self.count.lock().unwrap());
        on(TurnEvent::TurnStarted(TurnStartedEvent {
            r#type: Default::default(),
            turn_id: turn.clone(),
        }));
        self.next(&turn, on);
        Ok(())
    }

    fn submit_tool_result(
        &self,
        _session: &str,
        turn: &str,
        _request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.next(turn, on);
        Ok(())
    }
}

/// A brain whose turns call these commands, one script per turn.
pub fn script(echo: &Echo, turns: Vec<Vec<&'static str>>) -> Arc<Script> {
    Arc::new(Script {
        inner: HttpBrain::new(echo.url()).unwrap(),
        turns: Mutex::new(turns.into()),
        left: Mutex::default(),
        count: Mutex::default(),
    })
}

/// A shared core on `brain` with example.tidy installed and registered, `desk` holding cmd:invoke
/// over every command, brain:converse and perm:manage; on `computer` when given. The person says
/// yes to every prompt.
pub fn core_on(
    brain: Arc<dyn Brain>,
    home: &Path,
    computer: Option<Arc<FakeComputer>>,
) -> (Arc<Core>, Receiver<Delivery>) {
    let dir = home.join("apps/tidy");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>tidy</p>").unwrap();
    // What a Korean desk calls one of them.
    fs::create_dir_all(dir.join("messages")).unwrap();
    fs::write(dir.join("messages/ko.json"), r#"{ "tile": "창 정렬" }"#).unwrap();
    let command = |id: &str, title: &str, extra: Value| {
        let mut command = json!({ "id": id, "title": title, "agent": true,
            "description": format!("{title}, for the tests.") });
        command
            .as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        command
    };
    let commands = json!([
        command(TILE, "Tile windows", json!({ "undo": RESTORE, "titleMessage": "tile" })),
        command(TINT, "Appearance", json!({ "undo": RESTORE })),
        command(SEND, "Send message", json!({ "irreversible": true })),
        command(SHOW, "Show mail", json!({})),
        command(PEEK, "Peek", json!({ "readOnly": true })),
        { "id": RESTORE, "title": "Restore" },
    ]);
    let manifest = json!({ "id": TIDY, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "messages": "messages", "contributes": { "commands": commands } });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    let init = home.join("init.yaml");
    fs::write(&init, "").unwrap();
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let mut core = Core::new(roots(home))
        .with_prompter(SayYes)
        .with_init_file(init)
        .with_index_file(home.join("index.sqlite"));
    if let Some(computer) = computer {
        core = core
            .with_computer(computer as Arc<dyn Computer>)
            .with_computer_shots(home.join("shots"));
    }
    let core = core.with_brain(brain, options);
    core.install_app(&dir, false);
    let core = Arc::new(core);
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    grant(
        &core,
        "desk",
        json!({ "permission": "cmd:invoke", "ids": ["*"] }),
    );
    grant(&core, "desk", manage());
    for command in commands.as_array().unwrap() {
        let params = json!({ "id": command["id"], "title": command["title"] });
        call(&core, TIDY, "cmd.register", params).unwrap();
    }
    let deliveries = core.events().subscribe_addressed();
    (core, deliveries)
}

pub fn say(core: &Core, text: &str) -> String {
    let params = json!({ "text": text, "scope": { "permission": "brain:converse" } });
    let said = call(core, "desk", "brain.say", params).unwrap();
    said["turnId"].as_str().unwrap().to_owned()
}

/// Answer the invocation `data` names as example.tidy, ok, with what ran.
pub fn answer(core: &Core, data: &Value) {
    let result = json!({ "ran": data["id"], "args": data["args"] });
    let params = json!({ "invocationId": data["invocationId"], "result": result });
    call(core, TIDY, "cmd.answer", params).unwrap();
}

/// Play turn `turn` to its end: answer every invocation of example.tidy, approve every held call
/// once. The commands invoked, in order.
pub fn play(core: &Core, deliveries: &Receiver<Delivery>, turn: &str) -> Vec<String> {
    let mut invoked = Vec::new();
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("a delivery within 10 s");
        let seen = serde_json::to_value(&delivery.event).unwrap();
        let data = seen["data"].clone();
        match seen["event"].as_str() {
            Some("cmd.invoked") => {
                invoked.push(data["id"].as_str().unwrap().to_owned());
                answer(core, &data);
            }
            Some("perm.approval") => {
                let params = json!({ "approvalId": data["approvalId"], "answer": "once",
                    "scope": manage() });
                call(core, "desk", "perm.approve", params).unwrap();
            }
            Some("brain.turn")
                if data["turnId"] == turn
                    && (data["kind"] == "completed" || data["kind"] == "error") =>
            {
                return invoked;
            }
            _ => {}
        }
    }
}

/// Say `text` to her and play the turn to its end.
pub fn ask(core: &Core, deliveries: &Receiver<Delivery>, text: &str) -> Vec<String> {
    let turn = say(core, text);
    play(core, deliveries, &turn)
}

/// The commands invoked since the last look, answering each.
pub fn answer_invoked(core: &Core, deliveries: &Receiver<Delivery>) -> Vec<Value> {
    let invoked = named(deliveries, "cmd.invoked");
    invoked
        .iter()
        .map(|seen| {
            answer(core, seen.data());
            seen.data().clone()
        })
        .collect()
}

pub fn undo_hers(core: &Core, redo: bool) -> Value {
    let params = if redo {
        json!({ "redo": true })
    } else {
        json!({})
    };
    call(core, "desk", "brain.undo", params).unwrap()
}

pub fn acts(core: &Core) -> Value {
    call(core, "desk", "brain.acts", json!({})).unwrap()
}

/// Run `id` as the person (desk), answered ok.
pub fn run_as_person(core: &Core, deliveries: &Receiver<Delivery>, id: &str, args: Value) {
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    let params = json!({ "id": id, "args": args, "scope": scope });
    call(core, "desk", "cmd.invoke", params).unwrap();
    let invoked = wait_for(deliveries, "cmd.invoked");
    answer(core, invoked.data());
}
