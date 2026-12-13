//! An agent drafted from a goal (ADR 0749): drafts off read as not offered; a draft queued,
//! followed to its definition and approved, which makes the agent; a full queue refused; a draft
//! canceled.

use super::*;

const STUDIO: &str = "studio:manage";

fn agents_app(tag: &str, fake: &FakePlatform) -> Core {
    let core = desk(tag, fake);
    grant(&core, AGENTS, json!({"permission": STUDIO}));
    core
}

#[test]
fn a_goal_is_drafted_reviewed_and_approved() {
    let fake = FakePlatform::start();
    let core = agents_app("studio-goals-approve", &fake);
    let scope = json!({"permission": STUDIO});
    let none = call(&core, AGENTS, "studio.goals.jobs", json!({"scope": scope})).unwrap();
    assert_eq!(none, json!({ "offered": true, "jobs": [] }));
    let drafted = call(
        &core,
        AGENTS,
        "studio.goals.draft",
        json!({"goal": " Collect tech news ", "language": "en", "scope": scope}),
    )
    .unwrap();
    let id = drafted["job"]["id"].as_str().unwrap().to_owned();
    assert_eq!(drafted["job"]["status"], "queued");
    fake.state().advance_goal(&id, 3);
    let working = call(
        &core,
        AGENTS,
        "studio.goals.job",
        json!({"jobId": id, "scope": scope}),
    )
    .unwrap();
    assert_eq!(working["job"]["step"], 3);
    let definition = fake.state().finish_goal(&id, "Newsie", "Tech news");
    let done = call(
        &core,
        AGENTS,
        "studio.goals.ack",
        json!({"jobId": id, "scope": scope}),
    )
    .unwrap();
    assert_eq!(done["job"]["definitionId"], definition);
    assert_eq!(done["job"]["seen"], true);
    let read = call(
        &core,
        AGENTS,
        "studio.goals.definition",
        json!({"definitionId": definition, "scope": scope}),
    )
    .unwrap();
    assert_eq!(read["definition"]["name"], "Newsie");
    assert_eq!(read["definition"]["toolGroups"], json!(["browser"]));
    assert_eq!(read["definition"]["connections"][0]["type"], "gmail");
    assert_eq!(read["definition"]["autonomy"]["maxChildren"], 3);
    let made = call(
        &core,
        AGENTS,
        "studio.goals.decide",
        json!({"definitionId": definition, "approve": true, "scope": scope}),
    )
    .unwrap();
    assert_eq!(made["definition"]["status"], "approved");
    assert!(made["definition"]["agentId"].is_string());
}

#[test]
fn drafts_off_a_full_queue_and_a_cancel() {
    let fake = FakePlatform::start();
    let core = agents_app("studio-goals-refused", &fake);
    let scope = json!({"permission": STUDIO});
    fake.state().goal_refusal = Some("GOAL_DRAFT_QUEUE_FULL".to_owned());
    let refused = call(
        &core,
        AGENTS,
        "studio.goals.draft",
        json!({"goal": "Plan my week", "language": "ko", "scope": scope}),
    )
    .unwrap();
    assert_eq!(refused, json!({ "refused": "queue_full" }));
    let drafted = call(
        &core,
        AGENTS,
        "studio.goals.draft",
        json!({"goal": "Plan my week", "language": "ko", "scope": scope}),
    )
    .unwrap();
    let id = drafted["job"]["id"].as_str().unwrap().to_owned();
    let canceled = call(
        &core,
        AGENTS,
        "studio.goals.cancel",
        json!({"jobId": id, "scope": scope}),
    )
    .unwrap();
    assert_eq!(canceled["job"]["status"], "canceled");
    fake.state().goals_off = true;
    let off = call(&core, AGENTS, "studio.goals.jobs", json!({"scope": scope})).unwrap();
    assert_eq!(off, json!({ "offered": false, "jobs": [] }));
}
