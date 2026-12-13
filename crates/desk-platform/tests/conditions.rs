//! What endue.ai's composer sets on a request (#1429): the agent's models, a turn's model, device and
//! output format, and a conversation's approval level read, changed and started with.

use std::sync::Arc;

use desk_platform::fake::FakePlatform;
use desk_platform::{ApprovalLevel, Conditions, Environment, Platform, Tokens};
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
fn the_agents_models_come_with_its_default_first() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let models = platform.agent_models(&agent).unwrap();
    assert_eq!(
        models.models,
        ["anthropic/claude-sonnet-4.5", "openai/gpt-5.1"]
    );
    assert_eq!(
        models.default.as_deref(),
        Some("anthropic/claude-sonnet-4.5")
    );
    // A bare body, a repeated id and a default outside the list.
    fake.state().answers.insert(
        format!("/api/v1/agents/{agent}/models"),
        json!({ "enabled_models": ["a/one", "a/one", "", "b/two"], "default_model": "c/three" }),
    );
    let models = platform.agent_models(&agent).unwrap();
    assert_eq!(models.models, ["a/one", "b/two"]);
    assert_eq!(models.default.as_deref(), Some("a/one"));
}

#[test]
fn a_turn_carries_its_conditions() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let conversation = platform
        .start_conversation(&agent, None, Some(ApprovalLevel::Ask))
        .unwrap();
    assert_eq!(
        fake.seen_at("POST", "/api/v1/ai/conversations")[0].body,
        json!({ "agent_id": agent, "approval_level": "ask" })
    );
    let conditions = Conditions {
        model: Some("openai/gpt-5.1".into()),
        environment: Some(Environment::Chrome),
        device_id: Some("res_1".into()),
        output_format: Some("presentation".into()),
        ..Conditions::default()
    };
    platform
        .stream_turn_with(
            &conversation,
            "Make the deck",
            "desk_m1",
            &conditions,
            &mut |_| {},
        )
        .unwrap();
    let path = format!("/api/v1/ai/conversations/{}/runs", conversation.id);
    assert_eq!(
        fake.seen_at("POST", &path)[0].body,
        json!({ "agent_id": agent, "content": "Make the deck", "stream": true,
                "client_message_id": "desk_m1", "model": "openai/gpt-5.1",
                "environment": "chrome", "device_id": "res_1", "output_format": "presentation" })
    );
    platform
        .stream_turn_with(
            &conversation,
            "Again",
            "desk_m2",
            &Conditions::default(),
            &mut |_| {},
        )
        .unwrap();
    assert_eq!(
        fake.seen_at("POST", &path)[1].body,
        json!({ "agent_id": agent, "content": "Again", "stream": true, "client_message_id": "desk_m2" })
    );
}

#[test]
fn a_conversations_approval_level_is_read_and_changed() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let conversation = platform.start_conversation(&agent, None, None).unwrap();
    let state = platform.read_conversation(&conversation.id).unwrap();
    assert_eq!(state.approval_level, None, "no level read is the default");
    let now = platform
        .set_approval_level(&conversation.id, ApprovalLevel::AllowAll)
        .unwrap();
    assert_eq!(now, Some(ApprovalLevel::AllowAll));
    let path = format!("/api/v1/ai/conversations/{}", conversation.id);
    assert_eq!(
        fake.seen_at("PATCH", &path)[0].body,
        json!({ "approval_level": "allow_all" })
    );
    let state = platform.read_conversation(&conversation.id).unwrap();
    assert_eq!(state.approval_level, Some(ApprovalLevel::AllowAll));
    assert!(state.last_read_at.is_some());
}
