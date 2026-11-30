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
