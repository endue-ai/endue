//! An agent's documents in its window's Studio inspector (ADR 0746): the first collection made when
//! the first document is added, the documents with their state, a new version, a change at a stale
//! version refused, a version's text, and the shell alone.

use super::*;

const STUDIO: &str = "studio:manage";

fn shell(tag: &str, fake: &FakePlatform) -> Core {
    let core = desk(tag, fake);
    grant(&core, "desk", json!({"permission": STUDIO}));
    core
}

#[test]
fn the_shell_adds_reads_saves_and_deletes_a_document() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let core = shell("studio-knowledge", &fake);
    let scope = json!({"permission": STUDIO});
    let none = call(
        &core,
        "desk",
        "studio.knowledge.list",
        json!({"agentId": agent, "scope": scope}),
    )
    .unwrap();
    assert_eq!(none, json!({ "documents": [] }));
    call(
        &core,
        "desk",
        "studio.knowledge.add",
        json!({"agentId": agent, "title": "Office hours", "content": "From 9 to 18.", "scope": scope}),
    )
    .unwrap();
    assert_eq!(
        fake.state().knowledge_collections[0]["name"],
        "My documents"
    );
    let listed = call(
        &core,
        "desk",
        "studio.knowledge.list",
        json!({"agentId": agent, "scope": scope}),
    )
    .unwrap();
    let doc = listed["documents"][0].clone();
    assert_eq!(doc["title"], "Office hours");
    assert_eq!(doc["state"], "searchable");
    assert_eq!(doc["version"], 1);
    let id = doc["id"].as_str().unwrap().to_owned();
    call(
        &core,
        "desk",
        "studio.knowledge.save",
        json!({"agentId": agent, "documentId": id, "title": "Office hours", "content": "From 10.",
               "version": 1, "scope": scope}),
    )
    .unwrap();
    let off = call(
        &core,
        "desk",
        "studio.knowledge.update",
        json!({"agentId": agent, "documentId": id, "enabled": false, "version": 2, "scope": scope}),
    )
    .unwrap();
    assert_eq!(off["document"]["state"], "excluded");
    let stale = call(
        &core,
        "desk",
        "studio.knowledge.update",
        json!({"agentId": agent, "documentId": id, "archived": true, "version": 2, "scope": scope}),
    )
    .unwrap_err();
    assert_eq!(stale.code, ErrorCode::AlreadyExists);
    let version = off["document"]["latestVersionId"]
        .as_str()
        .unwrap()
        .to_owned();
    let read = call(
        &core,
        "desk",
        "studio.knowledge.read",
        json!({"agentId": agent, "documentId": id, "versionId": version, "scope": scope}),
    )
    .unwrap();
    assert_eq!(read["content"], "From 10.");
    assert_eq!(read["versionNo"], 2);
    let gone = call(
        &core,
        "desk",
        "studio.knowledge.remove",
        json!({"agentId": agent, "documentId": id, "version": 3, "scope": scope}),
    )
    .unwrap();
    assert_eq!(gone, json!({ "removed": true }));
    for caller in [AGENTS, "agent:eris"] {
        let refused = call(
            &core,
            caller,
            "studio.knowledge.list",
            json!({"agentId": agent, "scope": scope}),
        )
        .unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{caller}");
    }
}
