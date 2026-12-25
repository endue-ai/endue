//! An agent's memories as the window's Studio inspector reads and changes them (#1442): a page with
//! each memory's words, narrowed by kind or a search; one added by hand; its words, pin and archive
//! changed; one deleted; a promise moved on.

use std::sync::Arc;

use desk_platform::fake::FakePlatform;
use desk_platform::{ErrorKind, MemoryChange, MemoryQuery, Platform, Tokens};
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
fn a_page_of_memories_is_read_with_its_words() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    let rule = fake
        .state()
        .add_memory(&agent, "procedural", "Put a source link on every summary.");
    fake.state()
        .add_memory(&agent, "semantic", "Competitors are A, B and C.");
    let (rows, total) = platform
        .agent_memories(
            &agent,
            &MemoryQuery {
                page: 1,
                limit: 20,
                ..MemoryQuery::default()
            },
        )
        .unwrap();
    assert_eq!(total, 2);
    assert_eq!(rows[1].id, rule);
    assert_eq!(rows[1].text(), "Put a source link on every summary.");
    assert_eq!(rows[1].category, "procedural");
    let (found, _) = platform
        .agent_memories(
            &agent,
            &MemoryQuery {
                q: Some("source".into()),
                category: Some("procedural".into()),
                page: 1,
                limit: 500,
            },
        )
        .unwrap();
    assert_eq!(found.len(), 1);
    let seen = fake.seen_at("GET", &format!("/api/v1/ai/agents/{agent}/memories"));
    let query = &seen[1].query;
    assert_eq!(query.get("q").map(String::as_str), Some("source"));
    assert_eq!(
        query.get("category").map(String::as_str),
        Some("procedural")
    );
    assert_eq!(query.get("limit").map(String::as_str), Some("100"));
    let wrong = platform
        .agent_memories(
            &agent,
            &MemoryQuery {
                category: Some("dreams".into()),
                ..MemoryQuery::default()
            },
        )
        .unwrap_err();
    assert_eq!(wrong.kind, ErrorKind::Invalid);
}

#[test]
fn a_memory_is_added_changed_and_deleted() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    let made = platform
        .create_memory(
            &agent,
            "procedural",
            Some(" sources "),
            " Cite sources. ",
            true,
        )
        .unwrap();
    assert_eq!(made.text(), "Cite sources.");
    assert!(made.pinned);
    let path = format!("/api/v1/ai/agents/{agent}/memories");
    assert_eq!(
        fake.seen_at("POST", &path)[0].body,
        json!({ "scope": "agent", "category": "procedural", "key": "sources",
                "value": { "text": "Cite sources." }, "pinned": true })
    );
    let keyless = platform
        .create_memory(&agent, "semantic", None, "Likes tea.", false)
        .unwrap_err();
    assert_eq!(keyless.kind, ErrorKind::Invalid);
    let changed = platform
        .update_memory(
            &agent,
            &made.id,
            &MemoryChange::Text("Cite every source.".into()),
        )
        .unwrap();
    assert_eq!(changed.text(), "Cite every source.");
    let unpinned = platform
        .update_memory(&agent, &made.id, &MemoryChange::Pinned(false))
        .unwrap();
    assert!(!unpinned.pinned);
    let away = platform
        .update_memory(&agent, &made.id, &MemoryChange::Archived(true))
        .unwrap();
    assert!(away.archived_at.is_some());
    let one = format!("{path}/{}", made.id);
    let sent: Vec<_> = fake
        .seen_at("PATCH", &one)
        .into_iter()
        .map(|s| s.body)
        .collect();
    assert_eq!(
        sent,
        [
            json!({ "value": { "text": "Cite every source." } }),
            json!({ "pinned": false }),
            json!({ "archived": true })
        ]
    );
    platform.delete_memory(&agent, &made.id).unwrap();
    assert_eq!(
        platform.delete_memory(&agent, &made.id).unwrap_err().kind,
        ErrorKind::NotFound
    );
}

#[test]
fn a_promise_moves_on_until_it_ends() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    let promise = fake
        .state()
        .add_memory(&agent, "prospective", "Send the report by Friday.");
    let waiting = platform
        .transition_memory(&agent, &promise, "waiting")
        .unwrap();
    assert_eq!(waiting.status.as_deref(), Some("waiting"));
    platform
        .transition_memory(&agent, &promise, "done")
        .unwrap();
    let ended = platform
        .transition_memory(&agent, &promise, "open")
        .unwrap_err();
    assert_eq!(ended.kind, ErrorKind::Conflict);
    assert_eq!(
        platform
            .transition_memory(&agent, &promise, "later")
            .unwrap_err()
            .kind,
        ErrorKind::Invalid
    );
}
