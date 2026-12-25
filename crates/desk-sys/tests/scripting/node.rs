//! The desk's app scripts run in Node against fake apps (`harness.mjs`), shared by the scripting
//! tests. Skipped where Node is not installed.
#![allow(dead_code)] // each test binary uses its own part

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};

use desk_sys::scripting::{Script, answer_of};
use serde_json::{Value, json};

fn folder(tag: &str) -> PathBuf {
    static RUNS: AtomicUsize = AtomicUsize::new(0);
    let run = RUNS.fetch_add(1, Ordering::SeqCst);
    let name = format!("desk-sys-node-{tag}-{}-{run}", std::process::id());
    let dir = std::env::temp_dir().join(name);
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

/// The script run in Node against `apps`, with `params`: what it answered, as the desk reads it,
/// and every change it made in the apps (the harness's `calls`). None where Node is not installed.
pub fn in_node_calls(
    script: &Script,
    apps: Value,
    params: Value,
) -> Option<(Result<Value, desk_sys::Error>, Vec<Value>)> {
    let dir = folder(script.id);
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
    let _ = std::fs::remove_dir_all(&dir);
    let Ok(ran) = ran else {
        eprintln!("node is not installed: the scripts are not run here");
        return None;
    };
    let said = String::from_utf8_lossy(&ran.stderr);
    assert!(ran.status.success(), "{said}");
    let calls: Vec<Value> = serde_json::from_str(said.trim()).unwrap_or_default();
    Some((answer_of(&ran.stdout), calls))
}

/// What the script answered; it must change nothing in the apps.
pub fn in_node(
    script: &Script,
    apps: Value,
    params: Value,
) -> Option<Result<Value, desk_sys::Error>> {
    let (answer, calls) = in_node_calls(script, apps, params)?;
    assert!(calls.is_empty(), "a read changed {calls:?}");
    Some(answer)
}
