//! An agent's documents as the window's Studio inspector reads and changes them (#1448): the first
//! collection's documents, text added once per key, a new version, used or not, archived, deleted,
//! a version's text, and a change on a document that moved on refused.

use std::sync::Arc;

use desk_platform::fake::FakePlatform;
use desk_platform::{ErrorKind, KnowledgeChange, Platform, Tokens};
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
fn a_document_is_added_once_read_and_saved_as_a_new_version() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    assert!(platform.knowledge_collections(&agent).unwrap().is_empty());
    let made = platform
        .create_knowledge_collection(&agent, "My documents")
        .unwrap();
    for _ in 0..2 {
        platform
            .add_knowledge_text(
                &agent,
                &made.knowledge_collection_id,
                " Office hours ",
                "From 9 to 18.",
                "key-1",
            )
            .unwrap();
    }
    let docs = platform
        .knowledge_documents(&agent, &made.knowledge_collection_id)
        .unwrap();
    assert_eq!(docs.len(), 1, "one key adds one document");
    assert_eq!(docs[0].title, "Office hours");
    let path = format!(
        "/api/v1/agents/{agent}/knowledge/collections/{}/documents",
        made.knowledge_collection_id
    );
    let sent = &fake.seen_at("POST", &path)[0];
    assert_eq!(
        sent.headers.get("idempotency-key").map(String::as_str),
        Some("key-1")
    );
    assert_eq!(
        sent.body,
        json!({ "title": "Office hours", "content": "From 9 to 18." })
    );
    let doc = &docs[0];
    platform
        .replace_knowledge_text(
            &agent,
            &doc.knowledge_document_id,
            "Office hours",
            "From 10.",
            doc.row_version,
            "key-2",
        )
        .unwrap();
    let after = &platform
        .knowledge_documents(&agent, &made.knowledge_collection_id)
        .unwrap()[0];
    assert_eq!(after.latest_version_no, Some(2));
    let version = platform
        .knowledge_version(
            &agent,
            &after.knowledge_document_id,
            after.latest_version_id.as_deref().unwrap(),
        )
        .unwrap();
    assert_eq!(version.content, "From 10.");
    assert_eq!(
        platform
            .add_knowledge_text(&agent, &made.knowledge_collection_id, "", "x", "key-3")
            .unwrap_err()
            .kind,
        ErrorKind::Invalid
    );
}

#[test]
fn a_document_is_used_or_not_archived_and_deleted_at_its_version() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    let id = fake
        .state()
        .add_document(&agent, "Refund policy", "Within 14 days.");
    let off = platform
        .change_knowledge(&agent, &id, KnowledgeChange::Enabled(false), 1)
        .unwrap();
    assert!(!off.enabled);
    assert_eq!(off.row_version, 2);
    let stale = platform
        .change_knowledge(&agent, &id, KnowledgeChange::Archived(true), 1)
        .unwrap_err();
    assert_eq!(stale.kind, ErrorKind::Conflict);
    let away = platform
        .change_knowledge(&agent, &id, KnowledgeChange::Archived(true), 2)
        .unwrap();
    assert!(away.archived_at.is_some());
    let path = format!("/api/v1/agents/{agent}/knowledge/documents/{id}");
    assert_eq!(
        fake.seen_at("PATCH", &path)[0].body,
        json!({ "enabled": false, "expected_version": 1 })
    );
    platform.delete_knowledge(&agent, &id, 3).unwrap();
    assert_eq!(
        fake.seen_at("DELETE", &path)[0].body,
        json!({ "expected_version": 3 })
    );
    assert_eq!(
        platform.delete_knowledge(&agent, &id, 3).unwrap_err().kind,
        ErrorKind::NotFound
    );
}
