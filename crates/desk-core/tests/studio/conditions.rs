//! A request's conditions in an endue AI agent's composer (ADR 0730): the agent's models, a line's
//! conditions reaching the platform, a new chat's approval level, the conversation's level read and
//! changed by the shell alone.

use super::*;

const STUDIO: &str = "studio:manage";

fn shell(tag: &str, fake: &FakePlatform) -> Core {
    let core = desk(tag, fake);
    grant(&core, "desk", json!({"permission": STUDIO}));
    core
}

#[test]
fn the_agents_models_come_with_its_default() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let core = shell("studio-conditions-models", &fake);
    let models = call(
        &core,
        "desk",
        "studio.agents.models",
        json!({"agentId": agent, "scope": {"permission": STUDIO}}),
    )
    .unwrap();
    assert_eq!(
        models,
        json!({ "models": ["anthropic/claude-sonnet-4.5", "openai/gpt-5.1"],
                "default": "anthropic/claude-sonnet-4.5" })
    );
}

#[test]
fn a_lines_conditions_and_a_new_chats_level_reach_endue_ai() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let core = shell("studio-conditions-send", &fake);
    let events = core.events().subscribe_addressed();
    let sent = call(
        &core,
        "desk",
        "studio.chat.send",
        json!({"agentId": agent, "text": "Make the deck", "messageId": "desk_0123456789ab",
               "model": "openai/gpt-5.1", "environment": "chrome", "deviceId": "res_1",
               "outputFormat": "presentation", "approvalLevel": "allowAll",
               "scope": {"permission": STUDIO}}),
    )
    .unwrap();
    let conversation = sent["conversationId"].as_str().unwrap().to_owned();
    wait_for(&events, "studio.chat.event");
    assert_eq!(
        fake.seen_at("POST", "/api/v1/ai/conversations")[0].body,
        json!({ "agent_id": agent, "approval_level": "allow_all" })
    );
    let runs = format!("/api/v1/ai/conversations/{conversation}/runs");
    let body = &fake.seen_at("POST", &runs)[0].body;
    assert_eq!(body["model"], "openai/gpt-5.1");
    assert_eq!(body["environment"], "chrome");
    assert_eq!(body["device_id"], "res_1");
    assert_eq!(body["output_format"], "presentation");
    let refused = call(
        &core,
        "desk",
        "studio.chat.send",
        json!({"agentId": agent, "text": "Hi", "messageId": "desk_0123456789cd",
               "model": "has spaces", "scope": {"permission": STUDIO}}),
    )
    .unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams);
}

#[test]
fn the_conversations_level_is_read_and_changed_by_the_shell_alone() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let conversation = fake.state().add_conversation(&agent, "Deck", None, false);
    let core = shell("studio-conditions-level", &fake);
    let read = |core: &Core| {
        call(
            core,
            "desk",
            "studio.conversations.read",
            json!({"conversationId": conversation, "scope": {"permission": STUDIO}}),
        )
        .unwrap()
    };
    assert!(read(&core).get("approvalLevel").is_none());
    let changed = call(
        &core,
        "desk",
        "studio.conversations.approval",
        json!({"conversationId": conversation, "approvalLevel": "ask",
               "scope": {"permission": STUDIO}}),
    )
    .unwrap();
    assert_eq!(changed, json!({ "approvalLevel": "ask" }));
    assert_eq!(read(&core)["approvalLevel"], "ask");
    for caller in [AGENTS, "agent:eris"] {
        let refused = call(
            &core,
            caller,
            "studio.conversations.approval",
            json!({"conversationId": conversation, "approvalLevel": "allowAll",
                   "scope": {"permission": STUDIO}}),
        )
        .unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{caller}");
    }
}
