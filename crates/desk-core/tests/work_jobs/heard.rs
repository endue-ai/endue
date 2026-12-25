//! Any brain, with everything that passes between it and the desk kept in order: what a real one was
//! told and did is read again after the run.

use std::sync::{Arc, Mutex};

use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use serde_json::{Value, json};

pub struct Heard {
    inner: Arc<dyn Brain>,
    all: Mutex<Vec<Value>>,
}

impl Heard {
    pub fn new(inner: Arc<dyn Brain>) -> Arc<Self> {
        Arc::new(Self {
            inner,
            all: Mutex::default(),
        })
    }

    /// Everything so far: `asked` (a line, with the tools' names), `call`, `result` and `said`.
    pub fn all(&self) -> Vec<Value> {
        self.all.lock().unwrap().clone()
    }

    /// The names of the tools it called, in order.
    pub fn used(&self) -> Vec<String> {
        let all = self.all();
        let calls = all.iter().filter_map(|one| one["call"]["name"].as_str());
        calls.map(str::to_owned).collect()
    }

    fn keep(&self, one: Value) {
        self.all.lock().unwrap().push(one);
    }

    fn hear(&self, event: &TurnEvent) {
        match event {
            TurnEvent::ToolCall(call) => {
                let call = &call.call;
                self.keep(json!({ "call": { "name": call.name, "arguments": call.arguments } }));
            }
            TurnEvent::TextDelta(delta) => {
                let mut all = self.all.lock().unwrap();
                match all.last_mut().and_then(|last| last.get_mut("said")) {
                    Some(Value::String(said)) => said.push_str(&delta.text),
                    _ => all.push(json!({ "said": delta.text })),
                }
            }
            TurnEvent::TurnCompleted(done) => {
                if let Some(usage) = &done.usage {
                    self.keep(json!({ "took": usage }));
                }
            }
            _ => {}
        }
    }
}

impl Brain for Heard {
    fn create_session(&self, request: &CreateSessionRequest) -> Result<Session, BrainFailure> {
        self.inner.create_session(request)
    }

    fn get_session(&self, session: &str) -> Result<Session, BrainFailure> {
        self.inner.get_session(session)
    }

    fn create_turn(
        &self,
        session: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        let line: Vec<&str> = (request.message.content.iter())
            .map(|part| part.text.as_str())
            .collect();
        let tools = request.tools.iter().flatten();
        let tools: Vec<&str> = tools.map(|tool| tool.name.as_str()).collect();
        let work = request.context.as_ref().and_then(|c| c.work.as_ref());
        self.keep(json!({ "asked": line.join("\n"), "tools": tools, "work": work }));
        self.inner.create_turn(session, request, &mut |event| {
            self.hear(&event);
            on(event);
        })
    }

    fn submit_tool_result(
        &self,
        session: &str,
        turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.keep(json!({ "result": request.output, "failed": request.is_error == Some(true) }));
        self.inner
            .submit_tool_result(session, turn, request, &mut |event| {
                self.hear(&event);
                on(event);
            })
    }

    fn get_lease(&self, session: &str) -> Result<Lease, BrainFailure> {
        self.inner.get_lease(session)
    }

    fn acquire_lease(
        &self,
        session: &str,
        request: &LeaseAcquireRequest,
    ) -> Result<Lease, BrainFailure> {
        self.inner.acquire_lease(session, request)
    }

    fn renew_lease(
        &self,
        session: &str,
        lease: &str,
        request: &LeaseRenewRequest,
    ) -> Result<Lease, BrainFailure> {
        self.inner.renew_lease(session, lease, request)
    }

    fn release_lease(&self, session: &str, lease: &str) -> Result<(), BrainFailure> {
        self.inner.release_lease(session, lease)
    }
}
