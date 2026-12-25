//! agents.accounts (#863): one account per program and home folder, its id stable and opaque, its
//! label the program's own record of who it is (or the person's name for it), and the sessions of
//! agents.sessions naming theirs.

#[path = "fixtures/local-agents/kit.rs"]
mod kit;
mod support;

use std::fs;

use desk_core::{Core, LocalAgents};
use kit::*;
use serde_json::{Value, json};
use support::*;

fn accounts(core: &Core) -> Vec<Value> {
    agents(core, "agents.accounts", json!({})).unwrap()["accounts"]
        .as_array()
        .unwrap()
        .clone()
}

fn of<'a>(accounts: &'a [Value], agent: &str) -> &'a Value {
    accounts.iter().find(|a| a["agent"] == agent).unwrap()
}

fn is_account_id(id: &Value) -> bool {
    id.as_str().is_some_and(|id| {
        id.len() == 16 && id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
    })
}

#[test]
fn an_account_id_is_stable_and_differs_between_two_homes() {
    let home = usage_home("accounts-stable");
    let one = accounts(&desk(&home));
    let two = accounts(&desk(&home));
    assert_eq!(one.len(), 2);
    for agent in ["claude", "codex"] {
        assert_eq!(of(&one, agent)["id"], of(&two, agent)["id"]);
        assert!(
            is_account_id(&of(&one, agent)["id"]),
            "{:?}",
            of(&one, agent)
        );
    }
    assert_ne!(of(&one, "claude")["id"], of(&one, "codex")["id"]);

    // A second Claude Code home (CLAUDE_CONFIG_DIR) signed in as the same person.
    let other = home.join("second-claude");
    fs::create_dir_all(&other).unwrap();
    fs::copy(
        home.join(".claude/.claude.json"),
        other.join(".claude.json"),
    )
    .unwrap();
    let mut options = options(&home);
    options.claude_home = other;
    let core = Core::new(roots(&home)).with_local_agents(LocalAgents::new(options));
    grant(&core, "desk", scope());
    let second = accounts(&core);
    assert_eq!(of(&second, "claude")["label"], of(&one, "claude")["label"]);
    assert_ne!(of(&second, "claude")["id"], of(&one, "claude")["id"]);
    assert!(is_account_id(&of(&second, "claude")["id"]));
}

#[test]
fn a_label_is_the_programs_own_and_a_replacement_survives_a_restart() {
    let home = usage_home("accounts-label");
    let core = desk(&home);
    let listed = accounts(&core);
    let claude = of(&listed, "claude").clone();
    assert_eq!(claude["label"], "person@example.com");
    assert_eq!(claude["organisation"], "Example Studio");
    let codex = of(&listed, "codex").clone();
    assert_eq!(codex["label"], "~/.codex");

    let named = agents(
        &core,
        "agents.accounts.label",
        json!({ "agent": "codex", "account": codex["id"], "label": "Work Codex" }),
    )
    .unwrap();
    assert_eq!(named["account"]["label"], "Work Codex");
    drop(core);

    let restarted = desk(&home);
    assert_eq!(of(&accounts(&restarted), "codex")["label"], "Work Codex");
    let back = agents(
        &restarted,
        "agents.accounts.label",
        json!({ "agent": "codex", "account": codex["id"] }),
    )
    .unwrap();
    assert_eq!(back["account"]["label"], "~/.codex");
    assert_eq!(of(&accounts(&desk(&home)), "codex")["label"], "~/.codex");

    let unknown = agents(
        &restarted,
        "agents.accounts.label",
        json!({ "agent": "codex", "account": "0000000000000000", "label": "x" }),
    )
    .unwrap_err();
    assert_eq!(serde_json::to_value(unknown.code).unwrap(), "not_found");
}

#[test]
fn sessions_name_their_account_and_accounts_carry_their_readers_capability() {
    let home = usage_home("accounts-sessions");
    let core = desk(&home);
    let listed = accounts(&core);
    for agent in ["claude", "codex"] {
        let account = of(&listed, agent);
        let sessions = agents(&core, "agents.sessions", json!({ "agent": agent })).unwrap();
        let sessions = sessions["sessions"].as_array().unwrap();
        assert!(!sessions.is_empty());
        assert!(
            sessions.iter().all(|s| s["account"] == account["id"]),
            "{sessions:?}"
        );
        let capability = &account["capability"];
        for key in ["tokens", "limits", "account"] {
            assert!(capability[key].is_boolean(), "{agent} {key}");
        }
        assert_eq!(capability["tokens"], true);
    }
    assert_eq!(of(&listed, "claude")["capability"]["account"], true);
    assert_eq!(of(&listed, "codex")["capability"]["account"], false);
    assert_eq!(of(&listed, "codex")["capability"]["limits"], true);
}
