//! init.yaml (specs/init/v0): written from the template when missing, read at start, checked against
//! the spec, never overwritten when broken, and the apps it disables start disabled.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use desk_bridge::{BridgeRequest, BridgeResponse, Permission};
use desk_core::{Core, INIT_TEMPLATE, Init, Roots};
use serde_json::{Value, json};

static COUNTER: AtomicU64 = AtomicU64::new(0);

fn temp_dir(tag: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let n = COUNTER.fetch_add(1, Ordering::SeqCst);
    let dir = std::env::temp_dir().join(format!(
        "desk-init-{tag}-{}-{nanos}-{n}",
        std::process::id()
    ));
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn core(init: &Path) -> Core {
    Core::new(Roots {
        home: std::env::temp_dir(),
    })
    .with_init_file(init.to_path_buf())
}

fn hello(parent: &Path) -> PathBuf {
    let dir = parent.join("hello");
    fs::create_dir_all(dir.join("ui")).unwrap();
    let manifest: Value = json!({ "id": "example.hello", "version": "0.1.0", "kind": "ui",
        "entry": "ui/index.html", "surfaces": [{ "id": "main", "title": "Hello", "placement": "center" }] });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>hello</p>").unwrap();
    dir
}

#[test]
fn a_missing_init_yaml_is_written_from_the_template() {
    let path = temp_dir("missing").join(".desk/init.yaml");
    let core = core(&path);
    assert_eq!(fs::read_to_string(&path).unwrap(), INIT_TEMPLATE);
    assert_eq!(core.init(), Init::default());
    assert_eq!(core.init_problem(), None);
}

#[test]
fn the_template_is_the_spec_template_and_holds_the_defaults() {
    let vector = fs::read_to_string(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../specs/init/v0/vectors/valid/template.json"),
    )
    .unwrap();
    let vector: Value = serde_json::from_str(&vector).unwrap();
    let parsed: Value = yaml_serde::from_str(INIT_TEMPLATE).unwrap();
    assert_eq!(parsed, vector["instance"]);
    assert_eq!(Init::parse(INIT_TEMPLATE), Ok(Init::default()));
}

#[test]
fn an_init_yaml_outside_the_spec_is_refused_with_where() {
    let path = temp_dir("outside").join("init.yaml");
    fs::write(&path, "profile: focus\napps:\n  disabled: [Sidebar]\n").unwrap();
    let core = core(&path);
    assert_eq!(core.init(), Init::default());
    let problem = core.init_problem().expect("the problem is reported");
    assert!(
        problem.starts_with("init.yaml/apps/disabled/0: "),
        "{problem}"
    );
}

#[test]
fn an_existing_init_yaml_is_read_and_left_as_it_is() {
    let path = temp_dir("existing").join("init.yaml");
    let text = "# mine\nprofile: focus\nsettings:\n  eris.voice: true\n";
    fs::write(&path, text).unwrap();
    let core = core(&path);
    assert_eq!(core.init().profile, "focus");
    assert_eq!(core.init().setting("eris.voice"), Some(&json!(true)));
    assert_eq!(fs::read_to_string(&path).unwrap(), text);
}

#[test]
fn a_broken_init_yaml_starts_with_the_defaults_and_is_not_overwritten() {
    let path = temp_dir("broken").join("init.yaml");
    fs::write(&path, "profile: [\n").unwrap();
    let core = core(&path);
    assert_eq!(core.init(), Init::default());
    let problem = core.init_problem().expect("the problem is reported");
    assert!(problem.contains("line"), "names where: {problem}");
    assert_eq!(fs::read_to_string(&path).unwrap(), "profile: [\n");
}

#[test]
fn apps_init_yaml_disables_start_disabled_until_enabled() {
    let dir = temp_dir("apps");
    let path = dir.join("init.yaml");
    fs::write(&path, "apps:\n  disabled: [example.hello]\n").unwrap();
    let store = dir.join("apps.json");
    let first = core(&path).with_app_store(store.clone());
    let info = first.install_app(&hello(&dir), true);
    assert!(!info.enabled);
    assert!(
        !store.exists(),
        "holding an app off does not touch its persisted flag"
    );

    let permission: Permission =
        serde_json::from_value(json!({ "permission": "app:manage" })).unwrap();
    first.grant("desk", permission);
    let request: BridgeRequest = serde_json::from_value(json!({ "id": 1, "method": "app.setEnabled",
        "params": { "app": "example.hello", "enabled": true, "scope": { "permission": "app:manage" } } }))
    .unwrap();
    assert!(matches!(
        first.handle("desk", request),
        BridgeResponse::BridgeSuccess(_)
    ));
    assert!(
        first.apps()[0].enabled,
        "the person can turn it on for this run"
    );

    fs::write(&path, "apps:\n  disabled: [example.hello]\n").unwrap();
    let next = core(&path).with_app_store(store.clone());
    assert!(
        !next.install_app(&hello(&dir), true).enabled,
        "init.yaml applies again at start"
    );

    fs::write(&path, "apps:\n  disabled: []\n").unwrap();
    let after = core(&path).with_app_store(store);
    assert!(after.install_app(&hello(&dir), true).enabled);
}

#[test]
fn reads_mcp_servers() {
    let dir = temp_dir("mcp");
    let path = dir.join("init.yaml");
    let text = "mcp:\n  servers:\n    github:\n      command: npx\n      args: [-y, server-github]\n      env: [GITHUB_TOKEN]\n    notes: { command: /opt/notes-mcp }\n";
    fs::write(&path, text).unwrap();
    let init = core(&path).init();
    let github = &init.mcp["github"];
    assert_eq!(github.command, "npx");
    assert_eq!(
        github.args.as_deref(),
        Some(&["-y".to_owned(), "server-github".to_owned()][..])
    );
    assert_eq!(
        github.env.as_deref(),
        Some(&["GITHUB_TOKEN".to_owned()][..])
    );
    assert_eq!(init.mcp["notes"].args, None);
    assert!(Init::parse("mcp: { servers: { x: { command: a, env: [\"A=b\"] } } }\n").is_err());
    assert!(Init::default().mcp.is_empty());
}
