//! What an approval of each kind of act is narrowed to, and what waits every time.

use std::collections::BTreeMap;

use super::Action;

#[test]
fn a_task_holds_a_spawn_to_its_folder_and_its_variables() {
    let args = ["status".to_owned()];
    let env = BTreeMap::from([("GIT_DIR".to_owned(), ".git".to_owned())]);
    let other = BTreeMap::from([("GIT_DIR".to_owned(), "elsewhere".to_owned())]);
    let spawn = |cwd: Option<&'static str>, env| Action::Spawn {
        command: "git",
        args: &args,
        cwd,
        env,
    };
    let seen = spawn(Some("~/repo"), Some(&env)).context();
    // Another value, another folder or no variables at all is another action.
    assert_ne!(spawn(Some("~/repo"), Some(&other)).context(), seen);
    assert_eq!(spawn(Some("~/repo"), Some(&env)).context(), seen);
    assert_ne!(spawn(Some("~/else"), Some(&env)).context(), seen);
    assert_ne!(spawn(Some("~/repo"), None).context(), seen);
    let write = Action::Remember { text: "x" };
    assert_eq!(write.context(), None);
}

#[test]
fn a_calendar_batch_that_deletes_or_tells_someone_never_narrows() {
    let args = |value: serde_json::Value| value.as_object().cloned();
    let moved = args(serde_json::json!({ "changes": [{ "do": "update", "id": "e" }] }));
    let told = args(serde_json::json!({ "changes": [{ "do": "update" }], "tells": ["jun"] }));
    let gone = args(serde_json::json!({ "changes": [{ "do": "delete", "id": "e" }] }));
    let save = |args| Action::Invoke {
        id: "desk.calendar.save",
        args,
    };
    assert!(save(moved.as_ref()).narrows() && !save(moved.as_ref()).every_time());
    for waits in [told.as_ref(), gone.as_ref()] {
        assert!(save(waits).every_time() && !save(waits).narrows());
    }
    // Another command's args never make it wait every time.
    let other = Action::Invoke {
        id: "example.notes.delete",
        args: gone.as_ref(),
    };
    assert!(!other.every_time());
}

#[test]
fn a_terminal_run_narrows_to_its_one_program() {
    let run = |args: serde_json::Value| args.as_object().cloned();
    let git = run(serde_json::json!({ "command": "git", "args": ["status"] }));
    let other = run(serde_json::json!({ "command": "git", "args": ["log"], "cwd": "~/else" }));
    let rm = run(serde_json::json!({ "command": "rm", "args": ["-rf", "x"] }));
    let none = run(serde_json::json!({ "args": ["x"] }));
    let invoke = |args| Action::Invoke {
        id: super::TERMINAL_RUN,
        args,
    };
    assert!(invoke(git.as_ref()).narrows());
    assert!(!invoke(none.as_ref()).narrows());
    // A task answer for git covers git with other args, in another folder; never rm.
    assert_eq!(
        invoke(git.as_ref()).context(),
        invoke(other.as_ref()).context()
    );
    assert_ne!(
        invoke(git.as_ref()).context(),
        invoke(rm.as_ref()).context()
    );
    let scope = desk_bridge::Permission::CmdInvoke(desk_bridge::CmdInvokePermission {
        permission: Default::default(),
        ids: vec![super::TERMINAL_RUN.to_owned()],
    });
    let kept = invoke(git.as_ref()).always_scope(&scope).unwrap();
    assert_eq!(
        serde_json::to_value(kept).unwrap(),
        serde_json::json!({ "permission": "proc:spawn", "commands": ["git"] })
    );
    assert!(invoke(none.as_ref()).always_scope(&scope).is_none());
}

#[test]
fn an_app_handed_to_a_coding_agent_waits_every_time_and_never_narrows() {
    let args = serde_json::json!({ "summary": "A weather app.", "prompt": "Build it." });
    let build = Action::Invoke {
        id: "desk.eris.app.build",
        args: args.as_object(),
    };
    assert!(build.every_time() && !build.narrows());
    let make = Action::Invoke {
        id: "desk.eris.app.make",
        args: args.as_object(),
    };
    assert!(!make.every_time());
}
