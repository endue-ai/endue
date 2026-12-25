//! A desk whose Eris plays a script, for the tests of her work in a folder (ADR 0892): a brain in
//! memory that answers each request with the script's next move, a home with a project in it, and
//! a person who answers what they are asked as the test says.
#![allow(dead_code)]

pub mod edits;
pub mod lines;
mod person;

use std::collections::VecDeque;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use super::support::*;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_bridge::BridgeError;
use desk_core::{BrainOptions, Core, Delivery, LocalAgents, LocalAgentsOptions, Prompter};
use serde_json::{Value, json};

pub use person::Person;

pub const ERIS: &str = "agent:eris";
/// The project in the home folder.
pub const APP: &str = "~/Project/app";

/// What the brain does next: calls, all in one answer, or words that end the turn.
pub enum Move {
    Calls(Vec<(String, Value)>),
    Says(String),
}

pub fn calls(name: &str, args: Value) -> Move {
    together(&[(name, args)])
}

pub fn together(all: &[(&str, Value)]) -> Move {
    let all = all.iter();
    Move::Calls(all.map(|(n, a)| ((*n).to_owned(), a.clone())).collect())
}

pub fn says(text: &str) -> Move {
    Move::Says(text.to_owned())
}

/// A brain in memory. Past the script's end it says "Done.".
#[derive(Default)]
pub struct Worker {
    moves: Mutex<VecDeque<Move>>,
    waiting: AtomicUsize,
    made: AtomicUsize,
    /// The tokens it says each part of a turn took.
    pub takes: Mutex<Option<(u64, u64)>>,
    /// How many of those it read, it says, came from its provider's cache.
    pub cached: Mutex<Option<u64>>,
    /// The tokens its sessions say one call holds.
    pub window: Mutex<Option<u64>>,
    pub turns: Mutex<Vec<TurnRequest>>,
    pub results: Mutex<Vec<ToolResultRequest>>,
}

impl Worker {
    pub fn playing(moves: Vec<Move>) -> Arc<Self> {
        let moves = Mutex::new(moves.into());
        Arc::new(Self {
            moves,
            ..Self::default()
        })
    }

    fn play(&self, turn: &str, on: &mut dyn FnMut(TurnEvent)) {
        let next = self.moves.lock().unwrap().pop_front();
        let mut event = |value: Value| on(serde_json::from_value(value).unwrap());
        let stop = match next.unwrap_or_else(|| says("Done.")) {
            Move::Calls(calls) => {
                self.waiting.store(calls.len(), Ordering::SeqCst);
                for (name, arguments) in calls {
                    let n = self.made.fetch_add(1, Ordering::SeqCst) + 1;
                    let call = json!({ "callId": format!("c{n}"), "name": name,
                        "arguments": arguments });
                    event(json!({ "type": "tool.call", "turnId": turn, "call": call }));
                }
                "tool_call"
            }
            Move::Says(text) => {
                event(json!({ "type": "text.delta", "turnId": turn, "text": text }));
                "end_turn"
            }
        };
        let mut done = json!({ "type": "turn.completed", "turnId": turn, "stopReason": stop });
        if let Some((input, output)) = *self.takes.lock().unwrap() {
            done["usage"] = json!({ "input": input, "output": output });
            if let Some(cached) = *self.cached.lock().unwrap() {
                done["usage"]["cached"] = json!(cached);
            }
        }
        event(done);
    }
}

const LONG_AGO: &str = "2026-01-01T00:00:00Z";
const FAR_OFF: &str = "2126-01-01T00:00:00Z";

fn session(id: &str, window: Option<u64>) -> Session {
    let mut session = json!({ "id": id, "status": "active", "createdAt": LONG_AGO,
        "updatedAt": LONG_AGO, "capabilities": { "images": true } });
    if let Some(window) = window {
        session["capabilities"]["window"] = json!(window);
    }
    serde_json::from_value(session).unwrap()
}

fn lease(session: &str) -> Lease {
    serde_json::from_value(json!({ "leaseId": "l1", "sessionId": session,
        "holder": { "deskId": "d1" }, "acquiredAt": LONG_AGO, "expiresAt": FAR_OFF,
        "ttlSeconds": 60 }))
    .unwrap()
}

impl Brain for Worker {
    fn create_session(&self, _: &CreateSessionRequest) -> Result<Session, BrainFailure> {
        let n = self.made.fetch_add(1, Ordering::SeqCst);
        Ok(session(&format!("s{n}"), *self.window.lock().unwrap()))
    }
    fn get_session(&self, id: &str) -> Result<Session, BrainFailure> {
        Ok(session(id, *self.window.lock().unwrap()))
    }
    fn get_lease(&self, session: &str) -> Result<Lease, BrainFailure> {
        Ok(lease(session))
    }
    fn acquire_lease(&self, s: &str, _: &LeaseAcquireRequest) -> Result<Lease, BrainFailure> {
        Ok(lease(s))
    }
    fn renew_lease(&self, s: &str, _: &str, _: &LeaseRenewRequest) -> Result<Lease, BrainFailure> {
        Ok(lease(s))
    }
    fn release_lease(&self, _: &str, _: &str) -> Result<(), BrainFailure> {
        Ok(())
    }
    fn create_turn(
        &self,
        _: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        let turn = {
            let mut turns = self.turns.lock().unwrap();
            turns.push(request.clone());
            format!("b{}", turns.len())
        };
        let started = json!({ "type": "turn.started", "turnId": turn });
        on(serde_json::from_value(started).unwrap());
        self.play(&turn, on);
        Ok(())
    }
    fn submit_tool_result(
        &self,
        _: &str,
        turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.results.lock().unwrap().push(request.clone());
        // It goes on once every call of its answer has its result.
        if self.waiting.fetch_sub(1, Ordering::SeqCst) == 1 {
            self.play(turn, on);
        }
        Ok(())
    }
}

pub struct Desk {
    pub core: Arc<Core>,
    pub brain: Arc<Worker>,
    pub person: Person,
    pub home: PathBuf,
    pub deliveries: Receiver<Delivery>,
}

/// Put `text` in `path` under `dir`, with the folders to it.
pub fn put(dir: &Path, path: &str, text: impl AsRef<[u8]>) {
    let file = dir.join(path);
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, text).unwrap();
}

/// A desk with a small project in `~/Project/app`: instructions, a readme and two sources.
pub fn desk(tag: &str) -> Desk {
    let home = fs::canonicalize(home(tag)).unwrap();
    let app = home.join("Project/app");
    put(&app, "AGENTS.md", "Run the tests with `make test`.\n");
    put(&app, "README.md", "# App\n\nA small app.\n");
    put(&app, "src/main.rs", "fn main() {\n    greet(\"you\");\n}\n");
    put(
        &app,
        "src/greet.rs",
        "pub fn greet(who: &str) {\n    println!(\"hi {who}\");\n}\n",
    );
    started(home)
}

/// The desk of `home`, started: what an earlier one kept in its data folder is there.
pub fn started(home: PathBuf) -> Desk {
    let (brain, person) = (Arc::new(Worker::default()), Person::default());
    let core = core_of(&home, brain.clone(), person.clone());
    let deliveries = core.events().subscribe_addressed();
    Desk {
        core,
        brain,
        person,
        home,
        deliveries,
    }
}

/// The core of the computer whose home is `home`, on `brain`, with `person` at it.
pub fn core_of(home: &Path, brain: Arc<dyn Brain>, person: impl Prompter + 'static) -> Arc<Core> {
    let data = home.join("Library/Application Support/endue");
    fs::create_dir_all(&data).unwrap();
    let init = data.join("init.yaml");
    if !init.exists() {
        fs::write(&init, "").unwrap();
    }
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    // With the PATH the desk is started with, as the real one looks for agents' programs on it.
    let agents = LocalAgentsOptions {
        home: home.to_path_buf(),
        claude_home: home.join(".claude"),
        codex_home: home.join(".codex"),
        app_data: None,
        data: None,
        path: std::env::var("PATH").ok(),
        extra_path: Vec::new(),
        app_path: Vec::new(),
    };
    let core = Core::new(roots(home))
        .with_prompter(person)
        .with_local_agents(LocalAgents::new(agents))
        .with_init_file(init)
        .with_grant_file(data.join("grants.json"))
        .with_conversations_dir(data.join("conversations"))
        .with_history_dir(data.join("history"))
        .with_trash({
            let trash = home.join(".Trash");
            move |path| {
                fs::create_dir_all(&trash)?;
                fs::rename(path, trash.join(path.file_name().unwrap()))
            }
        })
        .with_brain(brain, options);
    let core = Arc::new(core);
    core.route_tools();
    core.start_connectors();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    core
}

impl Desk {
    /// The same computer after the app was closed and opened again.
    pub fn restarted(self) -> Desk {
        started(self.home)
    }

    pub fn app(&self) -> PathBuf {
        self.home.join("Project/app")
    }

    /// One of the person's calls that take `brain:converse`.
    pub fn ask(&self, method: &str, mut params: Value) -> Result<Value, BridgeError> {
        params["scope"] = json!({ "permission": "brain:converse" });
        call(&self.core, "desk", method, params)
    }

    /// The person gives this conversation `path` to work in.
    pub fn give(&self, path: &str, access: &str) -> Value {
        let params = json!({ "path": path, "access": access });
        self.ask("work.set", params).unwrap()["folder"].clone()
    }

    pub fn folder(&self) -> Value {
        self.ask("work.get", json!({})).unwrap()["folder"].clone()
    }

    /// Say `line`, with the brain playing `moves` (an earlier turn's, stopped before its end, are
    /// forgotten): the turn that begins.
    pub fn begin(&self, line: &str, moves: Vec<Move>) -> Value {
        *self.brain.moves.lock().unwrap() = moves.into();
        self.ask("brain.say", json!({ "text": line })).unwrap()["turnId"].clone()
    }

    /// The same up to the turn's end: what it showed, once its conversation holds the answer.
    pub fn say(&self, line: &str, moves: Vec<Move>) -> Vec<Value> {
        let turn = self.begin(line, moves);
        self.end_of(&turn)
    }

    /// What `turn` showed from now on, up to its end, once its conversation holds the answer.
    pub fn end_of(&self, turn: &Value) -> Vec<Value> {
        let mut steps = Vec::new();
        loop {
            let step = wait_for(&self.deliveries, "brain.turn").data().clone();
            if step["turnId"] != *turn {
                continue;
            }
            let last = step["kind"] == "completed" || step["kind"] == "error";
            steps.push(step);
            if last {
                break;
            }
        }
        let started = Instant::now();
        while !self.recorded(turn) {
            assert!(
                started.elapsed() < Duration::from_secs(5),
                "the answer is recorded"
            );
            std::thread::sleep(Duration::from_millis(5));
        }
        steps
    }

    /// The conversation `brain.say` goes on in.
    pub fn conversation(&self) -> Value {
        let listed = self.ask("brain.conversations.list", json!({})).unwrap();
        let all = listed["conversations"].as_array().unwrap();
        let current = all.iter().find(|c| c["current"] == true);
        current
            .map(|c| c["conversationId"].clone())
            .unwrap_or_default()
    }

    fn recorded(&self, turn: &Value) -> bool {
        let id = json!({ "conversationId": self.conversation() });
        let got = self.ask("brain.conversations.get", id).unwrap();
        let mut lines = got["lines"].as_array().unwrap().iter();
        lines.any(|l| &l["turnId"] == turn && (l["kind"] == "eris" || l["kind"] == "error"))
    }

    /// The names of the tools the last turn began with.
    pub fn offered(&self) -> Vec<String> {
        let turns = self.brain.turns.lock().unwrap();
        let tools = turns.last().unwrap().tools.clone().unwrap_or_default();
        tools.into_iter().map(|t| t.name).collect()
    }

    /// What the last turn began with of the folder.
    pub fn told(&self) -> Value {
        let turns = self.brain.turns.lock().unwrap();
        let context = turns.last().unwrap().context.clone();
        serde_json::to_value(context.and_then(|c| c.work)).unwrap()
    }

    /// The results the brain got so far, in order; the next call starts anew.
    pub fn results(&self) -> Vec<ToolResultRequest> {
        std::mem::take(&mut *self.brain.results.lock().unwrap())
    }

    /// The one result the brain got: its words, and whether the call failed.
    pub fn result(&self) -> (String, bool) {
        let mut results = self.results();
        assert_eq!(results.len(), 1, "{results:#?}");
        let result = results.remove(0);
        let text = match &result.output {
            Value::String(text) => text.clone(),
            other => other["error"]["message"]
                .as_str()
                .map_or_else(|| other.to_string(), str::to_owned),
        };
        (text, result.is_error == Some(true))
    }

    /// Run one tool in a turn of its own: its words, and whether it failed.
    pub fn runs(&self, name: &str, args: Value) -> (String, bool) {
        self.say("go on", vec![calls(name, args), says("Done.")]);
        self.result()
    }
}
