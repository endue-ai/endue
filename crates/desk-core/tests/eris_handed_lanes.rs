//! Turns handed to the next brain (ADR 0794). The talk brain answers in words only (endue AI's Eris
//! runs none of the desk's tools), so a turn that offers them goes straight to the brain after it,
//! without asking the talk brain first. There it runs as on any brain (ADR 0727): while one turn
//! holds the session (here, waiting on a tool the app has not answered), the next runs on a lane
//! of its own and ends first. Before, every handed turn queued on the one session.

mod common;
mod eris_brain;
mod support;

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::Receiver;
use std::time::Duration;

use common::Echo;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;
use desk_core::{Brains, Core, Delivery};
use serde_json::json;
use support::*;

use eris_brain::*;

/// A brain in words only: it takes sessions and refuses every turn that offers tools, counting
/// the turns it was asked.
struct Words {
    inner: HttpBrain,
    asked: AtomicUsize,
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

impl Brain for Words {
    pass! {
        create_session(request: &CreateSessionRequest) -> Session;
        get_session(session: &str) -> Session;
        get_lease(session: &str) -> Lease;
        acquire_lease(session: &str, request: &LeaseAcquireRequest) -> Lease;
        renew_lease(session: &str, lease: &str, request: &LeaseRenewRequest) -> Lease;
        release_lease(session: &str, lease: &str) -> ();
        list_spaces() -> desk_brain::SpaceList;
    }
    fn create_turn(
        &self,
        session: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.asked.fetch_add(1, Ordering::SeqCst);
        if request.tools.is_some() {
            return Err(BrainFailure::Unreachable(
                "does not run the desk's tools".to_owned(),
            ));
        }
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

/// The next cmd.invoked's invocation id, unanswered.
fn invoked(deliveries: &Receiver<Delivery>) -> String {
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("a delivery within 10 s");
        let seen = serde_json::to_value(&delivery.event).unwrap();
        if seen["event"] == "cmd.invoked" {
            return seen["data"]["invocationId"].as_str().unwrap().to_owned();
        }
    }
}

/// Wait for turn `turn`'s completed or error, and return its kind.
fn ended(deliveries: &Receiver<Delivery>, turn: &str) -> String {
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("a delivery within 10 s");
        let seen = serde_json::to_value(&delivery.event).unwrap();
        let data = &seen["data"];
        if seen["event"] == "brain.turn" && data["turnId"] == turn {
            let kind = data["kind"].as_str().unwrap();
            if kind == "completed" || kind == "error" {
                return kind.to_owned();
            }
        }
    }
}

fn answer(core: &Core, invocation: &str) {
    let messages = json!({ "messages": [{ "subject": "Lunch?" }] });
    let answered = json!({ "invocationId": invocation, "result": messages });
    call(core, MAIL, "cmd.answer", answered).unwrap();
}

/// The desk's log lines on channel `brain`.
fn brain_log(core: &Core) -> Vec<String> {
    grant(core, "desk", json!({ "permission": "log:read" }));
    let params =
        json!({ "channel": "brain", "count": 1000, "scope": { "permission": "log:read" } });
    let tail = call(core, "desk", "log.tail", params).unwrap();
    tail["entries"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["message"].as_str().unwrap_or_default().to_owned())
        .collect()
}

#[test]
fn a_turn_handed_to_the_work_brain_runs_beside_one_that_waits() {
    let echo = Echo::start();
    let home = home("eris-handed-lanes");
    let words = Arc::new(Words {
        inner: HttpBrain::new(echo.url()).unwrap(),
        asked: AtomicUsize::new(0),
    });
    let work = errands(&echo, 1);
    let brains = Brains::default()
        .with_endue_words(words.clone())
        .with_codex(work.clone());
    let (core, deliveries) = core_choosing(brains, &home);

    let first = say(&core, "Check my latest mail");
    // The first turn's call waits: the mail app has not answered it.
    let held = invoked(&deliveries);
    let second = say(&core, "What is new in the calendar?");
    let steps = play(&core, &deliveries, &second);
    assert_eq!(steps.last().unwrap()["kind"], "completed");

    // Neither turn asked the brain in words only: both went straight to the work brain.
    assert_eq!(words.asked.load(Ordering::SeqCst), 0);
    // The second ran in a session of its own, having read what was said before it.
    let sessions = work.sessions.lock().unwrap().clone();
    assert_eq!(sessions.len(), 2);
    assert_ne!(sessions[0], sessions[1], "a lane of its own");
    let asked = work.asked.lock().unwrap().clone();
    let message = serde_json::to_string(&asked[1].message).unwrap();
    assert!(message.contains("in a session of its own"), "{message}");
    assert!(message.contains("Check my latest mail"), "{message}");

    // The first ends once its tool answers, a moment later.
    std::thread::sleep(std::time::Duration::from_millis(60));
    answer(&core, &held);
    assert_eq!(ended(&deliveries, &first), "completed");

    // The log says where each turn went and how long its parts took, never the line.
    let log = brain_log(&core);
    let handed = log.iter().filter(|m| m.contains("goes to codex")).count();
    assert_eq!(handed, 2, "{log:?}");
    assert!(log.iter().any(|m| m.contains("tools took")), "{log:?}");
    assert!(
        !log.iter().any(|m| m.contains("could not be reached")),
        "{log:?}"
    );
    assert!(!log.iter().any(|m| m.contains("latest mail")), "{log:?}");
}

#[test]
fn a_turn_handed_over_while_the_work_brain_is_busy_runs_on_a_lane() {
    // The talk brain is out of reach mid-turn (not in words only): the turn falls to the next
    // brain, and there too it runs beside a turn that holds the session.
    let echo = Echo::start();
    let home = home("eris-fallen-lanes");
    let away = Arc::new(Words {
        inner: HttpBrain::new(echo.url()).unwrap(),
        asked: AtomicUsize::new(0),
    });
    let work = errands(&echo, 1);
    let brains = Brains::default()
        .with_endue(away.clone())
        .with_codex(work.clone());
    let (core, deliveries) = core_choosing(brains, &home);

    let first = say(&core, "Check my latest mail");
    let held = invoked(&deliveries);
    let second = say(&core, "What is new in the calendar?");
    let steps = play(&core, &deliveries, &second);
    assert_eq!(steps.last().unwrap()["kind"], "completed");
    // Each turn asked the talk brain first, then fell to the work brain.
    assert_eq!(away.asked.load(Ordering::SeqCst), 2);
    let sessions = work.sessions.lock().unwrap().clone();
    assert_eq!(sessions.len(), 2);
    assert_ne!(sessions[0], sessions[1], "a lane of its own");

    answer(&core, &held);
    assert_eq!(ended(&deliveries, &first), "completed");
}
