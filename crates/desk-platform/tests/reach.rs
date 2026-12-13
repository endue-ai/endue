//! How requests reach an agent, changed from its window's Studio inspector (#1450): a channel
//! pairing turned off and removed, Live and MCP switched, and a key of the agent's own made.

use std::sync::Arc;

use desk_platform::fake::FakePlatform;
use desk_platform::wire::SettingsPatch;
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
fn a_pairing_is_turned_off_and_removed() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    fake.state().add_pairing(&agent, "cp_1", "slack", "Acme");
    let off = platform.set_channel(&agent, "cp_1", false).unwrap();
    assert_eq!(off.status, "inactive");
    let path = format!("/api/v1/agents/{agent}/channel-pairings/cp_1");
    assert_eq!(
        fake.seen_at("PATCH", &path)[0].body,
        json!({ "status": "inactive" })
    );
    platform.remove_channel(&agent, "cp_1").unwrap();
    assert!(platform.channel_pairings(&agent).unwrap().is_empty());
    assert_eq!(
        platform.remove_channel(&agent, "cp_1").unwrap_err().kind,
        ErrorKind::NotFound
    );
}

#[test]
fn live_and_mcp_switch_with_only_the_keys_sent() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    let patch = SettingsPatch {
        live_enabled: Some(true),
        mcp_enabled: Some(true),
        mcp_assets: Some(true),
        ..SettingsPatch::default()
    };
    let settings = platform.update_settings(&agent, &patch).unwrap();
    assert_eq!(settings.live.map(|l| l.enabled), Some(true));
    assert_eq!(
        settings.mcp.map(|m| (m.enabled, m.assets)),
        Some((true, true))
    );
    let path = format!("/api/v1/agents/{agent}/settings");
    assert_eq!(
        fake.seen_at("PATCH", &path)[0].body,
        json!({ "live": { "enabled": true }, "mcp": { "enabled": true, "assets": true } })
    );
}

#[test]
fn a_key_of_the_agents_own_is_made_with_its_secret_once() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    let key = platform
        .create_agent_key(&agent, " Back office ", Some(90))
        .unwrap();
    assert!(key.secret.starts_with("sk_"));
    assert!(!format!("{key:?}").contains(&key.secret));
    assert_eq!(
        fake.seen_at("POST", "/api/v1/me/api-keys")[0].body,
        json!({ "name": "Back office", "agent_id": agent, "scopes": ["agents:read", "agents:invoke"],
                "expires_in_days": 90 })
    );
    assert_eq!(
        platform
            .create_agent_key(&agent, "x", Some(7))
            .unwrap_err()
            .kind,
        ErrorKind::Invalid
    );
    platform.revoke_key(&key.id).unwrap();
}
