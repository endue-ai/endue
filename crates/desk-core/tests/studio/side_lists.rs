//! An endue AI agent's side, as endue.ai's sidebar (ADR 0741): a section of one agent's
//! conversations read with endue.ai's filters, where one came in from, a topic made by its name and
//! a conversation pinned and put away by the shell alone.

use super::*;

const STUDIO: &str = "studio:manage";

fn shell(tag: &str, fake: &FakePlatform) -> Core {
    let core = desk(tag, fake);
    grant(&core, "desk", json!({"permission": STUDIO}));
    core
}

#[test]
fn a_section_is_read_with_endue_ais_filters() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let slack = fake.state().add_conversation(&agent, "#sales", None, false);
    for row in fake.state().conversations.iter_mut() {
        if row["id"] == slack.as_str() {
            row["metadata"] = json!({ "channel": { "provider": "slack", "name": "#sales" } });
        }
    }
    let core = shell("studio-side-sections", &fake);
    let list = |section: &str| {
        call(
            &core,
            "desk",
            "studio.conversations.list",
            json!({"agentId": agent, "section": section, "scope": {"permission": STUDIO}}),
        )
        .unwrap()
    };
    let channels = list("channel");
    assert_eq!(channels["conversations"][0]["id"], slack);
    assert_eq!(channels["conversations"][0]["source"], "channel");
    assert_eq!(
        channels["conversations"][0]["channel"],
        json!({ "provider": "slack", "name": "#sales" })
    );
    list("recent");
    list("mcp");
    let seen = fake.seen_at("GET", "/api/v1/ai/conversations");
    assert_eq!(
        seen[0].query.get("source").map(String::as_str),
        Some("channel")
    );
    assert_eq!(seen[1].query.get("topic").map(String::as_str), Some("none"));
    assert_eq!(
        seen[1].query.get("exclude_origin").map(String::as_str),
        Some("routine")
    );
    assert_eq!(seen[2].query.get("via").map(String::as_str), Some("mcp"));
    let unnamed = call(
        &core,
        "desk",
        "studio.conversations.list",
        json!({"section": "pinned", "scope": {"permission": STUDIO}}),
    )
    .unwrap_err();
    assert_eq!(unnamed.code, ErrorCode::InvalidParams);
}

#[test]
fn the_shell_makes_a_topic_and_pins_and_puts_away_a_conversation() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let conversation = fake.state().add_conversation(&agent, "Plan", None, false);
    let core = shell("studio-side-edit", &fake);
    let made = call(
        &core,
        "desk",
        "studio.topics.create",
        json!({"agentId": agent, "name": "Launch", "scope": {"permission": STUDIO}}),
    )
    .unwrap();
    assert_eq!(made["topic"]["name"], "Launch");
    assert_eq!(made["topic"]["threadCount"], 0);
    for change in [json!({"pinned": true}), json!({"archived": true})] {
        let mut params = json!({"conversationId": conversation, "scope": {"permission": STUDIO}});
        for (k, v) in change.as_object().unwrap() {
            params[k] = v.clone();
        }
        let done = call(&core, "desk", "studio.conversations.update", params).unwrap();
        assert_eq!(done, json!({ "updated": true }));
    }
    let path = format!("/api/v1/ai/conversations/{conversation}");
    let sent: Vec<Value> = fake
        .seen_at("PATCH", &path)
        .into_iter()
        .map(|s| s.body)
        .collect();
    assert_eq!(
        sent,
        [json!({ "pinned": true }), json!({ "status": "archived" })]
    );
    let both = call(
        &core,
        "desk",
        "studio.conversations.update",
        json!({"conversationId": conversation, "pinned": false, "archived": false,
               "scope": {"permission": STUDIO}}),
    )
    .unwrap_err();
    assert_eq!(both.code, ErrorCode::InvalidParams);
    for caller in [AGENTS, "agent:eris"] {
        let refused = call(
            &core,
            caller,
            "studio.topics.create",
            json!({"agentId": agent, "name": "Theirs", "scope": {"permission": STUDIO}}),
        )
        .unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{caller}");
    }
}
