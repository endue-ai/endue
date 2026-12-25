//! The tasks Eris delegated, kept by the core (ADR 0507): saved as the runtime's scheduler reports
//! them, listed newest batch first in pages, `interrupted` after a restart when they were queued or
//! running, and cleared when finished.

mod support;

use std::path::Path;

use desk_core::Core;
use serde_json::{Value, json};
use support::*;

fn desk(home: &Path) -> Core {
    let core = Core::new(roots(home)).with_delegations_dir(home.join("data/delegations"));
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    core
}

fn task(batch: &str, n: usize, state: &str) -> Value {
    json!({ "id": format!("{batch}-{n}"), "batch": batch, "source": "local", "agent": "codex",
        "name": "Codex", "task": format!("task {n} of {batch}"), "state": state, "text": "" })
}

fn save(core: &Core, tasks: Vec<Value>) {
    let params = json!({ "tasks": tasks, "scope": { "permission": "brain:converse" } });
    call(core, "desk", "brain.delegations.save", params).unwrap();
}

fn list(core: &Core, offset: Option<u64>) -> Value {
    let mut params = json!({ "scope": { "permission": "brain:converse" } });
    if let Some(offset) = offset {
        params["offset"] = json!(offset);
    }
    call(core, "desk", "brain.delegations.list", params).unwrap()
}

fn ids(page: &Value) -> Vec<String> {
    let tasks = page["tasks"].as_array().unwrap();
    tasks
        .iter()
        .map(|t| t["id"].as_str().unwrap().to_owned())
        .collect()
}

#[test]
fn saved_tasks_are_listed_newest_batch_first_in_pages() {
    let home = home("delegations-pages");
    let core = desk(&home);
    for b in 1..=3 {
        let batch = format!("batch-{b}");
        save(&core, (1..=16).map(|n| task(&batch, n, "queued")).collect());
    }
    let mut done = task("batch-1", 2, "done");
    done["text"] = json!("Read them.");
    save(&core, vec![done]);
    let first = list(&core, None);
    let page = ids(&first);
    assert_eq!(page.len(), 40);
    assert_eq!(page[0], "batch-3-1", "newest batch first, in its order");
    assert_eq!(page[16], "batch-2-1");
    assert_eq!(first["next"], 40);
    let rest = list(&core, Some(40));
    assert_eq!(
        ids(&rest),
        [
            "batch-1-9",
            "batch-1-10",
            "batch-1-11",
            "batch-1-12",
            "batch-1-13",
            "batch-1-14",
            "batch-1-15",
            "batch-1-16"
        ]
    );
    assert!(rest.get("next").is_none());
    let replaced = &list(&core, Some(32))["tasks"][1];
    assert_eq!(replaced["id"], "batch-1-2");
    assert_eq!(
        replaced["state"], "done",
        "saved in place of the one with its id"
    );
    assert_eq!(replaced["text"], "Read them.");
    assert!(replaced["updatedAt"].is_string());
}

#[test]
fn a_restart_marks_queued_and_running_tasks_interrupted() {
    let home = home("delegations-restart");
    {
        let core = desk(&home);
        let mut done = task("batch-1", 1, "done");
        done["text"] = json!("The notes say ship on Friday.");
        let mut after = task("batch-1", 3, "queued");
        after["after"] = json!([1]);
        save(&core, vec![done, task("batch-1", 2, "running"), after]);
    }
    let core = desk(&home);
    let tasks = list(&core, None)["tasks"].clone();
    let states: Vec<&str> = (tasks.as_array().unwrap().iter())
        .map(|t| t["state"].as_str().unwrap())
        .collect();
    assert_eq!(states, ["done", "interrupted", "interrupted"]);
    assert_eq!(
        tasks[0]["text"], "The notes say ship on Friday.",
        "replies are kept"
    );
    assert_eq!(tasks[2]["after"], json!([1]));
}

#[test]
fn clear_removes_finished_batches_only() {
    let home = home("delegations-clear");
    let core = desk(&home);
    save(
        &core,
        vec![task("batch-1", 1, "done"), task("batch-1", 2, "failed")],
    );
    save(
        &core,
        vec![task("batch-2", 1, "done"), task("batch-2", 2, "running")],
    );
    let params = json!({ "scope": { "permission": "brain:converse" } });
    let cleared = call(&core, "desk", "brain.delegations.clear", params).unwrap();
    assert_eq!(cleared["cleared"], 2);
    assert_eq!(ids(&list(&core, None)), ["batch-2-1", "batch-2-2"]);
    assert!(!home.join("data/delegations/batch-1.json").exists());
    drop(core);
    assert_eq!(
        ids(&list(&desk(&home), None)).len(),
        2,
        "kept across a restart"
    );
}
