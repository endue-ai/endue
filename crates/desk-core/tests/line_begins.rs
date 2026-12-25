//! A line begins, said or typed (ADR 0982): brain.foresee without words has Eris's brain and, where
//! any language was scored, the decision model open a connection. It answers at once, whatever either
//! of them does, asks neither anything and tells the runtime nothing. Only the runtime says so, and
//! the decision model hears of it only where it would be asked about the line.

mod common;
mod quick_desk;
mod support;

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use common::Echo;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;
use desk_core::{Core, Delivery};
use desk_intent::fake::FakeDecisions;
use desk_intent::{Decision, Thresholds};
use quick_desk::*;
use serde_json::json;
use support::*;

const LINE: &str = "kill the wifi for a bit";

/// brain-echo, keeping how often a line for it began and how often it was asked; `ready` takes
/// `slow`, as opening a connection from far away does.
struct Readied {
    inner: HttpBrain,
    slow: Duration,
    readied: AtomicUsize,
    turns: Mutex<Vec<String>>,
}

impl Readied {
    fn on(echo: &Echo, slow: Duration) -> Arc<Self> {
        Arc::new(Self {
            inner: HttpBrain::new(echo.url()).unwrap(),
            slow,
            readied: AtomicUsize::new(0),
            turns: Mutex::default(),
        })
    }

    fn readied(&self) -> usize {
        self.readied.load(Ordering::SeqCst)
    }

    fn turns(&self) -> usize {
        self.turns.lock().unwrap().len()
    }
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

impl Brain for Readied {
    pass! {
        create_session(request: &CreateSessionRequest) -> Session;
        get_session(session: &str) -> Session;
        get_lease(session: &str) -> Lease;
        acquire_lease(session: &str, request: &LeaseAcquireRequest) -> Lease;
        renew_lease(session: &str, lease: &str, request: &LeaseRenewRequest) -> Lease;
        release_lease(session: &str, lease: &str) -> ();
    }

    fn ready(&self) {
        std::thread::sleep(self.slow);
        self.readied.fetch_add(1, Ordering::SeqCst);
    }

    fn create_turn(
        &self,
        session: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.turns.lock().unwrap().push(session.to_owned());
        self.inner.create_turn(session, request, on)
    }

    fn submit_tool_result(
        &self,
        session: &str,
        turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.inner.submit_tool_result(session, turn, request, on)
    }
}

/// A sure answer, so that what the model is asked runs.
fn decisions() -> Arc<FakeDecisions> {
    let answers = [("action", "system.wifi", 0.95), ("on", "off", 0.93)];
    Arc::new(FakeDecisions::answering(Decision::picked(MODEL, &answers)))
}

/// Languages the model was asked in and never sure enough: the state the repository ships in.
fn unscored() -> Thresholds {
    let langs = ["en", "ko"].map(|lang| (lang.to_owned(), None));
    Thresholds(BTreeMap::from(langs))
}

/// The person begins a line: what the core answers, and how long that took.
fn begins(core: &Core) -> (bool, Duration) {
    let started = Instant::now();
    let answer = call(core, "desk", "brain.foresee", json!({})).unwrap();
    (answer["asked"].as_bool().unwrap(), started.elapsed())
}

/// Wait until `is` holds, 5 s at most.
fn soon(is: impl Fn() -> bool) -> bool {
    let until = Instant::now() + Duration::from_secs(5);
    while Instant::now() < until {
        if is() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    false
}

/// Whether the runtime was told anything about a line.
fn told(deliveries: &Receiver<Delivery>) -> bool {
    drain(deliveries)
        .iter()
        .any(|d| d.name() == "brain.foreseen")
}

#[test]
fn a_line_that_begins_readies_whom_it_will_be_asked_of_and_asks_nobody() {
    let echo = Echo::start();
    let (brain, model) = (Readied::on(&echo, Duration::ZERO), decisions());
    let at = home("begins-both");
    let (core, deliveries) = desk_with(&at, brain.clone(), Some(model.clone()), false, |c| c);
    assert!(!begins(&core).0, "no words were asked about");
    assert!(soon(|| brain.readied() == 1 && model.readied() == 1));
    assert_eq!((brain.turns(), model.asked().len()), (0, 0));
    assert!(!told(&deliveries));
    // The line it began is asked about as any other, and readies nobody again.
    let read = json!({ "text": LINE });
    assert_eq!(
        call(&core, "desk", "brain.foresee", read).unwrap()["asked"],
        true
    );
    let turn = say(&core, &deliveries, LINE, None);
    assert_eq!(
        turn.invoked,
        vec![(format!("{SYSTEM}.wifi"), json!({ "on": false }))]
    );
    assert_eq!(
        (brain.readied(), model.readied(), model.asked().len()),
        (1, 1, 1)
    );
}

#[test]
fn nobody_waits_for_a_connection_that_is_slow_to_open() {
    let echo = Echo::start();
    let slow = Duration::from_millis(1_500);
    let (brain, model) = (Readied::on(&echo, slow), decisions());
    let at = home("begins-slow");
    let (core, deliveries) = desk_with(&at, brain.clone(), Some(model.clone()), false, |c| c);
    let started = Instant::now();
    for _ in 0..3 {
        let (_, took) = begins(&core);
        assert!(took < Duration::from_millis(500), "{took:?}");
    }
    // The decision model is not held up by the brain, nor is the line itself.
    assert!(soon(|| model.readied() == 3));
    assert!(say(&core, &deliveries, LINE, None).completed);
    assert!(started.elapsed() < slow, "{:?}", started.elapsed());
    assert_eq!(brain.readied(), 0);
    assert!(soon(|| brain.readied() == 3));
}

#[test]
fn a_decision_model_that_would_not_be_asked_is_left_alone() {
    let echo = Echo::start();
    let brain = Readied::on(&echo, Duration::ZERO);
    let (lines, controls) = (decisions(), decisions());
    // No language scored, for lines or for controls: the brain alone.
    let none = Arc::clone(&lines);
    let tune = move |core: Core| {
        core.with_decisions(none, unscored())
            .with_control_thresholds(unscored())
    };
    let (core, _) = desk_with(&home("begins-unscored"), brain.clone(), None, false, tune);
    begins(&core);
    assert!(soon(|| brain.readied() == 1));
    // Controls alone scored: a step of hers will ask it.
    let some = Arc::clone(&controls);
    let tune = move |core: Core| {
        core.with_decisions(some, unscored())
            .with_control_thresholds(thresholds())
    };
    let (core, _) = desk_with(&home("begins-controls"), brain.clone(), None, false, tune);
    begins(&core);
    assert!(soon(|| controls.readied() == 1));
    assert_eq!(lines.readied(), 0);
}

#[test]
fn another_brain_tells_the_decision_model_only_where_the_person_lets_it() {
    let echo = Echo::start();
    let model = decisions();
    let (core, _) = desk_beside("begins-beside", &echo, Arc::clone(&model));
    begins(&core);
    set_desk(&core, "brain.endue-decisions", json!(true));
    begins(&core);
    assert!(soon(|| model.readied() == 1));
    set_desk(&core, "brain.local-only", json!(true));
    begins(&core);
    std::thread::sleep(Duration::from_millis(100));
    assert_eq!(model.readied(), 1, "nothing leaves under local-only");
}

#[test]
fn only_the_runtime_begins_a_line_and_words_that_are_none_begin_none() {
    let echo = Echo::start();
    let (brain, model) = (Readied::on(&echo, Duration::ZERO), decisions());
    let at = home("begins-who");
    let (core, _) = desk_with(&at, brain.clone(), Some(model.clone()), false, |c| c);
    for caller in [SYSTEM, "agent:eris", "endue.eris"] {
        let denied = call(&core, caller, "brain.foresee", json!({})).unwrap_err();
        assert_eq!(
            denied.code,
            desk_bridge::ErrorCode::PermissionDenied,
            "{caller}"
        );
    }
    for nothing in ["", "  ", "…", "?!"] {
        let read = json!({ "text": nothing });
        assert_eq!(
            call(&core, "desk", "brain.foresee", read).unwrap()["asked"],
            false
        );
    }
    std::thread::sleep(Duration::from_millis(100));
    assert_eq!((brain.readied(), model.readied()), (0, 0));
}

#[test]
fn a_desk_without_a_brain_or_a_decision_model_takes_it_as_well() {
    let bare = Core::new(roots(&home("begins-bare")));
    assert!(!begins(&bare).0);
    let echo = Echo::start();
    let brain = Readied::on(&echo, Duration::ZERO);
    let (core, _) = desk_with(&home("begins-plain"), brain.clone(), None, false, |c| c);
    begins(&core);
    assert!(soon(|| brain.readied() == 1));
}
