//! A brain that answers with the calls and words of a script, every call of an answer at once:
//! brain-echo for sessions and leases. It is not a test file itself.
#![allow(dead_code)]

use std::sync::{Arc, Mutex};

use desk_brain::{
    Brain, BrainErrorCode, BrainFailure, Closes, CreateSessionRequest, Lease, LeaseAcquireRequest,
    LeaseRenewRequest, Session, StopReason, TextDeltaEvent, ToolCall, ToolCallEvent,
    ToolResultRequest, TurnCompletedEvent, TurnEvent, TurnRequest, TurnStartedEvent,
};
use desk_brain_endue::HttpBrain;
use desk_core::CHECK_LINE;
use serde_json::{Value, json};

use super::common::Echo;

const TURN: &str = "turn1";

/// The calls of one answer: each tool with its arguments. `SAYS` is words of the answer, no call.
pub type Calls = Vec<(&'static str, Value)>;
pub const SAYS: &str = "says";

/// brain-echo, except that its turn asks for every call of an answer of `script` at once and, once
/// every result of it is in, for those of the next; after the last it says so. An answer of words alone
/// ends the turn, and the desk's check of it (ADR 0671) goes on with the next. It keeps the turn's
/// request and the results, in the order they came.
pub struct Fan {
    inner: HttpBrain,
    script: Vec<Calls>,
    at: Mutex<At>,
    closes: Closes,
    ends: Ends,
    pub asked: Mutex<Vec<TurnRequest>>,
    pub results: Mutex<Vec<(String, Value)>>,
    /// The words turns ended with, each with the call it came with and that call's result.
    pub ended: Mutex<Vec<(String, Value, String)>>,
}

/// Where the brain is in its script.
#[derive(Default)]
struct At {
    /// The answer that comes next.
    next: usize,
    /// The calls it made, and those of them that wait for their results.
    made: usize,
    left: usize,
}

/// Whether the brain ends a turn with the words given with a call of it (ADR 0991, ADR 0993).
#[derive(Clone, Copy, PartialEq)]
pub enum Ends {
    /// It keeps none when it comes to it, whatever it said.
    Not,
    With,
    /// Once it has its lease again, which ran out while the call ran.
    Again,
    /// It cannot: it refuses each time.
    Refuses,
}

fn refused(code: BrainErrorCode) -> BrainFailure {
    let error = json!({ "code": code, "message": "no" });
    let error = serde_json::from_value(error).unwrap();
    BrainFailure::Refused { status: 409, error }
}

fn says(on: &mut dyn FnMut(TurnEvent), text: &str) {
    on(TurnEvent::TextDelta(TextDeltaEvent {
        r#type: Default::default(),
        turn_id: TURN.to_owned(),
        text: text.to_owned(),
    }));
}

impl Fan {
    /// The next answer of the script, or that all is done.
    fn answer(&self, on: &mut dyn FnMut(TurnEvent)) {
        let mut at = self.at.lock().unwrap();
        let Some(calls) = self.script.get(at.next) else {
            says(on, "All done.");
            completed(on, StopReason::EndTurn);
            return;
        };
        at.next += 1;
        for (name, arguments) in calls {
            if *name == SAYS {
                says(on, arguments.as_str().unwrap());
                continue;
            }
            (at.made, at.left) = (at.made + 1, at.left + 1);
            let call = ToolCall {
                call_id: format!("call{}", at.made),
                name: (*name).to_owned(),
                arguments: arguments.as_object().cloned().unwrap(),
                agent_id: None,
            };
            on(TurnEvent::ToolCall(ToolCallEvent {
                r#type: Default::default(),
                turn_id: TURN.to_owned(),
                call,
            }));
        }
        let why = match at.left {
            0 => StopReason::EndTurn,
            _ => StopReason::ToolCall,
        };
        completed(on, why);
    }
}

impl Brain for Fan {
    fn create_session(&self, request: &CreateSessionRequest) -> Result<Session, BrainFailure> {
        self.inner.create_session(request)
    }
    fn get_session(&self, session: &str) -> Result<Session, BrainFailure> {
        self.inner.get_session(session)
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

    fn create_turn(
        &self,
        _session: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.asked.lock().unwrap().push(request.clone());
        let started = TurnStartedEvent {
            r#type: Default::default(),
            turn_id: TURN.to_owned(),
        };
        on(TurnEvent::TurnStarted(started));
        let mut texts = request
            .message
            .content
            .iter()
            .map(|part| part.text.as_str());
        if !texts.any(|text| text == CHECK_LINE) {
            *self.at.lock().unwrap() = At::default();
        }
        self.answer(on);
        Ok(())
    }

    fn submit_tool_result(
        &self,
        _session: &str,
        _turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        let result = (request.call_id.clone(), request.output.clone());
        self.results.lock().unwrap().push(result);
        let left = {
            let mut at = self.at.lock().unwrap();
            at.left -= 1;
            at.left
        };
        if left == 0 {
            self.answer(on);
        } else {
            completed(on, StopReason::ToolCall);
        }
        Ok(())
    }

    fn closes(&self) -> Closes {
        self.closes
    }

    fn end_turn(
        &self,
        _session: &str,
        _turn: &str,
        request: &ToolResultRequest,
        words: &str,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<bool, BrainFailure> {
        let mut ended = self.ended.lock().unwrap();
        let (call, output) = (request.call_id.clone(), request.output.clone());
        ended.push((call, output, words.to_owned()));
        match self.ends {
            Ends::Not => return Ok(false),
            Ends::Again if ended.len() == 1 => return Err(refused(BrainErrorCode::LeaseExpired)),
            Ends::Refuses => return Err(refused(BrainErrorCode::Internal)),
            Ends::Again | Ends::With => {}
        }
        says(on, words);
        completed(on, StopReason::EndTurn);
        Ok(true)
    }
}

fn completed(on: &mut dyn FnMut(TurnEvent), stop_reason: StopReason) {
    let done = TurnCompletedEvent {
        r#type: Default::default(),
        turn_id: TURN.to_owned(),
        stop_reason,
        usage: None,
    };
    on(TurnEvent::TurnCompleted(done));
}

/// A brain whose turn makes the calls of `script` in one answer.
pub fn fan(echo: &Echo, script: Calls) -> Arc<Fan> {
    fan_out(echo, vec![script])
}

/// A brain whose turn answers once for each of `script`.
pub fn fan_out(echo: &Echo, script: Vec<Calls>) -> Arc<Fan> {
    fan_that(echo, script, Closes::Never, Ends::Not)
}

/// `fan_out`, of a brain that gives closing words with the calls of `closes`, and ends turns as `ends`
/// says.
pub fn fan_that(echo: &Echo, script: Vec<Calls>, closes: Closes, ends: Ends) -> Arc<Fan> {
    Arc::new(Fan {
        inner: HttpBrain::new(echo.url()).unwrap(),
        script,
        at: Mutex::default(),
        closes,
        ends,
        asked: Mutex::default(),
        results: Mutex::default(),
        ended: Mutex::default(),
    })
}
