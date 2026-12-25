//! An app a coding agent builds (ADR 0952), with fake programs under the system sandbox: app.build
//! makes the build's folder beside the apps folder, puts the seed under `current/` and starts the
//! program there confined to it, with a minimal environment and its arguments for a build;
//! app.build.read answers how it stands and what it wrote, never through a link; one build runs at
//! a time, one past its time limit is stopped, `again` goes on in the kept folder, and
//! app.build.drop stops it and removes the folder. macOS only: Seatbelt is what confines here.
#![cfg(target_os = "macos")]

mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use desk_bridge::ErrorCode;
use desk_core::{Core, LocalAgents, LocalAgentsOptions};
use serde_json::{Value, json};
use support::*;

const APP: &str = "local.weather";
const OTHER: &str = "local.notes";

fn executable(path: &Path, script: &str) {
    use std::os::unix::fs::PermissionsExt;
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, script).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
}

fn until(why: &str, mut what: impl FnMut() -> bool) {
    let start = Instant::now();
    while !what() {
        assert!(start.elapsed() < Duration::from_secs(20), "{why}");
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// The desk of `home` with the programs of `home/bin`, letting a build run `limit`.
fn desk(home: &Path, limit: Duration) -> Core {
    let options = LocalAgentsOptions {
        home: home.to_path_buf(),
        claude_home: home.join(".claude"),
        codex_home: home.join(".codex"),
        app_data: None,
        data: Some(home.join("agents/data")),
        path: None,
        extra_path: vec![home.join("bin")],
        app_path: Vec::new(),
    };
    let core = Core::new(roots(home))
        .with_prompter(NeverAsk)
        .with_market_dir(data(home).join("apps"))
        .with_local_agents(LocalAgents::new(options))
        .with_build_limit(limit);
    grant(&core, "desk", app_manage());
    grant(&core, "desk", json!({ "permission": "agents:manage" }));
    core
}

/// The desk's own folder, where the app keeps its apps folder and so the builds folder.
fn data(home: &Path) -> PathBuf {
    home.join("Library/Application Support/ai.endue.desktop")
}

/// A Claude Code that answers once it ran `body` in its folder.
fn claude(home: &Path, body: &str) {
    let result = json!({ "type": "result", "subtype": "success", "result": "Built." });
    let script = format!("#!/bin/sh\n{body}\necho '{result}'\n");
    executable(&home.join("bin/claude"), &script);
}

fn build(
    core: &Core,
    app: &str,
    prompt: &str,
    more: Value,
) -> Result<Value, desk_bridge::BridgeError> {
    let mut params = json!({ "app": app, "agent": "claude", "prompt": prompt,
        "scope": app_manage() });
    for (key, value) in more.as_object().unwrap() {
        params[key] = value.clone();
    }
    call(core, "desk", "app.build", params)
}

fn read(core: &Core, app: &str) -> Value {
    let params = json!({ "app": app, "scope": app_manage() });
    call(core, "desk", "app.build.read", params).unwrap()
}

fn ended(core: &Core, app: &str) -> Value {
    until("the build ends", || read(core, app)["state"] != "running");
    read(core, app)
}

fn file<'a>(read: &'a Value, path: &str) -> Option<&'a str> {
    read["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["path"] == path)
        .and_then(|f| f["text"].as_str())
}

fn real(path: &Path) -> PathBuf {
    path.canonicalize().unwrap()
}

#[test]
fn a_build_runs_confined_in_its_own_folder_beside_the_apps_and_is_read_back() {
    let home = home("app-build");
    fs::write(home.join("secret.txt"), "the person's").unwrap();
    let desk_data = data(&home);
    fs::create_dir_all(&desk_data).unwrap();
    fs::write(desk_data.join("vault.json"), "{}").unwrap();
    let (secret, vault) = (home.join("secret.txt"), desk_data.join("vault.json"));
    claude(
        &home,
        &format!(
            r#"echo "$@" > args.txt
/usr/bin/env > env.txt
/usr/bin/mktemp > tmp.txt 2>/dev/null || echo refused > tmp.txt
/bin/zsh -c '/bin/cat <<E > here.txt
here
E' 2>/dev/null || echo refused > here.txt
/bin/cat current/index.html > seen.txt
if /bin/cat "{secret}" > /dev/null 2>&1; then echo read > home.txt; else echo refused > home.txt; fi
if /bin/cat "{vault}" > /dev/null 2>&1; then echo read > vault.txt; else echo refused > vault.txt; fi
if echo x > ../beside.txt 2>/dev/null; then echo wrote > beside.txt; else echo refused > beside.txt; fi
echo '{{"name":"Weather","description":"The weather today."}}' > make.json
echo '<main>Weather</main>' > index.html
/bin/ln -s "{secret}" script.js"#,
            secret = secret.display(),
            vault = vault.display(),
        ),
    );
    let core = desk(&home, Duration::from_secs(600));
    let seed = json!([{ "path": "index.html", "text": "<p>old</p>" }]);
    let started = build(&core, APP, "Build a weather app", json!({ "seed": seed })).unwrap();
    let folder = real(&data(&home).join("builds").join(APP));
    assert_eq!(started["folder"], folder.display().to_string());
    assert_eq!(started["run"]["cwd"], folder.display().to_string());
    assert_eq!(started["run"]["access"], "agent");
    let said = ended(&core, APP);
    assert_eq!(said["state"], "done", "{said}");
    assert_eq!(said["agent"], "claude");
    assert_eq!(said["runId"], started["run"]["runId"]);
    // What it was asked for is read from the top of its folder, never through a link.
    assert_eq!(file(&said, "index.html"), Some("<main>Weather</main>\n"));
    assert!(file(&said, "make.json").unwrap().contains("Weather"));
    assert!(file(&said, "script.js").is_none());
    assert_eq!(said["skipped"][0]["path"], "script.js");
    // It read the seed, and nothing of the person's or the desk's, and wrote nothing beside.
    let inside = |name: &str| fs::read_to_string(folder.join(name)).unwrap();
    assert_eq!(inside("seen.txt"), "<p>old</p>");
    assert_eq!(inside("home.txt").trim(), "refused");
    assert_eq!(inside("vault.txt").trim(), "refused");
    assert_eq!(inside("beside.txt").trim(), "refused");
    assert!(!data(&home).join("builds/beside.txt").exists());
    // Its arguments for a build, and none of the desk's variables but those it needs.
    let args = inside("args.txt");
    assert!(args.contains("--permission-mode acceptEdits"), "{args}");
    assert!(
        args.contains("--strict-mcp-config --setting-sources project"),
        "{args}"
    );
    let env = inside("env.txt");
    let keys: Vec<&str> = env.lines().filter_map(|l| l.split('=').next()).collect();
    // Its temporary files go in its own folder, so a shell's here-document and mktemp work.
    let tmp = folder.join(".tmp");
    assert!(
        env.lines()
            .any(|l| l == format!("TMPDIR={}", tmp.display())),
        "{env}"
    );
    assert!(
        inside("tmp.txt").starts_with(&tmp.display().to_string()),
        "{}",
        inside("tmp.txt")
    );
    assert_eq!(inside("here.txt"), "here\n");
    for kept in ["HOME", "PATH"] {
        assert!(keys.contains(&kept), "{env}");
    }
    for desk_only in ["CARGO_PKG_NAME", "CARGO_MANIFEST_DIR", "RUST_TEST_THREADS"] {
        assert!(
            !keys.contains(&desk_only),
            "{desk_only} reached the build: {env}"
        );
    }
    // It is an ordinary local agent run, listed with the others.
    let runs = call(
        &core,
        "desk",
        "agents.runs",
        json!({ "scope": { "permission": "agents:manage" } }),
    )
    .unwrap();
    assert!(
        runs["runs"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["runId"] == started["run"]["runId"])
    );
}

#[test]
fn one_build_runs_at_a_time_and_one_past_its_limit_is_stopped() {
    let home = home("app-build-limit");
    claude(&home, "/bin/sleep 30");
    let core = desk(&home, Duration::from_secs(1));
    build(&core, APP, "Build a weather app", json!({})).unwrap();
    let busy = build(&core, OTHER, "Build a notes app", json!({})).unwrap_err();
    assert_eq!(busy.code, ErrorCode::AlreadyExists);
    assert!(busy.message.contains(APP), "{}", busy.message);
    let said = ended(&core, APP);
    assert_eq!(said["state"], "timed-out", "{said}");
    // Once it stopped, the next may start.
    build(&core, OTHER, "Build a notes app", json!({})).unwrap();
    call(
        &core,
        "desk",
        "app.build.drop",
        json!({ "app": OTHER, "scope": app_manage() }),
    )
    .unwrap();
}

#[test]
fn again_goes_on_in_the_kept_folder_and_drop_stops_it_and_removes_the_folder() {
    let home = home("app-build-again");
    claude(
        &home,
        r#"if [ -f note.txt ]; then echo again >> note.txt; else echo first > note.txt; fi
case "$*" in *wait*) /bin/sleep 30 ;; esac"#,
    );
    let core = desk(&home, Duration::from_secs(600));
    let missing = build(&core, APP, "Go on", json!({ "again": true })).unwrap_err();
    assert_eq!(missing.code, ErrorCode::NotFound);
    build(&core, APP, "Build it", json!({})).unwrap();
    ended(&core, APP);
    let seed = json!([{ "path": "index.html", "text": "x" }]);
    let both = build(&core, APP, "Go on", json!({ "again": true, "seed": seed })).unwrap_err();
    assert_eq!(both.code, ErrorCode::InvalidParams);
    build(&core, APP, "Go on", json!({ "again": true })).unwrap();
    ended(&core, APP);
    let folder = data(&home).join("builds").join(APP);
    assert_eq!(
        fs::read_to_string(folder.join("note.txt")).unwrap(),
        "first\nagain\n"
    );
    // Without again, the folder starts empty.
    let started = build(&core, APP, "Build it and wait", json!({})).unwrap();
    until("the new build wrote", || folder.join("note.txt").exists());
    assert_eq!(
        fs::read_to_string(folder.join("note.txt")).unwrap(),
        "first\n"
    );
    let dropped = call(
        &core,
        "desk",
        "app.build.drop",
        json!({ "app": APP, "scope": app_manage() }),
    );
    assert_eq!(dropped.unwrap()["dropped"], true);
    assert!(!folder.exists());
    // The stop lands when the program has exited, a moment after the drop answers.
    let state = || {
        let runs = call(
            &core,
            "desk",
            "agents.runs",
            json!({ "scope": { "permission": "agents:manage" } }),
        )
        .unwrap();
        let run = runs["runs"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["runId"] == started["run"]["runId"])
            .cloned();
        run.unwrap()["state"].clone()
    };
    until("the dropped build's run is stopped", || {
        state() != "running"
    });
    assert_eq!(state(), "stopped");
    let gone = call(
        &core,
        "desk",
        "app.build.read",
        json!({ "app": APP, "scope": app_manage() }),
    );
    assert_eq!(gone.unwrap_err().code, ErrorCode::NotFound);
}
