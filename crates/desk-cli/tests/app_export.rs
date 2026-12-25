//! `desk app export <app> <id> <file> [--yes]` against a scripted server on `DESK_SOCKET` (ADR
//! 0961): the CLI asks the runtime's `desk.apps.export` over cmd.invoke, writes the bundle it answers
//! and says what the file is for; it prints what looks private and writes nothing without `--yes`;
//! it never writes over a file that is there; and a refusal is said and exits 1.
#![cfg(unix)]

use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::UnixListener;
use std::path::PathBuf;
use std::process::{Command, Output};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use serde_json::{Value, json};

static COUNTER: AtomicU64 = AtomicU64::new(0);
const BUNDLE: &str = r#"{"format":"desk-app/1","manifest":{},"files":{}}"#;

/// A server that answers each cmd.invoke with an invocation and then `answer`, and records them.
struct Server {
    path: PathBuf,
    requests: Arc<Mutex<Vec<Value>>>,
}

impl Server {
    fn answering(answer: Value) -> Self {
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!("dcli-x-{}-{n}.sock", std::process::id()));
        let listener = UnixListener::bind(&path).unwrap();
        let requests = Arc::new(Mutex::new(Vec::new()));
        let recorded = Arc::clone(&requests);
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let mut writer = stream.try_clone().unwrap();
                for line in BufReader::new(stream).lines() {
                    let Ok(line) = line else { break };
                    let request: Value = serde_json::from_str(&line).unwrap();
                    recorded.lock().unwrap().push(request.clone());
                    let mut event = json!({ "event": "cmd.answered", "data": {
                        "invocationId": "i-9", "id": "desk.apps.export", "caller": "cli"
                    } });
                    let data = event["data"].as_object_mut().unwrap();
                    data.extend(answer.as_object().unwrap().clone());
                    let invoked = json!({ "id": request["id"], "ok": true,
                        "result": { "invocationId": "i-9" } });
                    let _ = writeln!(writer, "{invoked}");
                    let _ = writeln!(writer, "{event}");
                }
            }
        });
        Self { path, requests }
    }

    fn desk(&self, args: &[&str]) -> Output {
        Command::new(env!("CARGO_BIN_EXE_desk"))
            .args(args)
            .env("DESK_SOCKET", &self.path)
            .output()
            .expect("desk runs")
    }

    fn asked(&self) -> Vec<Value> {
        self.requests.lock().unwrap().clone()
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

fn exported(private: Value) -> Value {
    json!({ "ok": true, "result": {
        "id": "acme.todo", "bundle": BUNDLE, "sha256": "a".repeat(64), "size": BUNDLE.len(),
        "files": 2, "private": private, "picture": "/data/builds/.pictures/local.todo.png"
    } })
}

fn folder(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("dcli-export-{tag}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

#[test]
fn export_writes_the_bundle_the_runtime_answers_and_says_what_it_is_for() {
    let server = Server::answering(exported(json!([])));
    let dir = folder("written");
    let file = dir.join("todo.desk-app");
    let out = server.desk(&[
        "app",
        "export",
        "local.todo",
        "acme.todo",
        file.to_str().unwrap(),
    ]);
    assert_eq!(out.status.code(), Some(0), "{}", text(&out.stderr));
    assert_eq!(fs::read_to_string(&file).unwrap(), BUNDLE);
    let said = text(&out.stdout);
    assert!(said.contains(&"a".repeat(64)), "{said}");
    assert!(said.contains("no desk installs it directly"), "{said}");
    assert!(said.contains("DESK_DEV_APPS"), "{said}");
    assert!(said.contains("local.todo.png"), "{said}");
    let invoke = &server.asked()[0];
    assert_eq!(invoke["method"], "cmd.invoke");
    assert_eq!(invoke["params"]["id"], "desk.apps.export");
    assert_eq!(
        invoke["params"]["args"],
        json!({ "app": "local.todo", "id": "acme.todo" })
    );
    // A file that is there is never written over.
    let again = server.desk(&[
        "app",
        "export",
        "local.todo",
        "acme.todo",
        file.to_str().unwrap(),
    ]);
    assert_eq!(again.status.code(), Some(1));
    assert!(text(&again.stderr).contains("there already"));
    assert_eq!(server.asked().len(), 1);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn what_looks_private_is_shown_and_nothing_is_written_without_yes() {
    let found =
        json!([{ "file": "ui/app.js", "line": 3, "kind": "mail", "text": "ana@example.org" }]);
    let server = Server::answering(exported(found));
    let dir = folder("private");
    let file = dir.join("todo.desk-app");
    let path = file.to_str().unwrap();
    let out = server.desk(&["app", "export", "local.todo", "acme.todo", path]);
    assert_eq!(out.status.code(), Some(1));
    let said = text(&out.stderr);
    assert!(
        said.contains("ui/app.js:3\tmail\tana@example.org"),
        "{said}"
    );
    assert!(said.contains("--yes"), "{said}");
    assert!(!file.exists());
    // --json says the same as one line.
    let out = server.desk(&["--json", "app", "export", "local.todo", "acme.todo", path]);
    let line: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(line["error"]["code"], "private");
    assert_eq!(line["private"][0]["line"], 3);
    // With --yes it is written, the list said with it.
    let out = server.desk(&["app", "export", "local.todo", "acme.todo", path, "--yes"]);
    assert_eq!(out.status.code(), Some(0), "{}", text(&out.stderr));
    assert_eq!(fs::read_to_string(&file).unwrap(), BUNDLE);
    assert!(text(&out.stdout).contains("ana@example.org"));
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn a_refused_export_is_said_and_writes_nothing() {
    let refusal = json!({ "ok": false, "error": { "code": "failed",
        "message": "local.todo was not exported: its page did not pass the trial." } });
    let server = Server::answering(refusal);
    let dir = folder("refused");
    let file = dir.join("todo.desk-app");
    let out = server.desk(&[
        "app",
        "export",
        "local.todo",
        "acme.todo",
        file.to_str().unwrap(),
    ]);
    assert_eq!(out.status.code(), Some(1));
    assert!(text(&out.stderr).contains("did not pass the trial"));
    assert!(!file.exists());
    // --json prints the file's facts and never the bundle.
    let server = Server::answering(exported(json!([])));
    let out = server.desk(&[
        "--json",
        "app",
        "export",
        "local.todo",
        "acme.todo",
        file.to_str().unwrap(),
    ]);
    let line: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(line["ok"], true);
    assert_eq!(line["sha256"], "a".repeat(64));
    assert!(line.get("bundle").is_none());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn export_needs_the_app_the_id_and_the_file() {
    let out = Command::new(env!("CARGO_BIN_EXE_desk"))
        .args(["app", "export", "local.todo", "acme.todo"])
        .output()
        .unwrap();
    assert_eq!(out.status.code(), Some(2));
    assert!(text(&out.stderr).contains("app export <app> <id> <file> [--yes]"));
}
