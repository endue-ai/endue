//! Safe mode (ADR 0061): a start that runs only the desk's own policy apps, kind `policy` with an
//! id starting `desk.`. Every other app, libraries and the view apps included, is held off for
//! this run without touching apps.json; turning one on ends its hold.

mod support;

use std::fs;
use std::path::{Path, PathBuf};

use desk_core::{Core, SafeReason};
use serde_json::{Value, json};
use support::{app_manage, call, grant, home, roots};

fn repo_apps() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps")
}

fn listed(core: &Core) -> Vec<Value> {
    grant(core, "desk", app_manage());
    call(core, "desk", "app.list", json!({ "scope": app_manage() })).unwrap()["apps"]
        .as_array()
        .unwrap()
        .clone()
}

fn desk_policy(app: &Value) -> bool {
    app["manifest"]["kind"] == "policy"
        && app["id"].as_str().is_some_and(|id| id.starts_with("desk."))
}

#[test]
fn safe_mode_runs_only_the_desk_policy_apps() {
    let home = home("safe-mode");
    let store = home.join("data/apps.json");
    fs::create_dir_all(store.parent().unwrap()).unwrap();
    // The person turned desk.session off before: safe mode keeps that.
    let flags = r#"{ "enabled": { "desk.session": false } }"#;
    fs::write(&store, flags).unwrap();

    // What a normal start turns on, to compare.
    let normal = Core::new(roots(&home)).with_app_store(store.clone());
    normal.install_apps_in(&repo_apps(), true);
    let on_normally: Vec<String> = listed(&normal)
        .iter()
        .filter(|p| p["enabled"] == true && !desk_policy(p))
        .map(|p| p["id"].as_str().unwrap().to_owned())
        .collect();
    assert!(on_normally.iter().any(|id| id == "desk.palette"));
    assert!(on_normally.iter().any(|id| id == "endue.formats"));

    let core = Core::new(roots(&home))
        .with_app_store(store.clone())
        .with_safe_mode(SafeReason::Asked);
    core.install_apps_in(&repo_apps(), true);

    let apps = listed(&core);
    for app in &apps {
        let id = app["id"].as_str().unwrap();
        if desk_policy(app) {
            assert_eq!(
                app["enabled"],
                id != "desk.session",
                "{id}: a desk.* policy keeps the person's flag"
            );
        } else {
            assert_eq!(app["enabled"], false, "{id} is held off in safe mode");
        }
    }
    assert_eq!(
        fs::read_to_string(&store).unwrap(),
        flags,
        "apps.json is untouched"
    );

    let safe = core.safe_mode().expect("safe mode is on");
    assert_eq!(safe.reason, SafeReason::Asked);
    let mut held = safe.held_off.clone();
    held.sort();
    let mut expected = on_normally.clone();
    expected.sort();
    assert_eq!(held, expected, "held_off names the apps that were on");
    assert!(Core::new(roots(&home)).safe_mode().is_none());
}

#[test]
fn turning_an_app_on_in_safe_mode_ends_its_hold() {
    let home = home("safe-mode-on");
    let store = home.join("data/apps.json");
    let core = Core::new(roots(&home))
        .with_app_store(store.clone())
        .with_safe_mode(SafeReason::CrashLoop);
    core.install_apps_in(&repo_apps(), true);
    let palette = |core: &Core| {
        listed(core)
            .into_iter()
            .find(|p| p["id"] == "desk.palette")
            .unwrap()
    };
    assert_eq!(palette(&core)["enabled"], false);

    call(
        &core,
        "desk",
        "app.setEnabled",
        json!({ "app": "desk.palette", "enabled": true, "scope": app_manage() }),
    )
    .unwrap();

    assert_eq!(palette(&core)["enabled"], true, "on for this start");
    let flags: Value = serde_json::from_str(&fs::read_to_string(&store).unwrap()).unwrap();
    assert_eq!(flags["enabled"]["desk.palette"], true, "and remembered");
    assert_eq!(core.safe_mode().unwrap().reason, SafeReason::CrashLoop);
}
