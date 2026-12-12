//! Acceptance test of #1325 (ADR 0662, ADR 0500): emptying the Trash cannot be taken back, so a
//! routine's run, which starts without the person, never empties it. The call is held, nothing
//! reaches the Trash, and the person answers when they are back. On desk-sys's `FakeVolumes`.

#[path = "routines/brain.rs"]
mod brain;
mod common;
mod support;

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use brain::{scripted, until_ended};
use common::Echo;
use desk_core::{BrainOptions, Core};
use desk_sys::volumes::FakeVolumes;
use serde_json::json;
use support::*;

const COMPUTER: &str = "endue.computer";

#[test]
fn emptying_the_trash_is_held_for_a_run_without_the_person() {
    let echo = Echo::start();
    let home = home("computer-trash-away");
    let volumes = Arc::new(FakeVolumes::new().with_trash(9));
    let brain = scripted(&echo, "endue_computer_empty-trash", json!({}));
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let core = Core::new(roots(&home))
        .with_prompter(SayYes)
        .with_brain(brain, options)
        .with_routines_dir(home.join("data/routines"))
        .with_volumes(Arc::clone(&volumes) as _);
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
    assert!(core.install_app(&app, true).built_in);
    let core = Arc::new(core);
    core.route_tools();
    grant(&core, "desk", manage());
    grant(&core, "desk", app_manage());
    set_enabled(&core, COMPUTER, true);
    let id = format!("{COMPUTER}.empty-trash");
    call(
        &core,
        COMPUTER,
        "cmd.register",
        json!({ "id": id, "title": "Empty the Trash" }),
    )
    .unwrap();
    let deliveries = core.events().subscribe_addressed();

    // Even the person's own "always" level lets nothing through for an empty chair.
    let level = json!({ "key": "eris.approvals", "value": "never" });
    call(&core, "desk", "settings.set", level).unwrap();
    let routine = json!({ "id": "tidy", "name": "Tidy", "when": { "every": 60 },
        "line": "Empty the Trash.", "allow": [id], "output": "notice", "missed": "skip",
        "enabled": true });
    call(&core, "desk", "routines.set", json!({ "routine": routine })).unwrap();
    call(&core, "desk", "routines.run", json!({ "id": "tidy" })).unwrap();
    let (run, approvals) = until_ended(&core, &deliveries);
    assert!(
        approvals.is_empty(),
        "no card for an empty chair: {approvals:?}"
    );
    assert_eq!(run["waits"].as_array().unwrap().len(), 1, "{run}");
    let listed = call(&core, "desk", "routines.list", json!({})).unwrap();
    assert_eq!(listed["held"][0]["command"], id);
    assert!(volumes.calls().is_empty(), "the Trash was not touched");
    assert_eq!(volumes.trash(), 9);
}
