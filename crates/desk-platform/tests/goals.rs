//! An agent drafted from a goal (#1454): drafts off, a draft queued, followed, refused while the
//! queue is full, canceled and marked shown; the drafted agent read and approved, which makes it.

use std::sync::Arc;

use desk_platform::fake::FakePlatform;
use desk_platform::{ErrorKind, GoalDraft, Platform, Tokens};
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

#[test]
fn drafts_off_read_as_none_offered() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    assert_eq!(platform.goal_jobs().unwrap(), Some(Vec::new()));
    fake.state().goals_off = true;
    assert_eq!(platform.goal_jobs().unwrap(), None);
    let off = platform.draft_goal("Plan my week", "en", None).unwrap_err();
    assert_eq!(off.kind, ErrorKind::NotFound);
}

#[test]
fn a_draft_is_queued_followed_and_its_agent_approved() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let GoalDraft::Queued(job) = platform
        .draft_goal("  Collect tech news each week ", "ja", None)
        .unwrap()
    else {
        panic!("not queued");
    };
    assert_eq!(job.status, "queued");
    assert_eq!(
        fake.seen_at("POST", "/api/v1/ai/goal-definitions/jobs")[0].body,
        json!({ "goal": "Collect tech news each week", "locale": "en" })
    );
    fake.state().advance_goal(&job.job_id, 2);
    let working = platform.goal_job(&job.job_id).unwrap();
    assert_eq!(
        (working.status.as_str(), working.step),
        ("working", Some(2))
    );
    let definition = fake.state().finish_goal(&job.job_id, "Newsie", "Tech news");
    let done = platform.goal_job(&job.job_id).unwrap();
    assert_eq!(
        done.goal_definition_id.as_deref(),
        Some(definition.as_str())
    );
    assert!(platform.ack_goal_job(&job.job_id).unwrap().seen);
    let draft = platform.goal_definition(&definition).unwrap();
    assert_eq!(draft.spec.name, "Newsie");
    assert_eq!(draft.spec.tool_groups, ["browser"]);
    assert_eq!(draft.skills[0].name, "news-digest");
    assert_eq!(draft.connections[0].kind, "gmail");
    assert_eq!(draft.spec.autonomy.unwrap().max_children, 3);
    let made = platform.decide_goal(&definition, true).unwrap();
    assert_eq!(made.status, "approved");
    let agent = made.agent_id.unwrap();
    assert_eq!(platform.get_agent(&agent).unwrap().name, "Newsie");
    assert_eq!(
        platform.decide_goal(&definition, false).unwrap_err().kind,
        ErrorKind::Conflict
    );
}

#[test]
fn a_full_queue_refuses_and_a_draft_is_canceled() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    fake.state().goal_refusal = Some("GOAL_DRAFT_QUEUE_FULL".to_owned());
    assert_eq!(
        platform.draft_goal("Plan my week", "ko", None).unwrap(),
        GoalDraft::QueueFull
    );
    fake.state().goal_refusal = Some("GOAL_DRAFT_RATE_LIMITED".to_owned());
    assert_eq!(
        platform.draft_goal("Plan my week", "ko", None).unwrap(),
        GoalDraft::RateLimited
    );
    let GoalDraft::Queued(job) = platform
        .draft_goal("Plan my week", "ko", Some("gdj_9"))
        .unwrap()
    else {
        panic!("not queued");
    };
    assert_eq!(job.retry_of.as_deref(), Some("gdj_9"));
    assert_eq!(
        platform.cancel_goal_job(&job.job_id).unwrap().status,
        "canceled"
    );
    assert_eq!(
        platform.draft_goal(" ", "ko", None).unwrap_err().kind,
        ErrorKind::Invalid
    );
}
