//! An agent's routines changed from the side of its window (ADR 0753): the shell alone turns one on
//! or pauses it, runs it now and deletes it; run now says why endue AI would not start a run.

use super::*;

const STUDIO: &str = "studio:manage";

fn shell(tag: &str, fake: &FakePlatform) -> Core {
    let core = desk(tag, fake);
    grant(&core, "desk", json!({"permission": STUDIO}));
    grant(&core, AGENTS, json!({"permission": STUDIO}));
    core
}

fn seeded(fake: &FakePlatform) -> (String, String) {
    let mut state = fake.state();
    let agent = state.add_agent("Miso", "Mail");
    let daily = state.add_routine(json!({
        "agent_id": agent, "name": "Morning brief", "prompt": "Read my mail and say what matters",
        "schedule": "recurring", "cron_expr": "0 9 * * 1-5"
    }));
    let once = state.add_routine(json!({
        "agent_id": agent, "name": "Remind me", "schedule": "one_time", "cron_expr": null,
        "fire_at": "2026-12-20T09:00:00Z"
    }));
    (daily, once)
}

#[test]
fn the_shell_alone_changes_a_routine() {
    let fake = FakePlatform::start();
    let (daily, _) = seeded(&fake);
    let core = shell("studio-routines-shell", &fake);
    let scope = json!({"permission": STUDIO});
    for (method, params) in [
        (
            "studio.routines.update",
            json!({"routineId": daily, "enabled": false, "scope": scope}),
        ),
        (
            "studio.routines.run",
            json!({"routineId": daily, "scope": scope}),
        ),
        (
            "studio.routines.remove",
            json!({"routineId": daily, "scope": scope}),
        ),
    ] {
        let refused = call(&core, AGENTS, method, params).unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{method}");
    }
    assert!(fake.seen().iter().all(|s| s.method == "GET"));
}

#[test]
fn a_routine_is_paused_run_now_and_deleted() {
    let fake = FakePlatform::start();
    let (daily, once) = seeded(&fake);
    let core = shell("studio-routines-change", &fake);
    let scope = json!({"permission": STUDIO});
    let paused = call(
        &core,
        "desk",
        "studio.routines.update",
        json!({"routineId": daily, "enabled": false, "scope": scope}),
    )
    .unwrap();
    assert_eq!(paused["routine"]["enabled"], false);
    assert_eq!(paused["routine"]["name"], "Morning brief");
    assert!(!paused.to_string().contains("Read my mail"));
    let run = |id: &str| {
        call(
            &core,
            "desk",
            "studio.routines.run",
            json!({"routineId": id, "scope": scope}),
        )
        .unwrap()
    };
    let started = run(&daily);
    assert!(started["startedAt"].as_str().unwrap().starts_with("2026-"));
    assert_eq!(run(&daily), json!({"refused": "overlap"}));
    assert_eq!(run(&once), json!({"refused": "one_time"}));
    let removed = call(
        &core,
        "desk",
        "studio.routines.remove",
        json!({"routineId": daily, "scope": scope}),
    )
    .unwrap();
    assert_eq!(removed, json!({"removed": true}));
    let listed = call(
        &core,
        "desk",
        "studio.routines.list",
        json!({"agentId": fake.state().routines[0]["agent_id"], "scope": scope}),
    )
    .unwrap();
    assert_eq!(listed["total"], 1);
    assert_eq!(listed["routines"][0]["id"], once);
    assert_eq!(listed["routines"][0]["oneTime"], true);
    assert!(paused["routine"].get("oneTime").is_none());
    let gone = call(
        &core,
        "desk",
        "studio.routines.run",
        json!({"routineId": daily, "scope": scope}),
    )
    .unwrap_err();
    assert_eq!(gone.code, ErrorCode::NotFound);
}
