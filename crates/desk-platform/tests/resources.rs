//! What an agent reaches, changed from its window's Studio inspector (#1446): one of the person's
//! connections bound, turned off and taken off; an attached device made the default of its kind
//! and detached.

use std::sync::Arc;

use desk_platform::fake::FakePlatform;
use desk_platform::{ErrorKind, Platform, Tokens};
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
fn a_connection_is_bound_turned_off_and_taken_off() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    fake.state()
        .add_connection("conn_1", "gmail", "Gmail (Ada)");
    fake.state().add_connection("conn_2", "notion", "Notion");
    let connections = platform.connections().unwrap();
    assert_eq!(connections.len(), 2);
    assert_eq!(connections[0].display_name.as_deref(), Some("Gmail (Ada)"));
    let seen = fake.seen_at("GET", "/api/v1/connections");
    assert_eq!(seen[0].query.get("limit").map(String::as_str), Some("200"));
    let bound = platform.bind_connector(&agent, "conn_1").unwrap();
    assert!(bound.enabled);
    assert_eq!(bound.connection_id, "conn_1");
    let path = format!("/api/v1/agents/{agent}/connectors");
    assert_eq!(
        fake.seen_at("POST", &path)[0].body,
        json!({ "connection_id": "conn_1" })
    );
    let off = platform.set_connector(&agent, &bound.id, false).unwrap();
    assert!(!off.enabled);
    platform.unbind_connector(&agent, &bound.id).unwrap();
    assert!(platform.connectors(&agent).unwrap().is_empty());
    assert_eq!(
        platform.bind_connector(&agent, "conn_9").unwrap_err().kind,
        ErrorKind::NotFound
    );
}

#[test]
fn a_device_becomes_the_default_of_its_kind_and_is_detached() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    fake.state()
        .attach_device(&agent, "dev_mac", "workspace", "MacBook");
    fake.state()
        .attach_device(&agent, "dev_mini", "workspace", "Mac mini");
    let made = platform.default_device(&agent, "dev_mini").unwrap();
    assert!(made.is_default);
    let path = format!("/api/v1/agents/{agent}/os-devices/dev_mini");
    assert_eq!(
        fake.seen_at("PUT", &path)[0].body,
        json!({ "is_default": true })
    );
    let devices = platform.os_devices(&agent).unwrap();
    assert_eq!(
        devices
            .iter()
            .map(|d| (d.device_id.as_str(), d.is_default))
            .collect::<Vec<_>>(),
        [("dev_mac", false), ("dev_mini", true)]
    );
    platform.detach_device(&agent, "dev_mac").unwrap();
    assert_eq!(platform.os_devices(&agent).unwrap().len(), 1);
    assert_eq!(
        platform.detach_device(&agent, "dev_mac").unwrap_err().kind,
        ErrorKind::NotFound
    );
}
