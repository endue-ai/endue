//! `desk app validate <dir>`: the checked-in apps pass, a broken one fails and says why; view,
//! connector and library apps validate as their kinds say.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

fn repo() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn desk(args: &[&str]) -> std::process::Output {
    Command::new(env!("CARGO_BIN_EXE_desk"))
        .args(args)
        .output()
        .expect("desk runs")
}

#[test]
fn the_examples_and_built_in_apps_validate() {
    for folder in ["examples/app-hello-ui", "apps/sidebar"] {
        let dir = repo().join(folder);
        let out = desk(&["app", "validate", dir.to_str().unwrap()]);
        assert!(
            out.status.success(),
            "{folder}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        assert!(String::from_utf8_lossy(&out.stdout).starts_with("ok "));
    }
}

#[test]
fn both_commands_return_the_same_offline_json_and_status() {
    let dir = repo().join("examples/app-hello-ui");
    let args = ["--json", "app", "validate", dir.to_str().unwrap()];
    let legacy = desk(&args);
    let path = env!("CARGO_BIN_EXE_endue");
    let primary = Command::new(path)
        .args(args)
        .output()
        .expect("the endue command is built");
    assert_eq!(primary.status.code(), Some(0));
    assert_eq!(
        (primary.stdout, primary.stderr),
        (legacy.stdout, legacy.stderr)
    );
}

#[test]
fn the_github_connector_validates_as_an_http_connector_without_an_entry() {
    let dir = repo().join("apps/github");
    let out = desk(&["app", "validate", dir.to_str().unwrap()]);
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "{stderr}");
    assert_eq!(
        String::from_utf8_lossy(&out.stdout),
        "ok desk.github 0.1.0 (connector app)\n"
    );
}

#[test]
fn the_social_connector_validates_as_an_endue_connector_with_no_code() {
    let dir = repo().join("apps/social");
    let out = desk(&["app", "validate", dir.to_str().unwrap()]);
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "{stderr}");
    assert_eq!(
        String::from_utf8_lossy(&out.stdout),
        "ok endue.social 0.1.0 (connector app)\n"
    );
    let mut files: Vec<String> = fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    files.sort();
    assert_eq!(
        files,
        ["README.md", "app.json", "messages"],
        "no script, wasm or page"
    );
}

#[test]
fn the_mail_accounts_connector_validates_as_an_endue_connector_with_no_code() {
    let dir = repo().join("apps/mail-accounts");
    let out = desk(&["app", "validate", dir.to_str().unwrap()]);
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "{stderr}");
    assert_eq!(
        String::from_utf8_lossy(&out.stdout),
        "ok endue.mail-accounts 0.1.0 (connector app)\n"
    );
}

#[test]
fn the_chat_accounts_connector_validates_as_an_endue_connector_with_no_code() {
    let dir = repo().join("apps/chat-accounts");
    let out = desk(&["app", "validate", dir.to_str().unwrap()]);
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "{stderr}");
    assert_eq!(
        String::from_utf8_lossy(&out.stdout),
        "ok endue.chat-accounts 0.1.0 (connector app)\n"
    );
}

#[test]
fn with_json_validate_prints_one_json_line_either_way() {
    let dir = repo().join("apps/github");
    let out = desk(&["--json", "app", "validate", dir.to_str().unwrap()]);
    assert!(out.status.success());
    let line: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(
        line,
        serde_json::json!({ "ok": true, "id": "desk.github", "version": "0.1.0", "kind": "connector" })
    );
    let empty = std::env::temp_dir().join(format!("dcli-validate-json-{}", std::process::id()));
    fs::create_dir_all(&empty).unwrap();
    let out = desk(&["app", "validate", empty.to_str().unwrap(), "--json"]);
    assert_eq!(out.status.code(), Some(1));
    assert!(
        out.stderr.is_empty(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let line: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(line["ok"], false);
    assert!(
        line["problems"][0].as_str().unwrap().contains("app.json"),
        "{line}"
    );
}

#[test]
fn hello_connector_validates_as_a_connector_app() {
    let dir = repo().join("examples/app-hello-connector");
    let out = desk(&["app", "validate", dir.to_str().unwrap()]);
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    assert_eq!(
        String::from_utf8_lossy(&out.stdout),
        "ok example.hello-connector 0.1.0 (connector app)\n"
    );
}

/// A fresh app folder holding `manifest` as its app.json.
fn app_dir(name: &str, manifest: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("desk-cli-{name}-{}-{nanos}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("app.json"), manifest).unwrap();
    dir
}

#[test]
fn a_broken_app_exits_1_and_names_each_problem() {
    let dir = app_dir(
        "broken",
        r#"{ "id": "Bad", "version": "1", "kind": "gadget" }"#,
    );
    let out = desk(&["app", "validate", dir.to_str().unwrap()]);
    assert_eq!(out.status.code(), Some(1));
    let stderr = String::from_utf8_lossy(&out.stderr);
    for problem in ["/id", "/version", "/kind", "entry"] {
        assert!(stderr.contains(problem), "missing {problem} in:\n{stderr}");
    }
}

#[test]
fn a_theme_app_validates_and_says_it_is_a_theme() {
    let dir = app_dir(
        "theme",
        r##"{ "id": "example.ember", "version": "0.1.0", "kind": "theme",
             "theme": { "dark": { "colors": { "background": "#1a1210" } } } }"##,
    );
    let out = desk(&["app", "validate", dir.to_str().unwrap()]);
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "{stderr}");
    let stdout = String::from_utf8_lossy(&out.stdout);
    assert!(
        stdout.contains("ok example.ember 0.1.0 (theme app)"),
        "{stdout}"
    );
}

const TODAY: &str = r#"{
  "id": "example.today", "version": "0.1.0", "kind": "view",
  "permissions": [{ "permission": "data:read", "kinds": ["event"] }],
  "view": {
    "id": "example.today", "version": "0.1.0", "title": "Today",
    "requires": { "calendar": { "kinds": ["event"] } },
    "layout": { "type": "agenda", "range": "day", "binding": { "sources": ["$calendar"] } }
  }
}"#;

const FOLDER: &str = r#"{
  "id": "example.folder", "version": "0.1.0", "kind": "connector", "entry": "connector.wasm",
  "connector": {
    "binding": "grpc", "auth": { "kind": "none" }, "sync": { "mode": "pull" },
    "resources": [{ "kind": "note" }]
  }
}"#;

#[test]
fn a_view_manifest_without_an_entry_validates_and_a_connector_manifest_with_an_unknown_binding_fails()
 {
    let view = app_dir("view", TODAY);
    let out = desk(&["app", "validate", view.to_str().unwrap()]);
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "{stderr}");
    assert_eq!(
        String::from_utf8_lossy(&out.stdout),
        "ok example.today 0.1.0 (view app)\n"
    );

    let connector = app_dir("connector", FOLDER);
    fs::write(connector.join("connector.wasm"), b"\0asm").unwrap();
    let out = desk(&["app", "validate", connector.to_str().unwrap()]);
    assert_eq!(out.status.code(), Some(1));
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(stderr.contains("/connector/binding"), "{stderr}");

    let fixed = app_dir("connector-wasm", &FOLDER.replace("grpc", "wasm"));
    fs::write(fixed.join("connector.wasm"), b"\0asm").unwrap();
    let out = desk(&["app", "validate", fixed.to_str().unwrap()]);
    assert_eq!(
        String::from_utf8_lossy(&out.stdout),
        "ok example.folder 0.1.0 (connector app)\n",
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
}

#[test]
fn a_view_app_fails_on_names_that_do_not_resolve_and_on_missing_view_files() {
    let unknown = app_dir("view-mail", &TODAY.replace("$calendar", "$mail"));
    let out = desk(&["app", "validate", unknown.to_str().unwrap()]);
    assert_eq!(out.status.code(), Some(1));
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(
        stderr.contains(
            "app.json/view/layout/binding/sources/0: $mail is not one of the view's requires"
        ),
        "{stderr}"
    );

    let files = app_dir(
        "view-files",
        r#"{ "id": "example.boards", "version": "0.1.0", "kind": "view",
             "views": ["views/sprint.yaml", "views/gone.json"] }"#,
    );
    fs::create_dir_all(files.join("views")).unwrap();
    let sprint = "id: example.sprint\nversion: 0.1.0\ntitle: Sprint\nlayout: { type: list }\n";
    fs::write(files.join("views/sprint.yaml"), sprint).unwrap();
    let out = desk(&["app", "validate", files.to_str().unwrap()]);
    assert_eq!(out.status.code(), Some(1));
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(
        stderr.contains("views/gone.json does not exist"),
        "{stderr}"
    );
    assert!(!stderr.contains("views/sprint.yaml"), "{stderr}");
}

#[test]
fn a_library_validates_without_an_entry_and_endue_formats_is_one() {
    let dir = repo().join("apps/formats");
    let out = desk(&["app", "validate", dir.to_str().unwrap()]);
    assert_eq!(
        String::from_utf8_lossy(&out.stdout),
        "ok endue.formats 0.1.0 (library app)\n",
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );

    let plain = app_dir(
        "library",
        r#"{ "id": "example.lib", "version": "0.1.0", "kind": "library" }"#,
    );
    let out = desk(&["app", "validate", plain.to_str().unwrap()]);
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    assert_eq!(
        String::from_utf8_lossy(&out.stdout),
        "ok example.lib 0.1.0 (library app)\n"
    );
}

#[test]
fn a_library_that_runs_contributes_or_asks_fails_and_names_each_field() {
    let dir = app_dir(
        "library-runs",
        r#"{ "id": "example.lib", "version": "0.1.0", "kind": "library", "entry": "lib/index.js",
             "permissions": [{ "permission": "ui:notify" }], "autoload": true,
             "contributes": { "commands": [{ "id": "example.lib.go", "title": "Go" }] } }"#,
    );
    fs::create_dir_all(dir.join("lib")).unwrap();
    fs::write(dir.join("lib/index.js"), "export {};\n").unwrap();
    let out = desk(&["app", "validate", dir.to_str().unwrap()]);
    assert_eq!(out.status.code(), Some(1));
    let stderr = String::from_utf8_lossy(&out.stderr);
    for field in ["/entry", "/permissions", "/autoload", "/contributes"] {
        assert!(stderr.contains(field), "missing {field} in:\n{stderr}");
    }
}

#[test]
fn usage_errors_exit_2() {
    assert_eq!(desk(&["app"]).status.code(), Some(2));
    assert_eq!(desk(&["nope"]).status.code(), Some(2));
}

/// A connector over the endue account's connectors with made-up tools (ADR 0409).
const GADGET: &str = r#"{ "id": "fixture.gadget", "name": "Gadget", "version": "0.1.0",
  "kind": "connector",
  "contributes": { "commands": [
    { "id": "fixture.gadget.thing.send", "title": "Send a thing", "irreversible": true } ] },
  "connector": { "binding": "endue", "auth": { "kind": "endue" },
    "resources": [{ "kind": "entry", "actions": ["fixture.gadget.thing.send"] }],
    "sync": { "mode": "pull" },
    "endue": { "tools": ["thing_read", "thing_send"],
      "requests": [{ "tool": "thing_read", "items": "/items", "map": "thing" }],
      "maps": { "thing": { "kind": "entry", "fields": { "id": "/id", "title": "/text" } } },
      "actions": { "fixture.gadget.thing.send": { "tool": "thing_send", "risk": "send" } } } } }"#;

#[test]
fn an_endue_connector_validates_without_an_entry_and_names_what_does_not_resolve() {
    let good = app_dir("endue-good", GADGET);
    let out = desk(&["app", "validate", good.to_str().unwrap()]);
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "{stderr}");
    assert_eq!(
        String::from_utf8_lossy(&out.stdout),
        "ok fixture.gadget 0.1.0 (connector app)\n"
    );

    let broken = GADGET
        .replace(r#""irreversible": true"#, r#""irreversible": false"#)
        .replace(r#""map": "thing""#, r#""map": "other""#)
        .replace(r#""actions": { "fixture"#, r#""actions": { "fixture.gadget.thing.forget": { "tool": "thing_send", "risk": "read" }, "fixture"#);
    let bad = app_dir("endue-bad", &broken);
    let out = desk(&["app", "validate", bad.to_str().unwrap()]);
    assert_eq!(out.status.code(), Some(1));
    let stderr = String::from_utf8_lossy(&out.stderr);
    for problem in [
        "/connector/endue/requests/0/map: other is not one of the endue block's maps",
        "/connector/endue/actions/fixture.gadget.thing.forget: fixture.gadget.thing.forget is not in contributes.commands",
        "/connector/endue/actions/fixture.gadget.thing.send/risk: fixture.gadget.thing.send calls a send or destructive tool, so it must be irreversible",
    ] {
        assert!(stderr.contains(problem), "missing {problem} in:\n{stderr}");
    }
}
