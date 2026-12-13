//! How requests reach an agent, changed from its window's Studio inspector (ADR 0747): a channel
//! pairing turned off and removed, Live and MCP switched and read back with the endpoint, and a key
//! of the agent's own made by the shell alone and revoked.

use super::*;

const STUDIO: &str = "studio:manage";

fn shell(tag: &str, fake: &FakePlatform) -> Core {
    let core = desk(tag, fake);
    grant(&core, "desk", json!({"permission": STUDIO}));
    grant(&core, AGENTS, json!({"permission": STUDIO}));
    core
}

#[test]
fn a_pairing_turns_off_and_live_and_mcp_switch() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    fake.state().add_pairing(&agent, "cp_1", "slack", "Acme");
    let core = shell("studio-reach-switch", &fake);
    let scope = json!({"permission": STUDIO});
    let off = call(
        &core,
        "desk",
        "studio.channels.update",
        json!({"agentId": agent, "pairingId": "cp_1", "active": false, "scope": scope}),
    )
    .unwrap();
    assert_eq!(off["channel"]["status"], "inactive");
    assert_eq!(off["channel"]["name"], "Acme");
    call(
        &core,
        "desk",
        "studio.agents.update",
        json!({"agentId": agent, "liveEnabled": true, "mcpEnabled": true, "mcpAssets": true,
               "scope": scope}),
    )
    .unwrap();
    let settings = format!("/api/v1/agents/{agent}/settings");
    assert_eq!(
        fake.seen_at("PATCH", &settings)[0].body,
        json!({ "live": { "enabled": true }, "mcp": { "enabled": true, "assets": true } })
    );
    let facets = call(
        &core,
        "desk",
        "studio.agents.facets",
        json!({"agentId": agent, "scope": scope}),
    )
    .unwrap();
    assert_eq!(
        facets["settings"]["live"],
        json!({ "enabled": true, "listed": false })
    );
    assert_eq!(
        facets["settings"]["mcp"],
        json!({ "enabled": true, "assets": true })
    );
    assert_eq!(
        facets["apiEndpoint"],
        format!("{}/api/public/v1/agents/{agent}/invoke", fake.url())
    );
    let gone = call(
        &core,
        "desk",
        "studio.channels.remove",
        json!({"agentId": agent, "pairingId": "cp_1", "scope": scope}),
    )
    .unwrap();
    assert_eq!(gone, json!({ "removed": true }));
}

#[test]
fn the_shell_alone_makes_a_key_and_sees_its_secret() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let core = shell("studio-reach-keys", &fake);
    let scope = json!({"permission": STUDIO});
    let refused = call(
        &core,
        AGENTS,
        "studio.keys.create",
        json!({"agentId": agent, "name": "Theirs", "scope": scope}),
    )
    .unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    let made = call(
        &core,
        "desk",
        "studio.keys.create",
        json!({"agentId": agent, "name": "Back office", "expiresInDays": 30, "scope": scope}),
    )
    .unwrap();
    assert!(made["secret"].as_str().unwrap().starts_with("sk_"));
    assert_eq!(made["key"]["name"], "Back office");
    assert!(
        made["endpoint"]
            .as_str()
            .unwrap()
            .ends_with(&format!("/agents/{agent}/invoke"))
    );
    let id = made["key"]["id"].as_str().unwrap().to_owned();
    let revoked = call(
        &core,
        "desk",
        "studio.keys.revoke",
        json!({"agentId": agent, "keyId": id, "scope": scope}),
    )
    .unwrap();
    assert_eq!(revoked, json!({ "revoked": true }));
}
