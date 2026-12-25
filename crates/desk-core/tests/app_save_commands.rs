//! app.save and the commands of an app Eris makes (#1999, ADR 0947): a made app may declare
//! commands of its own, `<app id>.<name>`, which its page answers; it declares nothing else the
//! desk would act on for it. app.save refuses a command outside the app, an alias (`runs`), an
//! undo, a read-only mark, every other kind of contribution and a role, and writes nothing.

mod support;

use std::path::{Path, PathBuf};

use desk_bridge::{BridgeError, ErrorCode};
use desk_core::Core;
use serde_json::{Value, json};
use support::{app_manage, call, grant, home, roots};

const RUNTIME: &str = "desk";
const APP: &str = "local.todo";

fn desk(home: &Path) -> Core {
    let core = Core::new(roots(home))
        .with_app_store(home.join("data/apps.json"))
        .with_lock_file(home.join(".desk/apps.lock"))
        .with_market_dir(apps_dir(home));
    grant(&core, RUNTIME, app_manage());
    core
}

fn apps_dir(home: &Path) -> PathBuf {
    home.join("data/apps")
}

/// A made app as Eris saves it, with `contributes` as given.
fn made(contributes: Value) -> Value {
    json!({
        "id": APP, "name": "Todo", "version": "0.1.0", "kind": "ui", "entry": "index.html",
        "surfaces": [{ "id": "main", "title": "Todo", "placement": "center" }],
        "contributes": contributes
    })
}

/// One command of the app's own, as `appOf` writes it.
fn add() -> Value {
    json!({
        "id": "local.todo.add", "title": "Add a task", "agent": true,
        "description": "Adds a task to the list.",
        "args": { "type": "object", "properties": { "text": { "type": "string" } } }
    })
}

fn save(core: &Core, manifest: Value) -> Result<Value, BridgeError> {
    let files = json!([{ "path": "index.html", "text": "<!doctype html><p>todo</p>" }]);
    let params = json!({ "manifest": manifest, "files": files, "scope": app_manage() });
    call(core, RUNTIME, "app.save", params)
}

fn listed(core: &Core, id: &str) -> Option<Value> {
    let apps = call(core, RUNTIME, "app.list", json!({ "scope": app_manage() })).unwrap();
    apps["apps"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["id"] == id)
        .cloned()
}

#[test]
fn a_made_app_declares_commands_of_its_own_and_app_list_shows_them() {
    let home = home("app-save-commands");
    let core = desk(&home);
    let find = json!({ "id": "local.todo.find", "title": "Find a task" });
    save(&core, made(json!({ "commands": [add(), find] }))).unwrap();
    let app = listed(&core, APP).expect("the made app is installed");
    let ids: Vec<&str> = app["manifest"]["contributes"]["commands"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["id"].as_str().unwrap())
        .collect();
    assert_eq!(ids, ["local.todo.add", "local.todo.find"]);
    assert_eq!(
        app["manifest"]["contributes"]["commands"][0]["description"],
        "Adds a task to the list."
    );

    // A new version that declares none has none.
    save(&core, made(json!({}))).unwrap();
    let app = listed(&core, APP).unwrap();
    assert!(app["manifest"]["contributes"].get("commands").is_none());
}

#[test]
fn app_save_refuses_a_made_app_that_declares_more_than_its_own_commands() {
    let mut runs = add();
    runs["runs"] = json!({ "command": "desk.apps.open", "args": { "app": "desk.settings" } });
    let mut undo = add();
    undo["undo"] = json!("local.todo.remove");
    let mut read_only = add();
    read_only["readOnly"] = json!(true);
    let outside = json!({ "id": "local.other.add", "title": "Add" });
    let bare = json!({ "id": APP, "title": "Todo" });
    let refused = [
        (
            "another app's command",
            json!({ "commands": [add(), outside] }),
            "local.other.add",
        ),
        (
            "the app's own id",
            json!({ "commands": [bare] }),
            "local.todo",
        ),
        ("an alias", json!({ "commands": [runs] }), "runs"),
        ("an undo", json!({ "commands": [undo] }), "undo"),
        (
            "a read-only mark",
            json!({ "commands": [read_only] }),
            "readOnly",
        ),
        (
            "a key",
            json!({ "keys": [{ "key": "Mod+K", "command": "local.todo.add" }] }),
            "keys",
        ),
        (
            "a display rule",
            json!({ "display": [{ "match": { "app": "local.todo" }, "area": "center" }] }),
            "display",
        ),
        (
            "a file opener",
            json!({ "files": [{ "pattern": "*.todo", "app": "local.todo" }] }),
            "files",
        ),
        (
            "a theme",
            json!({ "themes": [{ "id": "local.todo.dark", "name": "Dark", "scheme": "dark",
                "tokens": { "bg": "#000" } }] }),
            "themes",
        ),
        (
            "a setting",
            json!({ "settings": { "local.todo.size": { "kind": "number", "default": 1 } } }),
            "settings",
        ),
        (
            "a profile",
            json!({ "profiles": [{ "id": "local.todo.focus", "name": "Focus" }] }),
            "profiles",
        ),
        (
            "a palette provider",
            json!({ "paletteProviders": [{ "command": "local.todo.add", "title": "Todo" }] }),
            "paletteProviders",
        ),
        (
            "a connector for another app",
            json!({ "computerVerbs": [{ "app": "com.example.mail", "verbs": {} }] }),
            "computerVerbs",
        ),
    ];
    for (what, contributes, named) in refused {
        let home = home("app-save-commands-refused");
        let core = desk(&home);
        let err = save(&core, made(contributes)).expect_err(what);
        assert_eq!(err.code, ErrorCode::InvalidParams, "{what}: {err:?}");
        let said = &err.message;
        assert!(
            said.contains("a saved app") && said.contains(named),
            "{what}: {said}"
        );
        assert!(listed(&core, APP).is_none(), "{what}: nothing is installed");
        assert!(
            !apps_dir(&home).join(APP).exists(),
            "{what}: nothing is written"
        );
    }

    // A role is the desk's to give: a made app fills none.
    let home = home("app-save-commands-role");
    let core = desk(&home);
    let mut role = made(json!({ "commands": [add()] }));
    role["provides"] = json!(["role:palette"]);
    let err = save(&core, role).unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidParams);
    let said = &err.message;
    assert!(
        said.contains("a saved app") && said.contains("provides"),
        "{said}"
    );
    assert!(listed(&core, APP).is_none());
}
