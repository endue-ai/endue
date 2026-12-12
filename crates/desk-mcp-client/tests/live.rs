//! The supervisor (ADR 0560): servers saved, turned on and off, changed and removed through mcp.* take
//! effect at once, without a restart, and one that fails leaves the others ready.

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use desk_bridge::{BridgeError, BridgeEvent, BridgeRequest, BridgeResponse, Permission};
use desk_core::{Core, Prompter, Roots};
use desk_mcp_client::Supervisor;
use serde_json::{Value, json};

const WAIT: Duration = Duration::from_secs(30);
const FIXTURE: &str = env!("CARGO_BIN_EXE_desk-mcp-fixture");

/// Answers every spawn question with `yes`, and counts them; the card that lets a program run
/// unconfined, asked where nothing confines (ADR 0691), is not counted.
#[derive(Clone, Default)]
struct Person {
    no: Arc<AtomicBool>,
    asked: Arc<AtomicUsize>,
}

impl Prompter for Person {
    fn ask(&self, _: &str, permission: &Permission, _: &str) -> bool {
        if matches!(permission, Permission::ProcSpawn(s) if s.unconfined != Some(true)) {
            self.asked.fetch_add(1, Ordering::SeqCst);
        }
        !self.no.load(Ordering::SeqCst)
    }
}

fn setup(tag: &str) -> (Arc<Core>, PathBuf, Person) {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("desk-mcp-live-{tag}-{nanos}"));
    std::fs::create_dir_all(dir.join("home")).unwrap();
    let person = Person::default();
    let core = Core::new(Roots {
        home: dir.join("home"),
    })
    .with_prompter(person.clone())
    .with_mcp_file(dir.join("mcp-local.json"))
    .with_mcp_keychain(Some(
        Arc::new(desk_sys::keychain::fake::FakeKeychain::new()),
    ));
    for permission in [
        json!({ "permission": "perm:manage" }),
        json!({ "permission": "cmd:invoke", "ids": ["*"] }),
        json!({ "permission": "connector:manage" }),
    ] {
        core.grant("desk", serde_json::from_value(permission).unwrap());
    }
    (Arc::new(core), dir.join("home"), person)
}

fn call(core: &Core, method: &str, mut params: Value) -> Result<Value, BridgeError> {
    if method.starts_with("mcp.") {
        params["scope"] = json!({ "permission": "connector:manage" });
    }
    let request = json!({ "id": 1, "method": method, "params": params });
    let request: BridgeRequest = serde_json::from_value(request).unwrap();
    match core.handle("desk", request) {
        BridgeResponse::BridgeSuccess(ok) => Ok(ok.result),
        BridgeResponse::BridgeFailure(failed) => Err(failed.error),
    }
}

fn commands(core: &Core, id: &str) -> usize {
    let scope = json!({ "permission": "cmd:invoke", "ids": ["*"] });
    let listed = call(core, "cmd.list", json!({ "scope": scope })).unwrap();
    let prefix = format!("mcp.{id}.");
    let ids = listed["commands"].as_array().unwrap().iter();
    ids.filter(|c| c["id"].as_str().is_some_and(|i| i.starts_with(&prefix)))
        .count()
}

fn state(core: &Core, id: &str) -> Value {
    let listed = call(core, "mcp.list", json!({})).unwrap();
    let servers = listed["servers"].as_array().unwrap();
    servers
        .iter()
        .find(|s| s["id"] == id)
        .cloned()
        .unwrap_or(Value::Null)
}

fn until(what: &str, mut done: impl FnMut() -> bool) {
    let deadline = Instant::now() + WAIT;
    while !done() {
        assert!(Instant::now() < deadline, "timed out waiting until {what}");
        std::thread::sleep(Duration::from_millis(25));
    }
}

fn save(core: &Core, id: &str, command: &str, args: Value) {
    call(
        core,
        "mcp.save",
        json!({ "id": id, "command": command, "args": args }),
    )
    .unwrap();
}

fn turn(core: &Core, id: &str, enabled: bool) {
    call(
        core,
        "mcp.setEnabled",
        json!({ "id": id, "enabled": enabled }),
    )
    .unwrap();
}

#[test]
fn enabling_connects_without_a_restart() {
    let (core, home, _) = setup("enable");
    let _supervisor = Supervisor::attach(&core, home);
    save(&core, "fixture", FIXTURE, json!([]));
    assert_eq!(state(&core, "fixture")["state"], "off");
    turn(&core, "fixture", true);
    until("its tools are commands", || commands(&core, "fixture") == 5);
    until("it is ready", || {
        state(&core, "fixture")["state"] == "ready"
    });
    assert_eq!(state(&core, "fixture")["tools"], 5);
}

#[test]
fn disabling_withdraws_the_commands_at_once() {
    let (core, home, person) = setup("disable");
    let _supervisor = Supervisor::attach(&core, home);
    save(&core, "fixture", FIXTURE, json!([]));
    turn(&core, "fixture", true);
    until("its tools are commands", || commands(&core, "fixture") == 5);
    turn(&core, "fixture", false);
    until("its commands are gone", || commands(&core, "fixture") == 0);
    assert_eq!(state(&core, "fixture")["state"], "off");
    turn(&core, "fixture", true);
    until("it is back", || commands(&core, "fixture") == 5);
    assert_eq!(
        person.asked.load(Ordering::SeqCst),
        1,
        "the same line is not asked twice"
    );
}

#[test]
fn a_changed_command_line_asks_again() {
    let (core, home, person) = setup("changed");
    let _supervisor = Supervisor::attach(&core, home);
    save(&core, "fixture", FIXTURE, json!([]));
    turn(&core, "fixture", true);
    until("it is ready", || {
        state(&core, "fixture")["state"] == "ready"
    });
    person.no.store(true, Ordering::SeqCst);
    save(&core, "fixture", FIXTURE, json!(["--other"]));
    until("it is off", || state(&core, "fixture")["state"] == "off");
    assert_eq!(person.asked.load(Ordering::SeqCst), 2);
    assert_eq!(commands(&core, "fixture"), 0);
    let why = state(&core, "fixture")["error"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    assert!(why.contains("did not allow"), "{why}");
}

#[test]
fn one_failing_server_leaves_the_others_ready() {
    let (core, home, _) = setup("failing");
    let _supervisor = Supervisor::attach(&core, home);
    save(&core, "fixture", FIXTURE, json!([]));
    save(&core, "missing", "/nonexistent/desk-mcp-missing", json!([]));
    turn(&core, "missing", true);
    turn(&core, "fixture", true);
    until("the missing one failed", || {
        state(&core, "missing")["state"] == "failed"
    });
    assert!(state(&core, "missing")["error"].is_string());
    until("the fixture is ready", || {
        state(&core, "fixture")["state"] == "ready"
    });
}

#[test]
fn removing_forgets_the_approval() {
    let (core, home, person) = setup("remove");
    let _supervisor = Supervisor::attach(&core, home);
    save(&core, "fixture", FIXTURE, json!([]));
    turn(&core, "fixture", true);
    until("it is ready", || {
        state(&core, "fixture")["state"] == "ready"
    });
    call(&core, "mcp.remove", json!({ "id": "fixture" })).unwrap();
    until("its commands are gone", || commands(&core, "fixture") == 0);
    assert_eq!(state(&core, "fixture"), Value::Null);
    save(&core, "fixture", FIXTURE, json!([]));
    turn(&core, "fixture", true);
    until("it is ready again", || {
        state(&core, "fixture")["state"] == "ready"
    });
    assert_eq!(
        person.asked.load(Ordering::SeqCst),
        2,
        "removal forgot the approval"
    );
}

#[test]
fn a_tool_turned_off_is_no_command() {
    let (core, home, person) = setup("tool");
    let _supervisor = Supervisor::attach(&core, home);
    save(&core, "fixture", FIXTURE, json!([]));
    turn(&core, "fixture", true);
    until("its tools are commands", || commands(&core, "fixture") == 5);
    let tools = call(&core, "mcp.tools", json!({ "id": "fixture" })).unwrap();
    assert_eq!(tools["tools"].as_array().unwrap().len(), 5);
    let off = json!({ "id": "fixture", "tool": "echo", "enabled": false });
    call(&core, "mcp.setTool", off).unwrap();
    until("echo is no command", || {
        commands(&core, "fixture") == 4 && state(&core, "fixture")["state"] == "ready"
    });
    let tools = call(&core, "mcp.tools", json!({ "id": "fixture" })).unwrap();
    let echo = tools["tools"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["name"] == "echo")
        .cloned();
    assert_eq!(echo.unwrap()["enabled"], false);
    let on = json!({ "id": "fixture", "tool": "echo", "enabled": true });
    call(&core, "mcp.setTool", on).unwrap();
    until("echo is back", || commands(&core, "fixture") == 5);
    assert_eq!(person.asked.load(Ordering::SeqCst), 1, "asked once in all");
}

/// Run `mcp.<server>.<tool>` and answer its result as text, or why it did not start (the server
/// may be reconnecting).
fn run(core: &Core, id: &str, args: Value) -> String {
    let events = core.events().subscribe();
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    let started = call(
        core,
        "cmd.invoke",
        json!({ "id": id, "args": args, "scope": scope }),
    );
    let started = match started {
        Ok(started) => started,
        Err(why) => return why.message,
    };
    let invocation = started["invocationId"].as_str().unwrap().to_owned();
    // A call that meets a reconnect may never be answered; the caller asks again.
    loop {
        let Ok(event) = events.recv_timeout(Duration::from_secs(5)) else {
            return "no answer".to_owned();
        };
        if let BridgeEvent::CmdAnswered(answered) = event
            && answered.data.invocation_id == invocation
        {
            return serde_json::to_value(answered.data).unwrap().to_string();
        }
    }
}

#[test]
fn a_secret_reaches_the_program() {
    let (core, home, person) = setup("secret");
    let _supervisor = Supervisor::attach(&core, home);
    save(&core, "fixture", FIXTURE, json!([]));
    let secret = json!({ "id": "fixture", "name": "FIXTURE_TOKEN", "value": "kept-in-keychain" });
    call(&core, "mcp.setSecret", secret).unwrap();
    turn(&core, "fixture", true);
    until("it is ready", || {
        state(&core, "fixture")["state"] == "ready"
    });
    let env = || run(&core, "mcp.fixture.env", json!({ "name": "FIXTURE_TOKEN" }));
    assert!(env().contains("kept-in-keychain"));
    assert_eq!(person.asked.load(Ordering::SeqCst), 1);
    // A new value reconnects it without asking again.
    let value = json!({ "id": "fixture", "name": "FIXTURE_TOKEN", "value": "rotated" });
    call(&core, "mcp.setSecret", value).unwrap();
    until("it has the new value", || {
        state(&core, "fixture")["state"] == "ready" && env().contains("rotated")
    });
    assert_eq!(
        person.asked.load(Ordering::SeqCst),
        1,
        "a new value asks nothing"
    );
    // A new name is part of what the person approves.
    let other = json!({ "id": "fixture", "name": "OTHER_TOKEN", "value": "x" });
    call(&core, "mcp.setSecret", other).unwrap();
    until("it is asked again", || {
        person.asked.load(Ordering::SeqCst) == 2
    });
}

#[test]
fn resources_and_prompts_are_read() {
    let (core, home, _) = setup("reads");
    let _supervisor = Supervisor::attach(&core, home);
    save(&core, "fixture", FIXTURE, json!([]));
    let early = call(&core, "mcp.resources", json!({ "id": "fixture" })).unwrap_err();
    assert_eq!(serde_json::to_value(early.code).unwrap(), "unsupported");
    turn(&core, "fixture", true);
    until("it is ready", || {
        state(&core, "fixture")["state"] == "ready"
    });
    let listed = call(&core, "mcp.resources", json!({ "id": "fixture" })).unwrap();
    assert_eq!(listed["resources"][0]["uri"], "fixture://notes/today");
    let uri = json!({ "id": "fixture", "uri": "fixture://notes/today" });
    let read = call(&core, "mcp.readResource", uri).unwrap();
    assert_eq!(read["contents"][0]["text"], "buy milk");
    let prompts = call(&core, "mcp.prompts", json!({ "id": "fixture" })).unwrap();
    assert_eq!(prompts["prompts"][0]["arguments"][0]["required"], true);
    let asked = json!({ "id": "fixture", "name": "summarize", "arguments": { "topic": "rust" } });
    let got = call(&core, "mcp.getPrompt", asked).unwrap();
    assert_eq!(got["messages"][0]["text"], "Summarize rust.");
    assert_eq!(got["messages"][0]["role"], "user");
}
