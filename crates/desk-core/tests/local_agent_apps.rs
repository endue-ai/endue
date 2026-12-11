//! An agent program an app carries (AW-10): OpenAI's desktop app keeps the Codex CLI inside itself,
//! and a person may have no other `codex`. The core looks in the app folders it is given after the
//! PATH, so it lists and runs that one, and a program the person installed still comes first. Fake
//! programs stand in for Codex. Unix only: they are shell scripts.
#![cfg(unix)]

mod support;

use std::fs;
use std::path::{Path, PathBuf};

use desk_core::{Core, LocalAgents, LocalAgentsOptions};
use serde_json::{Value, json};
use support::*;

const SESSION: &str = "55555555-5555-4555-8555-555555555555";
const IN_APP: &str = "Contents/Resources/codex-cli/bin";

/// A desk over `home` that looks in `extra`, then on `path`, then in `home`'s two Codex apps.
fn desk(home: &Path, extra: Vec<PathBuf>, path: &[PathBuf]) -> Core {
    let apps = home.join("Applications");
    let options = LocalAgentsOptions {
        home: home.to_path_buf(),
        claude_home: home.join(".claude"),
        codex_home: home.join(".codex"),
        app_data: None,
        data: None,
        path: std::env::join_paths(path)
            .ok()
            .and_then(|p| p.into_string().ok()),
        extra_path: extra,
        app_path: vec![
            apps.join("Codex.app").join(IN_APP),
            apps.join("ChatGPT.app").join(IN_APP),
        ],
    };
    let core = Core::new(roots(home)).with_local_agents(LocalAgents::new(options));
    grant(&core, "desk", json!({ "permission": "agents:manage" }));
    core
}

fn agents(core: &Core, method: &str, mut params: Value) -> Result<Value, desk_bridge::BridgeError> {
    params["scope"] = json!({ "permission": "agents:manage" });
    call(core, "desk", method, params)
}

/// A fake `codex` in `bin` that writes the PATH it got beside itself and answers `text`.
fn codex(bin: &Path, text: &str) -> PathBuf {
    use std::os::unix::fs::PermissionsExt;
    fs::create_dir_all(bin).unwrap();
    let started = json!({ "type": "thread.started", "thread_id": SESSION });
    let said =
        json!({ "type": "item.completed", "item": { "type": "agent_message", "text": text } });
    let at = bin.display();
    let script = format!(
        "#!/bin/sh\nprintf '%s' \"$PATH\" > '{at}/path.txt'\necho '{started}'\necho '{said}'\n"
    );
    let path = bin.join("codex");
    fs::write(&path, script).unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
    path
}

/// The program `agents.list` names for Codex.
fn codex_program(core: &Core) -> Value {
    let listed = agents(core, "agents.list", json!({})).unwrap();
    let all = listed["agents"].as_array().unwrap().clone();
    let codex = all.into_iter().find(|a| a["id"] == "codex").unwrap();
    codex["program"].clone()
}

fn system_path() -> Vec<PathBuf> {
    vec![PathBuf::from("/usr/bin"), PathBuf::from("/bin")]
}

#[test]
fn codex_inside_an_app_is_listed_and_answers_an_ask() {
    let home = home("agents-app-codex");
    let in_app = home.join("Applications/ChatGPT.app").join(IN_APP);
    let program = codex(&in_app, "From the app.");
    let core = desk(&home, Vec::new(), &system_path());
    assert_eq!(codex_program(&core), program.display().to_string());

    let deliveries = core.events().subscribe_addressed();
    let started = agents(
        &core,
        "agents.ask",
        json!({ "agent": "codex", "prompt": "hello" }),
    )
    .unwrap();
    let run_id = started["run"]["runId"].as_str().unwrap().to_owned();
    let run = loop {
        let step = wait_for(&deliveries, "agents.run");
        let kind = step.data()["kind"].as_str().unwrap_or_default().to_owned();
        if step.data()["runId"] == run_id.as_str() && ["done", "failed"].contains(&kind.as_str()) {
            break step.data()["run"].clone();
        }
    };
    assert_eq!(run["state"], "done");
    assert_eq!(run["text"], "From the app.");
    let path = fs::read_to_string(in_app.join("path.txt")).unwrap();
    let folders: Vec<PathBuf> = std::env::split_paths(&path).collect();
    assert_eq!(folders.first(), Some(&PathBuf::from("/usr/bin")));
    assert_eq!(folders.last(), Some(&in_app));
}

#[test]
fn a_codex_the_person_installed_wins_over_the_apps() {
    let home = home("agents-app-order");
    codex(&home.join("Applications/Codex.app").join(IN_APP), "app");
    let own = codex(&home.join(".local/bin"), "own");
    let core = desk(&home, vec![home.join(".local/bin")], &system_path());
    assert_eq!(codex_program(&core), own.display().to_string());

    let on_path = codex(&home.join("tools"), "path");
    let mut path = vec![home.join("tools")];
    path.extend(system_path());
    let core = desk(&home, Vec::new(), &path);
    assert_eq!(codex_program(&core), on_path.display().to_string());
}

#[test]
fn with_no_program_anywhere_the_ask_says_codex_is_not_installed() {
    let home = home("agents-app-none");
    fs::create_dir_all(home.join(".codex")).unwrap();
    let core = desk(&home, Vec::new(), &system_path());
    assert_eq!(codex_program(&core), Value::Null);
    let refused = agents(
        &core,
        "agents.ask",
        json!({ "agent": "codex", "prompt": "hello" }),
    )
    .unwrap_err();
    assert_eq!(serde_json::to_value(refused.code).unwrap(), "unsupported");
    assert_eq!(
        refused.message,
        "Codex is not installed anywhere the desk looks"
    );
}
