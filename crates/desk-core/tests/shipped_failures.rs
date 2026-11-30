//! What the desk does at moments where its code used to panic (#914).

mod support;

use std::fs;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, SpaceList, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_core::{BrainOptions, Brains, Core};
use serde_json::json;
use support::*;

/// A brain that can be reached the first `answers` times the desk looks, and never after. It is
/// gone before it can take a turn.
struct Leaving {
    answers: usize,
    looks: AtomicUsize,
}

impl Leaving {
    fn after(answers: usize) -> Arc<Self> {
        let looks = AtomicUsize::new(0);
        Arc::new(Self { answers, looks })
    }
}

fn gone<T>() -> Result<T, BrainFailure> {
    Err(BrainFailure::Unreachable("gone".to_owned()))
}

impl Brain for Leaving {
    fn create_session(&self, _: &CreateSessionRequest) -> Result<Session, BrainFailure> {
        gone()
    }
    fn get_session(&self, _: &str) -> Result<Session, BrainFailure> {
        gone()
    }
    fn create_turn(
        &self,
        _: &str,
        _: &TurnRequest,
        _: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        gone()
    }
    fn submit_tool_result(
        &self,
        _: &str,
        _: &str,
        _: &ToolResultRequest,
        _: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        gone()
    }
    fn get_lease(&self, _: &str) -> Result<Lease, BrainFailure> {
        gone()
    }
    fn acquire_lease(&self, _: &str, _: &LeaseAcquireRequest) -> Result<Lease, BrainFailure> {
        gone()
    }
    fn renew_lease(&self, _: &str, _: &str, _: &LeaseRenewRequest) -> Result<Lease, BrainFailure> {
        gone()
    }
    fn release_lease(&self, _: &str, _: &str) -> Result<(), BrainFailure> {
        gone()
    }
    fn list_spaces(&self) -> Result<SpaceList, BrainFailure> {
        if self.looks.fetch_add(1, Ordering::SeqCst) < self.answers {
            return Ok(SpaceList { items: Vec::new() });
        }
        gone()
    }
}

/// The chosen brain is gone, and the one that can stand in for it answers some looks and then goes
/// away too. Whichever look is its last, the turn says that no brain answers, and ends.
#[test]
fn a_stand_in_that_goes_away_between_two_looks_does_not_lose_the_turn() {
    for answers in 0..=3 {
        let home = home("leaving-stand-in");
        let options = BrainOptions {
            retry: Duration::from_millis(10),
            give_up: Duration::from_millis(30),
            ..BrainOptions::default()
        };
        let brains = Brains::default()
            .with_endue(Leaving::after(0))
            .with_claude(Leaving::after(answers))
            .with_options(options);
        let core = Arc::new(Core::new(roots(&home)).with_brains(brains));
        core.route_tools();
        grant(&core, "desk", json!({ "permission": "brain:converse" }));
        let deliveries = core.events().subscribe_addressed();
        let params = json!({ "text": "hi", "scope": { "permission": "brain:converse" } });
        let said = call(&core, "desk", "brain.say", params).unwrap();

        let mut seen = Vec::new();
        while !seen.contains(&json!(["error", "no_brain"])) {
            let delivery = deliveries
                .recv_timeout(Duration::from_secs(5))
                .unwrap_or_else(|_| {
                    panic!("{answers} looks: the turn never ended, after {seen:?}")
                });
            let event = serde_json::to_value(&delivery.event).unwrap();
            if event["event"] == "brain.turn" && event["data"]["turnId"] == said["turnId"] {
                seen.push(json!([event["data"]["kind"], event["data"]["reason"]]));
            }
        }
        let expected = [json!(["offline", "no_brain"]), json!(["error", "no_brain"])];
        assert_eq!(seen, expected, "{answers} looks");
        let _ = fs::remove_dir_all(&home);
    }
}
