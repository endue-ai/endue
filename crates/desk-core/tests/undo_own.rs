//! An undo names the app's own command (ADR 0936): cmd.undo runs a command's inverse for whoever
//! undoes, so a registration takes an `undo` only inside its provider's own ids, whether the call
//! names it or the manifest declares it. An app names `<its id>.*`, an MCP server `mcp.<name>.*`;
//! the desk names the desk's. The built-in apps' manifests keep to it.

mod support;
mod undo_support;

use std::fs;
use std::path::Path;

use desk_bridge::ErrorCode;
use desk_core::Core;
use serde_json::{Value, json};
use support::*;
use undo_support::*;

const TRASH: &str = "example.trash";

/// example.trash installed from a folder, its manifest declaring `commands`.
fn trash_app(core: &Core, home: &Path, commands: Value) {
    let dir = home.join("apps/trash");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>trash</p>").unwrap();
    let manifest = json!({ "id": TRASH, "version": "0.1.0", "kind": "ui",
        "entry": "ui/index.html", "contributes": { "commands": commands } });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    core.install_app(&dir, false);
}

fn register(core: &Core, caller: &str, id: &str, undo: Option<&str>) -> Result<Value, String> {
    let mut params = json!({ "id": id, "title": id });
    if let Some(undo) = undo {
        params["undo"] = json!(undo);
    }
    call(core, caller, "cmd.register", params).map_err(|e| {
        assert_eq!(e.code, ErrorCode::InvalidParams, "{e:?}");
        e.message
    })
}

fn listed(core: &Core, id: &str) -> bool {
    let listed = call(core, "desk", "cmd.list", json!({ "scope": all() })).unwrap();
    let commands = listed["commands"].as_array().unwrap();
    commands.iter().any(|c| c["id"] == id)
}

#[test]
fn an_app_names_only_a_command_of_its_own_as_an_undo() {
    let (core, _, home) = desk("undo-own-app");
    trash_app(&core, &home, json!([]));
    for other in [RESTORE, "desk.files.restore", "example.trashcan.refill"] {
        let why = register(&core, TRASH, "example.trash.empty", Some(other)).unwrap_err();
        for word in ["example.trash.empty", other, TRASH] {
            assert!(why.contains(word), "{why}");
        }
        assert!(!listed(&core, "example.trash.empty"), "{other}");
    }
    register(
        &core,
        TRASH,
        "example.trash.empty",
        Some("example.trash.refill"),
    )
    .unwrap();
    assert!(listed(&core, "example.trash.empty"));
}

#[test]
fn an_undo_the_manifest_declares_outside_the_app_refuses_the_registration() {
    let (core, _, home) = desk("undo-own-manifest");
    let commands = json!([
        { "id": "example.trash.empty", "title": "Empty", "undo": RESTORE },
        { "id": "example.trash.sort", "title": "Sort", "undo": "example.trash.unsort" }
    ]);
    trash_app(&core, &home, commands);
    let why = register(&core, TRASH, "example.trash.empty", None).unwrap_err();
    assert!(why.contains(RESTORE), "{why}");
    assert!(!listed(&core, "example.trash.empty"));
    register(&core, TRASH, "example.trash.sort", None).unwrap();
    assert!(listed(&core, "example.trash.sort"));
}

#[test]
fn an_mcp_server_names_its_own_and_the_desk_names_any() {
    let (core, _, _) = desk("undo-own-mcp");
    let why = register(&core, "mcp:files", "mcp.files.write", Some(RESTORE)).unwrap_err();
    assert!(why.contains(RESTORE), "{why}");
    register(
        &core,
        "mcp:files",
        "mcp.files.write",
        Some("mcp.files.unwrite"),
    )
    .unwrap();
    // The desk's commands undo with what the desk names, an app's included (ADR 0077).
    register(&core, "desk", "desk.notes.empty", Some(RESTORE)).unwrap();
    assert!(listed(&core, "desk.notes.empty"));
}

#[test]
fn the_desks_own_apps_name_their_own_commands_as_undo() {
    let apps = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps");
    let mut checked = 0;
    for entry in fs::read_dir(&apps).unwrap() {
        let Ok(text) = fs::read_to_string(entry.unwrap().path().join("app.json")) else {
            continue;
        };
        let manifest: Value = serde_json::from_str(&text).unwrap();
        let id = manifest["id"].as_str().unwrap();
        let commands = manifest["contributes"]["commands"].as_array().cloned();
        for command in commands.unwrap_or_default() {
            if let Some(undo) = command["undo"].as_str() {
                assert!(undo.starts_with(&format!("{id}.")), "{id}: {command}");
                checked += 1;
            }
        }
    }
    assert!(checked > 0, "no built-in names an undo");
}
