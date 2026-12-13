//! What an agent reaches, changed from its window's Studio inspector (ADR 0745): one of the
//! person's connections bound, turned off and taken off; an attached device made the default and
//! detached; and the device rows say which is the default.

use super::*;

const STUDIO: &str = "studio:manage";

fn shell(tag: &str, fake: &FakePlatform) -> Core {
    let core = desk(tag, fake);
    grant(&core, "desk", json!({"permission": STUDIO}));
    core
}

#[test]
fn a_connection_is_bound_turned_off_and_taken_off() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    fake.state()
        .add_connection("conn_1", "gmail", "Gmail (Ada)");
    let core = shell("studio-resources-connectors", &fake);
    let scope = json!({"permission": STUDIO});
    let listed = call(
        &core,
        "desk",
        "studio.connections.list",
        json!({"scope": scope}),
    )
    .unwrap();
    assert_eq!(
        listed["connections"],
        json!([{ "id": "conn_1", "name": "Gmail (Ada)", "type": "gmail", "status": "active" }])
    );
    let added = call(
        &core,
        "desk",
        "studio.connectors.add",
        json!({"agentId": agent, "connectionId": "conn_1", "scope": scope}),
    )
    .unwrap();
    let binding = added["connector"]["id"].as_str().unwrap().to_owned();
    assert_eq!(added["connector"]["name"], "Gmail (Ada)");
    assert_eq!(added["connector"]["type"], "gmail");
    let off = call(
        &core,
        "desk",
        "studio.connectors.update",
        json!({"agentId": agent, "bindingId": binding, "enabled": false, "scope": scope}),
    )
    .unwrap();
    assert_eq!(off["connector"]["enabled"], false);
    let gone = call(
        &core,
        "desk",
        "studio.connectors.remove",
        json!({"agentId": agent, "bindingId": binding, "scope": scope}),
    )
    .unwrap();
    assert_eq!(gone, json!({ "removed": true }));
}

#[test]
fn a_device_becomes_the_default_and_is_detached() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    fake.state()
        .attach_device(&agent, "dev_mac", "workspace", "MacBook");
    fake.state()
        .attach_device(&agent, "dev_tab", "android", "Tablet");
    let core = shell("studio-resources-devices", &fake);
    let scope = json!({"permission": STUDIO});
    let made = call(
        &core,
        "desk",
        "studio.devices.default",
        json!({"agentId": agent, "deviceId": "dev_mac", "scope": scope}),
    )
    .unwrap();
    assert_eq!(
        made["device"],
        json!({ "id": "dev_mac", "kind": "computer", "name": "MacBook", "workspace": false,
                "isDefault": true })
    );
    let facets = call(
        &core,
        "desk",
        "studio.agents.facets",
        json!({"agentId": agent, "scope": scope}),
    )
    .unwrap();
    assert_eq!(facets["devices"][1]["isDefault"], false);
    let gone = call(
        &core,
        "desk",
        "studio.devices.remove",
        json!({"agentId": agent, "deviceId": "dev_tab", "scope": scope}),
    )
    .unwrap();
    assert_eq!(gone, json!({ "removed": true }));
    let missing = call(
        &core,
        "desk",
        "studio.devices.remove",
        json!({"agentId": agent, "deviceId": "dev_tab", "scope": scope}),
    )
    .unwrap_err();
    assert_eq!(missing.code, ErrorCode::NotFound);
}
