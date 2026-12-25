//! A scripted brain for Eris's loop (eris_loop.rs): brain-echo for sessions and leases, with
//! turns that call example.mail's tool, and a core with example.mail installed.
#![allow(dead_code)]

#[cfg(unix)]
pub mod runs;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use super::common::Echo;
use super::support::*;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, StopReason, TextDeltaEvent, ToolCall, ToolCallEvent, ToolResultRequest,
    TurnCompletedEvent, TurnEvent, TurnRequest, TurnStartedEvent,
};
use desk_brain_endue::HttpBrain;
use desk_core::{BrainOptions, Brains, Core, Delivery, LocalAgents, LocalAgentsOptions};
use serde_json::{Value, json};

pub const MAIL: &str = "example.mail";
pub const LATEST: &str = "example.mail.latest";

/// brain-echo, except that a turn calls `example_mail_latest` `calls` times and then says what the
/// tool answered last. Asked without tools, it answers `words` when it has them, and calls the tool
/// all the same when not. It keeps each turn's request.
pub struct Errands {
    pub inner: HttpBrain,
    pub calls: usize,
    pub words: Option<&'static str>,
    pub asked: Mutex<Vec<TurnRequest>>,
    /// The session each turn was asked in, in the same order.
    pub sessions: Mutex<Vec<String>>,
    pub results: Mutex<Vec<Value>>,
    /// While it is raised, a turn that needs a session fails at once.
    pub fails: AtomicBool,
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

pub fn event(turn: &str, kind: &str, extra: Value) -> TurnEvent {
    let mut value = json!({ "type": kind, "turnId": turn });
    value
        .as_object_mut()
        .unwrap()
        .extend(extra.as_object().unwrap().clone());
    serde_json::from_value(value).unwrap()
}

pub fn ask_latest(turn: &str, n: usize, on: &mut dyn FnMut(TurnEvent)) {
    let call = ToolCall {
        call_id: format!("call{n}"),
        name: "example_mail_latest".to_owned(),
        arguments: json!({ "limit": 3 }).as_object().cloned().unwrap(),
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

fn answer(turn: &str, text: &str, on: &mut dyn FnMut(TurnEvent)) {
    on(TurnEvent::TextDelta(TextDeltaEvent {
        r#type: Default::default(),
        turn_id: turn.to_owned(),
        text: text.to_owned(),
    }));
}

fn end(turn: &str, on: &mut dyn FnMut(TurnEvent)) {
    on(event(
        turn,
        "turn.completed",
        json!({ "stopReason": "end_turn" }),
    ));
}

impl Brain for Errands {
    fn create_session(&self, request: &CreateSessionRequest) -> Result<Session, BrainFailure> {
        if self.fails.load(Ordering::SeqCst) {
            return Err(BrainFailure::Protocol("no session today".to_owned()));
        }
        self.inner.create_session(request)
    }
    pass! {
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
        self.asked.lock().unwrap().push(request.clone());
        self.sessions.lock().unwrap().push(session.to_owned());
        on(TurnEvent::TurnStarted(TurnStartedEvent {
            r#type: Default::default(),
            turn_id: "turn1".to_owned(),
        }));
        match self.words.filter(|_| request.tools.is_none()) {
            Some(words) => {
                answer("turn1", words, on);
                // Long enough for the person to press Stop on what she has said so far.
                thread::sleep(Duration::from_millis(300));
                end("turn1", on);
            }
            None => ask_latest("turn1", 1, on),
        }
        Ok(())
    }
    fn submit_tool_result(
        &self,
        _session: &str,
        turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        let mut results = self.results.lock().unwrap();
        results.push(request.output.clone());
        if results.len() < self.calls {
            ask_latest(turn, results.len() + 1, on);
            return Ok(());
        }
        answer(turn, &format!("You have mail: {}", request.output), on);
        end(turn, on);
        Ok(())
    }
}

/// A shared core on `brain`, with example.mail installed and its two commands registered: one a
/// tool for Eris, one not. The person says yes to every prompt.
pub fn core_on(brain: Arc<dyn Brain>, home: &Path) -> (Arc<Core>, Receiver<Delivery>) {
    core_with(brain, home, None)
}

/// `core_on`, choosing among `brains` as the desk does (ADR 0094, ADR 0712).
pub fn core_choosing(brains: Brains, home: &Path) -> (Arc<Core>, Receiver<Delivery>) {
    build(Talks::Choosing(Box::new(brains)), home, None, false, None)
}

/// `core_choosing`, with the decision model answering `decisions` for a signed-in desk (ADR 0799).
pub fn core_choosing_deciding(
    brains: Brains,
    home: &Path,
    decisions: Arc<dyn desk_intent::Decide>,
    thresholds: desk_intent::Thresholds,
) -> (Arc<Core>, Receiver<Delivery>) {
    let given = Some((decisions, thresholds));
    build(Talks::Choosing(Box::new(brains)), home, None, false, given)
}

/// `core_choosing`, with the agent programs in `bin` on this computer when it is given and the
/// brains' `options` (ADR 0884).
pub fn core_choosing_with(
    brains: Brains,
    home: &Path,
    bin: Option<PathBuf>,
    options: BrainOptions,
) -> (Arc<Core>, Receiver<Delivery>) {
    built(
        Talks::Choosing(Box::new(brains)),
        home,
        bin,
        false,
        None,
        options,
    )
}

/// A turn waits 50 ms before it asks an absent brain again.
pub fn quick_retries() -> BrainOptions {
    BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    }
}

/// What a test core talks to: one brain, or the desk's choice among several.
enum Talks {
    One(Arc<dyn Brain>),
    Choosing(Box<Brains>),
}

/// `core_on`, with the agent programs in `bin` on this computer when it is given (ADR 0110).
pub fn core_with(
    brain: Arc<dyn Brain>,
    home: &Path,
    bin: Option<PathBuf>,
) -> (Arc<Core>, Receiver<Delivery>) {
    build(Talks::One(brain), home, bin, false, None)
}

/// `core_on`, keeping Eris's memory under `home` (ADR 0096).
pub fn core_remembering(brain: Arc<dyn Brain>, home: &Path) -> (Arc<Core>, Receiver<Delivery>) {
    build(Talks::One(brain), home, None, true, None)
}

/// `core_on`, with the decision model answering `decisions` for a signed-in desk (ADR 0462).
pub fn core_deciding(
    brain: Arc<dyn Brain>,
    home: &Path,
    decisions: Arc<dyn desk_intent::Decide>,
    thresholds: desk_intent::Thresholds,
) -> (Arc<Core>, Receiver<Delivery>) {
    build(
        Talks::One(brain),
        home,
        None,
        false,
        Some((decisions, thresholds)),
    )
}

fn build(
    talks: Talks,
    home: &Path,
    bin: Option<PathBuf>,
    memory: bool,
    decisions: Option<(Arc<dyn desk_intent::Decide>, desk_intent::Thresholds)>,
) -> (Arc<Core>, Receiver<Delivery>) {
    built(talks, home, bin, memory, decisions, quick_retries())
}

fn built(
    talks: Talks,
    home: &Path,
    bin: Option<PathBuf>,
    memory: bool,
    decisions: Option<(Arc<dyn desk_intent::Decide>, desk_intent::Thresholds)>,
    options: BrainOptions,
) -> (Arc<Core>, Receiver<Delivery>) {
    let dir = home.join("apps/mail");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>mail</p>").unwrap();
    let manifest = json!({
        "id": MAIL, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "permissions": [{ "permission": "agents:manage" }],
        "contributes": { "commands": [
            { "id": LATEST, "title": "Latest mail", "agent": true, "readOnly": true,
                "description": "The newest messages in the inbox.",
                "args": { "type": "object", "properties": { "limit": { "type": "integer" } } } },
            { "id": "example.mail.compose", "title": "New message" },
        ] },
    });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    let mut core = Core::new(roots(home)).with_prompter(SayYes);
    if memory {
        core = core.with_memory_dir(home.join("data/memory"));
    }
    let mut core = match talks {
        Talks::One(brain) => core.with_brain(brain, options),
        Talks::Choosing(brains) => core.with_brains((*brains).with_options(options)),
    };
    if let Some((decide, thresholds)) = decisions {
        core = core.with_decisions(decide, thresholds);
    }
    if let Some(bin) = bin {
        let agents = LocalAgentsOptions {
            home: home.to_path_buf(),
            claude_home: home.join(".claude"),
            codex_home: home.join(".codex"),
            app_data: None,
            data: None,
            path: None,
            extra_path: vec![bin],
            app_path: Vec::new(),
        };
        core = core.with_local_agents(LocalAgents::new(agents));
    }
    core.install_app(&dir, false);
    let core = Arc::new(core);
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    grant(&core, "desk", json!({ "permission": "agents:manage" }));
    for (id, title) in [
        (LATEST, "Latest mail"),
        ("example.mail.compose", "New message"),
    ] {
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

pub fn errands(echo: &Echo, calls: usize) -> Arc<Errands> {
    errands_saying(echo, calls, None)
}

/// `errands`, with what it answers once it is asked without tools.
pub fn errands_saying(echo: &Echo, calls: usize, words: Option<&'static str>) -> Arc<Errands> {
    Arc::new(Errands {
        inner: HttpBrain::new(echo.url()).unwrap(),
        calls,
        words,
        asked: Mutex::default(),
        sessions: Mutex::default(),
        results: Mutex::default(),
        fails: AtomicBool::default(),
    })
}

pub fn say(core: &Core, text: &str) -> String {
    let params = json!({ "text": text, "scope": { "permission": "brain:converse" } });
    let said = call(core, "desk", "brain.say", params).unwrap();
    said["turnId"].as_str().unwrap().to_owned()
}

/// The turn's brain.turn data up to its completed or error, answering every cmd.invoked of the
/// mail app with two messages.
pub fn play(core: &Core, deliveries: &Receiver<Delivery>, turn: &str) -> Vec<Value> {
    let messages = json!({ "messages": [{ "subject": "Lunch?" }, { "subject": "Invoice" }] });
    play_with(core, deliveries, turn, &json!({ "result": messages }))
}

/// `play`, answering every cmd.invoked with `answer`: its `result`, or its `error`.
pub fn play_with(
    core: &Core,
    deliveries: &Receiver<Delivery>,
    turn: &str,
    answer: &Value,
) -> Vec<Value> {
    let mut steps = Vec::new();
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("a delivery within 10 s");
        let seen = serde_json::to_value(&delivery.event).unwrap();
        let data = seen["data"].clone();
        if seen["event"] == "cmd.invoked" {
            assert_eq!(data["caller"], "agent:eris");
            let mut answered = answer.clone();
            answered["invocationId"] = data["invocationId"].clone();
            call(core, MAIL, "cmd.answer", answered).unwrap();
            continue;
        }
        if seen["event"] != "brain.turn" || data["turnId"] != turn {
            continue;
        }
        let kind = data["kind"].as_str().unwrap().to_owned();
        steps.push(data);
        if kind == "completed" || kind == "error" {
            return steps;
        }
    }
}
