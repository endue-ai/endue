//! `endue ask` (ED-16, ADR 0496): the binary gives the running desk a line over its socket, as an
//! agent of its own, against a core whose brain is examples/brain-echo. It prints the steps and the
//! answer; exit codes: 0 done, 1 failed, 2 bad input, 3 waiting for the person.
#![cfg(unix)]

use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Output, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use desk_brain_endue::HttpBrain;
use desk_bridge::{BridgeEvent, BridgeRequest};
use desk_core::{BrainOptions, Core, Prompter, Roots};
use desk_ipc::Listener;
use serde_json::{Value, json};

const NOTES: &str = "example.notes";

/// examples/brain-echo, stopped when dropped.
struct Echo(Child, String);

impl Echo {
    fn start() -> Self {
        let server =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../examples/brain-echo/server.mjs");
        let mut child = Command::new("node")
            .arg(server)
            .args(["--port", "0"])
            .env("BRAIN_ECHO_DELAY_MS", "0")
            .env("BRAIN_ECHO_SECOND_MS", "20")
            .stdout(Stdio::piped())
            .spawn()
            .expect("node runs examples/brain-echo");
        let mut line = String::new();
        let mut out = BufReader::new(child.stdout.take().unwrap());
        out.read_line(&mut line).unwrap();
        let url = line
            .split_whitespace()
            .find(|w| w.starts_with("http://"))
            .unwrap()
            .to_owned();
        Self(child, url)
    }
}

impl Drop for Echo {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// The person, answering every scope prompt with yes; approvals of irreversible acts are theirs
/// to give on the desk, and nobody gives them here.
struct SayYes;

impl Prompter for SayYes {
    fn ask(&self, _caller: &str, _scope: &desk_bridge::Permission, _reason: &str) -> bool {
        true
    }
}

fn call(core: &Core, caller: &str, method: &str, params: Value) -> Value {
    let request: BridgeRequest =
        serde_json::from_value(json!({ "id": 1, "method": method, "params": params })).unwrap();
    serde_json::to_value(core.handle(caller, request)).unwrap()
}

struct Desk {
    socket: PathBuf,
    /// Who each command call came from, and its id.
    calls: Arc<Mutex<Vec<(String, String)>>>,
    _listener: Listener,
    _echo: Option<Echo>,
}

/// A desk on its own socket: brain-echo as its brain (none with `brain` false), `example.notes`
/// with `append` and the irreversible `send`, the agents granted both, and the desk holding
/// perm:manage, so approvals wait.
fn desk(tag: &str, brain: bool) -> Desk {
    let home = std::env::temp_dir().join(format!("dcli-ask-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&home);
    std::fs::create_dir_all(home.join("apps/notes/ui")).unwrap();
    let echo = brain.then(Echo::start);
    let mut core = Core::new(Roots { home: home.clone() }).with_prompter(SayYes);
    if let Some(echo) = &echo {
        let options = BrainOptions {
            retry: Duration::from_millis(50),
            ..BrainOptions::default()
        };
        core = core.with_brain(Arc::new(HttpBrain::new(&echo.1).unwrap()), options);
    }
    let core = Arc::new(core);
    core.route_tools();
    for grant in desk_ipc::grants() {
        core.grant(desk_ipc::CALLER, grant);
    }
    core.grant(
        "desk",
        serde_json::from_value(json!({ "permission": "perm:manage" })).unwrap(),
    );
    // The person granted these agents their turns and the notes commands; a scope prompt would
    // wait for the desk, which holds perm:manage.
    for agent in ["agent:cli", "agent:ci"] {
        for grant in [
            json!({ "permission": "brain:converse" }),
            json!({ "permission": "cmd:invoke", "ids": ["example.notes.*"] }),
        ] {
            core.grant(agent, serde_json::from_value(grant).unwrap());
        }
    }
    let dir = home.join("apps/notes");
    std::fs::write(dir.join("ui/index.html"), "<p>notes</p>").unwrap();
    let manifest = json!({ "id": NOTES, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "contributes": { "commands": [
            { "id": "example.notes.append", "title": "Notes: append",
              "description": "Add text at the end of a note.", "agent": true },
            { "id": "example.notes.send", "title": "Notes: send",
              "description": "Send a note to someone.", "agent": true, "irreversible": true } ] } });
    std::fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    core.install_app(&dir, false);
    for id in ["example.notes.append", "example.notes.send"] {
        call(
            &core,
            NOTES,
            "cmd.register",
            json!({ "id": id, "title": id }),
        );
    }
    let calls = Arc::new(Mutex::new(Vec::new()));
    let (provider, kept, events) = (
        Arc::clone(&core),
        Arc::clone(&calls),
        core.events().subscribe(),
    );
    std::thread::spawn(move || {
        for event in events {
            if let BridgeEvent::CmdInvoked(invoked) = event {
                let data = invoked.data;
                kept.lock()
                    .unwrap()
                    .push((data.caller.clone(), data.id.clone()));
                let answer =
                    json!({ "invocationId": data.invocation_id, "result": { "ok": true } });
                call(&provider, NOTES, "cmd.answer", answer);
            }
        }
    });
    let socket = home.join("desk.sock");
    let listener = Listener::bind(&socket, Arc::clone(&core)).expect("bind the desk socket");
    Desk {
        socket,
        calls,
        _listener: listener,
        _echo: echo,
    }
}

fn ask(socket: &Path, args: &[&str], stdin: Option<&str>) -> Output {
    let mut child = Command::new(env!("CARGO_BIN_EXE_endue"))
        .arg("ask")
        .args(args)
        .env("DESK_SOCKET", socket)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("endue runs");
    let mut input = child.stdin.take().unwrap();
    if let Some(text) = stdin {
        input.write_all(text.as_bytes()).unwrap();
    }
    drop(input);
    child.wait_with_output().unwrap()
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

#[test]
fn a_line_runs_a_tool_as_the_agent_and_prints_the_answer() {
    let desk = desk("tool", true);
    let line = r#"tool example_notes_append as eris: {"text": "milk"}"#;
    let out = ask(&desk.socket, &["--agent", "ci", line], None);
    assert_eq!(out.status.code(), Some(0), "{}", text(&out.stderr));
    let calls = desk.calls.lock().unwrap().clone();
    assert_eq!(
        calls,
        [("agent:ci".to_owned(), "example.notes.append".to_owned())]
    );
    assert!(text(&out.stdout).contains("said"), "{}", text(&out.stdout));
    assert!(
        text(&out.stderr).contains("example.notes.append"),
        "the step is shown"
    );
}

#[test]
fn json_prints_one_line_per_step_and_the_answer() {
    let desk = desk("json", true);
    let line = r#"tool example_notes_append: {"text": "eggs"}"#;
    let out = ask(&desk.socket, &["--json", line], None);
    assert_eq!(out.status.code(), Some(0), "{}", text(&out.stderr));
    let lines: Vec<Value> = text(&out.stdout)
        .lines()
        .map(|l| serde_json::from_str(l).expect("a JSON line"))
        .collect();
    let steps: Vec<&str> = lines.iter().filter_map(|l| l["step"].as_str()).collect();
    assert_eq!(steps, ["tool", "tool-result"], "{lines:?}");
    assert_eq!(lines[1]["command"], "example.notes.append");
    assert_eq!(lines[1]["ok"], true);
    let last = lines.last().unwrap();
    assert_eq!(last["done"], true, "{last}");
    assert!(last["answer"].as_str().unwrap().contains("said"), "{last}");
    let calls = desk.calls.lock().unwrap().clone();
    assert_eq!(calls[0].0, "agent:cli", "the default agent");
}

#[test]
fn an_irreversible_act_waits_for_the_person_and_exits_3() {
    let desk = desk("held", true);
    let line = r#"tool example_notes_send: {"to": "ana"}"#;
    let out = ask(&desk.socket, &["--wait", "1", line], None);
    assert_eq!(out.status.code(), Some(3), "{}", text(&out.stderr));
    assert!(
        text(&out.stderr).contains("example.notes.send"),
        "{}",
        text(&out.stderr)
    );
    assert!(desk.calls.lock().unwrap().is_empty(), "the act did not run");
}

#[test]
fn an_agent_the_person_has_not_let_talk_waits_too() {
    let desk = desk("ungranted", true);
    let out = ask(
        &desk.socket,
        &["--agent", "stranger", "--wait", "1", "hello"],
        None,
    );
    assert_eq!(out.status.code(), Some(3), "{}", text(&out.stderr));
    assert!(
        text(&out.stderr).contains("let this agent talk"),
        "{}",
        text(&out.stderr)
    );
}

#[test]
fn a_failed_turn_exits_1_and_bad_input_exits_2() {
    let desk = desk("failed", false);
    let out = ask(&desk.socket, &["hello"], None);
    assert_eq!(
        out.status.code(),
        Some(1),
        "no brain: {}",
        text(&out.stderr)
    );
    assert_eq!(
        ask(&desk.socket, &[], None).status.code(),
        Some(2),
        "no line"
    );
    let flag = ask(&desk.socket, &["--colour", "hello"], None);
    assert_eq!(flag.status.code(), Some(2), "an unknown flag");
    let eris = ask(&desk.socket, &["--agent", "eris", "hello"], None);
    assert_eq!(
        eris.status.code(),
        Some(2),
        "Eris is not an agent of its own"
    );
}

#[test]
fn no_desk_says_so_and_starts_none() {
    let socket = std::env::temp_dir().join(format!("dcli-ask-none-{}.sock", std::process::id()));
    let out = ask(&socket, &["hello"], None);
    assert_eq!(out.status.code(), Some(1));
    assert!(
        text(&out.stderr).contains("no desk"),
        "{}",
        text(&out.stderr)
    );
}

#[test]
fn standard_input_goes_with_the_line() {
    let desk = desk("stdin", true);
    let out = ask(
        &desk.socket,
        &["summarise this"],
        Some("the build failed on step 3"),
    );
    assert_eq!(out.status.code(), Some(0), "{}", text(&out.stderr));
    assert!(
        text(&out.stdout).contains("the build failed on step 3"),
        "{}",
        text(&out.stdout)
    );
}
