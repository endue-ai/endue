//! What the core tells the updater the desk holds (#1836, ADR 0864): each app under one of the
//! desk's own names that the installer carries, with its manifest's permissions and no digest, or
//! that passed the official check, with its record's digest and the permissions it holds. A market
//! app and an app from elsewhere are not named; a turned-off app of the desk's own still is.

#[path = "common/official.rs"]
mod official;
#[path = "common/official_desk.rs"]
mod official_desk;
#[path = "common/official_start.rs"]
mod official_start;
mod support;

use std::fs;
use std::path::Path;

use desk_core::Core;
use desk_update::HeldApp;
use desk_update::verify::sha256_hex;
use official::*;
use official_desk::*;
use official_start::*;
use serde_json::{Value, json};
use support::{app_manage, call};

/// An app folder under `parent` declaring `id` and asking `permissions`.
fn app_folder(parent: &Path, id: &str, permissions: Value) -> std::path::PathBuf {
    let folder = parent.join(id);
    fs::create_dir_all(folder.join("ui")).unwrap();
    let declared = json!({ "id": id, "name": id, "version": "0.1.0", "kind": "ui",
        "entry": "ui/index.html", "permissions": permissions });
    fs::write(folder.join("app.json"), declared.to_string()).unwrap();
    fs::write(folder.join("ui/index.html"), "<p>app</p>").unwrap();
    folder
}

fn held(core: &Core, id: &str) -> Option<HeldApp> {
    core.held_own_apps().into_iter().find(|app| app.id == id)
}

#[test]
fn the_core_answers_the_desk_s_own_apps_it_holds() {
    let (home, net, key) = installed_astro("held-apps");
    let core = restart(&home, &net, &key);
    assert!(core.passed_official_check(ASTRO));
    let builtins = home.join("builtins");
    let terminal = json!([{ "permission": "net:fetch", "hosts": ["terminal.example.test"] }]);
    core.install_app(
        &app_folder(&builtins, "desk.terminal-test", terminal.clone()),
        true,
    );
    core.install_app(&app_folder(&builtins, "endue.quiet-test", json!([])), true);
    // The installer's app under another name, and an app from a development folder.
    core.install_app(&app_folder(&builtins, "acme.builtin", json!([])), true);
    let dev = home.join("dev");
    core.install_app(&app_folder(&dev, "acme.dev", json!([])), false);
    publish_acme(&net, vec![]);
    install(&core, "acme.board", json!([]), Some(ACME)).unwrap();
    assert!(core.apps().iter().any(|app| app.id == "acme.board"));
    let params = json!({ "app": "endue.quiet-test", "enabled": false, "scope": app_manage() });
    call(&core, RUNTIME, "app.setEnabled", params).unwrap();

    let mut ids: Vec<String> = core.held_own_apps().into_iter().map(|a| a.id).collect();
    ids.sort();
    assert_eq!(ids, ["desk.terminal-test", ASTRO, "endue.quiet-test"]);
    let terminal_held = held(&core, "desk.terminal-test").unwrap();
    assert_eq!(terminal_held.sha256, None);
    assert_eq!(json!(terminal_held.permissions), terminal);
    let quiet = held(&core, "endue.quiet-test").unwrap();
    assert_eq!((quiet.sha256, quiet.permissions.len()), (None, 0));
    let astro = held(&core, ASTRO).unwrap();
    let bytes = app_bundle(ASTRO, "1.2.0", asks(), 0);
    assert_eq!(astro.sha256, Some(sha256_hex(&bytes)));
    assert_eq!(json!(astro.permissions), asks());
}

#[test]
fn an_official_app_that_has_not_passed_is_not_named() {
    let (home, net, key) = installed_astro("held-unpassed");
    // A folder changed after it landed: the start leaves it out.
    fs::write(folder(&home).join("ui/index.html"), "<p>changed</p>").unwrap();
    let core = restart(&home, &net, &key);
    assert!(!core.passed_official_check(ASTRO));
    assert!(held(&core, ASTRO).is_none());
}
