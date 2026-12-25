//! Quarantine (ADR 0061): the runtime lists UI apps whose frame failed three starts in a row
//! under `desk`'s store key `apps.quarantined`, as `{ id, version, at }`. At install the core holds
//! such an app off for the run, as long as the installed version is the one that failed; a new
//! version is not held. apps.json is never written for it.

mod support;

use std::fs;
use std::path::{Path, PathBuf};

use desk_core::Core;
use serde_json::{Value, json};
use support::{app_manage, call, grant, home, roots};

fn hello(parent: &Path, version: &str) -> PathBuf {
    let dir = parent.join("apps/hello");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(
        dir.join("app.json"),
        json!({ "id": "example.hello", "version": version, "kind": "ui", "entry": "ui/index.html",
                "surfaces": [{ "id": "main", "title": "Hello", "placement": "center" }] })
        .to_string(),
    )
    .unwrap();
    fs::write(dir.join("ui/index.html"), "<p>hello</p>").unwrap();
    dir
}

/// A data folder whose store lists example.hello 0.1.0 as quarantined.
fn data_folder(home: &Path) -> PathBuf {
    let data = home.join("data");
    fs::create_dir_all(&data).unwrap();
    let store = json!({ "desk": { "apps.quarantined": [
        { "id": "example.hello", "version": "0.1.0", "at": "2026-11-02T09:00:00Z" }
    ] } });
    fs::write(data.join("store.json"), store.to_string()).unwrap();
    data
}

fn enabled(core: &Core) -> Value {
    grant(core, "desk", app_manage());
    let list = call(core, "desk", "app.list", json!({ "scope": app_manage() })).unwrap();
    list["apps"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"] == "example.hello")
        .unwrap()["enabled"]
        .clone()
}

#[test]
fn a_quarantined_app_is_held_off_until_its_version_changes() {
    let home = home("quarantine");
    let data = data_folder(&home);

    let core = Core::new(roots(&home))
        .with_store_file(data.join("store.json"))
        .with_app_store(data.join("apps.json"));
    core.install_app(&hello(&home, "0.1.0"), false);
    assert_eq!(enabled(&core), false, "the version that failed is held off");
    assert!(!data.join("apps.json").exists(), "apps.json is not written");

    // The person turns it on: it runs, and that is their choice to remember.
    call(
        &core,
        "desk",
        "app.setEnabled",
        json!({ "app": "example.hello", "enabled": true, "scope": app_manage() }),
    )
    .unwrap();
    assert_eq!(enabled(&core), true);

    // A new version is not held, even with the old entry still in the store.
    let other = home.join("other");
    let data = data_folder(&other);
    let updated = Core::new(roots(&other))
        .with_store_file(data.join("store.json"))
        .with_app_store(data.join("apps.json"));
    updated.install_app(&hello(&other, "0.2.0"), false);
    assert_eq!(enabled(&updated), true, "a new version starts on");
}
