//! What app.build refuses before anything starts, and what its folder never becomes (ADR 0952): an
//! id outside `local.`, an app app.save did not write, an empty prompt, a missing program and a seed
//! path that leaves the folder are refused; a complete app left in a build folder is no app, also
//! after a restart; and a build folder goes seven days after its build ended. Where nothing confines
//! a program no build starts: `confine_unavailable.rs`, whose binary answers as such a system
//! throughout. Unix only: the programs are shell scripts.
#![cfg(unix)]

#[path = "made/mod.rs"]
mod made;

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use desk_bridge::ErrorCode;
use desk_core::{Core, LocalAgents, LocalAgentsOptions};
use made::support::{NeverAsk, app_manage, call, grant, home, roots};
use serde_json::{Value, json};

const APP: &str = "local.weather";

/// The desk of `home`: its apps folder `<home>/data/apps`, the programs of `<home>/bin`.
fn desk(home: &Path) -> Core {
    let options = LocalAgentsOptions {
        home: home.to_path_buf(),
        claude_home: home.join(".claude"),
        codex_home: home.join(".codex"),
        app_data: None,
        data: None,
        path: None,
        extra_path: vec![home.join("bin")],
        app_path: Vec::new(),
    };
    let core = Core::new(roots(home))
        .with_prompter(NeverAsk)
        .with_app_store(home.join("data/apps.json"))
        .with_market_dir(home.join("data/apps"))
        .with_local_agents(LocalAgents::new(options));
    grant(&core, "desk", app_manage());
    core.install_market_apps();
    core.install_temporary_apps();
    core
}

fn claude(home: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let path = home.join("bin/claude");
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(&path, "#!/bin/sh\nexit 0\n").unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
}

fn build(core: &Core, app: &str, prompt: &str, more: Value) -> desk_bridge::BridgeError {
    let mut params = json!({ "app": app, "agent": "claude", "prompt": prompt,
        "scope": app_manage() });
    for (key, value) in more.as_object().unwrap() {
        params[key] = value.clone();
    }
    call(core, "desk", "app.build", params).expect_err("refused")
}

fn builds(home: &Path) -> PathBuf {
    home.join("data/builds")
}

#[test]
fn a_build_is_refused_before_it_starts_for_what_it_may_not_be() {
    let home = home("app-build-refused");
    let core = desk(&home);
    // No program anywhere the desk looks.
    let missing = build(&core, APP, "Build a weather app", json!({}));
    assert_eq!(missing.code, ErrorCode::Unsupported);
    assert!(
        missing.message.contains("Claude Code"),
        "{}",
        missing.message
    );
    claude(&home);
    for id in ["endue.weather", "weather", "local.Weather"] {
        let refused = build(&core, id, "Build a weather app", json!({}));
        assert_eq!(refused.code, ErrorCode::InvalidParams, "{id}");
    }
    let empty = build(&core, APP, "  \n", json!({}));
    assert_eq!(empty.code, ErrorCode::InvalidParams);
    // An app installed from anywhere but app.save keeps its id.
    let dir = home.join("dev/local.notes");
    fs::create_dir_all(&dir).unwrap();
    let manifest = json!({ "id": "local.notes", "name": "Notes", "version": "0.1.0", "kind": "ui",
        "entry": "index.html" });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    fs::write(dir.join("index.html"), "<p>notes</p>").unwrap();
    core.install_app(&dir, false);
    let elsewhere = build(&core, "local.notes", "Build notes", json!({}));
    assert_eq!(elsewhere.code, ErrorCode::InvalidParams);
    assert!(
        elsewhere.message.contains("elsewhere"),
        "{}",
        elsewhere.message
    );
    // Nothing was made for any of them.
    assert!(!builds(&home).join(APP).exists());
    assert!(!builds(&home).join("local.notes").exists());
}

#[test]
#[cfg(target_os = "macos")]
fn a_seed_path_that_leaves_the_folder_writes_nothing() {
    let home = home("app-build-seed");
    claude(&home);
    let core = desk(&home);
    for path in ["../app.json", "a/../../escape.txt"] {
        let seed = json!([{ "path": "index.html", "text": "ok" }, { "path": path, "text": "x" }]);
        let refused = build(&core, APP, "Build a weather app", json!({ "seed": seed }));
        assert_eq!(refused.code, ErrorCode::InvalidParams, "{path}");
        assert!(!builds(&home).join(APP).exists(), "{path}");
        assert!(!builds(&home).join("app.json").exists());
    }
}

fn app_in(dir: &Path, id: &str) {
    fs::create_dir_all(dir).unwrap();
    let manifest = json!({ "id": id, "name": "Built", "version": "0.1.0", "kind": "ui",
        "entry": "index.html", "surfaces": [{ "id": "main", "title": "Built", "placement": "center" }] });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    fs::write(dir.join("index.html"), "<p>built</p>").unwrap();
}

#[test]
fn a_complete_app_left_in_a_build_folder_is_no_app_also_after_a_restart() {
    let home = home("app-build-no-app");
    app_in(&builds(&home).join(APP), APP);
    app_in(&builds(&home).join(APP).join("current"), "local.current");
    app_in(&builds(&home).join("local.stray"), "local.stray");
    for _ in 0..2 {
        let core = desk(&home);
        let apps = call(&core, "desk", "app.list", json!({ "scope": app_manage() })).unwrap();
        let ids: Vec<&str> = apps["apps"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|a| a["id"].as_str())
            .collect();
        for id in [APP, "local.current", "local.stray"] {
            assert!(!ids.contains(&id), "{id} became an app: {ids:?}");
        }
    }
}

fn secs_ago(days: u64) -> u64 {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs();
    now - days * 24 * 60 * 60
}

fn record(home: &Path, app: &str, ended: u64) {
    let dir = builds(home).join(".records");
    fs::create_dir_all(&dir).unwrap();
    let record = json!({ "app": app, "agent": "codex", "runId": "run-9",
        "startedAt": "2026-12-01T00:00:00Z", "deadline": ended, "state": "done",
        "endedAt": "2026-12-01T00:10:00Z", "ended": ended });
    fs::write(dir.join(format!("{app}.json")), record.to_string()).unwrap();
    fs::create_dir_all(builds(home).join(app)).unwrap();
    fs::write(builds(home).join(app).join("index.html"), "<p>").unwrap();
}

#[test]
fn a_build_folder_goes_seven_days_after_its_build_ended_and_a_younger_one_stays() {
    let home = home("app-build-sweep");
    record(&home, "local.old", secs_ago(8));
    record(&home, "local.young", secs_ago(1));
    // A folder no record names goes once it is seven days old.
    let stray = builds(&home).join("local.stray");
    fs::create_dir_all(&stray).unwrap();
    let old = SystemTime::now() - Duration::from_secs(8 * 24 * 60 * 60);
    fs::File::open(&stray).unwrap().set_modified(old).unwrap();
    fs::create_dir_all(builds(&home).join("local.fresh")).unwrap();
    let core = desk(&home);
    assert!(!builds(&home).join("local.old").exists());
    assert!(!builds(&home).join(".records/local.old.json").exists());
    assert!(!stray.exists());
    assert!(builds(&home).join("local.young/index.html").exists());
    assert!(builds(&home).join("local.fresh").exists());
    let young = call(
        &core,
        "desk",
        "app.build.read",
        json!({ "app": "local.young", "scope": app_manage() }),
    )
    .unwrap();
    assert_eq!(young["state"], "done");
    assert_eq!(young["agent"], "codex");
    assert_eq!(young["files"][0]["text"], "<p>");
    let old = call(
        &core,
        "desk",
        "app.build.read",
        json!({ "app": "local.old", "scope": app_manage() }),
    );
    assert_eq!(old.unwrap_err().code, ErrorCode::NotFound);
}
