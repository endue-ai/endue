use super::*;

#[test]
fn private_documents_are_shell_only_and_use_the_selected_space() {
    let fake = FakePlatform::start();
    let core = desk("space-documents", &fake);
    let request =
        json!({"scope":{"permission":"studio:manage"},"spaceId":"sp_one","documentId":"doc_one"});
    assert_eq!(
        call(&core, AGENTS, "studio.documents.get", request.clone())
            .unwrap_err()
            .code,
        ErrorCode::PermissionDenied
    );
    assert!(fake.seen().is_empty());
    grant(&core, "desk", json!({"permission":"studio:manage"}));
    let path = "/api/v1/spaces/sp_one/documents/doc_one";
    fake.state()
        .fail_at(path, 403, "FORBIDDEN", "Membership changed");
    assert_eq!(
        call(&core, "desk", "studio.documents.get", request)
            .unwrap_err()
            .code,
        ErrorCode::Forbidden
    );
    assert_eq!(fake.seen().last().unwrap().path, path);
}
#[test]
fn document_edits_send_the_reviewed_revision_and_refuse_a_missing_title() {
    let fake = FakePlatform::start();
    let core = desk("document-edit", &fake);
    grant(&core, "desk", json!({"permission":"studio:manage"}));
    let path = "/api/v1/spaces/sp_one/documents/doc_one";
    fake.state().fail_at(
        path,
        409,
        "DOCUMENT_REVISION_CONFLICT",
        "Read the latest version",
    );
    let mut edit = json!({"scope":{"permission":"studio:manage"},"spaceId":"sp_one","documentId":"doc_one","base_revision":2,"body":"My edit","clearIcon":true});
    assert_eq!(
        call(&core, "desk", "studio.documents.edit", edit.clone())
            .unwrap_err()
            .code,
        ErrorCode::AlreadyExists
    );
    let seen = fake.seen();
    assert_eq!(
        seen.last().unwrap().body,
        json!({"base_revision":2,"body":"My edit","icon":null})
    );
    edit["title"] = json!(" ");
    assert_eq!(
        call(&core, "desk", "studio.documents.edit", edit)
            .unwrap_err()
            .code,
        ErrorCode::InvalidParams
    );
    assert_eq!(fake.seen().len(), seen.len());
}

#[test]
fn document_people_use_only_the_account_roster_and_its_not_found_fallback() {
    let fake = FakePlatform::start();
    let core = desk("space-document-people", &fake);
    let params = json!({"scope":{"permission":"studio:manage"},"spaceId":"sp_one"});
    assert_eq!(
        call(&core, AGENTS, "studio.documents.people", params.clone())
            .unwrap_err()
            .code,
        ErrorCode::PermissionDenied
    );
    grant(&core, "desk", json!({"permission":"studio:manage"}));
    let people = "/api/v1/spaces/sp_one/members";
    let legacy = "/api/v1/spaces/sp_one/membership";
    let member = json!({"user_id":"usr_member","display_name":"Member","is_owner":false,"admin_only":"drop"});
    fake.state()
        .reply_to("GET", people, json!({"data":{"people":[member]}}));
    let roster = call(&core, "desk", "studio.documents.people", params.clone()).unwrap();
    assert_eq!(roster["people"][0]["user_id"], "usr_member");
    assert!(roster["people"][0].get("admin_only").is_none());
    assert!(roster["viewerId"].as_str().is_some_and(|id| !id.is_empty()));
    fake.state()
        .fail_at(people, 403, "FORBIDDEN", "Access changed");
    assert_eq!(
        call(&core, "desk", "studio.documents.people", params.clone())
            .unwrap_err()
            .code,
        ErrorCode::Forbidden
    );
    assert!(fake.seen_at("GET", legacy).is_empty());
    fake.state()
        .fail_at(people, 404, "NOT_FOUND", "Older gateway");
    fake.state().reply_to("GET",legacy,json!({"data":{"members":[{"subject_id":"usr_old","display_name":"Earlier","is_owner":true}]}}));
    let fallback = call(&core, "desk", "studio.documents.people", params).unwrap();
    assert_eq!(fallback["people"][0]["user_id"], "usr_old");
    assert_eq!(fallback["people"][0]["is_owner"], true);
}
