//! A desk for the conversations tests (ADR 0506): examples/brain-echo for sessions and leases with
//! scripted turns, a mail app whose agent command is a turn's step, and the person saying yes.
#![allow(dead_code)]

use std::collections::HashSet;
use std::fs;
use std::path::Path;
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use crate::common::Echo;
use crate::support::*;
use desk_brain::{
    Brain, BrainError, BrainErrorCode, BrainFailure, CreateSessionRequest, Lease,
    LeaseAcquireRequest, LeaseRenewRequest, Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;
use desk_core::{BrainOptions, Brains, Core, Delivery};
use serde_json::{Value, json};

/// The mail app's agent command, a step of the turns that ask for mail.
pub const MAIL: &str = "example.mail";
pub const LATEST: &str = "example.mail.latest";

/// brain-echo, except that it keeps each turn's session and message, forgets the sessions it is
/// told to, and answers a line about mail by calling the mail app's command first.
pub struct Scripted {
    inner: HttpBrain,
    pub turns: Mutex<Vec<(String, String)>>,
    pub forgotten: Mutex<HashSet<String>>,
}

fn event(value: Value) -> TurnEvent {
    serde_json::from_value(value).unwrap()
}

impl Scripted {
    fn known(&self, session: &str) -> Result<(), BrainFailure> {
        if !self.forgotten.lock().unwrap().contains(session) {
            return Ok(());
        }
        let error = BrainError {
            code: BrainErrorCode::NotFound,
            message: format!("no session {session}"),
            holder: None,
        };
        Err(BrainFailure::Refused { status: 404, error })
    }
}

impl Brain for Scripted {
    fn create_session(&self, request: &CreateSessionRequest) -> Result<Session, BrainFailure> {
        self.inner.create_session(request)
    }
    fn get_session(&self, session: &str) -> Result<Session, BrainFailure> {
        self.known(session)?;
        self.inner.get_session(session)
    }
    fn get_lease(&self, session: &str) -> Result<Lease, BrainFailure> {
        self.known(session)?;
        self.inner.get_lease(session)
    }
    fn acquire_lease(&self, s: &str, r: &LeaseAcquireRequest) -> Result<Lease, BrainFailure> {
        self.known(s)?;
        self.inner.acquire_lease(s, r)
    }
    fn renew_lease(&self, s: &str, l: &str, r: &LeaseRenewRequest) -> Result<Lease, BrainFailure> {
        self.inner.renew_lease(s, l, r)
    }
    fn release_lease(&self, session: &str, lease: &str) -> Result<(), BrainFailure> {
        self.inner.release_lease(session, lease)
    }
    fn create_turn(
        &self,
        session: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        let text = request.message.content.last().unwrap().text.clone();
        let turn = self.turns.lock().unwrap().len().to_string();
        self.turns
            .lock()
            .unwrap()
            .push((session.to_owned(), text.clone()));
        on(event(json!({ "type": "turn.started", "turnId": turn })));
        if text.contains("mail") {
            on(event(
                json!({ "type": "tool.call", "turnId": turn, "call": {
                "callId": "c1", "name": "example_mail_latest", "arguments": {} } }),
            ));
            on(event(
                json!({ "type": "turn.completed", "turnId": turn, "stopReason": "tool_call" }),
            ));
            return Ok(());
        }
        let answer = format!("echo: {}", text.lines().last().unwrap_or_default());
        on(event(
            json!({ "type": "text.delta", "turnId": turn, "text": answer }),
        ));
        on(event(
            json!({ "type": "turn.completed", "turnId": turn, "stopReason": "end_turn" }),
        ));
        Ok(())
    }
    fn submit_tool_result(
        &self,
        _: &str,
        turn: &str,
        _: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        on(event(
            json!({ "type": "text.delta", "turnId": turn, "text": "Noted." }),
        ));
        on(event(
            json!({ "type": "turn.completed", "turnId": turn, "stopReason": "end_turn" }),
        ));
        Ok(())
    }
}

pub struct Desk {
    pub core: Arc<Core>,
    deliveries: Receiver<Delivery>,
    pub brain: Arc<Scripted>,
    pub home: std::path::PathBuf,
    _echo: Echo,
}

/// A desk keeping conversations, memory and the index under `home`, with `init` as init.yaml.
pub fn desk_in(home: &Path, init: &str) -> Desk {
    let echo = Echo::start();
    let brain = Arc::new(Scripted {
        inner: HttpBrain::new(echo.url()).unwrap(),
        turns: Mutex::default(),
        forgotten: Mutex::default(),
    });
    let dir = home.join("apps/mail");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>mail</p>").unwrap();
    let manifest = json!({ "id": MAIL, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "contributes": { "commands": [{ "id": LATEST, "title": "Latest mail", "agent": true,
            "readOnly": true, "description": "The newest messages in the inbox." }] } });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    let file = home.join("init.yaml");
    fs::write(&file, init).unwrap();
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let core = Core::new(roots(home))
        .with_prompter(SayYes)
        .with_init_file(file)
        .with_memory_dir(home.join("data/memory"))
        .with_index_file(home.join("data/index.sqlite"))
        .with_conversations_dir(home.join("data/conversations"))
        .with_brains(
            Brains::default()
                .with_endue(brain.clone())
                .with_options(options),
        );
    core.install_app(&dir, false);
    let core = Arc::new(core);
    core.route_tools();
    for scope in [
        converse(),
        json!({ "permission": "memory:write" }),
        manage(),
    ] {
        grant(&core, "desk", scope);
    }
    grant(
        &core,
        "desk",
        json!({ "permission": "data:read", "kinds": ["record"] }),
    );
    let register = json!({ "id": LATEST, "title": "Latest mail" });
    call(&core, MAIL, "cmd.register", register).unwrap();
    let deliveries = core.events().subscribe_addressed();
    Desk {
        core,
        deliveries,
        brain,
        home: home.to_owned(),
        _echo: echo,
    }
}

pub fn desk(tag: &str) -> Desk {
    desk_in(&home(tag), "version: 0\n")
}

pub fn converse() -> Value {
    json!({ "permission": "brain:converse" })
}

impl Desk {
    pub fn ask(&self, method: &str, mut params: Value) -> Value {
        params["scope"] = converse();
        call(&self.core, "desk", method, params).unwrap_or_else(|e| panic!("{method}: {e:?}"))
    }

    /// Say `text` and wait until its conversation holds the answer.
    pub fn say(&self, text: &str) {
        self.say_with(text, json!({}));
    }

    /// `say`, with `extra` params such as attachments.
    pub fn say_with(&self, text: &str, extra: Value) {
        let mut params = json!({ "text": text, "scope": converse() });
        for (key, value) in extra.as_object().unwrap() {
            params[key] = value.clone();
        }
        let turn = call(&self.core, "desk", "brain.say", params).unwrap()["turnId"].clone();
        loop {
            let delivery = (self.deliveries.recv_timeout(Duration::from_secs(10)))
                .expect("an event within 10 s");
            let seen = serde_json::to_value(&delivery.event).unwrap();
            if seen["event"] == "perm.prompt" {
                let params = json!({ "promptId": seen["data"]["promptId"], "granted": true,
                    "duration": "session", "scope": manage() });
                call(&self.core, "desk", "perm.answer", params).unwrap();
            }
            if seen["event"] == "cmd.invoked" {
                let params = json!({ "invocationId": seen["data"]["invocationId"],
                    "result": { "messages": [{ "subject": "Lunch?" }] } });
                call(&self.core, MAIL, "cmd.answer", params).unwrap();
            }
            let kind = &seen["data"]["kind"];
            if seen["event"] == "brain.turn"
                && seen["data"]["turnId"] == turn
                && (kind == "completed" || kind == "error")
            {
                break;
            }
        }
        let started = Instant::now();
        while !self
            .lines(&self.current())
            .last()
            .is_some_and(|l| l["kind"] == "eris" || l["kind"] == "error")
        {
            assert!(
                started.elapsed() < Duration::from_secs(5),
                "the answer is recorded"
            );
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    pub fn list(&self, query: Option<&str>) -> Vec<Value> {
        let params = query.map_or_else(|| json!({}), |q| json!({ "query": q }));
        let listed = self.ask("brain.conversations.list", params);
        listed["conversations"].as_array().unwrap().clone()
    }

    pub fn current(&self) -> String {
        let listed = self.list(None);
        let current = listed
            .iter()
            .find(|c| c["current"] == true)
            .expect("a current one");
        current["conversationId"].as_str().unwrap().to_owned()
    }

    pub fn lines(&self, id: &str) -> Vec<Value> {
        let got = self.ask("brain.conversations.get", json!({ "conversationId": id }));
        got["lines"].as_array().unwrap().clone()
    }

    pub fn sessions(&self) -> Vec<String> {
        self.brain
            .turns
            .lock()
            .unwrap()
            .iter()
            .map(|(s, _)| s.clone())
            .collect()
    }

    pub fn items(&self, text: &str) -> Vec<Value> {
        let scope = json!({ "permission": "data:read", "kinds": ["record"] });
        let query = json!({ "kinds": ["record"], "text": text });
        let params = json!({ "query": query, "scope": scope });
        let page = call(&self.core, "desk", "data.query", params).unwrap();
        page["items"].as_array().unwrap().clone()
    }
}
