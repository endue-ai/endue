//! The versions of an app app.save wrote (#1935): each save of it keeps the version it replaces in
//! the apps folder's `.versions`, at most ten, and raises the version past it; app.source reads the
//! current files or a kept version's, after a restart too; app.remove takes the versions with the
//! app; app.source reads only what app.save wrote, and only with app:manage.

mod support;

use std::fs;
use std::path::{Path, PathBuf};

use desk_bridge::ErrorCode;
use desk_core::Core;
use serde_json::{Value, json};
use support::{app_manage, call, grant, home, roots};

const RUNTIME: &str = "desk";
const ID: &str = "local.todo-list";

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

fn manifest(id: &str, version: &str) -> Value {
    json!({
        "id": id, "name": "Todo", "version": version, "kind": "ui", "entry": "index.html",
        "surfaces": [{ "id": "main", "title": "Todo", "placement": "center" }]
    })
}

fn page(text: &str) -> Value {
    json!([
        { "path": "index.html", "text": format!("<!doctype html><p>{text}</p>") },
        { "path": "lib/app.js", "text": format!("console.log({text:?});") }
    ])
}

/// Save `text` as app `id` at `version`; the version the core gave it.
fn save_as(core: &Core, id: &str, version: &str, text: &str, temporary: bool) -> String {
    let mut params =
        json!({ "manifest": manifest(id, version), "files": page(text), "scope": app_manage() });
    if temporary {
        params["temporary"] = json!(true);
    }
    let saved = call(core, RUNTIME, "app.save", params).unwrap();
    saved["app"]["manifest"]["version"]
        .as_str()
        .unwrap()
        .to_owned()
}

fn save(core: &Core, text: &str) -> String {
    save_as(core, ID, "0.1.0", text, false)
}

fn source(core: &Core, id: &str, version: Option<&str>) -> Result<Value, desk_bridge::BridgeError> {
    let mut params = json!({ "app": id, "scope": app_manage() });
    if let Some(version) = version {
        params["version"] = json!(version);
    }
    call(core, RUNTIME, "app.source", params)
}

fn text_of(source: &Value, path: &str) -> String {
    let files = source["files"].as_array().unwrap();
    let file = files.iter().find(|f| f["path"] == path);
    file.unwrap_or_else(|| panic!("{path} in {source}"))["text"]
        .as_str()
        .unwrap()
        .to_owned()
}

fn versions(source: &Value) -> Vec<String> {
    let listed = source["versions"].as_array().unwrap().iter();
    listed.map(|v| v.as_str().unwrap().to_owned()).collect()
}

#[test]
fn each_save_raises_the_version_and_keeps_the_one_it_replaces() {
    let home = home("app-versions-raise");
    let core = desk(&home);
    assert_eq!(save(&core, "one"), "0.1.0");
    assert_eq!(save(&core, "two"), "0.1.1");
    assert_eq!(save(&core, "three"), "0.1.2");

    let now = source(&core, ID, None).unwrap();
    assert_eq!(now["app"], ID);
    assert_eq!(now["version"], "0.1.2");
    assert_eq!(now["manifest"]["version"], "0.1.2");
    assert!(text_of(&now, "index.html").contains("three"));
    assert!(text_of(&now, "lib/app.js").contains("three"));
    let paths: Vec<&str> = now["files"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f["path"].as_str().unwrap())
        .collect();
    assert_eq!(
        paths,
        ["index.html", "lib/app.js"],
        "every file but app.json, by path"
    );
    assert_eq!(versions(&now), ["0.1.1", "0.1.0"], "newest first");

    let first = source(&core, ID, Some("0.1.0")).unwrap();
    assert_eq!(first["version"], "0.1.0");
    assert_eq!(first["manifest"]["version"], "0.1.0");
    assert!(text_of(&first, "index.html").contains("one"));
    assert!(text_of(&first, "lib/app.js").contains("one"));
    let current = source(&core, ID, Some("0.1.2")).unwrap();
    assert!(text_of(&current, "index.html").contains("three"));
    // The kept versions stay out of the launcher's list.
    let apps = call(&core, RUNTIME, "app.list", json!({ "scope": app_manage() })).unwrap();
    let ids: Vec<&str> = apps["apps"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["id"].as_str().unwrap())
        .collect();
    assert_eq!(ids.iter().filter(|id| **id == ID).count(), 1, "{ids:?}");
}

#[test]
fn the_kept_versions_are_read_after_a_restart() {
    let home = home("app-versions-restart");
    {
        let core = desk(&home);
        save(&core, "one");
        save(&core, "two");
    }
    let core = desk(&home);
    core.install_market_apps();
    let now = source(&core, ID, None).unwrap();
    assert_eq!(now["version"], "0.1.1");
    assert_eq!(versions(&now), ["0.1.0"]);
    assert!(text_of(&source(&core, ID, Some("0.1.0")).unwrap(), "index.html").contains("one"));
    // And the next save goes on from there.
    assert_eq!(save(&core, "three"), "0.1.2");
}

#[test]
fn ten_earlier_versions_are_kept_and_the_oldest_goes() {
    let home = home("app-versions-ten");
    let core = desk(&home);
    for n in 0..13 {
        save(&core, &format!("v{n}"));
    }
    let now = source(&core, ID, None).unwrap();
    assert_eq!(now["version"], "0.1.12");
    let kept = versions(&now);
    let expected: Vec<String> = (2..12).rev().map(|n| format!("0.1.{n}")).collect();
    assert_eq!(kept, expected);
    let gone = source(&core, ID, Some("0.1.1")).unwrap_err();
    assert_eq!(gone.code, ErrorCode::NotFound);
    assert!(text_of(&source(&core, ID, Some("0.1.2")).unwrap(), "index.html").contains("v2"));
}

#[test]
fn a_higher_version_given_is_kept_and_a_lower_one_is_raised_past_the_current() {
    let home = home("app-versions-given");
    let core = desk(&home);
    assert_eq!(save_as(&core, ID, "0.1.0", "one", false), "0.1.0");
    assert_eq!(save_as(&core, ID, "1.0.0", "two", false), "1.0.0");
    assert_eq!(save_as(&core, ID, "0.9.0", "three", false), "1.0.1");
    assert_eq!(save_as(&core, ID, "1.0.1", "four", false), "1.0.2");
    // A pre-release of the current version is lower than it.
    assert_eq!(save_as(&core, ID, "1.0.2-beta.1", "five", false), "1.0.3");
    let now = source(&core, ID, None).unwrap();
    assert_eq!(versions(&now), ["1.0.2", "1.0.1", "1.0.0", "0.1.0"]);
}

#[test]
fn a_temporary_app_has_versions_and_keeping_it_as_it_is_is_not_one() {
    let home = home("app-versions-temporary");
    let core = desk(&home);
    let id = "local.sketch-rain";
    assert_eq!(save_as(&core, id, "0.1.0", "rain", true), "0.1.0");
    assert_eq!(save_as(&core, id, "0.1.0", "more rain", true), "0.1.1");
    let params = json!({ "manifest": manifest(id, "0.1.1"), "scope": app_manage() });
    let kept = call(&core, RUNTIME, "app.save", params).unwrap();
    assert_eq!(kept["app"]["manifest"]["version"], "0.1.1");
    assert!(kept["app"].get("temporary").is_none());
    let now = source(&core, id, None).unwrap();
    assert!(text_of(&now, "index.html").contains("more rain"));
    assert_eq!(versions(&now), ["0.1.0"]);
}

#[test]
fn removing_the_app_removes_its_versions() {
    let home = home("app-versions-remove");
    let core = desk(&home);
    save(&core, "one");
    save(&core, "two");
    let params = json!({ "app": ID, "scope": app_manage() });
    call(&core, RUNTIME, "app.remove", params).unwrap();
    assert!(!apps_dir(&home).join(".versions").join(ID).exists());
    let gone = source(&core, ID, None).unwrap_err();
    assert_eq!(gone.code, ErrorCode::NotFound);
    // A new app under the same id starts with none.
    assert_eq!(save(&core, "new"), "0.1.0");
    assert!(versions(&source(&core, ID, None).unwrap()).is_empty());
}

#[test]
fn a_temporary_app_past_its_week_goes_with_its_versions() {
    let home = home("app-versions-week");
    let id = "local.sketch-old";
    {
        let core = desk(&home);
        save_as(&core, id, "0.1.0", "old", true);
        save_as(&core, id, "0.1.0", "older", true);
    }
    let versions_dir = apps_dir(&home).join(".versions").join(id);
    assert!(versions_dir.is_dir());
    let app_json = apps_dir(&home).join(".temporary").join(id).join("app.json");
    let long_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(8 * 24 * 60 * 60);
    let file = fs::File::options().write(true).open(app_json).unwrap();
    file.set_modified(long_ago).unwrap();
    let core = desk(&home);
    core.install_market_apps();
    core.install_temporary_apps();
    assert!(!versions_dir.exists());
}

#[test]
fn app_source_reads_only_what_app_save_wrote() {
    let home = home("app-versions-refusals");
    let core = desk(&home);
    save(&core, "one");
    // An app from a folder of its own (a dev folder).
    let dev = home.join("dev/local.mine");
    fs::create_dir_all(&dev).unwrap();
    fs::write(
        dev.join("app.json"),
        manifest("local.mine", "0.1.0").to_string(),
    )
    .unwrap();
    fs::write(dev.join("index.html"), "<p>mine</p>").unwrap();
    core.install_app(&dev, false);
    let other = source(&core, "local.mine", None).unwrap_err();
    assert_eq!(other.code, ErrorCode::InvalidParams);
    let unknown = source(&core, "local.nothing", None).unwrap_err();
    assert_eq!(unknown.code, ErrorCode::NotFound);
    let never = source(&core, ID, Some("0.2.0")).unwrap_err();
    assert_eq!(never.code, ErrorCode::NotFound);
    for climb in ["../local.mine", "0.1.0/../../x", "latest"] {
        let refused = source(&core, ID, Some(climb)).unwrap_err();
        assert_eq!(refused.code, ErrorCode::InvalidParams, "{climb}");
    }
    let params = json!({ "app": ID, "scope": app_manage() });
    let denied = call(&core, "example.app", "app.source", params).unwrap_err();
    assert_eq!(denied.code, ErrorCode::PermissionDenied);
}
