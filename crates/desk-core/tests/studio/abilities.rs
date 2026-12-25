//! What an agent can do, changed from its window's Studio inspector (ADR 0744): a trait turned off
//! with its settings kept, the tool groups it may not use, and a skill bound, turned off and taken
//! off.

use super::*;

const STUDIO: &str = "studio:manage";

fn shell(tag: &str, fake: &FakePlatform) -> Core {
    let core = desk(tag, fake);
    grant(&core, "desk", json!({"permission": STUDIO}));
    core
}

#[test]
fn a_trait_turns_off_and_the_tool_groups_go_whole() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    if let Some(a) = fake.state().agents.iter_mut().find(|a| a.id == agent) {
        a.traits
            .push(json!({ "trait_key": "personality", "enabled": true, "params": { "v": 1 } }));
    }
    let core = shell("studio-abilities-trait", &fake);
    let scope = json!({"permission": STUDIO});
    let off = call(
        &core,
        "desk",
        "studio.agents.trait",
        json!({"agentId": agent, "key": "personality", "enabled": false, "scope": scope}),
    )
    .unwrap();
    assert_eq!(
        off["trait"],
        json!({ "key": "personality", "enabled": false, "updatedAt": off["trait"]["updatedAt"] })
    );
    let path = format!("/api/v1/agents/{agent}/traits/personality");
    assert_eq!(
        fake.seen_at("PUT", &path)[0].body,
        json!({ "enabled": false, "params": { "v": 1 } })
    );
    call(
        &core,
        "desk",
        "studio.agents.update",
        json!({"agentId": agent, "disabledToolGroups": ["web_fetch", "image", "web_fetch"],
               "scope": scope}),
    )
    .unwrap();
    let settings = format!("/api/v1/agents/{agent}/settings");
    assert_eq!(
        fake.seen_at("PATCH", &settings)[0].body,
        json!({ "disabled_tool_groups": ["image", "web_fetch"] })
    );
}

#[test]
fn an_installed_skill_is_bound_turned_off_and_taken_off() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    fake.state()
        .add_installed_skill("sk_triage", "Mail triage", "Sorts the inbox.");
    let core = shell("studio-abilities-skills", &fake);
    let scope = json!({"permission": STUDIO});
    let installed = call(
        &core,
        "desk",
        "studio.skills.installed",
        json!({"scope": scope}),
    )
    .unwrap();
    assert_eq!(
        installed["skills"],
        json!([{ "id": "sk_triage", "name": "Mail triage", "description": "Sorts the inbox." }])
    );
    let added = call(
        &core,
        "desk",
        "studio.skills.add",
        json!({"agentId": agent, "skillId": "sk_triage", "scope": scope}),
    )
    .unwrap();
    let binding = added["skill"]["id"].as_str().unwrap().to_owned();
    assert_eq!(added["skill"]["name"], "Mail triage");
    assert_eq!(added["skill"]["enabled"], true);
    let off = call(
        &core,
        "desk",
        "studio.skills.update",
        json!({"agentId": agent, "bindingId": binding, "enabled": false, "scope": scope}),
    )
    .unwrap();
    assert_eq!(off["skill"]["enabled"], false);
    let gone = call(
        &core,
        "desk",
        "studio.skills.remove",
        json!({"agentId": agent, "bindingId": binding, "scope": scope}),
    )
    .unwrap();
    assert_eq!(gone, json!({ "removed": true }));
    let missing = call(
        &core,
        "desk",
        "studio.skills.add",
        json!({"agentId": agent, "skillId": "sk_missing", "scope": scope}),
    )
    .unwrap_err();
    assert_eq!(missing.code, ErrorCode::NotFound);
}
