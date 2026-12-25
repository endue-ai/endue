#[path = "support/space_contracts.rs"]
mod space_contracts;

use desk_platform::{Platform, Tokens, fake::FakePlatform, space_work::*};
use serde_json::{Value, json};
use space_contracts::Contracted;
use std::sync::Arc;

struct Member;
impl Tokens for Member {
    fn token(&self) -> Option<String> {
        Some("token-1".into())
    }
    fn refresh(&self, _: &str) -> Option<String> {
        None
    }
}
fn setup() -> (Contracted, Platform) {
    let server = Contracted(FakePlatform::start());
    let api = Platform::new(server.url(), Arc::new(Member)).unwrap();
    (server, api)
}
fn reply(server: &FakePlatform, method: &str, path: &str, v: Value) {
    server.state().reply_to(method, path, json!({"data":v}));
}
fn brief() -> Value {
    json!({"id":"run","revision":2,"cancel_requested":false,"pause_requested":false,"status":"running"})
}
fn item() -> Value {
    json!({"id":"item","space_id":"sp","room_id":"room","title":"Review","display_status":"in_progress","revision":2,"open_attention_count":1,"latest_run":brief(),"request":{"goal":"Review","acceptance_criteria":[],"deliverables":[]},"results":[],"attention_items":[]})
}
fn result() -> Value {
    json!({"id":"result","space_id":"sp","work_item_id":"item","title":"Report","kind":"report","revision":4,"versions":[]})
}
fn version() -> Value {
    json!({"id":"v2","result_id":"result","version_no":2,"created_at":"today","artifact_id":"artifact"})
}
#[test]
fn list_metadata_and_filters_survive_a_page_without_rows() {
    let (s, api) = setup();
    for path in ["/api/v1/spaces/sp/work-items", "/api/v1/spaces/sp/results"] {
        s.state().reply_to("GET",path,json!({"data":[],"meta":{"pagination":{"page":3,"limit":5,"total":10,"has_next_page":false}}}));
    }
    let page = api.work_items("sp", 3, 5, "active", "none").unwrap();
    assert_eq!(page.pagination.total, 10);
    assert!(page.items.is_empty());
    let calls = s.seen();
    assert_eq!(calls.last().unwrap().query["rooms"], "none");
    assert_eq!(calls.last().unwrap().query["status"], "active");
    assert_eq!(
        api.work_results("sp", 3, 5, Some("room"))
            .unwrap()
            .pagination
            .page,
        3
    );
    let calls = s.seen();
    let req = calls.last().unwrap();
    assert_eq!(req.query["room_id"], "room");
    assert_eq!(req.query["page"], "3");
    assert_eq!(req.headers["authorization"], "Bearer token-1");
}

#[test]
fn writes_use_gateway_resource_routes_reviewed_revisions_and_explicit_null() {
    let (s, api) = setup();
    reply(&s, "GET", "/api/v1/work-items/item", item());
    reply(&s, "POST", "/api/v1/work-items/item/runs", item());
    let start = NewRun {
        client_request_id: "request-01".into(),
        reason: "retry".into(),
        instruction: None,
        narrowed: None,
    };
    assert_eq!(
        api.start_work_run("sp", "item", &start)
            .unwrap()
            .item
            .room_id
            .as_deref(),
        Some("room")
    );
    assert_eq!(
        s.seen().last().unwrap().body,
        json!({"client_request_id":"request-01","reason":"retry"})
    );
    reply(
        &s,
        "GET",
        "/api/v1/work-runs/run",
        json!({"id":"run","space_id":"sp","work_item_id":"item","revision":2,"pattern":"single","status":"running","tasks":[]}),
    );
    reply(&s, "POST", "/api/v1/work-runs/run/commands", brief());
    api.command_work_run("sp", "run", "pause", 2).unwrap();
    assert_eq!(
        s.seen().last().unwrap().body,
        json!({"command":"pause","expected_revision":2})
    );
    reply(
        &s,
        "GET",
        "/api/v1/work-runs/run/cost",
        json!({"run_id":"run","state":"unavailable","settled_credits":null,"active_attempts":true}),
    );
    assert!(
        api.work_run_cost("sp", "run")
            .unwrap()
            .settled_credits
            .is_none()
    );
    let attention = json!({"id":"att","space_id":"sp","reason":"missing_input","kind":"input_needed","state":"open","revision":3,"options":[{"key":"answer","requires_input":true}],"detail":{"question":"Which report?"}});
    reply(
        &s,
        "GET",
        "/api/v1/spaces/sp/attention-items",
        json!([attention]),
    );
    reply(&s, "POST", "/api/v1/attention-items/att/resolve", attention);
    api.resolve_work_attention(
        "sp",
        "att",
        &Resolution {
            expected_revision: 3,
            option_key: "answer".into(),
            input: Some("Annual".into()),
            excluded_criteria: None,
            excluded_deliverables: None,
        },
    )
    .unwrap();
    assert_eq!(
        s.seen().last().unwrap().body,
        json!({"expected_revision":3,"option_key":"answer","input":"Annual"})
    );
    reply(&s, "GET", "/api/v1/work-results/result", result());
    reply(
        &s,
        "POST",
        "/api/v1/work-results/result/versions",
        version(),
    );
    api.add_work_version("sp", "result", "request-02", "v1", "artifact")
        .unwrap();
    assert_eq!(
        s.seen().last().unwrap().body,
        json!({"client_request_id":"request-02","base_version_id":"v1","source":{"type":"artifact","id":"artifact"}})
    );
    reply(&s, "POST", "/api/v1/work-results/result/accept", result());
    for chosen in [Some("v1"), None] {
        api.accept_work_version("sp", "result", chosen, 4).unwrap();
        assert_eq!(
            s.seen().last().unwrap().body,
            json!({"version_id":chosen,"expected_revision":4})
        );
    }
}

#[test]
fn explicit_permissions_take_precedence_over_legacy_roles() {
    let (s, api) = setup();
    for (viewer, write, admin) in [
        (
            json!({"capabilities":["space.manage"],"permission_keys":[]}),
            false,
            false,
        ),
        (
            json!({"capabilities":["space.manage","room.work"]}),
            true,
            true,
        ),
        (json!({"capabilities":["room.work"]}), true, false),
        (json!({"capabilities":["room.read"]}), false, false),
    ] {
        reply(
            &s,
            "GET",
            "/api/v1/spaces/sp",
            json!({"id":"sp","created_at":"today","updated_at":"today","viewer":viewer}),
        );
        let rights = api.work_access("sp").unwrap();
        assert_eq!(rights.create, write);
        assert_eq!(rights.submit, write);
        assert_eq!(rights.cost, admin);
        assert_eq!(rights.audit, admin);
        assert_eq!(rights.accept, admin);
    }
}

#[test]
fn history_conceals_hidden_costs_and_keeps_available_zero() {
    let (s, api) = setup();
    for visible in [false, true] {
        reply(
            &s,
            "GET",
            "/api/v1/spaces/sp/run-history",
            json!({"cost_visible":visible,"truncated":true,"runs":[{"id":"r","work_item_id":"i","status":"succeeded","sequence":1,"created_at":"today","cost":{"state":"available","settled_credits":0}}]}),
        );
        let h = api.work_history("sp", "i").unwrap();
        assert!(h.truncated);
        assert_eq!(h.runs[0].cost.settled_credits, visible.then_some(0.0));
        assert_eq!(s.seen().last().unwrap().query["work_item_id"], "i");
    }
}

#[test]
fn an_account_switch_between_a_room_read_and_its_command_sends_no_write() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    struct Switching(AtomicUsize);
    impl Tokens for Switching {
        fn token(&self) -> Option<String> {
            Some(
                if self.0.fetch_add(1, Ordering::SeqCst) < 2 {
                    "token-1"
                } else {
                    "another-member"
                }
                .into(),
            )
        }
        fn refresh(&self, _: &str) -> Option<String> {
            None
        }
    }
    let s = Contracted(FakePlatform::start());
    let api = Platform::new(s.url(), Arc::new(Switching(AtomicUsize::default()))).unwrap();
    reply(
        &s,
        "GET",
        "/api/v1/work-runs/run",
        json!({"id":"run","space_id":"sp","work_item_id":"item","revision":2,"pattern":"single","status":"running","tasks":[]}),
    );
    assert_eq!(
        api.command_work_run("sp", "run", "pause", 2)
            .unwrap_err()
            .kind,
        desk_platform::ErrorKind::SignedOut
    );
    let seen = s.seen();
    assert_eq!(seen.len(), 1);
    assert_eq!(seen[0].method, "GET");
}

#[test]
fn analytics_projects_activity_and_keeps_credit_totals_under_the_budget_grant() {
    let (s, api) = setup();
    let totals =
        json!({"runs":3,"runs_succeeded":2,"runs_failed":1,"messages":8,"credits_spent":3.25});
    reply(
        &s,
        "GET",
        "/api/v1/spaces/sp/analytics",
        json!({"range":{"days":30,"from":"start","to":"end"},"totals":totals,"previous":totals,"daily":[{"date":"today","user_messages":2,"agent_messages":6,"runs":3,"credits":3.25}]}),
    );
    for budget in [false, true] {
        let keys = if budget {
            vec!["audit.read", "budget.read"]
        } else {
            vec!["audit.read"]
        };
        reply(
            &s,
            "GET",
            "/api/v1/spaces/sp",
            json!({"id":"sp","created_at":"start","updated_at":"end","viewer":{"permission_keys":keys}}),
        );
        let metrics = api.work_analytics("sp", 30).unwrap();
        assert_eq!(metrics.totals.credits_spent, budget.then_some(3.25));
        assert_eq!(metrics.previous.credits_spent, budget.then_some(3.25));
        assert_eq!(metrics.daily.as_ref().unwrap()[0].runs, 3);
        assert!(
            serde_json::to_value(metrics.daily).unwrap()[0]
                .get("credits")
                .is_none()
        );
        assert_eq!(s.seen().last().unwrap().query["days"], "30");
    }
}
