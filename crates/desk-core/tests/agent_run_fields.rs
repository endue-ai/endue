//! Where a run works and why it waits (#868): a command run held for approval says so beside its
//! approval and moves `activeAt` at each change of state; a report keeps where its run works, why
//! it waits and its last step, and a report of the wrong shape keeps nothing; the runs that write
//! in one folder name each other in `shares`, which the core alone computes.

mod support;

use std::fs;
use std::path::Path;
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use desk_app_host::Clock;
use desk_core::{Core, Delivery};
use serde_json::{Value, json};
use support::*;

const NOTES: &str = "example.notes";
const MIRA: &str = "agent:mira";
const SEARCH: &str = "example.notes.search";
const DROP: &str = "example.notes.drop";
const REPORTER: &str = "endue.local-agents";

/// A clock that moves a second each time it is read.
struct Ticking(Mutex<SystemTime>);

impl Clock for Ticking {
    fn now(&self) -> SystemTime {
        let mut at = self.0.lock().unwrap();
        *at += Duration::from_secs(1);
        *at
    }
}

/// A core with an item index, `desk` holding perm:manage and reading runs, a router listening, and
/// example.notes providing a read-only and an irreversible command that mira may run.
fn core(tag: &str) -> (Core, Receiver<Delivery>) {
    let home = home(tag);
    let at = UNIX_EPOCH + Duration::from_secs(1_793_610_000);
    let core = Core::new(roots(&home))
        .with_prompter(NeverAsk)
        .with_index_file(home.join("index.sqlite"))
        .with_clock(Arc::new(Ticking(Mutex::new(at))));
    notes_app(&core, &home);
    grant(&core, "desk", manage());
    grant(
        &core,
        "desk",
        json!({ "permission": "data:read", "kinds": ["run"] }),
    );
    grant(
        &core,
        MIRA,
        json!({ "permission": "cmd:invoke", "ids": [SEARCH, DROP] }),
    );
    let deliveries = core.events().subscribe_addressed();
    (core, deliveries)
}

fn notes_app(core: &Core, home: &Path) {
    let dir = home.join("apps/notes");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>notes</p>").unwrap();
    let manifest = json!({ "id": NOTES, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "contributes": { "commands": [
            { "id": SEARCH, "title": "Search notes", "description": "Finds notes.", "agent": true, "readOnly": true },
            { "id": DROP, "title": "Drop a note", "description": "Deletes a note.", "agent": true, "irreversible": true } ] } });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    core.install_app(&dir, false);
    for (id, title) in [(SEARCH, "Search notes"), (DROP, "Drop a note")] {
        let params = json!({ "id": id, "title": title });
        call(core, NOTES, "cmd.register", params).unwrap();
    }
}

fn invoke(core: &Core, id: &str) -> Result<Value, desk_bridge::BridgeError> {
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    let params = json!({ "id": id, "args": {}, "scope": scope });
    call(core, MIRA, "cmd.invoke", params)
}

fn runs(core: &Core) -> Vec<Value> {
    let scope = json!({ "permission": "data:read", "kinds": ["run"] });
    let query = json!({ "kinds": ["run"], "sort": [{ "field": "startedAt", "dir": "asc" }] });
    let params = json!({ "query": query, "scope": scope });
    let page = call(core, "desk", "data.query", params).unwrap();
    page["items"].as_array().unwrap().clone()
}

fn run(core: &Core, id: &str) -> Value {
    runs(core)
        .into_iter()
        .find(|r| r["id"] == id)
        .unwrap_or_else(|| panic!("no run {id}"))
}

fn agent_state(core: &Core, id: &str) -> Value {
    let listed = call(core, "desk", "agent.list", json!({ "scope": manage() })).unwrap();
    let agents = listed["agents"].as_array().unwrap();
    let found = agents.iter().find(|a| a["id"] == id);
    found.unwrap_or_else(|| panic!("no agent {id}"))["state"].clone()
}

/// A run's time: the core writes them all in one RFC 3339 form, so they sort as text.
fn time(value: &Value) -> &str {
    value.as_str().unwrap()
}

fn report(id: &str, state: &str) -> Value {
    json!({ "id": id, "agent": { "id": "claude", "name": "Claude Code" }, "title": "Fix the upload",
        "state": state, "startedAt": "2026-11-05T09:32:00Z" })
}

#[test]
fn a_held_call_says_it_waits_for_approval() {
    let (core, deliveries) = core("fields-held");
    for answer in ["once", "deny"] {
        std::thread::scope(|s| {
            let calling = s.spawn(|| invoke(&core, DROP));
            let approval = wait_for(&deliveries, "perm.approval");
            let waiting = runs(&core).pop().unwrap();
            assert_eq!(waiting["state"], "waiting");
            assert_eq!(waiting["waitingFor"], "approval");
            assert_eq!(waiting["approval"], approval.data()["approvalId"]);
            approve_as_desk(&core, &approval, answer);
            let _ = calling.join().unwrap();
        });
        let after = runs(&core).pop().unwrap();
        let state = if answer == "once" {
            "running"
        } else {
            "cancelled"
        };
        assert_eq!(after["state"], state);
        assert!(after.get("waitingFor").is_none(), "{after}");
        assert!(after.get("approval").is_none(), "{after}");
    }
}

#[test]
fn every_change_of_state_moves_active_at() {
    let (core, deliveries) = core("fields-active");
    invoke(&core, SEARCH).unwrap();
    let started = runs(&core).pop().unwrap();
    assert_eq!(started["activeAt"], started["startedAt"]);

    std::thread::scope(|s| {
        let calling = s.spawn(|| invoke(&core, DROP));
        let approval = wait_for(&deliveries, "perm.approval");
        let held = runs(&core).pop().unwrap();
        assert!(time(&held["activeAt"]) > time(&held["startedAt"]), "{held}");
        approve_as_desk(&core, &approval, "once");
        calling.join().unwrap().unwrap();
        let answered = runs(&core).pop().unwrap();
        assert_eq!(answered["state"], "running");
        assert!(
            time(&answered["activeAt"]) > time(&held["activeAt"]),
            "{answered}"
        );
    });
    let invoked = loop {
        let seen = wait_for(&deliveries, "cmd.invoked");
        if seen.data()["id"] == DROP {
            break seen;
        }
    };
    let answer =
        json!({ "invocationId": invoked.data()["invocationId"], "result": { "text": "Gone." } });
    call(&core, NOTES, "cmd.answer", answer).unwrap();
    let done = runs(&core).pop().unwrap();
    assert_eq!(done["state"], "done");
    assert_eq!(done["activeAt"], done["endedAt"]);
}

#[test]
fn a_report_keeps_where_the_run_works_and_why_it_waits() {
    let (core, _) = core("fields-report");
    let mut sent = report("r1", "waiting");
    let fields = json!({ "cwd": "/home/person/work/app", "project": "app", "branch": "main",
        "session": "5b1c2d3e-0f1a-4b2c-9d3e-4f5a6b7c8d9e", "access": "read-only",
        "waitingFor": "answer", "question": "Should I run the slow tests too?",
        "activeAt": "2026-11-05T09:33:10Z" });
    for (field, value) in fields.as_object().unwrap() {
        sent[field] = value.clone();
    }
    call(&core, REPORTER, "agent.report", sent).unwrap();
    let kept = run(&core, "r1");
    for (field, value) in fields.as_object().unwrap() {
        assert_eq!(&kept[field], value, "{field}");
    }
    assert!(kept.get("shares").is_none());
    assert_eq!(agent_state(&core, "endue.local-agents/claude"), "waiting");

    // Without activeAt, the report's own time is the run's last step.
    call(&core, REPORTER, "agent.report", report("r2", "running")).unwrap();
    let r2 = run(&core, "r2");
    assert_eq!(r2["activeAt"], r2["updatedAt"]);
}

#[test]
fn a_report_with_a_field_of_the_wrong_type_is_refused_and_keeps_nothing() {
    let (core, _) = core("fields-refused");
    // The wire answers invalid_params for a request that is not one (desk-ipc's `wire.rs`): the
    // core never sees it.
    for (field, value) in [("cwd", json!(7)), ("waitingFor", json!("approval"))] {
        let mut params = report("r1", "waiting");
        params[field] = value;
        let request = json!({ "id": 1, "method": "agent.report", "params": params });
        assert!(serde_json::from_value::<desk_bridge::BridgeRequest>(request).is_err());
    }
    // What parses but breaks the item spec is the core's invalid_params.
    for (field, value) in [("question", json!("q".repeat(501))), ("cwd", json!(""))] {
        let mut params = report("r1", "waiting");
        params[field] = value;
        let refused = call(&core, REPORTER, "agent.report", params).unwrap_err();
        assert_eq!(
            serde_json::to_value(refused.code).unwrap(),
            "invalid_params"
        );
    }
    assert!(runs(&core).is_empty());
}

#[test]
fn runs_writing_in_one_folder_name_each_other() {
    let (core, _) = core("fields-shares");
    let folder = home("fields-shares-work");
    let cwd = folder.display().to_string();
    let other = home("fields-shares-other").display().to_string();
    let writing = |id: &str, access: &str, at: &str, state: &str| {
        let mut params = report(id, state);
        params["cwd"] = json!(at);
        params["access"] = json!(access);
        call(&core, REPORTER, "agent.report", params).unwrap();
    };
    writing("a", "agent", &cwd, "running");
    writing("b", "agent", &format!("{cwd}/"), "running");
    writing("c", "read-only", &cwd, "running");
    writing("d", "agent", &other, "running");
    assert_eq!(run(&core, "a")["shares"], json!(["b"]));
    assert_eq!(run(&core, "b")["shares"], json!(["a"]));
    assert!(run(&core, "c").get("shares").is_none());
    assert!(run(&core, "d").get("shares").is_none());

    writing("b", "agent", &cwd, "done");
    assert!(
        run(&core, "a").get("shares").is_none(),
        "{}",
        run(&core, "a")
    );
    assert!(run(&core, "b").get("shares").is_none());
}
