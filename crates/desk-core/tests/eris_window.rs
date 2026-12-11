//! A turn within its brain's window (ADR 0487): a command's answer past the turn's cap reaches the
//! brain cut at a line end, saying how much was left out and how to read it; a brain that states no
//! window keeps the usual 16,000-byte cap, and a shorter answer goes as it was.

mod common;
mod eris_brain;
mod support;

use std::sync::{Arc, Mutex};

use common::Echo;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, SessionCapabilities, ToolResultRequest, TurnEvent, TurnRequest, TurnStartedEvent,
};
use desk_brain_endue::HttpBrain;
use serde_json::{Value, json};
use support::*;

use eris_brain::*;

/// brain-echo for sessions and leases; its sessions state `window`. A turn calls
/// `example_mail_latest` once, keeps the result it is sent, then says it is done.
struct Windowed {
    inner: HttpBrain,
    window: Option<u64>,
    results: Mutex<Vec<ToolResultRequest>>,
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

impl Windowed {
    fn shown(&self, mut session: Session) -> Session {
        session.capabilities = Some(SessionCapabilities {
            images: None,
            window: self.window,
        });
        session
    }
}

impl Brain for Windowed {
    pass! {
        get_lease(session: &str) -> Lease;
        acquire_lease(session: &str, request: &LeaseAcquireRequest) -> Lease;
        renew_lease(session: &str, lease: &str, request: &LeaseRenewRequest) -> Lease;
        release_lease(session: &str, lease: &str) -> ();
    }
    fn create_session(&self, request: &CreateSessionRequest) -> Result<Session, BrainFailure> {
        self.inner.create_session(request).map(|s| self.shown(s))
    }
    fn get_session(&self, session: &str) -> Result<Session, BrainFailure> {
        self.inner.get_session(session).map(|s| self.shown(s))
    }
    fn create_turn(
        &self,
        _session: &str,
        _request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        on(TurnEvent::TurnStarted(TurnStartedEvent {
            r#type: Default::default(),
            turn_id: "turn1".to_owned(),
        }));
        ask_latest("turn1", 1, on);
        Ok(())
    }
    fn submit_tool_result(
        &self,
        _session: &str,
        turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.results.lock().unwrap().push(request.clone());
        on(event(turn, "text.delta", json!({ "text": "Read it." })));
        on(event(
            turn,
            "turn.completed",
            json!({ "stopReason": "end_turn" }),
        ));
        Ok(())
    }
}

/// What the brain was sent for one call answered with `result`, on a brain stating `window`.
fn sent(tag: &str, window: Option<u64>, result: Value) -> Value {
    let echo = Echo::start();
    let brain = Arc::new(Windowed {
        inner: HttpBrain::new(echo.url()).unwrap(),
        window,
        results: Mutex::default(),
    });
    let (core, deliveries) = core_remembering(brain.clone(), &home(tag));
    let turn = say(&core, "what is in the long mail?");
    let steps = play_with(&core, &deliveries, &turn, &json!({ "result": result }));
    assert_eq!(steps.last().unwrap()["kind"], "completed", "{steps:?}");
    let results = brain.results.lock().unwrap();
    assert_eq!(results.len(), 1);
    results[0].output.clone()
}

/// 600 numbered lines of 40 bytes each: 24,000 bytes.
fn long_text() -> String {
    (0..600)
        .map(|n| format!("line {n:03}: {}\n", "x".repeat(29)))
        .collect()
}

#[test]
fn a_long_answer_is_cut_on_a_line_and_says_what_is_left() {
    let text = long_text();
    let output = sent("eris-window-cut", Some(4096), Value::String(text.clone()));
    let said = output.as_str().expect("a cut answer is text");
    let (shown, tail) = said.rsplit_once('\n').unwrap();
    let shown = format!("{shown}\n");
    assert!(text.starts_with(&shown), "the start goes as it was");
    assert!(
        shown.len() <= 2_000,
        "a small window keeps the least cap: {}",
        shown.len()
    );
    assert!(shown.len() > 1_000, "{}", shown.len());
    assert_eq!(shown.len() % 40, 0, "cut at a line end");
    let left = text.len() - shown.len();
    assert!(tail.contains(&format!("{left} more bytes")), "{tail}");
    assert!(tail.contains("again"), "says how to read the rest: {tail}");
}

#[test]
fn a_brain_that_states_no_window_keeps_the_usual_cap() {
    let short: String = long_text()[..12_000].to_owned();
    let answer = json!({ "body": short });
    assert_eq!(sent("eris-window-none", None, answer.clone()), answer);

    let output = sent("eris-window-none-long", None, Value::String(long_text()));
    let said = output.as_str().unwrap();
    assert!(said.len() < 16_200 && said.len() > 15_000, "{}", said.len());
    assert!(
        said.contains("8000 more bytes"),
        "{}",
        &said[said.len() - 200..]
    );
}
