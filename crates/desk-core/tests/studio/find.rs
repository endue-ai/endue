//! Words found in an agent's conversation and its pinned messages (ADR 0750): every match in
//! reading order with its words marked, a message pinned, read back in the thread and the pins,
//! and unpinned.

use super::*;

const STUDIO: &str = "studio:manage";

#[test]
fn words_are_found_and_a_message_is_pinned() {
    let fake = FakePlatform::start();
    let conversation = {
        let mut state = fake.state();
        let agent = state.add_agent("Miso", "Mail");
        let id = state.add_conversation(&agent, "Dentist", Some("completed"), false);
        state.add_message(
            &id,
            json!({ "id": "msg_1", "role": "user", "content": "Move my dentist" }),
        );
        state.add_message(
            &id,
            json!({ "id": "msg_2", "role": "assistant", "content": "The Dentist is on Friday." }),
        );
        id
    };
    let core = desk("studio-find", &fake);
    grant(&core, "desk", json!({"permission": STUDIO}));
    let scope = json!({"permission": STUDIO});
    let found = call(
        &core,
        "desk",
        "studio.messages.find",
        json!({"conversationId": conversation, "query": "dentist", "scope": scope}),
    )
    .unwrap();
    assert_eq!(found["truncated"], false);
    assert_eq!(found["matches"][0]["messageId"], "msg_1");
    assert_eq!(
        found["matches"][1]["spans"],
        json!([{ "start": 4, "end": 11 }])
    );
    let pinned = call(
        &core,
        "desk",
        "studio.messages.pin",
        json!({"conversationId": conversation, "messageId": "msg_2", "pinned": true, "scope": scope}),
    )
    .unwrap();
    assert!(pinned["pinnedAt"].is_string());
    let page = call(
        &core,
        "desk",
        "studio.messages.list",
        json!({"conversationId": conversation, "scope": scope}),
    )
    .unwrap();
    assert_eq!(page["messages"][1]["pinnedAt"], pinned["pinnedAt"]);
    assert!(page["messages"][0].get("pinnedAt").is_none());
    let pins = call(
        &core,
        "desk",
        "studio.messages.pins",
        json!({"conversationId": conversation, "scope": scope}),
    )
    .unwrap();
    assert_eq!(pins["pins"][0]["text"], "The Dentist is on Friday.");
    assert_eq!(pins["pins"][0]["role"], "assistant");
    let unpinned = call(
        &core,
        "desk",
        "studio.messages.pin",
        json!({"conversationId": conversation, "messageId": "msg_2", "pinned": false, "scope": scope}),
    )
    .unwrap();
    assert_eq!(unpinned, json!({}));
}

#[test]
fn a_conversation_is_rewound_from_a_message() {
    let fake = FakePlatform::start();
    let conversation = {
        let mut state = fake.state();
        let agent = state.add_agent("Miso", "Mail");
        let id = state.add_conversation(&agent, "Dentist", Some("completed"), false);
        state.add_message(
            &id,
            json!({ "id": "msg_1", "role": "user", "content": "Move it" }),
        );
        state.add_message(
            &id,
            json!({ "id": "msg_2", "role": "assistant", "content": "Done." }),
        );
        id
    };
    let core = desk("studio-rewind", &fake);
    grant(&core, "desk", json!({"permission": STUDIO}));
    let scope = json!({"permission": STUDIO});
    let rewound = call(
        &core,
        "desk",
        "studio.messages.rewind",
        json!({"conversationId": conversation, "messageId": "msg_1", "scope": scope}),
    )
    .unwrap();
    assert_eq!(rewound, json!({ "rewound": 2 }));
    let gone = call(
        &core,
        "desk",
        "studio.messages.rewind",
        json!({"conversationId": conversation, "messageId": "msg_1", "scope": scope}),
    )
    .unwrap_err();
    assert_eq!(gone.code, ErrorCode::NotFound);
}

#[test]
fn the_palette_reads_skill_commands_and_renames_a_conversation() {
    let fake = FakePlatform::start();
    let (agent, conversation) = {
        let mut state = fake.state();
        let agent = state.add_agent("Miso", "Mail");
        state.resolve_skills(
            &agent,
            json!([{ "skill_slug": "news", "skill_name": "News",
                     "commands": [{ "name": "digest", "description": "Sum up the news" }] }]),
        );
        let id = state.add_conversation(&agent, "Chat", Some("completed"), false);
        (agent, id)
    };
    let core = desk("studio-palette", &fake);
    grant(&core, "desk", json!({"permission": STUDIO}));
    let scope = json!({"permission": STUDIO});
    let read = call(
        &core,
        "desk",
        "studio.skills.commands",
        json!({"agentId": agent, "scope": scope}),
    )
    .unwrap();
    assert_eq!(
        read["commands"],
        json!([{ "label": "/news", "tool": "news__digest", "skill": "News",
                 "description": "Sum up the news", "confirms": false }])
    );
    call(
        &core,
        "desk",
        "studio.conversations.update",
        json!({"conversationId": conversation, "title": "Weekly review", "scope": scope}),
    )
    .unwrap();
    let patch = format!("/api/v1/ai/conversations/{conversation}");
    assert_eq!(
        fake.seen_at("PATCH", &patch)[0].body,
        json!({ "title": "Weekly review" })
    );
    let refused = call(
        &core,
        "desk",
        "studio.chat.send",
        json!({"agentId": agent, "conversationId": conversation, "text": "/news",
               "messageId": "desk_0123456789abcdef", "invokedTool": "News Digest", "scope": scope}),
    )
    .unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams);
}
