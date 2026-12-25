//! Words found in one conversation and its pinned messages (#1456): every match in reading order
//! with the words marked, a message pinned and unpinned, read back in the conversation's rows and
//! its pins.

use std::sync::Arc;

use desk_platform::fake::FakePlatform;
use desk_platform::{ErrorKind, Platform, Tokens};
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

fn seeded(fake: &FakePlatform) -> String {
    let mut state = fake.state();
    let agent = state.add_agent("Miso", "Mail");
    let id = state.add_conversation(&agent, "Dentist", Some("completed"), false);
    state.add_message(
        &id,
        json!({ "id": "msg_1", "role": "user", "content": "Move my Dentist visit" }),
    );
    state.add_message(
        &id,
        json!({ "id": "msg_2", "role": "assistant", "content": "Your dentist is on Friday." }),
    );
    state.add_message(
        &id,
        json!({ "id": "msg_3", "role": "tool", "content": "dentist", "tool_call_id": "c1" }),
    );
    id
}

#[test]
fn every_match_comes_in_reading_order_with_its_words_marked() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let id = seeded(&fake);
    let found = platform.find_in_conversation(&id, " dentist ").unwrap();
    let ids: Vec<_> = found
        .items
        .iter()
        .map(|m| m.message_id.clone().unwrap())
        .collect();
    assert_eq!(ids, ["msg_1", "msg_2"]);
    assert_eq!(found.items[1].highlights, [(5, 12)]);
    assert!(!found.truncated);
    let seen = &fake.seen_at("GET", "/api/v1/ai/conversations/search")[0];
    assert_eq!(seen.query["collapse"], "false");
    assert_eq!(seen.query["conversation_id"], id);
    let short = platform.find_in_conversation(&id, "d").unwrap_err();
    assert_eq!(short.kind, ErrorKind::Invalid);
}

#[test]
fn a_message_is_pinned_read_back_and_unpinned() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let id = seeded(&fake);
    let at = platform.pin_message(&id, "msg_2", true).unwrap();
    assert!(at.is_some());
    assert_eq!(platform.pin_message(&id, "msg_2", true).unwrap(), at);
    let page = platform.messages(&id, None, 30).unwrap();
    let pinned: Vec<_> = page
        .messages
        .iter()
        .filter(|m| m.pinned_at.is_some())
        .collect();
    assert_eq!(pinned.len(), 1);
    assert_eq!(pinned[0].id, "msg_2");
    let pins = platform.conversation_pins(&id).unwrap();
    assert_eq!(pins.len(), 1);
    assert_eq!(
        (pins[0].role.as_str(), pins[0].content.as_str()),
        ("assistant", "Your dentist is on Friday.")
    );
    assert_eq!(platform.pin_message(&id, "msg_2", false).unwrap(), None);
    assert!(platform.conversation_pins(&id).unwrap().is_empty());
    assert_eq!(
        platform.pin_message(&id, "msg_3", true).unwrap_err().kind,
        ErrorKind::NotFound
    );
}

#[test]
fn a_conversation_is_rewound_from_a_message() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let id = seeded(&fake);
    assert_eq!(platform.rewind(&id, "msg_2").unwrap(), 2);
    assert_eq!(
        fake.seen_at("POST", &format!("/api/v1/ai/conversations/{id}/rewind"))[0].body,
        json!({ "message_id": "msg_2" })
    );
    let left = platform.messages(&id, None, 30).unwrap();
    assert_eq!(left.messages.len(), 1);
    assert_eq!(
        platform.rewind(&id, "msg_2").unwrap_err().kind,
        ErrorKind::NotFound
    );
}
