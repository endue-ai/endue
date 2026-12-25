//! The fixture server under confinement (ADR 0505). On macOS it starts confined and passes a round
//! trip; one that cannot work confined asks to run unconfined, and starts only when the person lets
//! it. Where nothing confines yet, it asks the same before it starts at all (ADR 0691, and
//! `unconfined_here.rs`).

use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use desk_bridge::{BridgeError, BridgeRequest, BridgeResponse, Permission};
use desk_core::{Core, Prompter, Roots};
use desk_mcp_client::{Host, ServerConfig};
use serde_json::{Value, json};

const WAIT: Duration = Duration::from_secs(30);

/// Allows starting the program; allows running it unconfined only when `unconfined` says so.
struct Asked {
    unconfined: bool,
}

impl Prompter for Asked {
    fn ask(&self, _: &str, permission: &Permission, _: &str) -> bool {
        let asked = serde_json::to_value(permission).unwrap();
        asked["unconfined"] != true || self.unconfined
    }
}

fn desk(tag: &str, unconfined: bool) -> (Arc<Core>, PathBuf) {
    let home = std::env::temp_dir().join(format!("desk-mcp-confined-{tag}-{}", std::process::id()));
    std::fs::create_dir_all(&home).unwrap();
    let core = Core::new(Roots { home: home.clone() }).with_prompter(Asked { unconfined });
    let core = Arc::new(core);
    for permission in [
        json!({ "permission": "perm:manage" }),
        json!({ "permission": "cmd:invoke", "ids": ["*"] }),
        json!({ "permission": "log:read" }),
    ] {
        core.grant("desk", serde_json::from_value(permission).unwrap());
    }
    (core, home)
}

fn attach(core: &Arc<Core>, home: PathBuf, args: Vec<String>) -> Host {
    let config = ServerConfig {
        name: "fixture".to_owned(),
        command: env!("CARGO_BIN_EXE_desk-mcp-fixture").to_owned(),
        args,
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

#[cfg(target_os = "macos")]
#[test]
fn fixture_server_passes_its_tests_confined() {
    let (core, home) = desk("passes", false);
    let _host = attach(&core, home, Vec::new());
    until("echo is registered", || registered(&core));
    assert!(
        server_log(&core)
            .iter()
            .any(|line| line.contains("confined by the macOS sandbox"))
    );
}

#[cfg(target_os = "macos")]
#[test]
fn a_server_that_cannot_work_confined_asks_to_run_unconfined() {
    // A file outside every grant, which the sandbox refuses to read.
    let outside = std::env::temp_dir().join(format!("desk-mcp-needs-{}", std::process::id()));
    std::fs::write(&outside, "needed").unwrap();
    let needs = vec!["--needs".to_owned(), outside.display().to_string()];

    let (core, home) = desk("refused", false);
    let host = attach(&core, home, needs.clone());
    until("it gives up", || {
        server_log(&core)
            .iter()
            .any(|l| l.starts_with("not started"))
    });
    assert!(!registered(&core));
    host.stop();

    let (core, home) = desk("allowed", true);
    let _host = attach(&core, home, needs);
    until("echo is registered", || registered(&core));
    let log = server_log(&core);
    assert!(
        log.iter().any(|l| l.contains("unconfined: you let it run")),
        "{log:?}"
    );
    let scope = json!({ "permission": { "permission": "proc:spawn",
        "commands": [env!("CARGO_BIN_EXE_desk-mcp-fixture")], "unconfined": true } });
    let held = call(&core, "mcp:fixture", "perm.query", scope).unwrap();
    assert_eq!(held["grants"].as_array().unwrap().len(), 1);
}

#[cfg(not(target_os = "macos"))]
#[test]
fn where_nothing_confines_it_starts_only_unconfined_on_the_persons_yes() {
    let (core, home) = desk("no-isolation", true);
    let _host = attach(&core, home, Vec::new());
    until("echo is registered", || registered(&core));
    let log = server_log(&core);
    assert!(
        log.iter().any(|l| l.contains("starting: unconfined")),
        "{log:?}"
    );
}
