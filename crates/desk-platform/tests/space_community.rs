#[path = "support/account_exchange.rs"]
mod account_exchange;
use account_exchange::exchange;
use desk_platform::space_community::WallVisibility;
use serde_json::{Value, json};

#[test]
fn lobby_reads_pages_posts_idempotently_and_advances_the_cursor() {
    let root = "/api/v1/spaces/sp_1/lobby";
    let msg = json!({"id":"lb_2","space_id":"sp_1","author":{"kind":"user","is_self":true,"user_id":"private"},"body":"Hello","created_at":"today","reply_state":null});
    let page = json!({"space_id":"sp_1","items":[msg],"can_post":true,"has_more":false,"unread_count":2,"moderator":null});
    let loaded = exchange(
        "GET",
        &format!("{root}?before=lb%202"),
        Value::Null,
        200,
        json!({"data":page}),
        |p| p.lobby("sp_1", Some("lb 2")).unwrap(),
    );
    assert_eq!(loaded.items.len(), 1);
    assert!(!serde_json::to_string(&loaded).unwrap().contains("private"));
    let sent = exchange(
        "POST",
        &format!("{root}/messages"),
        json!({"body":"Hello","client_key":"retry_1"}),
        201,
        json!({"data":{"message":msg,"replayed":true}}),
        |p| p.lobby_post("sp_1", "Hello", "retry_1").unwrap(),
    );
    assert!(sent.replayed);
    let read = exchange(
        "POST",
        &format!("{root}/read"),
        json!({"message_id":"lb_2"}),
        200,
        json!({"data":{"last_read_message_id":"lb_2"}}),
        |p| p.lobby_read("sp_1", "lb_2").unwrap(),
    );
    assert_eq!(read.last_read_message_id.as_deref(), Some("lb_2"));
}
#[test]
fn wall_preserves_per_note_rights_and_moderates_the_reviewed_revision() {
    let root = "/api/v1/spaces/sp_1/wall";
    let note = json!({"id":"n_1","number":2,"author":{"type":"member","name":"Member"},"body":"Office hours","created_at":"today","status":"visible","revision":1,"can_delete":false,"future_field":"skip"});
    let page = json!({"items":[note],"can_moderate":true,"can_write":false,"site_url":null});
    let loaded = exchange("GET", root, Value::Null, 200, json!({"data":page}), |p| {
        p.wall("sp_1").unwrap()
    });
    assert!(!loaded.items[0].can_delete);
    exchange(
        "POST",
        root,
        json!({"body":"Office hours"}),
        201,
        json!({"data":note}),
        |p| p.wall_post("sp_1", "Office hours").unwrap(),
    );
    exchange(
        "PATCH",
        &format!("{root}/2"),
        json!({"expected_revision":1,"status":"hidden"}),
        200,
        json!({"data":note}),
        |p| {
            p.wall_moderate("sp_1", 2, WallVisibility::Hidden, 1)
                .unwrap()
        },
    );
    let removed = exchange(
        "DELETE",
        &format!("{root}/2"),
        Value::Null,
        200,
        json!({"data":{"number":2,"deleted":true}}),
        |p| p.wall_remove("sp_1", 2).unwrap(),
    );
    assert!(removed.deleted);
}
