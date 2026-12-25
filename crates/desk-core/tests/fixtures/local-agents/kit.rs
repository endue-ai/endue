//! What the usage and accounts tests share: the hand-written Claude Code and Codex homes of
//! `usage/` copied into a fresh home, a core over them with its events on, and the hand-counted
//! vectors with their placeholder account ids put back to the ids the core gives.
#![allow(dead_code)]

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use desk_core::{Core, Delivery, LocalAgents, LocalAgentsOptions, UsageProbe};
use serde_json::{Value, json};

use super::support::{call, grant, home, roots, wait_for};

pub const C1: &str = "aaaaaaa1-0000-4000-8000-000000000001";
pub const C2: &str = "aaaaaaa2-0000-4000-8000-000000000002";
pub const X1: &str = "bbbbbbb1-0000-4000-8000-000000000001";
pub const X2: &str = "bbbbbbb2-0000-4000-8000-000000000002";
pub const X3: &str = "bbbbbbb3-0000-4000-8000-000000000003";
/// The placeholders the vectors use for the two accounts.
pub const CLAUDE_ACCOUNT: &str = "1111111111111111";
pub const CODEX_ACCOUNT: &str = "2222222222222222";
pub const FROM: &str = "2026-11-03T00:00:00Z";
pub const TO: &str = "2026-11-05T00:00:00Z";

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/local-agents/usage")
}

fn copy(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), target).unwrap();
        }
    }
}

/// A fresh home holding the fixtures as `~/.claude` and `~/.codex`.
pub fn usage_home(tag: &str) -> PathBuf {
    let home = home(tag);
    copy(&fixtures().join("claude"), &home.join(".claude"));
    copy(&fixtures().join("codex"), &home.join(".codex"));
    home
}

pub fn options(home: &Path) -> LocalAgentsOptions {
    LocalAgentsOptions {
        home: home.to_path_buf(),
        claude_home: home.join(".claude"),
        codex_home: home.join(".codex"),
        app_data: None,
        data: Some(home.join("data/agents")),
        path: None,
        extra_path: Vec::new(),
        app_path: Vec::new(),
    }
}

/// A core over `home`'s agents, `desk` holding agents:manage, its usage events on.
pub fn desk_with(home: &Path, probe: UsageProbe) -> Arc<Core> {
    let agents = LocalAgents::new(options(home)).with_probe(probe);
    let core = Arc::new(Core::new(roots(home)).with_local_agents(agents));
    grant(&core, "desk", json!({ "permission": "agents:manage" }));
    core.start_local_agents();
    core
}

pub fn desk(home: &Path) -> Arc<Core> {
    desk_with(home, UsageProbe::default())
}

pub fn scope() -> Value {
    json!({ "permission": "agents:manage" })
}

/// An agents.* call as `desk`.
pub fn agents(
    core: &Core,
    method: &str,
    mut params: Value,
) -> Result<Value, desk_bridge::BridgeError> {
    params["scope"] = scope();
    call(core, "desk", method, params)
}

pub fn usage(core: &Core, group_by: &str) -> Value {
    agents(
        core,
        "agents.usage",
        json!({ "from": FROM, "to": TO, "groupBy": group_by }),
    )
    .unwrap()
}

/// agents.usage once its count is complete, waiting on agents.usage.changed in between.
pub fn complete(core: &Core, deliveries: &Receiver<Delivery>, group_by: &str) -> Value {
    for _ in 0..200 {
        let answer = usage(core, group_by);
        if answer["complete"] == true {
            return answer;
        }
        let _ = deliveries.recv_timeout(Duration::from_millis(100));
    }
    panic!("the count never completed");
}

/// Wait for the first count's last word. Its answer is complete before it has kept its cache and
/// begun to watch the folders, which takes longer the busier the computer is; only then does it
/// tell who moved, the limits it read last of all. After that nothing is told without a change.
pub fn first_count_told(deliveries: &Receiver<Delivery>) {
    wait_for(deliveries, "agents.limits.changed");
}

/// The accounts' ids as the core gives them, by agent.
pub fn account_ids(core: &Core) -> (String, String) {
    let accounts = agents(core, "agents.accounts", json!({})).unwrap();
    let id = |agent: &str| {
        accounts["accounts"]
            .as_array()
            .unwrap()
            .iter()
            .find(|a| a["agent"] == agent)
            .unwrap_or_else(|| panic!("no {agent} account"))["id"]
            .as_str()
            .unwrap()
            .to_owned()
    };
    (id("claude"), id("codex"))
}

/// The rows of `answer` with the core's account ids put back to the vectors' placeholders.
pub fn placeheld(core: &Core, answer: &Value) -> Value {
    let (claude, codex) = account_ids(core);
    let mut rows = answer["rows"].clone();
    for row in rows.as_array_mut().unwrap() {
        let account = row["account"].as_str().unwrap().to_owned();
        row["account"] = if account == claude {
            json!(CLAUDE_ACCOUNT)
        } else if account == codex {
            json!(CODEX_ACCOUNT)
        } else {
            panic!("a row of an unknown account {account}")
        };
    }
    rows
}

/// The rows of the hand-counted vector for `group_by`.
pub fn table(group_by: &str) -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../specs/bridge/v0/vectors/valid")
        .join(format!("agents-usage-{group_by}-result.json"));
    let vector: Value = serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap();
    vector["instance"]["rows"].clone()
}

/// The sum of one count over `rows`.
pub fn total(rows: &Value, field: &str) -> u64 {
    rows.as_array()
        .unwrap()
        .iter()
        .map(|r| r[field].as_u64().unwrap_or(0))
        .sum()
}

/// One Claude Code turn as its session file records it.
pub fn claude_turn(session: &str, at: &str, id: &str, input: u64, output: u64) -> Value {
    json!({ "type": "assistant", "isSidechain": false, "cwd": "/work/app", "sessionId": session,
        "timestamp": at, "requestId": format!("req_{id}"), "uuid": format!("u_{id}"),
        "message": { "id": format!("msg_{id}"), "role": "assistant", "model": "claude-opus-5-5",
            "content": [{ "type": "text", "text": "More." }],
            "usage": { "input_tokens": input, "output_tokens": output,
                "cache_read_input_tokens": 0, "cache_creation_input_tokens": 0 } } })
}

pub fn claude_file(home: &Path) -> PathBuf {
    home.join(".claude/projects/-work-app")
        .join(format!("{C1}.jsonl"))
}

pub fn lines(values: &[Value]) -> String {
    values.iter().map(|v| format!("{v}\n")).collect()
}
