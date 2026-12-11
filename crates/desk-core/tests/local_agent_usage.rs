//! agents.usage (#863): the tokens each local agent session used, counted from the programs' own
//! session files, by account and then by day, hour, session, model or project. The fixtures are
//! hand-written Claude Code and Codex homes; the expected rows are the hand-counted vectors.

#[path = "fixtures/local-agents/kit.rs"]
mod kit;
mod support;

use desk_bridge::BridgeRequest;
use desk_core::{Core, LocalAgents};
use kit::*;
use serde_json::{Value, json};
use support::*;

fn code(error: desk_bridge::BridgeError) -> Value {
    serde_json::to_value(error.code).unwrap()
}

#[test]
fn rows_equal_the_hand_counted_table_for_each_grouping() {
    let home = usage_home("usage-table");
    let core = desk(&home);
    let deliveries = core.events().subscribe_addressed();
    let mut totals = Vec::new();
    for group in ["day", "hour", "session", "model", "project"] {
        let answer = complete(&core, &deliveries, group);
        let rows = placeheld(&core, &answer);
        assert_eq!(rows, table(group), "{group}");
        totals.push(
            [
                "input",
                "output",
                "cacheRead",
                "cacheWrite",
                "reasoning",
                "turns",
                "side",
            ]
            .map(|field| total(&rows, field)),
        );
    }
    assert!(totals.windows(2).all(|w| w[0] == w[1]), "{totals:?}");

    let (claude, codex) = account_ids(&core);
    let only = |params: Value| {
        let mut params = params;
        params["from"] = json!(FROM);
        params["to"] = json!(TO);
        params["groupBy"] = json!("day");
        agents(&core, "agents.usage", params).unwrap()["rows"].clone()
    };
    let codex_rows = only(json!({ "agent": "codex" }));
    assert_eq!(codex_rows.as_array().unwrap().len(), 2);
    assert!(
        codex_rows
            .as_array()
            .unwrap()
            .iter()
            .all(|r| r["account"] == codex)
    );
    let claude_rows = only(json!({ "account": claude }));
    assert_eq!(claude_rows.as_array().unwrap().len(), 2);
    assert!(
        claude_rows
            .as_array()
            .unwrap()
            .iter()
            .all(|r| r["agent"] == "claude")
    );
}

#[test]
fn a_session_resumed_twice_and_compacted_once_counts_every_turn_once() {
    let home = usage_home("usage-resumed");
    let core = desk(&home);
    let deliveries = core.events().subscribe_addressed();
    let rows = complete(&core, &deliveries, "session")["rows"].clone();
    let row = rows
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["session"] == C1)
        .unwrap()
        .clone();
    // Five distinct turns: msg_01A (written twice as it streamed) and msg_02..msg_05, of which
    // the two resumes wrote msg_02, msg_03 and msg_04 again.
    assert_eq!(row["turns"], 5);
    assert_eq!(row["input"], 10 + 20 + 5 + 8 + 12);
    assert_eq!(row["output"], 200 + 300 + 100 + 50 + 80);
    assert_eq!(row["title"], "Fix the flaky upload test");
}

#[test]
fn sub_agent_turns_count_in_their_parent_and_in_side() {
    let home = usage_home("usage-side");
    let core = desk(&home);
    let deliveries = core.events().subscribe_addressed();
    let rows = complete(&core, &deliveries, "session")["rows"].clone();
    let rows = rows.as_array().unwrap();
    let parent = |id: &str| rows.iter().find(|r| r["session"] == id).unwrap().clone();
    assert_eq!(parent(C2)["side"], 3);
    assert_eq!(parent(C2)["turns"], 5);
    assert_eq!(parent(X2)["side"], 2);
    assert_eq!(parent(X2)["turns"], 4);
    assert!(rows.iter().all(|r| r["session"] != X3));
    let sessions = agents(&core, "agents.sessions", json!({ "agent": "codex" })).unwrap();
    let ids: Vec<&Value> = sessions["sessions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| &s["id"])
        .collect();
    assert!(!ids.contains(&&json!(X3)), "{ids:?}");
    assert!(ids.contains(&&json!(X2)));
}

#[test]
fn usage_and_accounts_need_agents_manage() {
    let home = usage_home("usage-perm");
    let core = desk(&home);
    let span = json!({ "from": FROM, "to": TO, "groupBy": "day", "scope": scope() });
    let refused = call(&core, "example.notes", "agents.usage", span.clone()).unwrap_err();
    assert_eq!(code(refused), "permission_denied");
    let refused = call(
        &core,
        "example.notes",
        "agents.accounts",
        json!({ "scope": scope() }),
    );
    assert_eq!(code(refused.unwrap_err()), "permission_denied");

    let bare = Core::new(roots(&home));
    grant(&bare, "desk", scope());
    let unsupported = call(&bare, "desk", "agents.usage", span).unwrap_err();
    assert_eq!(code(unsupported), "unsupported");

    let ask = |from: &str, to: &str| {
        agents(
            &core,
            "agents.usage",
            json!({ "from": from, "to": to, "groupBy": "day" }),
        )
    };
    assert_eq!(code(ask(TO, FROM).unwrap_err()), "invalid_params");
    assert_eq!(code(ask(FROM, FROM).unwrap_err()), "invalid_params");
    assert_eq!(
        code(ask("2026-11-03T00:10:00Z", TO).unwrap_err()),
        "invalid_params"
    );
    assert_eq!(
        code(ask(FROM, "2026-11-04T23:59:59+09:00").unwrap_err()),
        "invalid_params"
    );
    assert_eq!(code(ask("yesterday", TO).unwrap_err()), "invalid_params");
    assert!(ask("2026-11-03T00:00:00+09:00", "2026-11-04T00:15:00+09:00").is_ok());

    // An unknown groupBy is not a request the bridge reads: the host answers invalid_params.
    let unknown = json!({ "id": 1, "method": "agents.usage",
        "params": { "from": FROM, "to": TO, "groupBy": "week", "scope": scope() } });
    assert!(serde_json::from_value::<BridgeRequest>(unknown).is_err());
    let _ = LocalAgents::new(options(&home));
}
