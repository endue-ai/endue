//! `desk app submit <app> <id> [--market <url>] [--yes]` against a scripted server on `DESK_SOCKET`
//! (ADR 0967): the CLI asks the runtime's `desk.apps.submit` over cmd.invoke and prints the
//! market's answer; it prints what looks private and sends nothing without `--yes`; a market's
//! refusal prints its reasons and exits 1, as a refusal by the desk does.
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
const MARKET: &str = "http://127.0.0.1:8790/";

/// A server that answers each cmd.invoke with an invocation and then `answer`, and records them.
struct Server {
    path: PathBuf,
    requests: Arc<Mutex<Vec<Value>>>,
}

impl Server {
    fn answering(answer: Value) -> Self {
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!("dcli-s-{}-{n}.sock", std::process::id()));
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
                        "invocationId": "i-7", "id": "desk.apps.submit", "caller": "cli"
                    } });
                    let data = event["data"].as_object_mut().unwrap();
                    data.extend(answer.as_object().unwrap().clone());
                    let invoked = json!({ "id": request["id"], "ok": true,
                        "result": { "invocationId": "i-7" } });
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

fn answered(state: &str, more: Value) -> Value {
    let mut result = json!({ "sent": true, "id": "acme.todo", "sha256": "a".repeat(64),
        "size": 1834, "posted": format!("{MARKET}submissions"), "state": state });
    result
        .as_object_mut()
        .unwrap()
        .extend(more.as_object().unwrap().clone());
    json!({ "ok": true, "result": result })
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

#[test]
fn submit_asks_the_runtime_and_prints_the_markets_answer() {
    let server = Server::answering(answered("listed", json!({ "version": "0.1.0" })));
    let out = server.desk(&[
        "app",
        "submit",
        "local.todo",
        "acme.todo",
        "--market",
        MARKET,
    ]);
    assert_eq!(out.status.code(), Some(0), "{}", text(&out.stderr));
    let said = text(&out.stdout);
    assert!(said.contains("acme.todo 0.1.0\tlisted"), "{said}");
    assert!(said.contains(&"a".repeat(64)), "{said}");
    assert!(
        said.contains("Sent to http://127.0.0.1:8790/submissions"),
        "{said}"
    );
    assert!(said.contains("once its signature checks"), "{said}");
    let invoke = &server.asked()[0];
    assert_eq!(invoke["method"], "cmd.invoke");
    assert_eq!(invoke["params"]["id"], "desk.apps.submit");
    assert_eq!(
        invoke["params"]["args"],
        json!({ "app": "local.todo", "id": "acme.todo", "market": MARKET })
    );
    // Without --market the runtime takes desk.market.submit; --yes comes before or after it.
    let held = Server::answering(answered("held", json!({ "version": "0.1.0" })));
    let out = held.desk(&["app", "submit", "local.todo", "acme.todo", "--yes"]);
    assert_eq!(out.status.code(), Some(0), "{}", text(&out.stderr));
    assert!(text(&out.stdout).contains("waits for the market's review"));
    let out = held.desk(&[
        "app",
        "submit",
        "local.todo",
        "acme.todo",
        "--yes",
        "--market",
        MARKET,
    ]);
    assert_eq!(out.status.code(), Some(0));
    let asked = held.asked();
    assert_eq!(
        asked[0]["params"]["args"],
        json!({ "app": "local.todo", "id": "acme.todo", "yes": true })
    );
    assert_eq!(asked[1]["params"]["args"]["market"], MARKET);
}

#[test]
fn what_looks_private_is_shown_and_nothing_is_sent_without_yes() {
    let found =
        json!([{ "file": "ui/app.js", "line": 3, "kind": "mail", "text": "ana@example.org" }]);
    let server = Server::answering(json!({ "ok": true, "result": {
        "sent": false, "id": "acme.todo", "sha256": "a".repeat(64), "private": found } }));
    let out = server.desk(&[
        "app",
        "submit",
        "local.todo",
        "acme.todo",
        "--market",
        MARKET,
    ]);
    assert_eq!(out.status.code(), Some(1));
    let said = text(&out.stderr);
    assert!(
        said.contains("ui/app.js:3\tmail\tana@example.org"),
        "{said}"
    );
    assert!(
        said.contains("nothing sent") && said.contains("--yes"),
        "{said}"
    );
    let out = server.desk(&["--json", "app", "submit", "local.todo", "acme.todo"]);
    let line: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(line["error"]["code"], "private");
    assert_eq!(line["private"][0]["line"], 3);
}

#[test]
fn a_refusal_prints_its_reasons_and_exits_1() {
    let reasons = json!({ "reasons": ["acme.todo is listed by another publisher"] });
    let server = Server::answering(answered("refused", reasons));
    let out = server.desk(&[
        "app",
        "submit",
        "local.todo",
        "acme.todo",
        "--market",
        MARKET,
    ]);
    assert_eq!(out.status.code(), Some(1));
    let said = text(&out.stderr);
    assert!(said.contains("listed by another publisher"), "{said}");
    assert!(said.contains("refused acme.todo"), "{said}");
    let out = server.desk(&["--json", "app", "submit", "local.todo", "acme.todo"]);
    assert_eq!(out.status.code(), Some(1));
    let line: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(
        (line["ok"].clone(), line["state"].clone()),
        (json!(false), json!("refused"))
    );
    assert!(line.get("sent").is_none());
    // A desk's own refusal, such as a market elsewhere, is said the same way.
    let elsewhere = json!({ "ok": false, "error": { "code": "failed",
        "message": "app.submit sends only to a market on this computer for now" } });
    let server = Server::answering(elsewhere);
    let out = server.desk(&[
        "app",
        "submit",
        "local.todo",
        "acme.todo",
        "--market",
        "https://apps.example.test/",
    ]);
    assert_eq!(out.status.code(), Some(1));
    assert!(text(&out.stderr).contains("only to a market on this computer"));
}

#[test]
fn submit_needs_the_app_and_the_id_and_knows_its_flags() {
    let run = |args: &[&str]| {
        Command::new(env!("CARGO_BIN_EXE_desk"))
            .args(args)
            .output()
            .unwrap()
    };
    let out = run(&["app", "submit", "local.todo"]);
    assert_eq!(out.status.code(), Some(2));
    assert!(text(&out.stderr).contains("app submit <app> <id> [--market <url>] [--yes]"));
    let out = run(&["app", "submit", "local.todo", "acme.todo", "--market"]);
    assert_eq!(out.status.code(), Some(2));
    assert!(
        text(&out.stderr).contains("--market needs a value"),
        "{}",
        text(&out.stderr)
    );
    let out = run(&["app", "submit", "local.todo", "acme.todo", "--yes", "--yes"]);
    assert!(text(&out.stderr).contains("--yes is given twice"));
    let out = run(&["app", "submit", "local.todo", "acme.todo", "--file", "x"]);
    assert!(text(&out.stderr).contains("app submit takes --market <url> and --yes"));
}
