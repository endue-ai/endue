//! mcp.tools and mcp.setTool (ADR 0563): the tools a server listed at its latest connection, and the
//! person's choice of which are commands, kept on this device for init.yaml servers too.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use desk_bridge::{BridgeError, BridgeEvent, BridgeRequest, BridgeResponse, ErrorCode, McpTool};
use desk_core::{Core, Roots};
use serde_json::{Value, json};

const INIT: &str = "version: 0\nmcp:\n  servers:\n    notes:\n      command: notes-mcp\n";

fn folder(tag: &str) -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("desk-mcp-tools-{tag}-{nanos}"));
    std::fs::create_dir_all(dir.join("home")).unwrap();
    std::fs::write(dir.join("init.yaml"), INIT).unwrap();
    dir
}

fn core(dir: &Path) -> Arc<Core> {
    let core = Core::new(Roots {
        home: dir.join("home"),
    })
    .with_init_file(dir.join("init.yaml"))
    .with_mcp_file(dir.join("mcp-local.json"));
    for caller in ["desk", "agent:eris", "mcp:notes"] {
        let scope = json!({ "permission": "connector:manage" });
        core.grant(caller, serde_json::from_value(scope).unwrap());
    }
    Arc::new(core)
}

fn call(core: &Core, caller: &str, method: &str, mut params: Value) -> Result<Value, BridgeError> {
    params["scope"] = json!({ "permission": "connector:manage" });
    let request = json!({ "id": 1, "method": method, "params": params });
    let request: BridgeRequest = serde_json::from_value(request).unwrap();
    match core.handle(caller, request) {
        BridgeResponse::BridgeSuccess(ok) => Ok(ok.result),
        BridgeResponse::BridgeFailure(failed) => Err(failed.error),
    }
}

fn tool(name: &str, read_only: bool) -> McpTool {
    McpTool {
        name: name.to_owned(),
        title: None,
        description: Some(format!("{name} things")),
        read_only,
        enabled: true,
    }
}

fn listed(core: &Core, id: &str) -> Value {
    call(core, "desk", "mcp.tools", json!({ "id": id })).unwrap()["tools"].clone()
}

#[test]
fn tools_answers_the_latest_inventory() {
    let dir = folder("inventory");
    let core = core(&dir);
    assert_eq!(listed(&core, "notes"), json!([]));
    core.mcp_inventory("notes", vec![tool("find", true), tool("delete", false)]);
    let tools = listed(&core, "notes");
    assert_eq!(tools[0]["name"], "find");
    assert_eq!(tools[0]["readOnly"], true);
    assert_eq!(tools[0]["description"], "find things");
    assert_eq!(tools[1]["enabled"], true);
    let missing = call(&core, "desk", "mcp.tools", json!({ "id": "nothing" }));
    assert_eq!(missing.unwrap_err().code, ErrorCode::NotFound);
}

#[test]
fn a_tool_turned_off_is_kept_and_desired() {
    let dir = folder("off");
    let core = core(&dir);
    core.mcp_inventory("notes", vec![tool("find", true), tool("delete", false)]);
    let watch = core.mcp_watch();
    let events = core.events().subscribe();
    let off = json!({ "id": "notes", "tool": "delete", "enabled": false });
    let first = call(&core, "desk", "mcp.setTool", off.clone()).unwrap();
    assert_eq!(first["revision"], 1);
    watch.recv_timeout(Duration::from_secs(1)).unwrap();
    let heard = events.recv_timeout(Duration::from_secs(1)).unwrap();
    assert!(matches!(heard, BridgeEvent::McpChanged(_)));
    assert_eq!(
        call(&core, "desk", "mcp.setTool", off).unwrap(),
        first,
        "twice changes nothing"
    );
    assert_eq!(listed(&core, "notes")[1]["enabled"], false);
    let notes = core
        .mcp_desired()
        .into_iter()
        .find(|d| d.id == "notes")
        .unwrap();
    assert_eq!(notes.tools_off, vec!["delete".to_owned()]);
    // Kept on this device; init.yaml is untouched.
    let again = self::core(&dir);
    let notes = again
        .mcp_desired()
        .into_iter()
        .find(|d| d.id == "notes")
        .unwrap();
    assert_eq!(notes.tools_off, vec!["delete".to_owned()]);
    assert_eq!(
        std::fs::read_to_string(dir.join("init.yaml")).unwrap(),
        INIT
    );
    let on = json!({ "id": "notes", "tool": "delete", "enabled": true });
    call(&again, "desk", "mcp.setTool", on).unwrap();
    let notes = again
        .mcp_desired()
        .into_iter()
        .find(|d| d.id == "notes")
        .unwrap();
    assert!(notes.tools_off.is_empty());
    let unknown = json!({ "id": "nothing", "tool": "x", "enabled": false });
    let refused = call(&again, "desk", "mcp.setTool", unknown);
    assert_eq!(refused.unwrap_err().code, ErrorCode::NotFound);
}

#[test]
fn only_the_person_picks_tools() {
    let dir = folder("person");
    let core = core(&dir);
    for caller in ["agent:eris", "mcp:notes"] {
        let tools = call(&core, caller, "mcp.tools", json!({ "id": "notes" }));
        assert_eq!(
            tools.unwrap_err().code,
            ErrorCode::PermissionDenied,
            "{caller}"
        );
        let set = json!({ "id": "notes", "tool": "find", "enabled": false });
        let set = call(&core, caller, "mcp.setTool", set);
        assert_eq!(
            set.unwrap_err().code,
            ErrorCode::PermissionDenied,
            "{caller}"
        );
    }
}
