//! What an agent can do, changed from its window's Studio inspector (#1444): a trait turned on or
//! off with its settings kept, the built-in tool groups it may not use, a skill turned on or off,
//! taken off, and one of the person's installed skills bound to it.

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
fn a_trait_is_turned_off_with_its_settings_kept() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    if let Some(a) = fake.state().agents.iter_mut().find(|a| a.id == agent) {
        a.traits
            .push(json!({ "trait_key": "self_evolving", "enabled": true,
                              "params": { "routine_id": "rtn_1" } }));
    }
    let off = platform.set_trait(&agent, "self_evolving", false).unwrap();
    assert!(!off.enabled);
    let path = format!("/api/v1/agents/{agent}/traits/self_evolving");
    assert_eq!(
        fake.seen_at("PUT", &path)[0].body,
        json!({ "enabled": false, "params": { "routine_id": "rtn_1" } })
    );
    let fresh = platform.set_trait(&agent, "autonomy", true).unwrap();
    assert!(fresh.enabled);
    let path = format!("/api/v1/agents/{agent}/traits/autonomy");
    assert_eq!(
        fake.seen_at("PUT", &path)[0].body,
        json!({ "enabled": true, "params": {} })
    );
    assert_eq!(
        platform
            .set_trait(&agent, "telepathy", true)
            .unwrap_err()
            .kind,
        ErrorKind::Invalid
    );
}

#[test]
fn the_tool_groups_the_agent_may_not_use_go_whole() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    let patch = SettingsPatch {
        disabled_tool_groups: Some(vec!["web_fetch".into(), "image".into()]),
        ..SettingsPatch::default()
    };
    let settings = platform.update_settings(&agent, &patch).unwrap();
    assert_eq!(settings.disabled_tool_groups, ["web_fetch", "image"]);
    let path = format!("/api/v1/agents/{agent}/settings");
    assert_eq!(
        fake.seen_at("PATCH", &path)[0].body,
        json!({ "disabled_tool_groups": ["web_fetch", "image"] })
    );
}

#[test]
fn an_installed_skill_is_bound_turned_off_and_taken_off() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    fake.state()
        .add_installed_skill("sk_triage", "Mail triage", "Sorts the inbox.");
    fake.state()
        .add_installed_skill("sk_brief", "Morning brief", "");
    let installed = platform.installed_skills().unwrap();
    assert_eq!(
        installed
            .iter()
            .map(|s| s.name.as_str())
            .collect::<Vec<_>>(),
        ["Mail triage", "Morning brief"]
    );
    assert_eq!(installed[1].description, None);
    let bound = platform.add_skill(&agent, "sk_triage").unwrap();
    assert!(bound.enabled);
    assert_eq!(bound.skill_name.as_deref(), Some("Mail triage"));
    let off = platform.set_skill(&agent, &bound.id, false).unwrap();
    assert!(!off.enabled);
    platform.remove_skill(&agent, &bound.id).unwrap();
    assert!(platform.skills(&agent).unwrap().is_empty());
    assert_eq!(
        platform.add_skill(&agent, "sk_missing").unwrap_err().kind,
        ErrorKind::NotFound
    );
}
