//! mcp.previewImport (ADR 0561): the servers Claude Desktop, Claude Code, VS Code, Cursor and Codex
//! list, read as drafts without launching or writing anything, and never with a variable's value.

use std::path::{Path, PathBuf};

use desk_bridge::{BridgeError, BridgeRequest, BridgeResponse, ErrorCode};
use desk_core::{Core, LocalAgents, LocalAgentsOptions, Roots};
use serde_json::{Value, json};

const INIT: &str = "version: 0\nmcp:\n  servers:\n    notes:\n      command: notes-mcp\n";

fn folder(tag: &str) -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("desk-mcp-import-{tag}-{nanos}"));
    std::fs::create_dir_all(dir.join("home")).unwrap();
    std::fs::write(dir.join("init.yaml"), INIT).unwrap();
    dir
}

fn put(path: &Path, text: &str) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

fn core(dir: &Path) -> Core {
    let home = dir.join("home");
    let options = LocalAgentsOptions {
        claude_home: home.join(".claude"),
        codex_home: home.join(".codex"),
        app_data: Some(home.join("appdata")),
        data: None,
        path: None,
        extra_path: Vec::new(),
        app_path: Vec::new(),
        home: home.clone(),
    };
    let core = Core::new(Roots { home })
        .with_init_file(dir.join("init.yaml"))
        .with_mcp_file(dir.join("mcp-local.json"))
        .with_local_agents(LocalAgents::new(options));
    for caller in ["desk", "agent:eris", "mcp:notes"] {
        let scope = json!({ "permission": "connector:manage" });
        core.grant(caller, serde_json::from_value(scope).unwrap());
    }
    core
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

fn preview(core: &Core, source: &str) -> Value {
    call(
        core,
        "desk",
        "mcp.previewImport",
        json!({ "source": source }),
    )
    .unwrap()
}

fn draft<'a>(answer: &'a Value, name: &str) -> &'a Value {
    let drafts = answer["drafts"].as_array().unwrap();
    drafts.iter().find(|d| d["name"] == name).unwrap()
}

#[test]
fn claude_desktop_and_cursor_read_mcp_servers() {
    let dir = folder("desktop");
    let core = core(&dir);
    let missing = preview(&core, "claude-desktop");
    assert_eq!(missing["found"], false);
    assert_eq!(
        missing["file"],
        "~/appdata/Claude/claude_desktop_config.json"
    );
    assert_eq!(missing["drafts"], json!([]));
    let config = r#"{"mcpServers": {"filesystem": {"command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"], "env": {"DEBUG": "1"}}}}"#;
    put(
        &dir.join("home/appdata/Claude/claude_desktop_config.json"),
        config,
    );
    put(&dir.join("home/.cursor/mcp.json"), config);
    for source in ["claude-desktop", "cursor"] {
        let answer = preview(&core, source);
        assert_eq!(answer["found"], true);
        let fs = draft(&answer, "filesystem");
        assert_eq!(fs["id"], "filesystem");
        assert_eq!(fs["status"], "new");
        assert_eq!(fs["command"], "npx");
        assert_eq!(fs["args"][1], "@modelcontextprotocol/server-filesystem");
        assert_eq!(fs["env"], json!(["DEBUG"]));
    }
    assert_eq!(preview(&core, "cursor")["file"], "~/.cursor/mcp.json");
}

#[test]
fn claude_code_reads_user_servers_only() {
    let dir = folder("code");
    let core = core(&dir);
    let config = json!({
        "mcpServers": {
            "github": { "type": "stdio", "command": "github-mcp", "args": ["stdio"] },
            "linear": { "type": "http", "url": "https://mcp.linear.app/mcp" }
        },
        "projects": { "/work/x": { "mcpServers": { "project-only": { "command": "x" } } } }
    });
    put(&dir.join("home/.claude.json"), &config.to_string());
    let answer = preview(&core, "claude-code");
    assert_eq!(answer["file"], "~/.claude.json");
    assert_eq!(answer["drafts"].as_array().unwrap().len(), 2);
    assert_eq!(draft(&answer, "github")["status"], "new");
    let linear = draft(&answer, "linear");
    assert_eq!(linear["status"], "unsupported");
    assert!(linear.get("id").is_none());
    assert!(linear["reason"].as_str().unwrap().contains("remote"));
}

#[test]
fn vscode_reads_commented_json() {
    let dir = folder("vscode");
    let core = core(&dir);
    let config = "{\n  // my servers\n  \"servers\": {\n    \"memory\": {\n      \"type\": \"stdio\",\n      \"command\": \"npx\",\n      \"args\": [\"-y\", \"@modelcontextprotocol/server-memory\",],\n    },\n    /* remote */\n    \"remote\": { \"type\": \"sse\", \"url\": \"http://localhost:9/sse\" },\n  },\n}\n";
    put(&dir.join("home/appdata/Code/User/mcp.json"), config);
    let answer = preview(&core, "vscode");
    assert_eq!(answer["file"], "~/appdata/Code/User/mcp.json");
    assert_eq!(draft(&answer, "memory")["status"], "new");
    assert_eq!(
        draft(&answer, "memory")["args"],
        json!(["-y", "@modelcontextprotocol/server-memory"])
    );
    assert_eq!(draft(&answer, "remote")["status"], "unsupported");
}

#[test]
fn codex_reads_toml() {
    let dir = folder("codex");
    let core = core(&dir);
    let config = "model = \"gpt\"\n\n[mcp_servers.docs]\ncommand = \"docs-mcp\"\nargs = [\"--port\", \"0\"]\nenv = { DOCS_TOKEN = \"secret-value-123\" }\nenv_vars = [\"HOME_DIR\"]\n\n[mcp_servers.figma]\nurl = \"https://mcp.figma.com/mcp\"\n";
    put(&dir.join("home/.codex/config.toml"), config);
    let answer = preview(&core, "codex");
    assert_eq!(answer["file"], "~/.codex/config.toml");
    let docs = draft(&answer, "docs");
    assert_eq!(docs["command"], "docs-mcp");
    assert_eq!(docs["args"], json!(["--port", "0"]));
    assert_eq!(docs["env"], json!(["DOCS_TOKEN", "HOME_DIR"]));
    assert_eq!(docs["values"], json!(["DOCS_TOKEN"]));
    assert_eq!(draft(&answer, "figma")["status"], "unsupported");
    let broken = folder("codex-broken");
    put(&broken.join("home/.codex/config.toml"), "[mcp_servers.x\n");
    let refused = call(
        &core_of(&broken),
        "desk",
        "mcp.previewImport",
        json!({ "source": "codex" }),
    );
    assert_eq!(refused.unwrap_err().code, ErrorCode::InvalidValue);
}

fn core_of(dir: &Path) -> Core {
    core(dir)
}

#[test]
fn values_are_named_never_returned() {
    let dir = folder("values");
    let core = core(&dir);
    let config = json!({ "mcpServers": { "gh": {
        "command": "gh-mcp",
        "env": { "GITHUB_TOKEN": "ghp_supersecret", "PASSED": "${PASSED}", "FROM": "${env:FROM}" }
    } } });
    put(&dir.join("home/.cursor/mcp.json"), &config.to_string());
    let answer = preview(&core, "cursor");
    let gh = draft(&answer, "gh");
    assert_eq!(gh["env"], json!(["FROM", "GITHUB_TOKEN", "PASSED"]));
    assert_eq!(gh["values"], json!(["GITHUB_TOKEN"]));
    assert!(!answer.to_string().contains("supersecret"));
    assert!(!std::fs::exists(dir.join("mcp-local.json")).unwrap());
}

#[test]
fn same_and_taken_ids() {
    let dir = folder("ids");
    let core = core(&dir);
    let saved = json!({ "id": "catalog", "command": "/opt/catalog", "args": ["serve"] });
    call(&core, "desk", "mcp.save", saved).unwrap();
    let config = json!({ "mcpServers": {
        "Catalog Copy": { "command": "/opt/catalog", "args": ["serve"] },
        "catalog": { "command": "/opt/other" },
        "notes": { "command": "other-notes" },
        "My Server": { "command": "mine" },
        "my-server": { "command": "mine-too" }
    } });
    put(&dir.join("home/.cursor/mcp.json"), &config.to_string());
    let answer = preview(&core, "cursor");
    assert_eq!(answer["revision"], 1);
    let same = draft(&answer, "Catalog Copy");
    assert_eq!(
        (same["status"].clone(), same["id"].clone()),
        (json!("same"), json!("catalog"))
    );
    assert_eq!(draft(&answer, "catalog")["id"], "catalog-2");
    assert_eq!(draft(&answer, "notes")["id"], "notes-2");
    assert_eq!(draft(&answer, "My Server")["id"], "my-server");
    assert_eq!(draft(&answer, "my-server")["id"], "my-server-2");
    // Importing is mcp.save of a draft; twice changes nothing.
    let mine = json!({ "id": "my-server", "command": "mine" });
    let first = call(&core, "desk", "mcp.save", mine.clone()).unwrap();
    assert_eq!(call(&core, "desk", "mcp.save", mine).unwrap(), first);
    assert_eq!(
        draft(&preview(&core, "cursor"), "My Server")["status"],
        "same"
    );
}

#[test]
fn only_the_person_previews() {
    let dir = folder("person");
    let core = core(&dir);
    for caller in ["agent:eris", "mcp:notes"] {
        let refused = call(
            &core,
            caller,
            "mcp.previewImport",
            json!({ "source": "cursor" }),
        );
        assert_eq!(
            refused.unwrap_err().code,
            ErrorCode::PermissionDenied,
            "{caller}"
        );
    }
}

#[test]
fn loopback_http_entries_are_imported() {
    let dir = folder("http");
    let core = core(&dir);
    let config = json!({ "mcpServers": {
        "catalog": { "type": "http", "url": "http://localhost:4317/mcp" },
        "remote": { "type": "http", "url": "https://mcp.example.com/mcp" },
        "old": { "type": "sse", "url": "http://127.0.0.1:9/sse" },
        "signed": { "type": "http", "url": "http://127.0.0.1:5/mcp",
            "headers": { "Authorization": "Bearer abc" } }
    } });
    put(&dir.join("home/.claude.json"), &config.to_string());
    let answer = preview(&core, "claude-code");
    let catalog = draft(&answer, "catalog");
    assert_eq!(catalog["status"], "new");
    assert_eq!(catalog["url"], "http://localhost:4317/mcp");
    assert!(catalog.get("command").is_none());
    for name in ["remote", "old", "signed"] {
        assert_eq!(draft(&answer, name)["status"], "unsupported", "{name}");
    }
    assert!(!answer.to_string().contains("Bearer"));
    let saved = json!({ "id": "catalog", "url": "http://localhost:4317/mcp" });
    call(&core, "desk", "mcp.save", saved).unwrap();
    assert_eq!(
        draft(&preview(&core, "claude-code"), "catalog")["status"],
        "same"
    );
}
