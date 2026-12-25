use desk_bridge::BrainName;
use serde_json::{Value, json};

use super::{BrainRef, Roles, on_this_computer};

fn roles(settings: Value) -> Roles {
    Roles::read(|key| settings.get(key).cloned())
}

fn named(name: BrainName) -> BrainRef {
    BrainRef::Named(name)
}

fn lab() -> BrainRef {
    BrainRef::Connection("lab".to_owned())
}

fn connections() -> Value {
    json!({
        "lab": { "kind": "openai-compatible", "name": "LM Studio",
                 "url": "http://127.0.0.1:1234/v1", "model": "qwen3" },
        "router": { "kind": "openai-compatible", "name": "OpenRouter",
                    "url": "https://openrouter.ai/api/v1", "model": "qwen/qwen3", "key": "router" },
    })
}

#[test]
fn a_role_names_a_brain_or_a_connection() {
    assert_eq!(BrainRef::parse("claude"), Some(named(BrainName::Claude)));
    assert_eq!(BrainRef::parse(" connection:lab "), Some(lab()));
    assert_eq!(BrainRef::parse("custom"), None);
    assert_eq!(BrainRef::parse("connection:My Lab"), None);
    assert_eq!(BrainRef::parse("gpt"), None);
    assert_eq!(lab().to_string(), "connection:lab");
    assert_eq!(named(BrainName::Endue).to_string(), "endue");
}

#[test]
fn a_loopback_address_is_this_computer() {
    assert!(on_this_computer("http://127.0.0.1:1234/v1"));
    assert!(on_this_computer("http://localhost:8080/v1"));
    assert!(on_this_computer("http://[::1]:11434/v1"));
    assert!(!on_this_computer("https://openrouter.ai/api/v1"));
    assert!(!on_this_computer("http://192.168.0.4:1234/v1"));
    assert!(!on_this_computer("http://127.0.0.1.example.com/v1"));
}

#[test]
fn the_chain_is_work_then_the_persons_order_then_the_desks_each_once() {
    let roles = roles(json!({
        "use": "endue", "work": "connection:lab",
        "fallback": ["claude", "connection:router", "connection:lab"],
        "connections": connections(),
    }));
    assert!(roles.wrong.is_empty(), "{:?}", roles.wrong);
    let chain = roles.chain(&named(BrainName::Endue));
    assert_eq!(
        chain,
        [
            lab(),
            named(BrainName::Claude),
            BrainRef::Connection("router".to_owned()),
            named(BrainName::Codex),
            named(BrainName::Local),
        ]
    );
}

#[test]
fn a_brain_on_this_computer_falls_only_to_brains_on_it() {
    let roles = roles(json!({
        "use": "connection:lab", "fallback": ["claude", "connection:router"],
        "connections": connections(),
    }));
    assert_eq!(roles.chain(&lab()), [named(BrainName::Local)]);
    let only = self::roles(json!({
        "use": "connection:router", "work": "connection:lab", "local-only": true,
        "connections": connections(),
    }));
    assert_eq!(
        only.talk, None,
        "a connection off this computer is no choice under local-only"
    );
    assert_eq!(only.first(), [named(BrainName::Local)]);
    assert_eq!(only.chain(&named(BrainName::Local)), [lab()]);
    assert_eq!(only.wrong.len(), 1);
}

#[test]
fn what_names_nothing_is_skipped_and_said() {
    let roles = roles(json!({
        "use": "connection:gone", "work": "", "fallback": "claude",
        "connections": { "bad": { "kind": "openai-compatible", "name": "x", "url": "ftp://x", "model": "m" } },
    }));
    assert_eq!(roles.talk, None);
    assert_eq!(roles.work, None);
    assert!(roles.connections.is_empty());
    assert_eq!(roles.wrong.len(), 3, "{:?}", roles.wrong);
    // The desk's order is there whatever the person set.
    assert_eq!(
        roles.chain(&named(BrainName::Endue)),
        [
            named(BrainName::Codex),
            named(BrainName::Claude),
            named(BrainName::Local)
        ]
    );
}

#[test]
fn a_connection_keeps_the_name_of_its_key_never_a_key() {
    let roles = roles(json!({ "connections": connections() }));
    let router = &roles.connections["router"];
    assert_eq!(router.key.as_deref(), Some("router"));
    assert!(!router.on_this_computer());
    assert_eq!(router.to_value()["key"], "router");
    assert!(router.to_value().get("id").is_none());
}
