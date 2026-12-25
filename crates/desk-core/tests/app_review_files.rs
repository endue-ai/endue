//! Files an app Eris makes reaches are the ones the person picks (#2016, ADR 0949): its
//! perm.request of files is refused `chosen-only` without a prompt, and dialog.open and dialog.save
//! wait for its review, then give it the picked path for the session. Refused, no dialog shows.

mod made;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use desk_bridge::{DialogOpenParams, DialogSaveParams, ErrorCode};
use desk_core::{Asker, DialogError, Dialogs};
use made::*;
use serde_json::{Value, json};

/// The person picks `chosen` in every dialog, and the dialogs shown are counted.
#[derive(Default)]
struct Person {
    chosen: Mutex<Vec<PathBuf>>,
    shown: Mutex<usize>,
}

impl Dialogs for Person {
    fn open(&self, _: &Asker, _: &DialogOpenParams) -> Result<Option<Vec<PathBuf>>, DialogError> {
        *self.shown.lock().unwrap() += 1;
        Ok(Some(self.chosen.lock().unwrap().clone()))
    }

    fn save(&self, _: &Asker, _: &DialogSaveParams) -> Result<Option<PathBuf>, DialogError> {
        *self.shown.lock().unwrap() += 1;
        Ok(self.chosen.lock().unwrap().first().cloned())
    }
}

/// Notes reads and changes the files the person picks; its save cannot be taken back.
fn notes(core: &desk_core::Core) {
    let permissions = json!([files_read(), files_change()]);
    let commands = json!([command("summary", reads()), command("save", sends())]);
    save(core, made(permissions, commands)).unwrap();
}

fn read(core: &desk_core::Core, path: &str) -> Result<Value, desk_bridge::BridgeError> {
    let scope = json!({ "permission": "fs:read", "paths": [path] });
    call(
        core,
        APP,
        "fs.read",
        json!({ "path": path, "scope": scope }),
    )
}

#[test]
fn a_request_for_files_is_refused_chosen_only_without_a_prompt() {
    let home = home("review-files-ask");
    let (core, deliveries) = desk(&home);
    notes(&core);
    for permission in [
        files_read(),
        json!({ "permission": "fs:read", "paths": ["~/Documents/hello.md"] }),
        json!({ "permission": "fs:write", "paths": ["~/Documents/hello.md"] }),
    ] {
        let refused = ask(&core, APP, permission).unwrap();
        assert_eq!(
            refused,
            json!({ "granted": false, "reason": "chosen-only" })
        );
    }
    no_prompt(&deliveries);
}

#[test]
fn a_dialog_waits_for_the_review_and_gives_the_pick_for_the_session() {
    let home = home("review-files-pick");
    let (core, deliveries) = desk(&home);
    notes(&core);
    let person = Arc::new(Person::default());
    *person.chosen.lock().unwrap() = vec![home.join("Documents/hello.md")];
    core.set_dialogs(Some(person.clone()));
    let picked = std::thread::scope(|s| {
        let opening = s.spawn(|| call(&core, APP, "dialog.open", json!({})));
        let prompt = wait_for(&deliveries, "perm.prompt");
        assert_eq!(prompt.data()["permission"], files_read());
        assert_eq!(
            *person.shown.lock().unwrap(),
            0,
            "no dialog before the review"
        );
        answer(&core, &prompt.data()["promptId"], true).unwrap();
        opening.join().unwrap().unwrap()
    });
    assert_eq!(picked["paths"], json!(["~/Documents/hello.md"]));
    assert_eq!(
        read(&core, "~/Documents/hello.md").unwrap()["content"],
        "# Hello"
    );
    let durations: Vec<Value> = grants(&core)
        .iter()
        .map(|g| g["duration"].clone())
        .collect();
    assert!(
        !durations.is_empty() && durations.iter().all(|d| d == "session"),
        "{durations:?}"
    );
    // Allowed, the next dialog shows at once; dialog.save gives write to the picked path.
    let saved = call(&core, APP, "dialog.save", json!({})).unwrap();
    assert_eq!(saved["path"], "~/Documents/hello.md");
    let write = json!({ "path": "~/Documents/hello.md", "content": "# Changed",
        "scope": { "permission": "fs:write", "paths": ["~/Documents/hello.md"] } });
    call(&core, APP, "fs.write", write).unwrap();
    no_prompt(&deliveries);
    // A file it was not given stays out of reach.
    let other = read(&core, "~/Calendar/today.ics").unwrap_err();
    assert_eq!(other.code, ErrorCode::PermissionDenied);
}

#[test]
fn refused_no_dialog_shows() {
    let home = home("review-files-refused");
    let (core, deliveries) = desk(&home);
    notes(&core);
    let person = Arc::new(Person::default());
    *person.chosen.lock().unwrap() = vec![home.join("Documents/hello.md")];
    core.set_dialogs(Some(person.clone()));
    let refused = std::thread::scope(|s| {
        let opening = s.spawn(|| call(&core, APP, "dialog.open", json!({})));
        let prompt = wait_for(&deliveries, "perm.prompt");
        answer(&core, &prompt.data()["promptId"], false).unwrap();
        opening.join().unwrap().unwrap_err()
    });
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    let again = call(&core, APP, "dialog.save", json!({})).unwrap_err();
    assert_eq!(again.code, ErrorCode::PermissionDenied);
    assert_eq!(*person.shown.lock().unwrap(), 0);
    no_prompt(&deliveries);
    // A made app that declares no files is not shown a dialog either.
    save(&core, made(json!([]), json!([]))).unwrap();
    let none = call(&core, APP, "dialog.open", json!({})).unwrap_err();
    assert_eq!(none.code, ErrorCode::PermissionDenied);
    assert_eq!(*person.shown.lock().unwrap(), 0);
}
