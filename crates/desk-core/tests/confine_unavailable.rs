//! Where nothing confines (Linux and Windows today, a Mac without the sandbox tool), a program an
//! agent, an MCP server or a routine would start does not start with the person's rights: it waits
//! for the person's "run it unconfined" on the card macOS uses for `proc:spawn` with `unconfined`,
//! and is refused, the card named, without it (ADR 0691). The person's own spawns start as before.
//! This test binary answers as such a system throughout (`pretend_unavailable`).

mod support;

use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};

use desk_bridge::{BridgeError, ErrorCode, Permission};
use desk_core::{Core, LocalAgents, LocalAgentsOptions, Prompter};
use serde_json::{Value, json};
use support::*;

const ERIS: &str = "agent:eris";
const MCP: &str = "mcp:files";
const ROUTINE: &str = "routine:nightly";
const TERMINAL: &str = "endue.terminal";
const RUN: &str = "endue.terminal.run";
const CARD: &str = "Run it unconfined?";

/// The person at the card: what they were asked, and whether they let a program run unconfined.
#[derive(Clone, Default)]
struct Person {
    yes: bool,
    asked: Arc<Mutex<Vec<(String, Value)>>>,
}

impl Prompter for Person {
    fn ask(&self, caller: &str, permission: &Permission, _: &str) -> bool {
        let permission = serde_json::to_value(permission).unwrap();
        let unconfined = permission["unconfined"] == true;
        self.asked
            .lock()
            .unwrap()
            .push((caller.to_owned(), permission));
        !unconfined || self.yes
    }
}

impl Person {
    fn asked_unconfined(&self) -> Vec<String> {
        let asked = self.asked.lock().unwrap();
        let unconfined = asked.iter().filter(|(_, p)| p["unconfined"] == true);
        unconfined.map(|(caller, _)| caller.clone()).collect()
    }
}

fn desk(home: &Path, person: &Person) -> Arc<Core> {
    desk_confine::pretend_unavailable();
    Arc::new(Core::new(roots(home)).with_prompter(person.clone()))
}

fn spawn(core: &Core, caller: &str, command: &str) -> Result<Value, BridgeError> {
    let params = json!({ "command": command, "args": ["hi"],
        "scope": { "permission": "proc:spawn", "commands": [command] } });
    call(core, caller, "proc.spawn", params)
}

fn may_spawn(core: &Core, caller: &str, command: &str) {
    grant(
        core,
        caller,
        json!({ "permission": "proc:spawn", "commands": [command] }),
    );
}

fn unconfined(command: &str) -> Value {
    json!({ "permission": "proc:spawn", "commands": [command], "unconfined": true })
}

/// A refusal that names the card and the scope it grants.
fn refused_naming_the_card(answer: Result<Value, BridgeError>, command: &str) {
    let err = answer.expect_err("it must not start where nothing confines it");
    assert_eq!(err.code, ErrorCode::PermissionDenied, "{err:?}");
    assert!(err.message.contains(CARD), "{}", err.message);
    let scope = serde_json::to_value(err.permission.unwrap()).unwrap();
    assert_eq!(scope, unconfined(command));
}

#[test]
fn an_agents_spawn_is_refused_with_the_card_named() {
    let home = home("unavailable-agent");
    let person = Person::default();
    let core = desk(&home, &person);
    assert_eq!(
        desk_confine::availability(),
        desk_confine::Availability::None
    );
    may_spawn(&core, ERIS, "/bin/echo");
    refused_naming_the_card(spawn(&core, ERIS, "/bin/echo"), "/bin/echo");
}

#[test]
fn an_mcp_servers_and_a_routines_spawn_wait_for_the_persons_answer() {
    let home = home("unavailable-refused");
    let person = Person::default();
    let core = desk(&home, &person);
    for caller in [MCP, ROUTINE] {
        may_spawn(&core, caller, "/bin/echo");
        refused_naming_the_card(spawn(&core, caller, "/bin/echo"), "/bin/echo");
    }
    assert_eq!(person.asked_unconfined(), [MCP, ROUTINE]);
}

#[test]
fn a_yes_on_the_card_runs_it_and_is_kept() {
    let home = home("unavailable-yes");
    let person = Person {
        yes: true,
        ..Person::default()
    };
    let core = desk(&home, &person);
    may_spawn(&core, MCP, "/bin/echo");
    spawn(&core, MCP, "/bin/echo").unwrap();
    spawn(&core, MCP, "/bin/echo").unwrap();
    // Asked once: the answer lasts.
    assert_eq!(person.asked_unconfined(), [MCP]);
    let held = call(
        &core,
        MCP,
        "perm.query",
        json!({ "permission": unconfined("/bin/echo") }),
    );
    assert_eq!(held.unwrap()["grants"].as_array().unwrap().len(), 1);
}

#[test]
fn with_the_unconfined_grant_an_agents_spawn_runs() {
    let home = home("unavailable-granted");
    let person = Person::default();
    let core = desk(&home, &person);
    may_spawn(&core, ERIS, "/bin/echo");
    grant(&core, ERIS, unconfined("/bin/echo"));
    spawn(&core, ERIS, "/bin/echo").unwrap();
    assert!(person.asked_unconfined().is_empty());
}

#[test]
fn the_persons_own_spawn_runs_as_before() {
    let home = home("unavailable-person");
    let person = Person::default();
    let core = desk(&home, &person);
    may_spawn(&core, "desk", "/bin/echo");
    spawn(&core, "desk", "/bin/echo").unwrap();
    assert!(person.asked_unconfined().is_empty());
}

/// A desk with the built-in Terminal's `endue.terminal.run`, irreversible, registered.
fn terminal_desk(home: &Path, person: &Person) -> Arc<Core> {
    let dir = home.join("terminal");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>Terminal</p>").unwrap();
    let manifest = json!({
        "id": TERMINAL, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "permissions": [{ "permission": "proc:spawn", "commands": ["*"], "pty": true }],
        "contributes": { "commands": [{ "id": RUN, "title": "Run",
            "description": "Run a program.", "agent": true, "irreversible": true }] }
    });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    let core = desk(home, person);
    core.route_tools();
    core.install_app(&dir, true);
    call(
        &core,
        TERMINAL,
        "cmd.register",
        json!({ "id": RUN, "title": "Run" }),
    )
    .unwrap();
    grant(&core, "desk", manage());
    core
}

/// The Terminal's spawn of `command` in a PTY, for `invocation` when given.
fn terminal_spawn(
    core: &Core,
    command: &str,
    invocation: Option<&Value>,
) -> Result<Value, BridgeError> {
    let mut params = json!({ "command": command, "args": ["hi"], "cwd": "~/Documents",
        "pty": { "cols": 80, "rows": 24 },
        "scope": { "permission": "proc:spawn", "commands": [command], "pty": true } });
    if let Some(id) = invocation {
        params["invocationId"] = id.clone();
    }
    call(core, TERMINAL, "proc.spawn", params)
}

#[test]
fn a_terminal_run_an_agent_asked_for_is_refused_and_the_persons_shell_runs() {
    let home = home("unavailable-terminal");
    let person = Person::default();
    let core = terminal_desk(&home, &person);
    let spawn = json!({ "permission": "proc:spawn", "commands": ["/bin/echo"], "pty": true });
    grant(&core, TERMINAL, spawn);
    let deliveries = core.events().subscribe_addressed();
    let invoke = json!({ "id": RUN,
        "args": { "command": "/bin/echo", "args": ["hi"], "cwd": "~/Documents" },
        "scope": { "permission": "cmd:invoke", "ids": [RUN] } });
    let pending = approved_once(&core, &deliveries, || {
        call(&core, ERIS, "cmd.invoke", invoke)
    });
    let invocation = pending.unwrap()["invocationId"].clone();
    // The spawn waits for the person's answer on the card, asked through `perm.prompt`.
    let refused = std::thread::scope(|s| {
        let spawning = s.spawn(|| terminal_spawn(&core, "/bin/echo", Some(&invocation)));
        let prompt = wait_for(&deliveries, "perm.prompt");
        assert_eq!(prompt.data()["caller"], ERIS);
        assert_eq!(prompt.data()["permission"], unconfined("/bin/echo"));
        let reason = prompt.data()["reason"].as_str().unwrap_or_default();
        assert!(reason.contains("cannot confine"), "{reason}");
        let no = json!({ "promptId": prompt.data()["promptId"], "granted": false,
            "scope": manage() });
        call(&core, "desk", "perm.answer", no).unwrap();
        spawning.join().unwrap()
    });
    refused_naming_the_card(refused, "/bin/echo");
    // What the person runs in the Terminal themselves starts as before.
    terminal_spawn(&core, "/bin/echo", None).unwrap();
}

#[test]
fn no_coding_agent_builds_an_app_where_nothing_confines_it() {
    // A build never runs unconfined, whatever the person would allow (ADR 0952): no card is asked.
    let home = home("unavailable-build");
    let person = Person {
        yes: true,
        ..Person::default()
    };
    let core = local_desk(&home, &person);
    grant(&core, "desk", app_manage());
    let params = json!({ "app": "local.weather", "agent": "claude",
        "prompt": "Build a weather app", "scope": app_manage() });
    let refused = call(&core, "desk", "app.build", params).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Unsupported);
    assert!(
        refused.message.contains("one folder"),
        "{}",
        refused.message
    );
    assert!(person.asked_unconfined().is_empty());
}

/// A desk whose Claude Code is a script in `~/bin` that answers at once.
fn local_desk(home: &Path, person: &Person) -> Arc<Core> {
    let bin = home.join("bin");
    fs::create_dir_all(&bin).unwrap();
    let result = json!({ "type": "result", "subtype": "success", "result": "Done." });
    let claude = bin.join("claude");
    fs::write(&claude, format!("#!/bin/sh\necho '{result}'\n")).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&claude, fs::Permissions::from_mode(0o755)).unwrap();
    }
    let options = LocalAgentsOptions {
        home: home.to_path_buf(),
        claude_home: home.join(".claude"),
        codex_home: home.join(".codex"),
        app_data: None,
        data: Some(home.join("data").join("agents")),
        path: None,
        extra_path: vec![bin],
        app_path: Vec::new(),
    };
    desk_confine::pretend_unavailable();
    let core = Core::new(roots(home))
        .with_local_agents(LocalAgents::new(options))
        .with_prompter(person.clone());
    let core = Arc::new(core);
    grant(&core, "desk", json!({ "permission": "agents:manage" }));
    core
}

fn agents_ask(core: &Core, caller: &str) -> Result<Value, BridgeError> {
    let ask = json!({ "agent": "claude", "prompt": "hello", "cwd": "~/Documents",
        "scope": { "permission": "agents:manage" } });
    call(core, caller, "agents.ask", ask)
}

#[test]
fn an_agents_local_agent_run_waits_for_the_card_and_the_persons_runs() {
    let home = home("unavailable-local");
    let person = Person::default();
    let core = local_desk(&home, &person);
    grant(&core, ERIS, json!({ "permission": "agents:manage" }));
    grant(&core, ERIS, notes_read());
    refused_naming_the_card(agents_ask(&core, ERIS), "claude");
    // The person's own run starts as before.
    agents_ask(&core, "desk").unwrap();
    // Let run unconfined, the agent's starts too.
    grant(&core, ERIS, unconfined("claude"));
    agents_ask(&core, ERIS).unwrap();
}
