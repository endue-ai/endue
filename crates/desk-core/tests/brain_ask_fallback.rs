//! brain.ask when its brain cannot answer (ADR 0405): the ask goes to the next brain in the desk's
//! order, and an ask no brain answers says `offline` once and ends with `no_brain`.

mod common;
mod support;

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use common::{Echo, free_port};
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;
use desk_core::{BrainOptions, Brains, Core};
use serde_json::{Value, json};
use support::*;

/// brain-echo, counting its turns; one that is `away` takes sessions and no turn, as a brain that
/// keeps its sessions on this computer does while its model is out of reach.
struct Counted {
    inner: HttpBrain,
    away: bool,
    turns: AtomicUsize,
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

impl Brain for Counted {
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
        self.turns.fetch_add(1, Ordering::SeqCst);
        match self.away {
            true => Err(BrainFailure::Unreachable("away".to_owned())),
            false => self.inner.create_turn(session, request, on),
        }
    }
    fn submit_tool_result(
        &self,
        _: &str,
        _: &str,
        _: &ToolResultRequest,
        _: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        unreachable!("the core runs no tool of an ask")
    }
}

fn counted(url: &str, away: bool) -> Arc<Counted> {
    Arc::new(Counted {
        inner: HttpBrain::new(url).unwrap(),
        away,
        turns: AtomicUsize::new(0),
    })
}

/// Ask on `brains` and gather the turn's brain.turn data, up to its completed or error.
fn asked(name: &str, brains: Brains) -> Vec<Value> {
    let options = BrainOptions {
        ttl_seconds: 3600,
        retry: Duration::from_millis(20),
        max_retry: Duration::from_millis(20),
        give_up: Duration::from_millis(100),
        ..BrainOptions::default()
    };
    let core = Core::new(roots(&home(name))).with_brains(brains.with_options(options));
    grant(&core, "desk", json!({ "permission": "brain:ask" }));
    let deliveries = core.events().subscribe_addressed();
    let params = json!({
        "prompt": "amber terminal at night",
        "tool": { "name": "propose_theme", "description": "A theme.", "schema": { "type": "object" } },
        "scope": { "permission": "brain:ask" },
    });
    let turn = call(&core, "desk", "brain.ask", params).unwrap()["turnId"].clone();
    let mut seen = Vec::new();
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .unwrap_or_else(|_| panic!("no brain.turn within 10 s; saw {seen:?}"));
        let event = serde_json::to_value(&delivery.event).unwrap();
        if event["event"] != "brain.turn" || event["data"]["turnId"] != turn {
            continue;
        }
        seen.push(event["data"].clone());
        assert!(seen.len() < 100, "the ask does not end; saw {seen:?}");
        if ["completed", "error"].contains(&event["data"]["kind"].as_str().unwrap()) {
            return seen;
        }
    }
}

#[test]
fn an_ask_its_brain_cannot_answer_goes_to_the_next_one() {
    let echo = Echo::start();
    let (endue, claude) = (counted(echo.url(), true), counted(echo.url(), false));
    let brains = Brains::default()
        .with_endue(endue.clone())
        .with_claude(claude.clone());
    let seen = asked("brain-ask-next", brains);
    assert_eq!(seen[0]["kind"], "started", "{seen:?}");
    let done = seen.last().unwrap();
    assert_eq!(done["kind"], "completed", "{seen:?}");
    assert_eq!(done["structured"]["name"], "Amber Night Terminal");
    let turns = |brain: &Counted| brain.turns.load(Ordering::SeqCst);
    assert_eq!((turns(&endue), turns(&claude)), (1, 1));
}

#[test]
fn an_ask_no_brain_answers_says_so_once_and_ends() {
    let echo = Echo::start();
    let gone = HttpBrain::new(&format!("http://127.0.0.1:{}/v0", free_port())).unwrap();
    let brains = Brains::default()
        .with_endue(counted(echo.url(), true))
        .with_claude(Arc::new(gone));
    let seen = asked("brain-ask-none", brains);
    let said: Vec<_> = seen
        .iter()
        .map(|data| (&data["kind"], &data["reason"]))
        .collect();
    let no_brain = json!("no_brain");
    assert_eq!(
        said,
        [(&json!("offline"), &no_brain), (&json!("error"), &no_brain)]
    );
}
