//! An agent's memory in its window's Studio inspector (ADR 0743): a page with each memory's words,
//! one added, changed, put away and deleted, a promise moved on, by the shell alone.

use super::*;

const STUDIO: &str = "studio:manage";

fn shell(tag: &str, fake: &FakePlatform) -> Core {
    let core = desk(tag, fake);
    grant(&core, "desk", json!({"permission": STUDIO}));
    core
}

#[test]
fn the_shell_reads_a_page_of_memories_with_their_words() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let rule = fake
        .state()
        .add_memory(&agent, "procedural", "Put a source link on every summary.");
    fake.state()
        .add_memory(&agent, "prospective", "Send the report by Friday.");
    let core = shell("studio-memories-list", &fake);
    let page = call(
        &core,
        "desk",
        "studio.memories.list",
        json!({"agentId": agent, "limit": 1, "scope": {"permission": STUDIO}}),
    )
    .unwrap();
    assert_eq!(page["total"], 2);
    assert_eq!(page["hasMore"], true);
    assert_eq!(page["memories"][0]["category"], "prospective");
    assert_eq!(page["memories"][0]["status"], "open");
    assert_eq!(page["memories"][0]["scope"], "agent");
    let found = call(
        &core,
        "desk",
        "studio.memories.list",
        json!({"agentId": agent, "query": "source", "scope": {"permission": STUDIO}}),
    )
    .unwrap();
    assert_eq!(found["memories"][0]["id"], rule);
    assert_eq!(
        found["memories"][0]["text"],
        "Put a source link on every summary."
    );
    assert_eq!(found["memories"][0]["archived"], false);
    for caller in [AGENTS, "agent:eris"] {
        let refused = call(
            &core,
            caller,
            "studio.memories.list",
            json!({"agentId": agent, "scope": {"permission": STUDIO}}),
        )
        .unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{caller}");
    }
}

#[test]
fn the_shell_adds_changes_and_deletes_a_memory_and_moves_a_promise_on() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let core = shell("studio-memories-edit", &fake);
    let scope = json!({"permission": STUDIO});
    let made = call(
        &core,
        "desk",
        "studio.memories.create",
        json!({"agentId": agent, "category": "semantic", "key": "tea", "text": "Likes green tea.",
               "pinned": true, "scope": scope}),
    )
    .unwrap();
    let id = made["memory"]["id"].as_str().unwrap().to_owned();
    assert_eq!(made["memory"]["key"], "tea");
    assert_eq!(made["memory"]["pinned"], true);
    let keyless = call(
        &core,
        "desk",
        "studio.memories.create",
        json!({"agentId": agent, "category": "procedural", "text": "Be brief.", "scope": scope}),
    )
    .unwrap_err();
    assert_eq!(keyless.code, ErrorCode::InvalidParams);
    let update = |change: Value| {
        let mut params = json!({"agentId": agent, "memoryId": id, "scope": scope});
        for (k, v) in change.as_object().unwrap() {
            params[k] = v.clone();
        }
        call(&core, "desk", "studio.memories.update", params)
    };
    assert_eq!(
        update(json!({"text": "Likes jasmine tea."})).unwrap()["memory"]["text"],
        "Likes jasmine tea."
    );
    assert_eq!(
        update(json!({"archived": true})).unwrap()["memory"]["archived"],
        true
    );
    let both = update(json!({"pinned": false, "archived": false})).unwrap_err();
    assert_eq!(both.code, ErrorCode::InvalidParams);
    let gone = call(
        &core,
        "desk",
        "studio.memories.remove",
        json!({"agentId": agent, "memoryId": id, "scope": scope}),
    )
    .unwrap();
    assert_eq!(gone, json!({ "removed": true }));
    let promise = fake
        .state()
        .add_memory(&agent, "prospective", "Book the room.");
    let done = call(
        &core,
        "desk",
        "studio.memories.transition",
        json!({"agentId": agent, "memoryId": promise, "status": "done", "scope": scope}),
    )
    .unwrap();
    assert_eq!(done["memory"]["status"], "done");
    let again = call(
        &core,
        "desk",
        "studio.memories.transition",
        json!({"agentId": agent, "memoryId": promise, "status": "open", "scope": scope}),
    )
    .unwrap_err();
    assert_eq!(again.code, ErrorCode::AlreadyExists);
}
