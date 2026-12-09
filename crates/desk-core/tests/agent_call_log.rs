//! What became of an agent's call (ADR 0463): every command call an agent makes ends with one
//! `perm` line naming its outcome (done, failed or cancelled), how long it ran, its arguments as the
//! log keeps them and why it did not work, and the line is still there for a new core over the
//! same logs folder.

mod common;
mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::Receiver;

use desk_core::{Core, Delivery};
use serde_json::{Value, json};
use support::*;

const NOTES: &str = "example.notes";
const MIRA: &str = "agent:mira";
const SEARCH: &str = "example.notes.search";
const DROP: &str = "example.notes.drop";

/// A core logging to `home/logs`, with example.notes providing a read-only and an irreversible
/// command that mira may run, and `desk` reading the log and answering approvals.
fn desk(home: &Path) -> (Core, Receiver<Delivery>) {
    let core = Core::new(roots(home))
        .with_prompter(NeverAsk)
        .with_log_dir(logs(home));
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
        call(
            &core,
            NOTES,
            "cmd.register",
            json!({ "id": id, "title": title }),
        )
        .unwrap();
    }
    grant(&core, "desk", manage());
    grant(&core, "desk", json!({ "permission": "log:read" }));
    grant(
        &core,
        MIRA,
        json!({ "permission": "cmd:invoke", "ids": [SEARCH, DROP] }),
    );
    let deliveries = core.events().subscribe_addressed();
    (core, deliveries)
}

fn logs(home: &Path) -> PathBuf {
    home.join("logs")
}

fn invoke(core: &Core, id: &str, args: Value) -> Result<Value, desk_bridge::BridgeError> {
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    call(
        core,
        MIRA,
        "cmd.invoke",
        json!({ "id": id, "args": args, "scope": scope }),
    )
}

/// The app answers its next invocation with a result, or fails it with `error`.
fn app_answers(core: &Core, deliveries: &Receiver<Delivery>, error: Option<&str>) {
    let invoked = wait_for(deliveries, "cmd.invoked");
    let mut answer = json!({ "invocationId": invoked.data()["invocationId"] });
    match error {
        Some(message) => answer["error"] = json!({ "code": "failed", "message": message }),
        None => answer["result"] = json!({ "text": "Two notes match." }),
    }
    call(core, NOTES, "cmd.answer", answer).unwrap();
}

/// The `perm` lines that say what became of a call.
fn outcomes(core: &Core) -> Vec<Value> {
    let params = json!({ "channel": "perm", "count": 1000, "scope": { "permission": "log:read" } });
    let tail = call(core, "desk", "log.tail", params).unwrap();
    tail["entries"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|entry| entry["fields"].get("outcome").is_some())
        .cloned()
        .collect()
}

#[test]
fn every_call_of_an_agent_ends_with_its_outcome_in_the_perm_log_and_a_restart_keeps_it() {
    let home = home("call-log");
    let (core, deliveries) = desk(&home);
    let args = json!({ "query": "launch plan", "token": "s3cret", "auth": "Bearer abc",
        "url": "https://example.com/notes?key=k1", "text": "x".repeat(300) });
    invoke(&core, SEARCH, args).unwrap();
    app_answers(&core, &deliveries, None);
    invoke(&core, SEARCH, json!({ "query": "old" })).unwrap();
    app_answers(
        &core,
        &deliveries,
        Some("The index is locked: close the other window."),
    );
    let (_, refused) = held(&core, &deliveries, "deny", || {
        invoke(&core, DROP, json!({ "note": "old.md" }))
    });
    assert!(refused.is_err());

    let lines = outcomes(&core);
    assert_eq!(lines.len(), 3, "{lines:#?}");
    let done = &lines[0]["fields"];
    assert_eq!(done["caller"], MIRA);
    assert_eq!(done["command"], SEARCH);
    assert_eq!(done["outcome"], "done");
    assert!(done["durationMs"].is_u64(), "{done}");
    assert!(done.get("error").is_none());
    assert_eq!(done["args"]["query"], "launch plan");
    assert_eq!(done["args"]["token"], "***");
    assert_eq!(done["args"]["auth"], "***");
    assert_eq!(done["args"]["url"], "https://example.com/notes");
    assert_eq!(done["args"]["text"].as_str().unwrap().chars().count(), 200);
    assert_eq!(lines[0]["level"], "info");
    assert_eq!(lines[0]["message"], format!("{MIRA} done {SEARCH}"));

    let failed = &lines[1];
    assert_eq!(failed["level"], "warn");
    assert_eq!(failed["fields"]["outcome"], "failed");
    assert_eq!(
        failed["fields"]["error"],
        "The index is locked: close the other window."
    );
    assert_eq!(
        failed["message"],
        format!("{MIRA} failed {SEARCH}: The index is locked: close the other window.")
    );

    let cancelled = &lines[2]["fields"];
    assert_eq!(cancelled["command"], DROP);
    assert_eq!(cancelled["outcome"], "cancelled");
    assert!(cancelled["error"].is_string(), "{cancelled}");
    assert_eq!(cancelled["args"], json!({ "note": "old.md" }));

    drop(core);
    let (again, _) = desk(&home);
    assert_eq!(outcomes(&again), lines);
}

#[test]
fn a_call_of_the_person_or_an_app_leaves_no_outcome_line() {
    let home = home("call-log-person");
    let (core, deliveries) = desk(&home);
    let scope = json!({ "permission": "cmd:invoke", "ids": [SEARCH] });
    grant(&core, "desk", scope.clone());
    call(
        &core,
        "desk",
        "cmd.invoke",
        json!({ "id": SEARCH, "scope": scope }),
    )
    .unwrap();
    app_answers(&core, &deliveries, None);
    assert_eq!(outcomes(&core), Vec::<Value>::new());
}
