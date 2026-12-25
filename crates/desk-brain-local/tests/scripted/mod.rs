//! A model that plays a script, for the tests of long turns (`long.rs`): it states a window or none,
//! refuses what is longer than it takes, makes so many calls and then ends the turn in words, and
//! keeps every request it got.
#![allow(dead_code)]

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, mpsc};

use desk_brain::{Brain, BrainFailure, StopReason, TurnContext, WorkingContext};
use desk_brain_local::{Answer, Call, LocalBrain, Model, Piece, Used};
use serde_json::{Value, json};

use super::support::{Contract, Folder, open, said, submit};

pub const LINE: &str = "Fix the parser: 표를 읽을 때 빈 칸이 사라져요.";
pub const READ: &str = "desk_work_read";
pub const WRITE: &str = "desk_work_write";

/// One request as the model got it.
#[derive(Clone)]
pub struct Request {
    pub messages: Vec<Value>,
    pub tools: usize,
}

impl Request {
    pub fn bytes(&self) -> usize {
        let messages = self.messages.iter().map(|m| m.to_string().len());
        messages.sum::<usize>() + self.tools
    }

    /// The request for notes comes without tools.
    pub fn notes(&self) -> bool {
        self.tools == 0
    }

    pub fn holds(&self, text: &str) -> bool {
        self.messages.iter().any(|m| content(m).contains(text))
    }
}

pub fn content(message: &Value) -> &str {
    message["content"].as_str().unwrap_or_default()
}

/// What the tests set of a model, and what they see of it.
#[derive(Default)]
pub struct Script {
    /// The window it states.
    pub states: Option<u64>,
    /// The most bytes it takes, and what it says to more; it takes any when it is 0.
    pub takes: AtomicUsize,
    pub refuses: Mutex<String>,
    /// How many calls the turn makes, one an answer, before it ends in words.
    pub calls: AtomicUsize,
    pub made: AtomicUsize,
    /// It writes no notes; it cannot be reached at all.
    pub mute: AtomicBool,
    pub away: AtomicBool,
    /// It says something before it refuses.
    pub speaks_first: AtomicBool,
    /// It says that it began its next notes, and writes them once it hears back.
    pub slow_notes: Mutex<Option<(mpsc::Sender<()>, mpsc::Receiver<()>)>>,
    /// The time each line is said, by the person's clock.
    pub now: Mutex<Option<String>>,
    pub counts: Option<Used>,
    pub asked: Mutex<Vec<Request>>,
}

pub struct Scripted(Arc<Script>);

impl Model for Scripted {
    fn chat(
        &self,
        tools: &[Value],
        _: bool,
        messages: &[Value],
        on: &mut dyn FnMut(Piece<'_>),
    ) -> Result<Answer, BrainFailure> {
        let script = &self.0;
        let request = Request {
            messages: messages.to_vec(),
            tools: tools.iter().map(|t| t.to_string().len()).sum(),
        };
        script.asked.lock().unwrap().push(request.clone());
        if script.away.load(Ordering::SeqCst) {
            return Err(BrainFailure::Unreachable("no route to it".to_owned()));
        }
        let most = script.takes.load(Ordering::SeqCst);
        if most > 0 && request.bytes() > most {
            if script.speaks_first.load(Ordering::SeqCst) {
                on(Piece::Opened);
                on(Piece::Text("Let me see. "));
            }
            let why = script.refuses.lock().unwrap().clone();
            return Err(BrainFailure::Unreachable(why));
        }
        let mut answer = Answer {
            text: String::new(),
            calls: Vec::new(),
            stop: StopReason::EndTurn,
            used: script.counts,
        };
        if request.notes() {
            let slow = script.slow_notes.lock().unwrap().take();
            if let Some((began, go_on)) = slow {
                began.send(()).unwrap();
                go_on.recv().unwrap();
            }
            if script.mute.load(Ordering::SeqCst) {
                return Err(BrainFailure::Protocol("not a word".to_owned()));
            }
            answer.text = "NOTES: the parser drops empty cells in src/table.rs.".to_owned();
            return Ok(answer);
        }
        on(Piece::Opened);
        let n = script.made.fetch_add(1, Ordering::SeqCst);
        if n >= script.calls.load(Ordering::SeqCst) {
            script.made.store(0, Ordering::SeqCst);
            answer.text = "It keeps them now.".to_owned();
            on(Piece::Text(&answer.text));
            return Ok(answer);
        }
        // Every third call writes, with the long text in what it is called with.
        let (name, arguments) = match n % 3 {
            2 => (
                WRITE,
                json!({ "path": n, "content": "새 줄\n".repeat(200) }),
            ),
            _ => (READ, json!({ "path": n })),
        };
        answer.calls.push(Call {
            name: name.to_owned(),
            arguments: arguments.as_object().cloned().unwrap(),
        });
        answer.stop = StopReason::ToolCall;
        Ok(answer)
    }

    fn reachable(&self) -> Result<(), BrainFailure> {
        match self.0.away.load(Ordering::SeqCst) {
            true => Err(BrainFailure::Unreachable("no route to it".to_owned())),
            false => Ok(()),
        }
    }

    fn address(&self) -> String {
        "scripted".to_owned()
    }

    fn window(&self) -> Option<u64> {
        self.0.states
    }
}

/// A conversation with a model that plays `script`.
pub struct Talk {
    pub folder: Folder,
    pub script: Arc<Script>,
    pub brain: LocalBrain,
    pub session: String,
    pub lease: String,
}

pub fn brain(folder: &Folder, script: &Arc<Script>) -> LocalBrain {
    let model = Box::new(Scripted(Arc::clone(script)));
    LocalBrain::with_model(folder.path(), "scripted", model).unwrap()
}

impl Talk {
    pub fn new(script: Script) -> Self {
        let (folder, script) = (Folder::new(), Arc::new(script));
        let brain = brain(&folder, &script);
        let (session, lease) = open(&brain, "desk-a");
        Self {
            folder,
            script,
            brain,
            session,
            lease,
        }
    }

    /// The desk starts again.
    pub fn again(mut self) -> Self {
        self.brain = brain(&self.folder, &self.script);
        self
    }

    /// A turn on `line` that makes `calls` calls, each answered with a page: everything it said.
    pub fn turn(&self, line: &str, calls: usize) -> Result<Vec<Value>, BrainFailure> {
        self.script.calls.store(calls, Ordering::SeqCst);
        self.begun(line, calls)
    }

    /// The same up to the answer to call `calls`, whatever the turn does after it.
    pub fn begun(&self, line: &str, calls: usize) -> Result<Vec<Value>, BrainFailure> {
        self.script.made.store(0, Ordering::SeqCst);
        let contract = Contract::new();
        let mut request = said(line, &self.lease);
        let tool = |name: &str| {
            let schema = json!({ "type": "object" });
            desk_brain::ToolDefinition {
                name: name.to_owned(),
                description: String::new(),
                schema: schema.as_object().cloned().unwrap(),
            }
        };
        request.tools = Some(vec![tool(READ), tool(WRITE)]);
        let now = self.script.now.lock().unwrap().clone();
        request.context = now.map(|now| TurnContext {
            facts: None,
            episodes: None,
            working: Some(WorkingContext {
                now,
                surfaces: None,
                commands: None,
            }),
            work: None,
        });
        let mut events = Vec::new();
        self.brain
            .create_turn(&self.session, &request, &mut |event| {
                let event = serde_json::to_value(event).unwrap();
                contract.check("TurnEvent", &event);
                events.push(event);
            })?;
        let turn = events[0]["turnId"].as_str().unwrap().to_owned();
        for n in 0..calls {
            let call = events.iter().rfind(|e| e["type"] == "tool.call").unwrap();
            let call = call["call"]["callId"].as_str().unwrap().to_owned();
            let (sent, more) = submit(
                &self.brain,
                &self.session,
                &turn,
                &self.lease,
                &call,
                json!(page(n)),
            );
            sent?;
            events.extend(more);
        }
        Ok(events)
    }

    /// The turn is over and nobody waits; whether the model wrote notes then.
    pub fn settle(&self) -> bool {
        self.brain.settle(&self.session).is_some()
    }

    /// The requests so far; the next call starts anew.
    pub fn asked(&self) -> Vec<Request> {
        std::mem::take(&mut *self.script.asked.lock().unwrap())
    }

    pub fn window(&self) -> Option<u64> {
        let session = self.brain.get_session(&self.session).unwrap();
        session.capabilities.unwrap().window
    }
}

pub fn page(n: usize) -> String {
    format!(
        "page {n}\n{}",
        format!("줄 {n}: fn cell_{n}() {{}}\n").repeat(70)
    )
}
