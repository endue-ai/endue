//! Acceptance tests of #1497 (ADR 0761): the desk's own scripts for macOS apps, run by osascript
//! with the script and its params as arguments, answering JSON, within a time limit, stopped at
//! once; osascript's own failures read by their Apple Event number. A stand-in program takes
//! osascript's place, so the runs are checked on every Unix; the scripts themselves run in Node
//! against fake apps (`tests/scripting/harness.mjs`), skipped where Node is not installed.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use desk_sys::ErrorCode;
use desk_sys::scripting::fake::FakeScripting;
use desk_sys::scripting::osascript::Osascript;
use desk_sys::scripting::{
    App, Consent, MAX_OUTPUT, SAFARI_TABS, Script, Scripting, Stop, answer_of, failure_of, os,
    run_args,
};
use serde_json::{Value, json};

fn temp(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("desk-sys-scripting-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn a_script_runs_as_javascript_with_its_params_as_the_one_argument() {
    let args = run_args(&SAFARI_TABS, &json!({ "limit": 3 }));
    assert_eq!(args[..3], ["-l", "JavaScript", "-e"]);
    assert!(
        args[3].contains("function run(argv)"),
        "the prelude comes first"
    );
    assert!(args[3].contains("function main(params)"), "then the script");
    assert_eq!(args[4], r#"{"limit":3}"#);
    assert_eq!(args.len(), 5);
    assert_eq!(SAFARI_TABS.app, App::Safari);
    const { assert!(!SAFARI_TABS.writes) };
    assert_eq!(App::Safari.bundle(), "com.apple.Safari");
}

#[test]
fn an_answer_is_ok_or_a_failure_by_its_code() {
    assert_eq!(
        answer_of(br#"{"ok":{"tabs":[]}}"#).unwrap(),
        json!({ "tabs": [] })
    );
    let failed = |code: &str| {
        let printed = json!({ "error": { "code": code, "message": "why" } }).to_string();
        answer_of(printed.as_bytes()).unwrap_err()
    };
    assert_eq!(failed("denied").code, ErrorCode::PermissionDenied);
    assert_eq!(failed("not-asked").code, ErrorCode::PermissionDenied);
    assert_eq!(failed("not-running").code, ErrorCode::NotFound);
    assert_eq!(failed("not-found").code, ErrorCode::NotFound);
    assert_eq!(failed("invalid").code, ErrorCode::InvalidParams);
    assert_eq!(failed("timeout").code, ErrorCode::Timeout);
    assert_eq!(failed("failed").code, ErrorCode::IoError);
    assert_eq!(failed("failed").message, "why");
    let not_json = answer_of(b"Safari got an error").unwrap_err();
    assert_eq!(not_json.code, ErrorCode::IoError);
    let long = vec![b'a'; MAX_OUTPUT + 1];
    assert!(answer_of(&long).unwrap_err().message.contains("more than"));
}

#[test]
fn osascripts_own_failure_is_read_by_its_number() {
    let said = "\nexecution error: Error: Not authorized to send Apple events to Mail. (-1743)\n";
    let denied = failure_of(said);
    assert_eq!(denied.code, ErrorCode::PermissionDenied);
    assert!(
        denied.message.contains("Not authorized"),
        "{}",
        denied.message
    );
    let closed = failure_of("execution error: Error: Application isn't running. (-600)");
    assert_eq!(closed.code, ErrorCode::NotFound);
    let gone = failure_of("execution error: Error: Application can't be found. (-2700)");
    assert_eq!(gone.code, ErrorCode::NotFound);
    let other = failure_of("execution error: Error: something (-10000)");
    assert_eq!(other.code, ErrorCode::IoError);
    assert_eq!(failure_of("").code, ErrorCode::IoError);
}

#[test]
fn off_macos_there_are_no_apps_to_script() {
    assert_eq!(os().is_some(), cfg!(target_os = "macos"));
}

/// A stand-in for osascript: a shell script with `body`.
#[cfg(unix)]
fn stand_in(dir: &Path, body: &str) -> Osascript {
    use std::os::unix::fs::PermissionsExt;
    let path = dir.join("osascript");
    std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    Osascript { program: path }
}

#[cfg(unix)]
#[test]
fn a_run_answers_what_the_script_printed() {
    let dir = temp("printed");
    // $5 is the params: the fifth argument after -l JavaScript -e <source>.
    let runner = stand_in(
        &dir,
        r#"printf '{"ok":{"params":%s,"lang":"%s"}}' "$5" "$2""#,
    );
    let answer = runner.run(&SAFARI_TABS, &json!({ "limit": 2 }), &Stop::new());
    assert_eq!(
        answer.unwrap(),
        json!({ "params": { "limit": 2 }, "lang": "JavaScript" })
    );
    let refused = stand_in(
        &dir,
        "echo 'execution error: Error: Not authorized to send Apple events to Safari. (-1743)' >&2\nexit 1",
    );
    let error = refused
        .run(&SAFARI_TABS, &json!({}), &Stop::new())
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::PermissionDenied);
    let long = stand_in(&dir, "head -c 1100000 /dev/zero | tr '\\0' 'a'");
    let error = long
        .run(&SAFARI_TABS, &json!({}), &Stop::new())
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::IoError);
    assert!(error.message.contains("more than"), "{}", error.message);
}

#[cfg(unix)]
#[test]
fn a_run_ends_at_its_limit_or_its_stop() {
    let dir = temp("limits");
    let slow = stand_in(&dir, "sleep 5");
    let quick: Script = SAFARI_TABS.limited(Duration::from_millis(300));
    let start = Instant::now();
    let error = slow.run(&quick, &json!({}), &Stop::new()).unwrap_err();
    assert_eq!(error.code, ErrorCode::Timeout);
    assert!(start.elapsed() < Duration::from_secs(3));

    let stop = Stop::new();
    let raiser = stop.clone();
    let start = Instant::now();
    let raising = thread::spawn(move || {
        thread::sleep(Duration::from_millis(200));
        raiser.raise();
    });
    let error = slow.run(&SAFARI_TABS, &json!({}), &stop).unwrap_err();
    raising.join().unwrap();
    assert_eq!(error.code, ErrorCode::Cancelled);
    assert!(start.elapsed() < Duration::from_secs(3));
    // Raised before it starts: it never starts.
    let error = slow.run(&SAFARI_TABS, &json!({}), &stop).unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
}

#[test]
fn the_fake_asks_once_and_runs_only_what_macos_allows() {
    let fake = FakeScripting::new()
        .with_consent(App::Safari, Consent::NotAsked)
        .answering(&SAFARI_TABS, json!({ "tabs": [] }));
    assert_eq!(fake.consent(App::Safari, false).unwrap(), Consent::NotAsked);
    let refused = fake.run(&SAFARI_TABS, &json!({}), &Stop::new());
    assert_eq!(refused.unwrap_err().code, ErrorCode::PermissionDenied);
    assert_eq!(fake.consent(App::Safari, true).unwrap(), Consent::Granted);
    assert_eq!(fake.asked(), 1);
    assert_eq!(fake.consent(App::Safari, true).unwrap(), Consent::Granted);
    assert_eq!(fake.asked(), 1, "asked once");
    let answer = fake.run(&SAFARI_TABS, &json!({ "limit": 1 }), &Stop::new());
    assert_eq!(answer.unwrap(), json!({ "tabs": [] }));
    assert_eq!(fake.runs().len(), 1);
    assert_eq!(fake.runs()[0].params, json!({ "limit": 1 }));
    let held = Arc::new(FakeScripting::new().holds(&SAFARI_TABS));
    let stop = Stop::new();
    let running = {
        let (held, stop) = (held.clone(), stop.clone());
        thread::spawn(move || held.run(&SAFARI_TABS, &json!({}), &stop))
    };
    while held.running() == 0 {
        thread::sleep(Duration::from_millis(5));
    }
    stop.raise();
    let ended = running.join().unwrap().unwrap_err();
    assert_eq!(ended.code, ErrorCode::Cancelled);
}

/// The script run in Node against `apps`, with `params`: what it answered, as the desk reads it.
/// None where Node is not installed.
fn in_node(script: &Script, apps: Value, params: Value) -> Option<Result<Value, desk_sys::Error>> {
    static RUNS: AtomicUsize = AtomicUsize::new(0);
    let run = RUNS.fetch_add(1, Ordering::SeqCst);
    let dir = temp(&format!("node-{}-{run}", script.id));
    let (source, fixture) = (dir.join("script.js"), dir.join("fixture.json"));
    std::fs::write(&source, script.source()).unwrap();
    std::fs::write(&fixture, json!({ "apps": apps }).to_string()).unwrap();
    let harness = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/scripting/harness.mjs");
    let ran = Command::new("node")
        .arg(harness)
        .arg(&source)
        .arg(&fixture)
        .arg(params.to_string())
        .output();
    let Ok(ran) = ran else {
        eprintln!("node is not installed: the scripts are not run here");
        return None;
    };
    assert!(
        ran.status.success(),
        "{}",
        String::from_utf8_lossy(&ran.stderr)
    );
    Some(answer_of(&ran.stdout))
}

fn safari(windows: Value) -> Value {
    json!({ "com.apple.Safari": { "running": true, "windows": windows } })
}

fn tab(index: u64, name: &str, url: Option<&str>) -> Value {
    json!({ "index": index, "name": name, "url": url })
}

#[test]
fn safaris_tabs_are_listed_front_window_first() {
    let windows = json!([
        { "tabs": [tab(1, "Mail", Some("https://mail.example")), tab(2, "Docs", Some("https://docs.example"))],
          "currentTab": { "index": 2 } },
        { "tabs": { "$error": -1728 }, "currentTab": { "$error": -1728 } },
        { "tabs": [tab(1, "Blank", None)], "currentTab": { "index": 1 } }
    ]);
    let Some(answer) = in_node(&SAFARI_TABS, safari(windows.clone()), json!({})) else {
        return;
    };
    let answer = answer.unwrap();
    let tabs = answer["tabs"].as_array().unwrap();
    assert_eq!(tabs.len(), 3, "{answer}");
    assert_eq!(
        tabs[1],
        json!({ "window": 1, "tab": 2, "title": "Docs", "url": "https://docs.example",
            "current": true, "front": true })
    );
    assert_eq!(tabs[0]["front"], false);
    assert_eq!(tabs[2]["window"], 3);
    assert_eq!(tabs[2]["current"], true);
    assert_eq!(tabs[2]["front"], false);
    assert_eq!(tabs[2]["url"], "", "a blank tab has no URL");
    assert_eq!(answer["more"], 0);

    let limited = in_node(&SAFARI_TABS, safari(windows), json!({ "limit": 1 }));
    let limited = limited.unwrap().unwrap();
    assert_eq!(limited["tabs"].as_array().unwrap().len(), 1);
    assert_eq!(limited["more"], 2);
}

#[test]
fn a_closed_or_missing_safari_is_not_opened() {
    let closed = json!({ "com.apple.Safari": { "running": false, "windows": { "$error": -600 } } });
    let Some(answer) = in_node(&SAFARI_TABS, closed, json!({})) else {
        return;
    };
    let error = answer.unwrap_err();
    assert_eq!(error.code, ErrorCode::NotFound);
    assert_eq!(error.message, "Safari is not open");
    let missing = in_node(&SAFARI_TABS, json!({}), json!({})).unwrap();
    assert_eq!(missing.unwrap_err().code, ErrorCode::NotFound);
    let bad = in_node(&SAFARI_TABS, safari(json!([])), json!({ "limit": "many" })).unwrap();
    assert_eq!(bad.unwrap_err().code, ErrorCode::InvalidParams);
}
