//! A routine turned on or paused, run now and deleted (ADR 0753).

use std::sync::Arc;

use desk_platform::fake::FakePlatform;
use desk_platform::{ErrorKind, Platform, RoutineRun, Tokens};
use serde_json::json;

struct Token;

impl Tokens for Token {
    fn token(&self) -> Option<String> {
        Some("token-1".into())
    }

    fn refresh(&self, _: &str) -> Option<String> {
        None
    }
}

/// A recurring schedule and a one-time one, for one agent.
fn seeded(fake: &FakePlatform) -> (String, String) {
    let mut state = fake.state();
    let agent = state.add_agent("Fixture", "Reports");
    let daily = state.add_routine(json!({
        "agent_id": agent, "name": "Morning report", "prompt": "PROMPT-SECRET",
        "cron_expr": "0 9 * * 1-5", "timezone": "Asia/Seoul", "schedule": "recurring"
    }));
    let once = state.add_routine(json!({
        "agent_id": agent, "name": "Remind me", "schedule": "one_time", "cron_expr": null,
        "fire_at": "2026-12-20T09:00:00Z"
    }));
    (daily, once)
}

#[test]
fn a_routine_is_paused_and_turned_on_again() {
    let fake = FakePlatform::start();
    let (daily, _) = seeded(&fake);
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let paused = platform.set_routine(&daily, false).unwrap();
    assert!(!paused.enabled);
    assert_eq!(paused.name, "Morning report");
    assert!(!format!("{paused:?}").contains("PROMPT-SECRET"));
    let seen = fake.seen();
    let patch = seen.last().unwrap();
    assert_eq!(patch.method, "PATCH");
    assert_eq!(patch.path, format!("/api/v1/ai/routines/{daily}"));
    assert_eq!(patch.body, json!({ "status": "paused" }));
    assert!(platform.set_routine(&daily, true).unwrap().enabled);
    assert_eq!(fake.state().routines[0]["status"], "active");
}

#[test]
fn run_now_starts_one_run_and_says_why_it_would_not() {
    let fake = FakePlatform::start();
    let (daily, once) = seeded(&fake);
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let RoutineRun::Started(at) = platform.run_routine(&daily).unwrap() else {
        panic!("the run did not start");
    };
    assert!(at.starts_with("2026-"));
    let seen = fake.seen();
    let run = seen.last().unwrap();
    assert_eq!((run.method.as_str(), run.body.clone()), ("POST", json!({})));
    assert_eq!(run.path, format!("/api/v1/ai/routines/{daily}/run"));
    // The first run is still going.
    assert_eq!(platform.run_routine(&daily).unwrap(), RoutineRun::Overlap);
    assert_eq!(platform.run_routine(&once).unwrap(), RoutineRun::OneTime);
}

#[test]
fn a_deleted_routine_leaves_the_list_and_answers_no_more() {
    let fake = FakePlatform::start();
    let (daily, once) = seeded(&fake);
    let agent = fake.state().routines[0]["agent_id"]
        .as_str()
        .unwrap()
        .to_owned();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    platform.delete_routine(&daily).unwrap();
    let page = platform.routines(&agent, None, 100).unwrap();
    let ids: Vec<_> = page.routines.iter().map(|r| r.id.as_str()).collect();
    assert_eq!(ids, [once.as_str()]);
    assert!(page.routines[0].one_time);
    let gone = platform.set_routine(&daily, true).unwrap_err();
    assert_eq!(gone.kind, ErrorKind::NotFound);
}
