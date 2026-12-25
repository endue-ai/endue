//! A file handed to an endue AI agent with a line (#1435): uploaded as endue.ai's raw upload, its id
//! sent as one of the turn's attachments, and counted on the person's message read again.

use std::sync::Arc;

use desk_platform::fake::FakePlatform;
use desk_platform::{Conditions, ErrorKind, MAX_MEDIA, Platform, Tokens};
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
fn a_file_is_uploaded_as_endue_ais_raw_upload() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let id = platform
        .upload_media(
            &agent,
            Some("top_1"),
            "견적서 A.pdf",
            "application/pdf",
            b"%PDF-1.7".to_vec(),
        )
        .unwrap();
    assert_eq!(id, "med_desk_1");
    let sent = &fake.seen_at("POST", "/api/v1/media")[0];
    assert_eq!(sent.raw, b"%PDF-1.7");
    assert_eq!(sent.headers["content-type"], "application/pdf");
    assert_eq!(
        sent.headers["x-filename"],
        "%EA%B2%AC%EC%A0%81%EC%84%9C%20A.pdf"
    );
    assert_eq!(sent.headers["x-agent-id"], agent);
    assert_eq!(sent.headers["x-topic-id"], "top_1");
    assert_eq!(sent.headers["authorization"], "Bearer token-1");
}

#[test]
fn an_empty_or_too_large_file_is_refused_before_it_leaves() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    for bytes in [Vec::new(), vec![0u8; MAX_MEDIA + 1]] {
        let refused = platform
            .upload_media(&agent, None, "a.bin", "", bytes)
            .unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
    }
    assert!(fake.seen_at("POST", "/api/v1/media").is_empty());
}

#[test]
fn a_turn_carries_its_files_and_a_message_counts_them() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let conversation = platform.start_conversation(&agent, None, None).unwrap();
    let conditions = Conditions {
        attachments: vec!["med_1".into(), "med_2".into()],
        ..Conditions::default()
    };
    platform
        .stream_turn_with(
            &conversation,
            "Sum these",
            "desk_m1",
            &conditions,
            &mut |_| {},
        )
        .unwrap();
    let path = format!("/api/v1/ai/conversations/{}/runs", conversation.id);
    assert_eq!(
        fake.seen_at("POST", &path)[0].body["attachments"],
        json!(["med_1", "med_2"])
    );
    let id = {
        let mut state = fake.state();
        let id = state.add_conversation(&agent, "Quotes", Some("completed"), false);
        state.add_message(
            &id,
            json!({ "role": "user", "content": null,
                    "metadata": { "attachments": [{ "id": "med_1" }, "med_2"] } }),
        );
        state.add_message(
            &id,
            json!({ "role": "user", "content": "And this", "metadata": { "attachments": ["med_3"] } }),
        );
        id
    };
    let page = platform.messages(&id, None, 20).unwrap();
    let counts: Vec<u32> = page.messages.iter().map(|m| m.attachments).collect();
    assert_eq!(counts, [2, 1], "a line of files alone is kept");
}
