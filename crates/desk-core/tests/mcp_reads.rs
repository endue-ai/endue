//! mcp.resources, mcp.readResource, mcp.prompts and mcp.getPrompt (ADR 0566): the person reads what
//! a ready server offers through the reader the supervisor attached; long text is cut.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_bridge::{
    BridgeError, BridgeRequest, BridgeResponse, McpGetPromptResult, McpPrompt, McpPromptMessage,
    McpPromptRole, McpResource, McpResourceContent,
};
use desk_core::{Core, McpReader, Roots};
use serde_json::{Value, json};

const INIT: &str = "version: 0\nmcp:\n  servers:\n    notes:\n      command: notes-mcp\n";

fn folder(tag: &str) -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("desk-mcp-reads-{tag}-{nanos}"));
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

fn code(error: BridgeError) -> String {
    serde_json::to_value(error.code)
        .unwrap()
        .as_str()
        .unwrap()
        .to_owned()
}

struct Notes;

impl McpReader for Notes {
    fn resources(&self) -> Result<Vec<McpResource>, BridgeError> {
        Ok(vec![McpResource {
            uri: "notes://long".into(),
            name: "long".into(),
            title: None,
            description: None,
            mime_type: Some("text/plain".into()),
        }])
    }

    fn read(&self, uri: &str) -> Result<Vec<McpResourceContent>, BridgeError> {
        Ok(vec![McpResourceContent {
            uri: uri.into(),
            mime_type: Some("text/plain".into()),
            text: Some("é".repeat(200 * 1024)),
            cut: None,
            bytes: None,
        }])
    }

    fn prompts(&self) -> Result<Vec<McpPrompt>, BridgeError> {
        Ok(vec![])
    }

    fn prompt(
        &self,
        name: &str,
        arguments: BTreeMap<String, String>,
    ) -> Result<McpGetPromptResult, BridgeError> {
        let topic = arguments.get("topic").cloned().unwrap_or_default();
        Ok(McpGetPromptResult {
            description: None,
            messages: vec![McpPromptMessage {
                role: McpPromptRole::User,
                text: format!("{name} {topic}"),
            }],
        })
    }
}

#[test]
fn reads_go_to_the_attached_reader() {
    let dir = folder("attached");
    let core = core(&dir);
    let idle = call(&core, "desk", "mcp.resources", json!({ "id": "notes" }));
    assert_eq!(code(idle.unwrap_err()), "unsupported");
    let unknown = call(&core, "desk", "mcp.prompts", json!({ "id": "ghost" }));
    assert_eq!(code(unknown.unwrap_err()), "not_found");

    core.mcp_attach_reader("notes", Arc::new(Notes));
    let listed = call(&core, "desk", "mcp.resources", json!({ "id": "notes" })).unwrap();
    assert_eq!(listed["resources"][0]["uri"], "notes://long");
    let uri = json!({ "id": "notes", "uri": "notes://long" });
    let read = call(&core, "desk", "mcp.readResource", uri).unwrap();
    let part = &read["contents"][0];
    assert_eq!(part["cut"], true);
    assert!(part["text"].as_str().unwrap().len() <= 256 * 1024);
    let asked = json!({ "id": "notes", "name": "sum", "arguments": { "topic": "rust" } });
    let got = call(&core, "desk", "mcp.getPrompt", asked).unwrap();
    assert_eq!(got["messages"][0]["text"], "sum rust");

    core.mcp_detach_reader("notes");
    let gone = call(&core, "desk", "mcp.prompts", json!({ "id": "notes" }));
    assert_eq!(code(gone.unwrap_err()), "unsupported");
}

#[test]
fn only_the_person_reads() {
    let dir = folder("person");
    let core = core(&dir);
    core.mcp_attach_reader("notes", Arc::new(Notes));
    for caller in ["agent:eris", "mcp:notes"] {
        let refused = call(&core, caller, "mcp.resources", json!({ "id": "notes" }));
        assert!(refused.is_err(), "{caller} read resources");
    }
}
