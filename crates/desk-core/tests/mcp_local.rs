//! mcp.* (ADR 0560): the local MCP servers from init.yaml and from this device, managed by the person
//! alone, kept in `mcp-local.json`, and the supervisor's view of them (`mcp_desired`, `mcp_report`).

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use desk_bridge::{BridgeError, BridgeEvent, BridgeRequest, BridgeResponse, ErrorCode, McpState};
use desk_core::{Core, Roots};
use serde_json::{Value, json};

const INIT: &str = "version: 0\nmcp:\n  servers:\n    notes:\n      command: notes-mcp\n      args: [\"--root\", \"/work/notes\"]\n      env: [NOTES_TOKEN]\n";

fn folder(tag: &str) -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("desk-mcp-local-{tag}-{nanos}"));
    std::fs::create_dir_all(dir.join("home")).unwrap();
    std::fs::write(dir.join("init.yaml"), INIT).unwrap();
    dir
}

fn core(dir: &std::path::Path) -> Arc<Core> {
    let core = Core::new(Roots {
        home: dir.join("home"),
    })
    .with_init_file(dir.join("init.yaml"))
    .with_mcp_file(dir.join("mcp-local.json"));
    for caller in ["desk", "agent:eris", "agent:tester", "mcp:notes"] {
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

fn list(core: &Core) -> Value {
    call(core, "desk", "mcp.list", json!({})).unwrap()
}

fn server<'a>(listed: &'a Value, id: &str) -> &'a Value {
    let servers = listed["servers"].as_array().unwrap();
    servers.iter().find(|s| s["id"] == id).unwrap()
}

fn catalog() -> Value {
    json!({ "id": "catalog", "label": "Catalog", "command": "/opt/catalog", "args": ["serve"] })
}

#[test]
fn list_shows_init_and_device_servers() {
    let dir = folder("list");
    let core = core(&dir);
    call(&core, "desk", "mcp.save", catalog()).unwrap();
    let listed = list(&core);
    let notes = server(&listed, "notes");
    assert_eq!(notes["source"], "init");
    assert_eq!(notes["command"], "notes-mcp");
    assert_eq!(notes["args"], json!(["--root", "/work/notes"]));
    assert_eq!(notes["env"], json!(["NOTES_TOKEN"]));
    assert_eq!(notes["enabled"], true);
    let catalog = server(&listed, "catalog");
    assert_eq!(catalog["source"], "device");
    assert_eq!(catalog["label"], "Catalog");
    assert_eq!(catalog["enabled"], false, "a new server is saved off");
    assert_eq!(catalog["state"], "off");
}

#[test]
fn save_writes_the_device_file_and_is_idempotent() {
    let dir = folder("save");
    let core = core(&dir);
    let events = core.events().subscribe();
    let first = call(&core, "desk", "mcp.save", catalog()).unwrap();
    let file: Value =
        serde_json::from_slice(&std::fs::read(dir.join("mcp-local.json")).unwrap()).unwrap();
    assert_eq!(file["version"], 1);
    assert_eq!(file["servers"]["catalog"]["command"], "/opt/catalog");
    while events.recv_timeout(Duration::from_millis(50)).is_ok() {}
    let again = call(&core, "desk", "mcp.save", catalog()).unwrap();
    assert_eq!(again["revision"], first["revision"]);
    let quiet = events.recv_timeout(Duration::from_millis(100));
    assert!(
        !matches!(quiet, Ok(BridgeEvent::McpChanged(_))),
        "an unchanged save sends nothing"
    );
    for (params, why) in [
        (
            json!({ "id": "notes", "command": "x" }),
            "an id init.yaml holds",
        ),
        (json!({ "id": "Bad Id", "command": "x" }), "an invalid id"),
        (
            json!({ "id": "other", "command": "x", "revision": 99 }),
            "a stale revision",
        ),
    ] {
        let refused = call(&core, "desk", "mcp.save", params).unwrap_err();
        assert_eq!(refused.code, ErrorCode::InvalidValue, "{why}");
    }
}

#[test]
fn an_init_entry_is_turned_off_locally() {
    let dir = folder("off");
    let core = core(&dir);
    let params = json!({ "id": "notes", "enabled": false });
    call(&core, "desk", "mcp.setEnabled", params).unwrap();
    assert_eq!(server(&list(&core), "notes")["enabled"], false);
    assert_eq!(
        std::fs::read_to_string(dir.join("init.yaml")).unwrap(),
        INIT
    );
    let again = self::core(&dir);
    assert_eq!(server(&list(&again), "notes")["enabled"], false);
    assert!(
        !again
            .mcp_desired()
            .iter()
            .any(|d| d.id == "notes" && d.enabled)
    );
    let refused = call(&again, "desk", "mcp.remove", json!({ "id": "notes" })).unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidValue);
    let missing = json!({ "id": "nothing", "enabled": true });
    let refused = call(&again, "desk", "mcp.setEnabled", missing).unwrap_err();
    assert_eq!(refused.code, ErrorCode::NotFound);
}

#[test]
fn only_the_person_manages_servers() {
    let dir = folder("person");
    let core = core(&dir);
    for caller in ["agent:eris", "agent:tester", "mcp:notes"] {
        for (method, params) in [
            ("mcp.list", json!({})),
            ("mcp.save", catalog()),
            ("mcp.setEnabled", json!({ "id": "notes", "enabled": false })),
            ("mcp.remove", json!({ "id": "catalog" })),
        ] {
            let refused = call(&core, caller, method, params).unwrap_err();
            assert_eq!(
                refused.code,
                ErrorCode::PermissionDenied,
                "{caller} {method}"
            );
        }
    }
}

#[test]
fn the_supervisor_reads_desired_state_and_reports_status() {
    let dir = folder("supervisor");
    let core = core(&dir);
    let watch = core.mcp_watch();
    call(&core, "desk", "mcp.save", catalog()).unwrap();
    watch.recv_timeout(Duration::from_secs(1)).unwrap();
    let on = json!({ "id": "catalog", "enabled": true });
    call(&core, "desk", "mcp.setEnabled", on).unwrap();
    watch.recv_timeout(Duration::from_secs(1)).unwrap();
    let desired = core.mcp_desired();
    let ids: Vec<_> = desired
        .iter()
        .filter(|d| d.enabled)
        .map(|d| d.id.as_str())
        .collect();
    assert_eq!(ids, ["catalog", "notes"]);
    let events = core.events().subscribe();
    core.mcp_report("catalog", McpState::Ready, Some(3), None);
    let catalog = server(&list(&core), "catalog").clone();
    assert_eq!(catalog["state"], "ready");
    assert_eq!(catalog["tools"], 3);
    core.mcp_report(
        "notes",
        McpState::Failed,
        None,
        Some("not found".to_owned()),
    );
    assert_eq!(server(&list(&core), "notes")["error"], "not found");
    let heard = events.recv_timeout(Duration::from_secs(1)).unwrap();
    assert!(matches!(heard, BridgeEvent::McpChanged(e) if e.data.id == "catalog"));
    call(&core, "desk", "mcp.remove", json!({ "id": "catalog" })).unwrap();
    watch.recv_timeout(Duration::from_secs(1)).unwrap();
    assert!(core.mcp_desired().iter().all(|d| d.id != "catalog"));
}

#[test]
fn a_replacement_does_not_inherit_the_previous_launch_status() {
    let dir = folder("replacement");
    let core = core(&dir);
    call(&core, "desk", "mcp.save", catalog()).unwrap();
    let enabled = json!({ "id": "catalog", "enabled": true });
    call(&core, "desk", "mcp.setEnabled", enabled).unwrap();
    core.mcp_report("catalog", McpState::Ready, Some(3), None);
    let mut change = catalog();
    change["label"] = json!("Renamed");
    call(&core, "desk", "mcp.save", change.clone()).unwrap();
    assert_eq!(server(&list(&core), "catalog")["state"], "ready");
    change["args"] = json!(["serve", "--other"]);
    call(&core, "desk", "mcp.save", change).unwrap();
    let listed = list(&core);
    let next = server(&listed, "catalog");
    assert_eq!(next["state"], "connecting");
    assert!(next.get("tools").is_none());
}

#[test]
fn a_loopback_url_is_saved_and_others_are_refused() {
    let dir = folder("url");
    let core = core(&dir);
    let saved = json!({ "id": "catalog", "url": "http://127.0.0.1:4317/mcp" });
    call(&core, "desk", "mcp.save", saved).unwrap();
    let catalog = server(&list(&core), "catalog").clone();
    assert_eq!(catalog["url"], "http://127.0.0.1:4317/mcp");
    assert!(catalog.get("command").is_none());
    let desired = core.mcp_desired();
    let wanted = desired.iter().find(|d| d.id == "catalog").unwrap();
    assert_eq!(wanted.url.as_deref(), Some("http://127.0.0.1:4317/mcp"));
    for refused in [
        json!({ "id": "a", "url": "https://127.0.0.1:4317/mcp" }),
        json!({ "id": "b", "url": "http://example.com/mcp" }),
        json!({ "id": "c", "url": "http://me:pw@127.0.0.1:4317/mcp" }),
        json!({ "id": "d", "url": "http://127.0.0.1:4317/mcp", "command": "x" }),
        json!({ "id": "e" }),
    ] {
        let id = refused["id"].clone();
        let failed = call(&core, "desk", "mcp.save", refused).unwrap_err();
        assert!(
            matches!(
                failed.code,
                ErrorCode::InvalidValue | ErrorCode::InvalidParams
            ),
            "{id}"
        );
    }
}
