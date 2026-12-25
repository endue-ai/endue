//! Once a turn is over the brain may make what it keeps of the conversation shorter (ADR 1011): neither
//! the turn nor the next line waits for it, a turn that failed or ran beside another asks for nothing,
//! and the desk's log says what it took.

mod common;
mod eris_brain;
mod support;

use std::sync::atomic::Ordering;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use common::Echo;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest, TurnUsage,
};
use desk_core::Core;
use serde_json::{Value, json};
use support::*;

use eris_brain::*;

/// `Errands`, which keeps the conversation itself: it says which one it is asked to make shorter, and
/// is at it until it hears back.
struct Keeping {
    inner: Arc<Errands>,
    begins: Mutex<Sender<String>>,
    goes_on: Mutex<Receiver<()>>,
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

impl Brain for Keeping {
    pass! {
        create_session(request: &CreateSessionRequest) -> Session;
        get_session(session: &str) -> Session;
        get_lease(session: &str) -> Lease;
        acquire_lease(session: &str, request: &LeaseAcquireRequest) -> Lease;
        renew_lease(session: &str, lease: &str, request: &LeaseRenewRequest) -> Lease;
        release_lease(session: &str, lease: &str) -> ();
        create_turn(session: &str, request: &TurnRequest, on: &mut dyn FnMut(TurnEvent)) -> ();
        submit_tool_result(session: &str, turn: &str, request: &ToolResultRequest,
            on: &mut dyn FnMut(TurnEvent)) -> ();
    }
    fn settle(&self, session: &str) -> Option<TurnUsage> {
        let _ = self.begins.lock().unwrap().send(session.to_owned());
        self.goes_on.lock().unwrap().recv().ok()?;
        Some(TurnUsage {
            input: 21_000,
            output: 600,
            cached: None,
            about: None,
        })
    }
}

/// The brain, the conversations it is asked to make shorter, and what lets it go on.
fn keeping(errands: &Arc<Errands>) -> (Arc<Keeping>, Receiver<String>, Sender<()>) {
    let (begins, begun) = mpsc::channel();
    let (go_on, goes_on) = mpsc::channel();
    let brain = Arc::new(Keeping {
        inner: Arc::clone(errands),
        begins: Mutex::new(begins),
        goes_on: Mutex::new(goes_on),
    });
    (brain, begun, go_on)
}

fn next(begun: &Receiver<String>) -> String {
    begun
        .recv_timeout(Duration::from_secs(10))
        .expect("the brain is asked within 10 s")
}

/// What the log's channel `brain` says of `part`.
fn logged(core: &Core, part: &str) -> Vec<Value> {
    let params =
        json!({ "channel": "brain", "count": 1000, "scope": { "permission": "log:read" } });
    let tail = call(core, "desk", "log.tail", params).unwrap();
    let mut entries = tail["entries"].as_array().unwrap().clone();
    entries.retain(|entry| entry["fields"]["part"] == part);
    entries
}

fn last(steps: &[Value]) -> &str {
    steps.last().unwrap()["kind"].as_str().unwrap()
}

#[test]
fn neither_the_turn_nor_the_next_line_waits_for_it() {
    let echo = Echo::start();
    let errands = errands(&echo, 0);
    let (brain, begun, go_on) = keeping(&errands);
    let (core, deliveries) = core_on(brain, &home("eris-settle"));
    grant(&core, "desk", json!({ "permission": "log:read" }));

    let first = say(&core, "오늘 일정 뭐 있어?");
    assert_eq!(last(&play(&core, &deliveries, &first)), "completed");
    let session = next(&begun);
    // It is at it, and the person goes on in the same conversation.
    let second = say(&core, "내일은?");
    assert_eq!(last(&play(&core, &deliveries, &second)), "completed");
    let sessions = errands.sessions.lock().unwrap().clone();
    assert_eq!(sessions, [session.clone(), session.clone()]);
    assert!(logged(&core, "notes").is_empty());

    // What it took is in the log, for the turn it came after, with nothing of what was said.
    go_on.send(()).unwrap();
    let from = Instant::now();
    let mut told = Vec::new();
    while told.is_empty() && from.elapsed() < Duration::from_secs(10) {
        thread::sleep(Duration::from_millis(10));
        told = logged(&core, "notes");
        told.retain(|entry| entry["fields"]["input"].is_number());
    }
    let words = told[0]["message"].as_str().unwrap();
    assert!(
        words.ends_with("notes read 21000 tokens and wrote 600"),
        "{words}"
    );
    assert_eq!(told[0]["fields"]["turn"], first);
    assert!(!told[0].to_string().contains("일정"));
    assert_eq!(next(&begun), session, "the second turn's end asks too");
}

#[test]
fn a_turn_that_failed_asks_for_nothing() {
    let echo = Echo::start();
    let errands = errands(&echo, 0);
    let (brain, begun, _go_on) = keeping(&errands);
    let (core, deliveries) = core_on(brain, &home("eris-settle-failed"));
    errands.fails.store(true, Ordering::SeqCst);
    let failed = say(&core, "오늘 일정 뭐 있어?");
    assert_eq!(last(&play(&core, &deliveries, &failed)), "error");
    errands.fails.store(false, Ordering::SeqCst);
    let again = say(&core, "다시 말해 줘");
    assert_eq!(last(&play(&core, &deliveries, &again)), "completed");
    let session = errands.sessions.lock().unwrap().last().cloned();
    assert_eq!(Some(next(&begun)), session);
    let more = begun.recv_timeout(Duration::from_millis(200));
    assert!(more.is_err(), "{more:?}");
}

#[test]
fn a_line_beside_another_leaves_nothing_to_make_shorter() {
    let echo = Echo::start();
    let errands = errands(&echo, 1);
    let (brain, begun, _go_on) = keeping(&errands);
    let (core, deliveries) = core_on(brain, &home("eris-settle-lane"));
    let first = say(&core, "Check my latest mail");
    let held = wait_for(&deliveries, "cmd.invoked").data()["invocationId"].clone();
    // It runs in a session of its own, which goes with it.
    let second = say(&core, "What is new in the calendar?");
    assert_eq!(last(&play(&core, &deliveries, &second)), "completed");
    let more = begun.recv_timeout(Duration::from_millis(200));
    assert!(more.is_err(), "{more:?}");

    let answer = json!({ "invocationId": held, "result": { "messages": [] } });
    call(&core, MAIL, "cmd.answer", answer).unwrap();
    let sessions = errands.sessions.lock().unwrap().clone();
    assert_ne!(sessions[0], sessions[1]);
    assert_eq!(next(&begun), sessions[0], "{first} ends in the desk's own");
}
