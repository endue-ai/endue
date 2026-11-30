use super::*;
#[test]
fn projects_are_shell_only_and_action_rights_are_decided_by_the_gateway() {
    let fake = FakePlatform::start();
    let core = desk("space-projects", &fake);
    let req = json!({"scope":{"permission":"studio:manage"},"spaceId":"sp_one","key":"OPS-3","revision":8});
    assert_eq!(
        call(&core, AGENTS, "studio.projects.closeTicket", req.clone())
            .unwrap_err()
            .code,
        ErrorCode::PermissionDenied
    );
    assert!(fake.seen().is_empty());
    grant(&core, "desk", json!({"permission":"studio:manage"}));
    let path = "/api/v1/spaces/sp_one/tickets/OPS-3/close";
    fake.state()
        .fail_at(path, 409, "REVISION_CONFLICT", "Review the ticket.");
    assert_eq!(
        call(&core, "desk", "studio.projects.closeTicket", req)
            .unwrap_err()
            .code,
        ErrorCode::AlreadyExists
    );
    assert_eq!(
        fake.seen().last().unwrap().body,
        json!({"expected_revision":8})
    );
}
