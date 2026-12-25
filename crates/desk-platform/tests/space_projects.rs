#[path = "support/space_contracts.rs"]
mod space_contracts;

use desk_platform::{ErrorKind, Platform, Tokens, fake::FakePlatform, wire_spaces::projects::*};
use serde_json::{Value, json};
use space_contracts::Contracted;
use std::sync::Arc;

struct Account;
impl Tokens for Account {
    fn token(&self) -> Option<String> {
        Some("token-1".into())
    }
    fn refresh(&self, _: &str) -> Option<String> {
        None
    }
}

fn setup() -> (Contracted, Platform) {
    let fake = Contracted(FakePlatform::start());
    let api = Platform::new(fake.url(), Arc::new(Account)).unwrap();
    (fake, api)
}
fn answer(fake: &FakePlatform, verb: &str, path: &str, data: Value) {
    fake.state().reply_to(verb, path, json!({"data":data}));
}
fn project() -> Value {
    json!({"id":"project_1","space_id":"sp_1","code":"OPS","name":"Operations","revision":2,"code_provisional":false,"is_default":false,"status":"active","created_at":"today","updated_at":"today"})
}
fn ticket() -> Value {
    json!({"id":"ticket_1","key":"OPS-1","number":1,"project":{"id":"project_1","code":"OPS"},"title":"Fix the clock","column":"todo","revision":3})
}

#[test]
fn project_lifecycle_supports_all_list_shapes_and_distinguishes_clear_from_omit() {
    let (fake, api) = setup();
    let root = "/api/v1/spaces/sp_1/projects";
    for data in [
        json!([project()]),
        json!({"items":[project()]}),
        json!({"projects":[project()],"can_create":true}),
    ] {
        answer(&fake, "GET", root, data);
        assert_eq!(api.space_projects("sp_1").unwrap().projects[0].code, "OPS");
    }
    let one = format!("{root}/OPS");
    answer(&fake, "GET", &one, project());
    assert_eq!(api.space_project("sp_1", "OPS").unwrap().name, "Operations");
    let new = CreateProject {
        name: "Operations".into(),
        code: "OPS".into(),
        ..Default::default()
    };
    answer(&fake, "POST", root, json!({"project":project()}));
    assert_eq!(api.create_space_project("sp_1", &new).unwrap().revision, 2);
    assert_eq!(
        fake.seen().last().unwrap().body,
        json!({"name":"Operations","code":"OPS"})
    );
    answer(&fake, "PATCH", &one, project());
    api.edit_space_project(
        "sp_1",
        "OPS",
        &EditProject {
            expected_revision: 2,
            description: Some(None),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(
        fake.seen().last().unwrap().body,
        json!({"expected_revision":2,"description":null})
    );
    let close = format!("{one}/close");
    fake.state().fail_at(
        &close,
        409,
        "PROJECT_HAS_OPEN_TICKETS",
        "There are open tickets.",
    );
    assert_eq!(
        api.close_space_project("sp_1", "OPS", 2).unwrap_err().kind,
        ErrorKind::Conflict
    );
    assert_eq!(
        fake.seen().last().unwrap().body,
        json!({"expected_revision":2})
    );
    assert!(
        fake.seen()
            .iter()
            .all(|s| s.headers["authorization"] == "Bearer token-1")
    );
}

#[test]
fn ticket_pages_hide_restricted_content_and_keep_cursors_and_request_keys() {
    let (fake, api) = setup();
    let path = "/api/v1/spaces/sp_1/projects/OPS/tickets";
    let mut locked = ticket();
    locked["restricted"] = true.into();
    answer(
        &fake,
        "GET",
        path,
        json!({"tickets":[locked],"has_more":true}),
    );
    let page = api
        .project_tickets(
            "sp_1",
            "OPS",
            &TicketQuery {
                cursor: Some("next & older".into()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(page.next_cursor.as_deref(), Some("ticket_1"));
    assert!(page.items[0].content.is_none());
    assert!(
        !serde_json::to_string(&page.items[0])
            .unwrap()
            .contains("Fix the clock")
    );
    assert_eq!(fake.seen().last().unwrap().query["cursor"], "next & older");
    answer(&fake, "POST", path, json!({"ticket":ticket()}));
    api.create_project_ticket(
        "sp_1",
        "OPS",
        &CreateTicket {
            client_request_id: "retry-key".into(),
            title: "Fix the clock".into(),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(
        fake.seen().last().unwrap().body,
        json!({"client_request_id":"retry-key","title":"Fix the clock"})
    );
    let one = "/api/v1/spaces/sp_1/tickets/OPS-1";
    answer(&fake, "GET", one, ticket());
    assert!(api.space_ticket("sp_1", "OPS-1").unwrap().content.is_some());
    for action in ["start", "close"] {
        answer(&fake, "POST", &format!("{one}/{action}"), json!({}));
    }
    api.start_space_ticket("sp_1", "OPS-1", 3).unwrap();
    api.close_space_ticket("sp_1", "OPS-1", 4).unwrap();
    answer(&fake, "PUT", &format!("{one}/assignee"), json!({}));
    api.assign_space_ticket(
        "sp_1",
        "OPS-1",
        4,
        Some(&Assignee {
            kind: AssigneeKind::Team,
            id: "team_1".into(),
        }),
    )
    .unwrap();
    assert_eq!(
        fake.seen().last().unwrap().body,
        json!({"expected_revision":4,"assignee":{"kind":"team","id":"team_1"}})
    );
    api.assign_space_ticket("sp_1", "OPS-1", 5, None).unwrap();
    assert_eq!(
        fake.seen().last().unwrap().body,
        json!({"expected_revision":5,"assignee":null})
    );
}

#[test]
fn queue_plan_dispute_and_filtered_events_keep_the_reviewed_versions() {
    let (fake, api) = setup();
    let queue = "/api/v1/spaces/sp_1/projects/OPS/queue";
    let q = json!({"running":[],"waiting":["OPS-2","OPS-1"],"revision":2,"viewer":{"can_reorder":true,"can_create":true}});
    answer(&fake, "GET", queue, q.clone());
    answer(&fake, "PUT", queue, q);
    let old = api.project_queue("sp_1", "OPS").unwrap();
    api.set_project_queue(
        "sp_1",
        "OPS",
        old.revision,
        &["OPS-1".into(), "OPS-2".into()],
    )
    .unwrap();
    assert_eq!(
        fake.seen().last().unwrap().body,
        json!({"expected_revision":2,"waiting":["OPS-1","OPS-2"]})
    );
    let root = "/api/v1/spaces/sp_1/tickets/OPS-1";
    answer(&fake, "PUT", &format!("{root}/plan"), ticket());
    api.set_ticket_plan(
        "sp_1",
        "OPS-1",
        &EditPlan {
            expected_plan_revision: 1,
            order: vec!["OPS-2".into()],
            deps: None,
        },
    )
    .unwrap();
    assert_eq!(
        fake.seen().last().unwrap().body,
        json!({"expected_plan_revision":1,"order":["OPS-2"]})
    );
    answer(
        &fake,
        "POST",
        &format!("{root}/assumptions/dispute"),
        ticket(),
    );
    api.dispute_ticket_assumption("sp_1", "OPS-1", "as_1")
        .unwrap();
    assert_eq!(
        fake.seen().last().unwrap().body,
        json!({"assumption_id":"as_1"})
    );
    let path = "/api/v1/spaces/sp_1/events";
    let e = json!({"event_id":"ticket@1","type":"ticket","occurred_at":"today","ticket_event":{"ticket":{"key":"OPS-1","work_item_id":"work_1","title":"Update"},"kind":"created"}});
    answer(
        &fake,
        "GET",
        path,
        json!({"events":[{"event_id":"legacy"},e],"next_cursor":"c2","has_more":true}),
    );
    let page = api
        .ticket_events("sp_1", EventFilter::Ticket("OPS-1"), Some("c1"), Some(20))
        .unwrap();
    assert_eq!(page.events.len(), 1);
    assert!(page.has_more);
    assert_eq!(page.next_cursor, "c2");
    assert_eq!(fake.seen().last().unwrap().query["ticket"], "OPS-1");
}
