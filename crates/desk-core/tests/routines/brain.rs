//! A scripted brain for routines_core.rs: brain-echo for sessions and leases; a turn calls the
//! one tool it was given, then says what it got back. A core with example.mail installed: `latest`
//! (read only), `send` (irreversible) and `wipe` (irreversible, for the allow list).
#![allow(dead_code)]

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
use desk_core::{BrainOptions, Core, Delivery};
use serde_json::{Value, json};

pub const MAIL: &str = "example.mail";

pub struct Scripted {
    pub inner: HttpBrain,
    /// The tool each turn calls, and its arguments.
    pub tool: Mutex<(String, Value)>,
    pub asked: Mutex<Vec<TurnRequest>>,
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

impl Brain for Scripted {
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
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.asked.lock().unwrap().push(request.clone());
        on(TurnEvent::TurnStarted(TurnStartedEvent {
            r#type: Default::default(),
            turn_id: "turn1".to_owned(),
        }));
        let (name, args) = self.tool.lock().unwrap().clone();
        on(TurnEvent::ToolCall(ToolCallEvent {
            r#type: Default::default(),
            turn_id: "turn1".to_owned(),
            call: ToolCall {
                call_id: "call1".to_owned(),
                name,
                arguments: args.as_object().cloned().unwrap_or_default(),
                agent_id: None,
            },
        }));
        on(TurnEvent::TurnCompleted(TurnCompletedEvent {
            r#type: Default::default(),
            turn_id: "turn1".to_owned(),
            stop_reason: StopReason::ToolCall,
            usage: None,
        }));
        Ok(())
    }
    fn submit_tool_result(
        &self,
        _session: &str,
        turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        on(TurnEvent::TextDelta(TextDeltaEvent {
            r#type: Default::default(),
            turn_id: turn.to_owned(),
            text: format!("Got: {}", request.output),
        }));
        on(TurnEvent::TurnCompleted(TurnCompletedEvent {
            r#type: Default::default(),
            turn_id: turn.to_owned(),
            stop_reason: StopReason::EndTurn,
            usage: None,
        }));
        Ok(())
    }
}

pub fn scripted(echo: &Echo, tool: &str, args: Value) -> Arc<Scripted> {
    Arc::new(Scripted {
        inner: HttpBrain::new(echo.url()).unwrap(),
        tool: Mutex::new((tool.to_owned(), args)),
        asked: Mutex::default(),
    })
}

/// A core on `brain` with example.mail's three commands registered. Nobody holds perm:manage
/// unless a test grants it; the Prompter says yes.
pub fn core_on(brain: Arc<dyn Brain>, home: &Path) -> (Arc<Core>, Receiver<Delivery>) {
    core_built(brain, home, None)
}

/// `core_on` with an item index in `home`, for routines that watch items.
pub fn core_indexed(
    brain: Arc<dyn Brain>,
    home: &Path,
) -> (Arc<Core>, Receiver<Delivery>, Arc<desk_index::Index>) {
    let index = Arc::new(desk_index::Index::open(home.join("index.sqlite")).unwrap());
    let (core, deliveries) = core_built(brain, home, Some(index.clone()));
    (core, deliveries, index)
}

fn core_built(
    brain: Arc<dyn Brain>,
    home: &Path,
    index: Option<Arc<desk_index::Index>>,
) -> (Arc<Core>, Receiver<Delivery>) {
    let dir = home.join("apps/mail");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>mail</p>").unwrap();
    // What a Korean desk calls one of them.
    fs::create_dir_all(dir.join("messages")).unwrap();
    fs::write(dir.join("messages/ko.json"), r#"{ "send": "메일 보내기" }"#).unwrap();
    let command = |id: &str, title: &str, irreversible: bool| {
        json!({ "id": format!("{MAIL}.{id}"), "title": title, "titleMessage": id, "agent": true,
            "description": title, "irreversible": irreversible,
            "args": { "type": "object" } })
    };
    let manifest = json!({
        "id": MAIL, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "messages": "messages",
        "contributes": { "commands": [
            command("latest", "Latest mail", false),
            command("send", "Send mail", true),
            command("wipe", "Delete every message", true),
        ] },
    });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let core = Core::new(roots(home))
        .with_prompter(SayYes)
        .with_brain(brain, options)
        .with_routines_dir(home.join("data/routines"));
    let core = match index {
        Some(index) => core.with_index(index),
        None => core,
    };
    core.install_app(&dir, false);
    let core = Arc::new(core);
    core.route_tools();
    for (id, title) in [
        ("latest", "Latest mail"),
        ("send", "Send mail"),
        ("wipe", "Delete"),
    ] {
        let id = format!("{MAIL}.{id}");
        call(
            &core,
            MAIL,
            "cmd.register",
            json!({ "id": id, "title": title }),
        )
        .unwrap();
    }
    let deliveries = core.events().subscribe_addressed();
    (core, deliveries)
}

/// Deliveries until the routine's run ends, answering every cmd.invoked of the mail app with
/// `{ sent: true }`; the ended run, and the perm.approval events seen on the way.
pub fn until_ended(core: &Core, deliveries: &Receiver<Delivery>) -> (Value, Vec<Value>) {
    let mut approvals = Vec::new();
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("a delivery within 10 s");
        let seen = serde_json::to_value(&delivery.event).unwrap();
        let data = seen["data"].clone();
        match seen["event"].as_str().unwrap() {
            "cmd.invoked" => {
                let answered = json!({ "invocationId": data["invocationId"],
                    "result": { "sent": true } });
                call(core, MAIL, "cmd.answer", answered).unwrap();
            }
            "perm.approval" => approvals.push(data),
            "routines.changed"
                if data["run"]["state"]
                    .as_str()
                    .is_some_and(|s| s != "running") =>
            {
                assert_eq!(
                    delivery.to,
                    Some(vec!["desk".to_owned()]),
                    "for the runtime alone"
                );
                return (data["run"].clone(), approvals);
            }
            _ => {}
        }
    }
}
