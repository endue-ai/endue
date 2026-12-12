//! Where nothing confines (ADR 0691), an MCP stdio server does not start with the person's rights
//! on its own: it asks, on the card macOS uses when a server cannot work confined, whether it may
//! run unconfined, waits for the answer, and stays off without a yes. A yes is kept: the next
//! start asks no card. This test binary answers as such a system throughout (`pretend_unavailable`).

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use desk_bridge::{BridgeError, BridgeRequest, BridgeResponse, Permission};
use desk_core::{Core, Prompter, Roots};
use desk_mcp_client::{Host, ServerConfig};
use serde_json::{Value, json};

const WAIT: Duration = Duration::from_secs(30);
const CARD: &str = "Run it unconfined?";

/// Allows starting the program; lets it run unconfined only when `yes`; counts the cards.
struct Person {
    yes: bool,
    cards: Arc<AtomicUsize>,
}

impl Prompter for Person {
    fn ask(&self, _: &str, permission: &Permission, _: &str) -> bool {
        let asked = serde_json::to_value(permission).unwrap();
        if asked["unconfined"] != true {
            return true;
        }
        self.cards.fetch_add(1, Ordering::SeqCst);
        self.yes
    }
}

fn desk(tag: &str, yes: bool) -> (Arc<Core>, PathBuf, Arc<AtomicUsize>) {
    desk_confine::pretend_unavailable();
    let home = std::env::temp_dir().join(format!("desk-mcp-here-{tag}-{}", std::process::id()));
    std::fs::create_dir_all(&home).unwrap();
    let cards = Arc::new(AtomicUsize::new(0));
    let person = Person {
        yes,
        cards: Arc::clone(&cards),
    };
    let core = Arc::new(Core::new(Roots { home: home.clone() }).with_prompter(person));
    for permission in [
        json!({ "permission": "perm:manage" }),
        json!({ "permission": "cmd:invoke", "ids": ["*"] }),
        json!({ "permission": "log:read" }),
    ] {
        core.grant("desk", serde_json::from_value(permission).unwrap());
    }
    (core, home, cards)
}

fn attach(core: &Arc<Core>, home: PathBuf) -> Host {
    let config = ServerConfig {
        name: "fixture".to_owned(),
        command: env!("CARGO_BIN_EXE_desk-mcp-fixture").to_owned(),
        args: Vec::new(),
        env: Vec::new(),
        url: None,
        tools_off: Vec::new(),
        secrets: Vec::new(),
    };
    Host::attach(core, vec![config], home)
}

fn call(core: &Core, caller: &str, method: &str, params: Value) -> Result<Value, BridgeError> {
    let request = json!({ "id": 1, "method": method, "params": params });
    let request: BridgeRequest = serde_json::from_value(request).unwrap();
    match core.handle(caller, request) {
        BridgeResponse::BridgeSuccess(ok) => Ok(ok.result),
        BridgeResponse::BridgeFailure(failed) => Err(failed.error),
    }
}

/// The messages on the server's own log channel.
fn server_log(core: &Core) -> Vec<String> {
    let params =
        json!({ "channel": "mcp:fixture", "count": 200, "scope": { "permission": "log:read" } });
    let Ok(tail) = call(core, "desk", "log.tail", params) else {
        return Vec::new();
    };
    let entries = tail["entries"].as_array().cloned().unwrap_or_default();
    entries
        .iter()
        .filter_map(|e| e["message"].as_str().map(str::to_owned))
        .collect()
}

fn until(what: &str, mut done: impl FnMut() -> bool) {
    let deadline = Instant::now() + WAIT;
    while !done() {
        assert!(Instant::now() < deadline, "timed out waiting until {what}");
        std::thread::sleep(Duration::from_millis(25));
    }
}

fn registered(core: &Core) -> bool {
    let scope = json!({ "permission": "cmd:invoke", "ids": ["*"] });
    let listed = call(core, "desk", "cmd.list", json!({ "scope": scope })).unwrap();
    listed["commands"]
        .as_array()
        .unwrap()
        .iter()
        .any(|c| c["id"] == "mcp.fixture.echo")
}

fn unconfined() -> Value {
    json!({ "permission": "proc:spawn", "commands": [env!("CARGO_BIN_EXE_desk-mcp-fixture")],
        "unconfined": true })
}

#[test]
fn without_the_persons_yes_the_server_stays_off_and_says_which_card() {
    let (core, home, cards) = desk("refused", false);
    let host = attach(&core, home);
    until("it gives up", || {
        server_log(&core)
            .iter()
            .any(|l| l.starts_with("not started"))
    });
    let log = server_log(&core);
    let line = log.iter().find(|l| l.starts_with("not started")).unwrap();
    assert!(line.contains(CARD), "{log:?}");
    assert!(!registered(&core));
    assert_eq!(cards.load(Ordering::SeqCst), 1);
    host.stop();
}

#[test]
fn with_the_persons_yes_it_starts_unconfined_and_the_grant_is_kept() {
    let (core, home, cards) = desk("allowed", true);
    let _host = attach(&core, home);
    until("echo is registered", || registered(&core));
    let log = server_log(&core);
    assert!(
        log.iter().any(|l| l.contains("unconfined: you let it run")),
        "{log:?}"
    );
    assert_eq!(cards.load(Ordering::SeqCst), 1);
    let scope = json!({ "permission": unconfined() });
    let held = call(&core, "mcp:fixture", "perm.query", scope).unwrap();
    assert_eq!(held["grants"].as_array().unwrap().len(), 1);
}

#[test]
fn a_yes_is_kept_and_the_next_start_asks_no_card() {
    let (core, home, cards) = desk("kept", true);
    let host = attach(&core, home.clone());
    until("echo is registered", || registered(&core));
    host.stop();
    until("echo is gone", || !registered(&core));
    let _host = attach(&core, home);
    until("echo is registered again", || registered(&core));
    assert_eq!(cards.load(Ordering::SeqCst), 1);
}
