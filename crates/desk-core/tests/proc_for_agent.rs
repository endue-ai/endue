//! A program an app starts while serving an agent's command runs within that agent's grants
//! (ADR 0692): the app's SDK names the invocation it serves in `proc.spawn`, the core finds it
//! pending for that app and confines the program to the agent, on the app's own `proc:spawn` grant.
//! The same spawn from the app alone is its own, as before; an invocation that is not the app's
//! own pending one is refused. A program that works through a daemon (`docker`) asks the person on
//! the "Run it unconfined?" card before it runs for an agent.

mod support;

use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};

use desk_bridge::{BridgeError, ErrorCode, Permission, ProcSpawnParams};
use desk_confine::{Availability, Decision, availability};
use desk_core::{Core, Prompter};
use serde_json::{Value, json};
use support::*;

const ERIS: &str = "agent:eris";
const APP: &str = "example.tools";
const OTHER: &str = "example.other";
const LOOK: &str = "example.tools.look";
const ELSEWHERE: &str = "example.other.look";

/// The person at the card: what they were asked, and whether they let a program run unconfined.
#[derive(Clone, Default)]
struct Person {
    asked: Arc<Mutex<Vec<(String, Value, String)>>>,
}

impl Prompter for Person {
    fn ask(&self, caller: &str, permission: &Permission, reason: &str) -> bool {
        let permission = serde_json::to_value(permission).unwrap();
        let unconfined = permission["unconfined"] == true;
        let asked = (caller.to_owned(), permission, reason.to_owned());
        self.asked.lock().unwrap().push(asked);
        !unconfined
    }
}

impl Person {
    fn asked_unconfined(&self) -> Vec<(String, String)> {
        let asked = self.asked.lock().unwrap();
        let unconfined = asked.iter().filter(|(_, p, _)| p["unconfined"] == true);
        unconfined.map(|(c, _, r)| (c.clone(), r.clone())).collect()
    }
}

/// An app (not built in) with one read-only command offered to agents, allowed to run `commands`.
fn install(core: &Core, home: &Path, id: &str, command: &str, commands: &[&str]) {
    let dir = home.join(id);
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>Tools</p>").unwrap();
    let manifest = json!({
        "id": id, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "permissions": [{ "permission": "proc:spawn", "commands": commands }],
        "contributes": { "commands": [{ "id": command, "title": "Look",
            "description": "Look at a file.", "agent": true, "readOnly": true }] }
    });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    core.install_app(&dir, false);
    call(
        core,
        id,
        "cmd.register",
        json!({ "id": command, "title": "Look" }),
    )
    .unwrap();
    grant(
        core,
        id,
        json!({ "permission": "proc:spawn", "commands": commands }),
    );
}

/// A desk with the app, and the other app, each allowed `/bin/cat` and `docker`.
fn desk(home: &Path, person: &Person) -> Arc<Core> {
    let core = Arc::new(Core::new(roots(home)).with_prompter(person.clone()));
    core.route_tools();
    let commands = ["/bin/cat", "docker"];
    install(&core, home, APP, LOOK, &commands);
    install(&core, home, OTHER, ELSEWHERE, &commands);
    grant(&core, "desk", manage());
    core
}

/// `caller`'s pending invocation of `command`: its id.
fn invoke(core: &Core, caller: &str, command: &str) -> Value {
    let invoke = json!({ "id": command, "args": {},
        "scope": { "permission": "cmd:invoke", "ids": [command] } });
    call(core, caller, "cmd.invoke", invoke).unwrap()["invocationId"].clone()
}

/// The app's spawn of `command` with `args`, for `invocation` when given.
fn params(command: &str, args: &[&str], invocation: Option<&Value>) -> ProcSpawnParams {
    let mut params = json!({ "command": command, "args": args, "cwd": "~",
        "scope": { "permission": "proc:spawn", "commands": [command] } });
    if let Some(id) = invocation {
        params["invocationId"] = id.clone();
    }
    serde_json::from_value(params).unwrap()
}

fn spawn(core: &Core, params: &ProcSpawnParams) -> Result<Value, BridgeError> {
    call(
        core,
        APP,
        "proc.spawn",
        serde_json::to_value(params).unwrap(),
    )
}

#[test]
fn a_spawn_serving_erises_command_runs_confined_to_her_grants() {
    let home = home("proc-for-agent");
    let core = desk(&home, &Person::default());
    let invocation = invoke(&core, ERIS, LOOK);
    let note = home.join("Documents/hello.md").display().to_string();
    let serving = params("/bin/cat", &[&note], Some(&invocation));
    assert_eq!(
        core.spawn_confined(APP, &serving),
        Decision::Confined(ERIS.to_owned())
    );
    // The app's own grant lets it run: naming the invocation only narrows what runs.
    if availability() != Availability::None {
        spawn(&core, &serving).unwrap();
    }
}

#[test]
fn the_same_spawn_from_the_app_alone_is_its_own() {
    let home = home("proc-for-agent-own");
    let core = desk(&home, &Person::default());
    let note = home.join("Documents/hello.md").display().to_string();
    let own = params("/bin/cat", &[&note], None);
    assert_eq!(core.spawn_confined(APP, &own), Decision::Own);
    spawn(&core, &own).unwrap();
    // So is one serving the person's own command.
    let look = json!({ "permission": "cmd:invoke", "ids": [LOOK] });
    grant(&core, "desk", look);
    let invocation = invoke(&core, "desk", LOOK);
    let persons = params("/bin/cat", &[&note], Some(&invocation));
    assert_eq!(core.spawn_confined(APP, &persons), Decision::Own);
    spawn(&core, &persons).unwrap();
}

#[test]
fn a_forged_invocation_is_refused() {
    let home = home("proc-for-agent-forged");
    let core = desk(&home, &Person::default());
    let refused = |invocation: Value| {
        let err = spawn(&core, &params("/bin/cat", &[], Some(&invocation))).unwrap_err();
        assert_eq!(err.code, ErrorCode::PermissionDenied, "{err:?}");
        assert!(err.message.contains("not one of yours"), "{}", err.message);
    };
    refused(json!("i-999"));
    // Another app's pending invocation is not this app's to name.
    refused(invoke(&core, ERIS, ELSEWHERE));
    // Nor one that has had its answer.
    let answered = invoke(&core, ERIS, LOOK);
    let answer = json!({ "invocationId": answered, "result": {} });
    call(&core, APP, "cmd.answer", answer).unwrap();
    refused(answered);
}

#[test]
fn docker_for_erises_command_asks_the_person_first() {
    let home = home("proc-for-agent-docker");
    let person = Person::default();
    let core = desk(&home, &person);
    let invocation = invoke(&core, ERIS, LOOK);
    let err = spawn(&core, &params("docker", &["ps"], Some(&invocation))).unwrap_err();
    assert_eq!(err.code, ErrorCode::PermissionDenied, "{err:?}");
    assert!(
        err.message.contains("Run it unconfined?"),
        "{}",
        err.message
    );
    let asked = person.asked_unconfined();
    assert_eq!(asked.len(), 1, "{asked:?}");
    assert_eq!(asked[0].0, ERIS);
    assert!(asked[0].1.contains("containers"), "{}", asked[0].1);
    // The app's own docker is its own, and nobody is asked.
    let own = params("docker", &["ps"], None);
    assert_eq!(core.spawn_confined(APP, &own), Decision::Own);
}

#[cfg(target_os = "macos")]
#[test]
fn on_macos_a_spawn_serving_eris_reads_only_what_she_was_granted() {
    let home = home("proc-for-agent-macos");
    let core = desk(&home, &Person::default());
    grant(&core, ERIS, notes_read());
    let deliveries = core.events().subscribe_addressed();
    let run = |path: &str, serving: bool| {
        let invocation = serving.then(|| invoke(&core, ERIS, LOOK));
        let started = spawn(&core, &params("/bin/cat", &[path], invocation.as_ref())).unwrap();
        loop {
            let exit = wait_for(&deliveries, "proc.exit");
            if exit.data()["procId"] == started["procId"] {
                return exit.data()["code"].clone();
            }
        }
    };
    let note = home.join("Documents/hello.md").display().to_string();
    let calendar = home.join("Calendar/today.ics").display().to_string();
    assert_eq!(run(&note, true), json!(0));
    assert_ne!(run(&calendar, true), json!(0));
    // What the app runs for itself reads it, as before.
    assert_eq!(run(&calendar, false), json!(0));
}
