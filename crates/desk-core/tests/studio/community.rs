use super::*;

#[test]
fn lobby_and_wall_belong_to_the_shell_and_keep_the_reviewed_revision() {
    let fake = FakePlatform::start();
    let core = desk("community", &fake);
    let scope = json!({"permission":"studio:manage"});
    let list = json!({"scope":scope,"spaceId":"sp_one"});
    assert_eq!(
        call(&core, AGENTS, "studio.wall.list", list.clone())
            .unwrap_err()
            .code,
        ErrorCode::PermissionDenied
    );
    assert!(fake.seen().is_empty());
    grant(&core, "desk", scope.clone());
    let path = "/api/v1/spaces/sp_one/wall/5";
    fake.state()
        .fail_at(path, 409, "REVISION_CONFLICT", "Refresh the note.");
    let moderation = json!({"scope":scope,"spaceId":"sp_one","number":5,"expected_revision":8,"status":"hidden"});
    assert_eq!(
        call(&core, "desk", "studio.wall.moderate", moderation)
            .unwrap_err()
            .code,
        ErrorCode::AlreadyExists
    );
    assert_eq!(
        fake.seen().last().unwrap().body,
        json!({"status":"hidden","expected_revision":8})
    );
    let empty = json!({"scope":scope,"spaceId":"sp_one","client_key":"desk_42","body":"  "});
    assert_eq!(
        call(&core, "desk", "studio.lobby.post", empty)
            .unwrap_err()
            .code,
        ErrorCode::InvalidParams
    );
}
