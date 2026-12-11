//! Codex model discovery, project boundaries and reversible archiving with synthetic rollouts.
#![cfg(unix)]
mod support;

use std::fs;
use std::os::unix::{fs::PermissionsExt, fs::symlink};

use desk_core::{Core, LocalAgents, LocalAgentsOptions};
use serde_json::{Value, json};
use support::{call, grant, home, roots};

const THREAD: &str = "11111111-1111-4111-8111-111111111111";

fn request(
    core: &Core,
    method: &str,
    mut params: Value,
) -> Result<Value, desk_bridge::BridgeError> {
    params["scope"] = json!({ "permission": "agents:manage" });
    call(core, "desk", method, params)
}

#[test]
fn codex_catalog_and_archive_use_the_installed_program_and_project_files_stay_in_scope() {
    let home = home("codex-tools");
    let bin = home.join("bin");
    let project = home.join("project");
    let sessions = home.join(".codex/sessions");
    fs::create_dir_all(project.join("src")).unwrap();
    fs::create_dir_all(&bin).unwrap();
    fs::create_dir_all(&sessions).unwrap();
    fs::write(project.join("README.md"), "Synthetic fixture").unwrap();
    symlink(&home, project.join("outside")).unwrap();
    let row = json!({"type": "session_meta", "payload": {"id": THREAD, "cwd": project}});
    fs::write(
        sessions.join(format!("rollout-2026-11-04T08-00-00-{THREAD}.jsonl")),
        format!("{row}\n"),
    )
    .unwrap();

    let script = r#"#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *'"method":"initialize"'*) echo '{"id":1,"result":{}}' ;;
    *'"method":"model/list"'*) echo '{"id":2,"result":{"data":[{"model":"fixture-codex","displayName":"Fixture Codex","supportedReasoningEfforts":[{"reasoningEffort":"high"}],"isDefault":true}]}}' ;;
    *'"method":"thread/archive"'*) echo '{"id":2,"result":{}}' ;;
  esac
done
"#;
    let codex = bin.join("codex");
    fs::write(&codex, script).unwrap();
    fs::set_permissions(&codex, fs::Permissions::from_mode(0o755)).unwrap();
    let core = Core::new(roots(&home)).with_local_agents(LocalAgents::new(LocalAgentsOptions {
        home: home.clone(),
        claude_home: home.join(".claude"),
        codex_home: home.join(".codex"),
        app_data: None,
        data: None,
        path: None,
        extra_path: vec![bin],
        app_path: Vec::new(),
    }));
    grant(&core, "desk", json!({ "permission": "agents:manage" }));
    let models = request(&core, "agents.models", json!({})).unwrap();
    assert_eq!(models["models"][0]["id"], "fixture-codex");
    assert_eq!(models["models"][0]["efforts"], json!(["high"]));
    let caller = "app.fixture";
    grant(&core, caller, json!({ "permission": "agents:manage" }));
    let listed = || {
        call(
            &core,
            caller,
            "agents.projectFiles",
            json!({
                "scope": { "permission": "agents:manage" }, "root": project
            }),
        )
    };
    assert_eq!(
        listed().unwrap_err().code,
        desk_bridge::ErrorCode::PermissionDenied
    );
    grant(
        &core,
        caller,
        json!({ "permission": "fs:read", "paths": ["~/project/**"] }),
    );
    assert_eq!(listed().unwrap()["entries"][0]["name"], "src");
    let entries = request(&core, "agents.projectFiles", json!({ "root": project })).unwrap();
    assert_eq!(entries["entries"][0]["name"], "src");
    assert_eq!(entries["entries"][1]["name"], "README.md");
    assert_eq!(entries["entries"].as_array().unwrap().len(), 2);
    let escape = request(
        &core,
        "agents.projectFiles",
        json!({
            "root": project, "directory": project.join("outside")
        }),
    )
    .unwrap_err();
    assert_eq!(escape.code, desk_bridge::ErrorCode::InvalidParams);

    let archived = request(
        &core,
        "agents.archive",
        json!({
            "sessionId": THREAD, "archived": true,
        }),
    )
    .unwrap();
    assert_eq!(archived["archived"], true);
}
