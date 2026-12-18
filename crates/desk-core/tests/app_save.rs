//! app.save (ADR 0807): a UI app inside local. lands in the local apps folder and installs at once;
//! a temporary one lands in `.temporary`, is marked so in app.list, comes back at the next start
//! while under a week old and is kept for good by a save without temporary; nothing the desk holds
//! from elsewhere is replaced; app.remove takes a saved app and its folder.

mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use desk_bridge::ErrorCode;
use desk_core::Core;
use serde_json::{Value, json};
use support::{app_manage, call, grant, home, roots};

const RUNTIME: &str = "desk";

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

fn manifest(id: &str, name: &str) -> Value {
    json!({
        "id": id, "name": name, "version": "0.1.0", "kind": "ui", "entry": "index.html",
        "surfaces": [{ "id": "main", "title": name, "placement": "center" }]
    })
}

fn page(text: &str) -> Value {
    json!([{ "path": "index.html", "text": format!("<!doctype html><p>{text}</p>") }])
}

fn save(
    core: &Core,
    manifest: Value,
    files: Value,
    temporary: bool,
) -> Result<Value, desk_bridge::BridgeError> {
    let mut params = json!({ "manifest": manifest, "files": files, "scope": app_manage() });
    if temporary {
        params["temporary"] = json!(true);
    }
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
fn a_saved_app_lands_in_the_local_folder_and_is_installed_at_once() {
    let home = home("app-save-new");
    let core = desk(&home);
    let saved = save(
        &core,
        manifest("local.todo-list", "Todo"),
        page("one"),
        false,
    )
    .unwrap();
    assert_eq!(saved["app"]["id"], "local.todo-list");
    assert_eq!(saved["app"]["status"], "ready");
    assert!(saved["app"].get("temporary").is_none());
    let folder = apps_dir(&home).join("local.todo-list");
    assert!(folder.join("app.json").is_file());
    let text = fs::read_to_string(folder.join("index.html")).unwrap();
    assert!(text.contains("one"));
    let app = listed(&core, "local.todo-list").unwrap();
    assert_eq!(app["enabled"], true);
    assert_eq!(
        core.app_file("local.todo-list", "index.html").unwrap(),
        text.as_bytes()
    );
}

#[test]
fn a_second_save_is_a_new_version_of_the_same_app() {
    let home = home("app-save-update");
    let core = desk(&home);
    let first = save(
        &core,
        manifest("local.todo-list", "Todo"),
        page("one"),
        false,
    )
    .unwrap();
    let second = save(
        &core,
        manifest("local.todo-list", "Todo"),
        page("two"),
        false,
    )
    .unwrap();
    assert!(second["app"]["revision"].as_u64() > first["app"]["revision"].as_u64());
    let text = core.app_file("local.todo-list", "index.html").unwrap();
    assert!(String::from_utf8(text).unwrap().contains("two"));
}

#[test]
fn a_temporary_app_is_marked_kept_apart_and_kept_for_good_by_a_plain_save() {
    let home = home("app-save-temporary");
    let core = desk(&home);
    let made = save(
        &core,
        manifest("local.sketch-rain", "Rain"),
        page("rain"),
        true,
    )
    .unwrap();
    assert_eq!(made["app"]["temporary"], true);
    let short = apps_dir(&home).join(".temporary/local.sketch-rain");
    assert!(short.join("index.html").is_file());
    assert!(!apps_dir(&home).join("local.sketch-rain").exists());

    let kept = save(
        &core,
        manifest("local.sketch-rain", "Rain"),
        page("rain"),
        false,
    )
    .unwrap();
    assert!(kept["app"].get("temporary").is_none());
    assert!(!short.exists());
    assert!(
        apps_dir(&home)
            .join("local.sketch-rain/index.html")
            .is_file()
    );
    let again = save(
        &core,
        manifest("local.sketch-rain", "Rain"),
        page("x"),
        true,
    )
    .unwrap_err();
    assert_eq!(again.code, ErrorCode::InvalidParams);
}

#[test]
fn a_temporary_app_is_kept_for_good_without_its_files_given_again() {
    let home = home("app-save-keep");
    let core = desk(&home);
    save(
        &core,
        manifest("local.sketch-sun", "Sun"),
        page("sun"),
        true,
    )
    .unwrap();
    let params =
        json!({ "manifest": manifest("local.sketch-sun", "Sunshine"), "scope": app_manage() });
    let kept = call(&core, RUNTIME, "app.save", params).unwrap();
    assert_eq!(kept["app"]["manifest"]["name"], "Sunshine");
    assert!(kept["app"].get("temporary").is_none());
    let text = core.app_file("local.sketch-sun", "index.html").unwrap();
    assert!(String::from_utf8(text).unwrap().contains("sun"));
    // With nothing temporary to keep, the files are needed.
    let params = json!({ "manifest": manifest("local.none", "None"), "scope": app_manage() });
    let refused = call(&core, RUNTIME, "app.save", params).unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams);
}

#[test]
fn the_next_start_brings_back_young_temporary_apps_and_deletes_old_ones() {
    let home = home("app-save-start");
    {
        let core = desk(&home);
        save(
            &core,
            manifest("local.sketch-new", "New"),
            page("new"),
            true,
        )
        .unwrap();
        save(
            &core,
            manifest("local.sketch-old", "Old"),
            page("old"),
            true,
        )
        .unwrap();
    }
    let old = apps_dir(&home).join(".temporary/local.sketch-old");
    let long_ago = SystemTime::now() - Duration::from_secs(8 * 24 * 60 * 60);
    let file = fs::File::options()
        .write(true)
        .open(old.join("app.json"))
        .unwrap();
    file.set_modified(long_ago).unwrap();

    let core = desk(&home);
    core.install_market_apps();
    core.install_temporary_apps();
    assert_eq!(
        listed(&core, "local.sketch-new").unwrap()["temporary"],
        true
    );
    assert!(listed(&core, "local.sketch-old").is_none());
    assert!(!old.exists());
}

#[test]
fn app_save_takes_ui_apps_inside_local_only_and_never_one_held_from_elsewhere() {
    let home = home("app-save-refusals");
    let core = desk(&home);
    let other = save(&core, manifest("example.todo", "Todo"), page("x"), false).unwrap_err();
    assert_eq!(other.code, ErrorCode::InvalidParams);
    let mut view = manifest("local.board", "Board");
    view["kind"] = json!("view");
    assert!(save(&core, view, page("x"), false).is_err());
    let climbs = json!([{ "path": "../outside.js", "text": "x" }]);
    assert!(save(&core, manifest("local.climb", "Climb"), climbs, false).is_err());
    assert!(!home.join("data/outside.js").exists());
    let entryless = json!([{ "path": "other.html", "text": "x" }]);
    let missing = save(&core, manifest("local.no-entry", "None"), entryless, false).unwrap_err();
    assert_eq!(missing.code, ErrorCode::InvalidParams);

    // An app from a folder of its own (a dev folder) keeps its id.
    let dev = home.join("dev/local.mine");
    fs::create_dir_all(&dev).unwrap();
    fs::write(
        dev.join("app.json"),
        manifest("local.mine", "Mine").to_string(),
    )
    .unwrap();
    fs::write(dev.join("index.html"), "<p>mine</p>").unwrap();
    core.install_app(&dev, false);
    let held = save(&core, manifest("local.mine", "Mine"), page("x"), false).unwrap_err();
    assert_eq!(held.code, ErrorCode::AlreadyExists);
    assert_eq!(
        fs::read_to_string(dev.join("index.html")).unwrap(),
        "<p>mine</p>"
    );
}

#[test]
fn app_save_needs_app_manage() {
    let home = home("app-save-scope");
    let core = desk(&home);
    let params =
        json!({ "manifest": manifest("local.a", "A"), "files": page("a"), "scope": app_manage() });
    let refused = call(&core, "example.app", "app.save", params).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
}

#[test]
fn app_remove_takes_a_saved_app_and_its_folder() {
    let home = home("app-save-remove");
    let core = desk(&home);
    save(
        &core,
        manifest("local.todo-list", "Todo"),
        page("one"),
        false,
    )
    .unwrap();
    save(&core, manifest("local.sketch-a", "A"), page("a"), true).unwrap();
    for id in ["local.todo-list", "local.sketch-a"] {
        let params = json!({ "app": id, "scope": app_manage() });
        call(&core, RUNTIME, "app.remove", params).unwrap();
        assert!(listed(&core, id).is_none());
    }
    assert!(!apps_dir(&home).join("local.todo-list").exists());
    assert!(!apps_dir(&home).join(".temporary/local.sketch-a").exists());
}
