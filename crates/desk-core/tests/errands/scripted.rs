//! The scripted brain: brain-echo for sessions and leases, and turns that replay an errand's
//! script. Each call goes by the tool name the turn offers, else through desk-run, each after the
//! last one's result; then the script's words end the turn. An errand with an earlier conversation
//! has a script per line: a turn plays the one whose line it hears (the longest, else the last); the
//! desk's check line (ADR 0671) is the longest, so the check's script answers it.

use std::sync::{Arc, Mutex};

use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;
use serde_json::{Value, json};

use desk_core::{CHECK_COMMAND, CHECK_LINE};

use super::errand::{Call, Errand, REMEMBER, Script};

const TURN: &str = "turn1";

/// The turns the scripted brain plays for `errand`: its scripts, with the default check when it
/// writes none: the line's one part met, and the script's words (ADR 0671).
pub fn played(errand: &Errand) -> Vec<(String, Script)> {
    let mut played: Vec<(String, Script)> = errand
        .scripts()
        .into_iter()
        .map(|(line, script)| (line.to_owned(), script.clone()))
        .collect();
    if errand.check.is_none() {
        let parts = json!({ "parts": [{ "part": errand.line, "state": "met" }] });
        let calls = vec![Call {
            command: CHECK_COMMAND.to_owned(),
            args: parts.as_object().cloned().unwrap_or_default(),
        }];
        let say = errand.script.say.clone();
        played.push((CHECK_LINE.to_owned(), Script { calls, say }));
    }
    played
}

pub struct Scripted {
    inner: HttpBrain,
    scripts: Vec<(String, Script)>,
    script: Mutex<Script>,
    next: Mutex<usize>,
    offered: Mutex<Vec<String>>,
    /// Each turn's request, as the core sent it.
    pub asked: Mutex<Vec<TurnRequest>>,
    /// Each tool result the core sent back.
    pub results: Mutex<Vec<Value>>,
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

fn event(value: Value) -> TurnEvent {
    serde_json::from_value(value).expect("a turn event")
}

impl Scripted {
    pub fn new(echo: &str, script: Script) -> Arc<Self> {
        Self::turns(echo, &[(String::new(), script)])
    }

    /// A brain whose turns play the script of the line they hear.
    pub fn turns(echo: &str, scripts: &[(String, Script)]) -> Arc<Self> {
        let scripts = scripts.to_vec();
        let last = scripts.last().map(|(_, s)| s.clone()).expect("a script");
        Arc::new(Self {
            inner: HttpBrain::new(echo).expect("brain-echo's address"),
            scripts,
            script: Mutex::new(last),
            next: Mutex::default(),
            offered: Mutex::default(),
            asked: Mutex::default(),
            results: Mutex::default(),
        })
    }

    /// The tool a call of `command` goes by, and its arguments: the command's own tool when the
    /// turn offers it, else desk-run naming the command.
    fn tool(&self, command: &str, args: &serde_json::Map<String, Value>) -> (String, Value) {
        if command == REMEMBER {
            return (REMEMBER.to_owned(), Value::Object(args.clone()));
        }
        let name = command.replace('.', "_");
        if self.offered.lock().unwrap().contains(&name) {
            return (name, Value::Object(args.clone()));
        }
        let run = json!({ "command": command, "args": args });
        ("desk-run".to_owned(), run)
    }

    /// The script's next move: a call, or its words and the end of the turn.
    fn step(&self, on: &mut dyn FnMut(TurnEvent)) {
        let n = {
            let mut next = self.next.lock().unwrap();
            *next += 1;
            *next
        };
        let script = self.script.lock().unwrap().clone();
        match script.calls.get(n - 1) {
            Some(call) => {
                let (name, arguments) = self.tool(&call.command, &call.args);
                let call = json!({ "callId": format!("call{n}"), "name": name,
                    "arguments": arguments });
                on(event(
                    json!({ "type": "tool.call", "turnId": TURN, "call": call }),
                ));
                on(event(json!({ "type": "turn.completed", "turnId": TURN,
                    "stopReason": "tool_call" })));
            }
            None => {
                let text = script.say.clone();
                on(event(
                    json!({ "type": "text.delta", "turnId": TURN, "text": text }),
                ));
                on(event(json!({ "type": "turn.completed", "turnId": TURN,
                    "stopReason": "end_turn" })));
            }
        }
    }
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
        let parts = request.message.content.iter().map(|p| p.text.as_str());
        let heard = parts.collect::<Vec<_>>().join("\n");
        let played = self
            .scripts
            .iter()
            .filter(|(line, _)| heard.contains(line.as_str()))
            .max_by_key(|(line, _)| line.len())
            .or(self.scripts.last());
        if let Some((_, script)) = played {
            *self.script.lock().unwrap() = script.clone();
        }
        let names = request.tools.iter().flatten().map(|t| t.name.clone());
        *self.offered.lock().unwrap() = names.collect();
        self.asked.lock().unwrap().push(request.clone());
        *self.next.lock().unwrap() = 0;
        on(event(json!({ "type": "turn.started", "turnId": TURN })));
        self.step(on);
        Ok(())
    }

    fn submit_tool_result(
        &self,
        _session: &str,
        _turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.results.lock().unwrap().push(request.output.clone());
        self.step(on);
        Ok(())
    }
}
