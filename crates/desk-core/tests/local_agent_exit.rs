//! A stop receipt cannot release a replacement while the old program is still alive.
//! A confined Codex must also be able to verify HTTPS on macOS without opening the keychain.
#![cfg(unix)]

#[path = "fixtures/local-agents/kit.rs"]
mod kit;
mod support;

use desk_core::{Core, LocalAgents, LocalAgentsOptions};
use serde_json::{Value, json};
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::time::{Duration, Instant};
use support::*;

/// A program that reports through the same events as a Codex request, without a network call.
fn desk(dir: &Path, script: &str, caller: &str) -> Core {
    let bin = dir.join("bin");
    fs::create_dir_all(&bin).unwrap();
    fs::create_dir_all(dir.join("Documents")).unwrap();
    let path = bin.join("codex");
    fs::write(&path, format!("#!/bin/sh\n{script}\n")).unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
    let options = LocalAgentsOptions {
        extra_path: vec![bin],
        data: None,
        ..kit::options(dir)
    };
    let core = Core::new(roots(dir)).with_local_agents(LocalAgents::new(options));
    grant(&core, caller, json!({"permission":"agents:manage"}));
    core
}

fn ask(core: &Core, caller: &str) -> Value {
    let ask = json!({"agent":"codex", "prompt":"Read only", "cwd":"~/Documents",
        "scope":{"permission":"agents:manage"}});
    call(core, caller, "agents.ask", ask).unwrap()["run"].clone()
}

fn status(core: &Core, caller: &str) -> Value {
    let params = json!({"scope":{"permission":"agents:manage"}});
    call(core, caller, "agents.runs", params).unwrap()["runs"][0].clone()
}

fn until(mut condition: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(8);
    while !condition() {
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn polling_waits_for_the_stopping_program_to_exit() {
    let dir = tempfile::tempdir().unwrap();
    let script = r#"trap '' TERM
: > ready
while [ ! -f release ]; do /bin/sleep 0.02; done
echo '{"type":"item.completed","item":{"type":"agent_message","text":"obsolete"}}'"#;
    let core = desk(dir.path(), script, "desk");
    let cwd = dir.path().join("Documents");
    let run = ask(&core, "desk");
    until(|| cwd.join("ready").exists());
    let stop = || {
        let params = json!({"scope":{"permission":"agents:manage"},"runId":run["runId"]});
        call(&core, "desk", "agents.stop", params)
    };
    let receipt = stop().unwrap();
    let pending = status(&core, "desk");
    let repeated = stop();
    fs::write(cwd.join("release"), "").unwrap();
    until(|| status(&core, "desk")["state"] == "stopped");
    let finished = status(&core, "desk");
    assert_eq!(receipt["run"]["state"], "stopped");
    assert!(repeated.is_err());
    assert_eq!(pending["state"], "running");
    assert!(run["pid"].is_number());
    assert_eq!(pending["pid"], run["pid"]);
    assert!(pending.get("endedAt").is_none());
    assert!(finished.get("pid").is_none());
    assert!(finished["endedAt"].is_string());
    assert_eq!(finished["text"], "");
}

#[cfg(target_os = "macos")]
#[test]
fn confined_codex_gets_the_system_ca_bundle_without_keychain_access() {
    let dir = tempfile::tempdir().unwrap();
    let eris = "agent:eris";
    let script = r#"
[ -n "$CODEX_CA_CERTIFICATE" ] || [ -n "$SSL_CERT_FILE" ] || exit 41
if [ "$CODEX_CA_CERTIFICATE" = /etc/ssl/cert.pem ]; then
    [ -r "$CODEX_CA_CERTIFICATE" ] || exit 42
fi
echo '{"type":"item.completed","item":{"type":"agent_message","text":"ready"}}'"#;
    let core = desk(dir.path(), script, eris);
    grant(&core, eris, notes_read());
    grant(&core, "desk.agents.codex", notes_read());
    let policy = core.local_ask_policy(
        eris,
        desk_bridge::LocalAgentId::Codex,
        &dir.path().join("bin/codex"),
        desk_bridge::LocalAgentAccess::ReadOnly,
    );
    assert!(!policy.keychain);
    ask(&core, eris);
    until(|| status(&core, eris)["state"] != "running");
    assert_eq!(status(&core, eris)["text"], "ready");
}
