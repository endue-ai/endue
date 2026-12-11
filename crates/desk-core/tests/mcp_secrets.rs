//! mcp.setSecret (ADR 0564): a local MCP server's secrets in the OS keychain, by name; never a value
//! in an answer or in the device file.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_bridge::{BridgeError, BridgeRequest, BridgeResponse, ErrorCode};
use desk_core::{Core, Roots};
use desk_sys::keychain::fake::FakeKeychain;
use serde_json::{Value, json};

const INIT: &str = "version: 0\nmcp:\n  servers:\n    notes:\n      command: notes-mcp\n";
const TOKEN: &str = "tok-81f2-secret";

fn folder(tag: &str) -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("desk-mcp-secrets-{tag}-{nanos}"));
    std::fs::create_dir_all(dir.join("home")).unwrap();
    std::fs::write(dir.join("init.yaml"), INIT).unwrap();
    dir
}

fn core(dir: &Path, keychain: Option<Arc<FakeKeychain>>) -> Arc<Core> {
    let keychain = keychain.map(|k| k as Arc<dyn desk_core::account::Keychain>);
    let core = Core::new(Roots {
        home: dir.join("home"),
    })
    .with_init_file(dir.join("init.yaml"))
    .with_mcp_file(dir.join("mcp-local.json"))
    .with_mcp_keychain(keychain);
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

fn server(core: &Core, id: &str) -> Value {
    let listed = call(core, "desk", "mcp.list", json!({})).unwrap();
    let servers = listed["servers"].as_array().unwrap();
    servers.iter().find(|s| s["id"] == id).cloned().unwrap()
}

#[test]
fn a_secret_is_kept_in_the_keychain_by_name() {
    let dir = folder("kept");
    let keychain = Arc::new(FakeKeychain::new());
    let core = core(&dir, Some(Arc::clone(&keychain)));
    let set = json!({ "id": "notes", "name": "NOTES_TOKEN", "value": TOKEN });
    let answer = call(&core, "desk", "mcp.setSecret", set).unwrap();
    assert_eq!(answer["revision"], 1);
    assert_eq!(
        keychain
            .secrets()
            .get("mcp/notes/NOTES_TOKEN")
            .map(String::as_str),
        Some(TOKEN)
    );
    let listed = server(&core, "notes");
    assert_eq!(listed["secrets"], json!(["NOTES_TOKEN"]));
    assert!(!listed.to_string().contains(TOKEN));
    let file = std::fs::read_to_string(dir.join("mcp-local.json")).unwrap();
    assert!(file.contains("NOTES_TOKEN") && !file.contains(TOKEN));
    let notes = core
        .mcp_desired()
        .into_iter()
        .find(|d| d.id == "notes")
        .unwrap();
    assert_eq!(notes.secrets, vec!["NOTES_TOKEN".to_owned()]);
    let stamp = notes.secret_stamp;
    assert_eq!(
        core.mcp_secret("notes", "NOTES_TOKEN").as_deref(),
        Ok(TOKEN)
    );
    // A new value changes what the supervisor runs, so it reconnects.
    let again = json!({ "id": "notes", "name": "NOTES_TOKEN", "value": "tok-2" });
    call(&core, "desk", "mcp.setSecret", again).unwrap();
    let notes = core
        .mcp_desired()
        .into_iter()
        .find(|d| d.id == "notes")
        .unwrap();
    assert_ne!(notes.secret_stamp, stamp);
    let forget = json!({ "id": "notes", "name": "NOTES_TOKEN" });
    call(&core, "desk", "mcp.setSecret", forget).unwrap();
    assert!(keychain.secrets().is_empty());
    assert!(server(&core, "notes").get("secrets").is_none());
    let missing = core.mcp_secret("notes", "NOTES_TOKEN").unwrap_err();
    assert!(missing.contains("NOTES_TOKEN"), "{missing}");
}

#[test]
fn names_follow_the_server_kind() {
    let dir = folder("kind");
    let keychain = Arc::new(FakeKeychain::new());
    let core = core(&dir, Some(Arc::clone(&keychain)));
    let web = json!({ "id": "web", "url": "http://127.0.0.1:4317/mcp" });
    call(&core, "desk", "mcp.save", web).unwrap();
    let header = json!({ "id": "web", "name": "X-Api-Key", "value": TOKEN });
    call(&core, "desk", "mcp.setSecret", header).unwrap();
    let dashed = json!({ "id": "notes", "name": "X-Api-Key", "value": TOKEN });
    let refused = call(&core, "desk", "mcp.setSecret", dashed).unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidValue);
    let spaced = json!({ "id": "notes", "name": "NOTES TOKEN", "value": TOKEN });
    let refused = call(&core, "desk", "mcp.setSecret", spaced).unwrap_err();
    assert!(matches!(
        refused.code,
        ErrorCode::InvalidParams | ErrorCode::InvalidValue
    ));
    let unknown = json!({ "id": "nothing", "name": "A", "value": TOKEN });
    let refused = call(&core, "desk", "mcp.setSecret", unknown).unwrap_err();
    assert_eq!(refused.code, ErrorCode::NotFound);
    call(&core, "desk", "mcp.remove", json!({ "id": "web" })).unwrap();
    assert!(keychain.secrets().is_empty(), "removal forgot its secrets");
    let none = self::core(&folder("none"), None);
    let set = json!({ "id": "notes", "name": "NOTES_TOKEN", "value": TOKEN });
    let refused = call(&none, "desk", "mcp.setSecret", set).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Unsupported);
}

#[test]
fn only_the_person_keeps_secrets() {
    let dir = folder("person");
    let core = core(&dir, Some(Arc::new(FakeKeychain::new())));
    for caller in ["agent:eris", "mcp:notes"] {
        let set = json!({ "id": "notes", "name": "NOTES_TOKEN", "value": TOKEN });
        let refused = call(&core, caller, "mcp.setSecret", set).unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{caller}");
    }
}
