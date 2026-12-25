//! Local agent runs in a test core: a Codex that works for half a minute, asked by the person or, by
//! the mail app, for a call of Eris's.

use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};

use desk_core::Core;
use serde_json::{Value, json};

use super::super::support::{call, grant};
use super::MAIL;

/// A folder with the `codex` the core finds.
pub fn slow_codex(home: &Path) -> PathBuf {
    use std::os::unix::fs::PermissionsExt;
    let bin = home.join("bin");
    fs::create_dir_all(&bin).unwrap();
    let codex = bin.join("codex");
    fs::write(&codex, "#!/bin/sh\nexec /bin/sleep 30\n").unwrap();
    fs::set_permissions(&codex, fs::Permissions::from_mode(0o755)).unwrap();
    bin
}

/// Let the mail app ask Codex for a call of Eris's. Her runs start wherever the tests run: the
/// person let her run the program unconfined (ADR 0691).
pub fn let_mail_ask(core: &Core) {
    grant(core, MAIL, json!({ "permission": "agents:manage" }));
    let free = json!({ "permission": "proc:spawn", "commands": ["codex"], "unconfined": true });
    grant(core, "agent:eris", free);
}

/// The run Codex starts for `caller`: its own, or the one Eris's `invocation` of its command asks.
pub fn ask_codex(core: &Core, caller: &str, invocation: Option<&Value>) -> Value {
    let mut ask = json!({ "agent": "codex", "prompt": "Rename the loader",
        "scope": { "permission": "agents:manage" } });
    if let Some(id) = invocation {
        ask["invocationId"] = id.clone();
    }
    call(core, caller, "agents.ask", ask).unwrap()["run"].clone()
}

/// How `run` stands, as agents.runs lists it.
pub fn state_of(core: &Core, run: &Value) -> String {
    let params = json!({ "scope": { "permission": "agents:manage" } });
    let runs = call(core, "desk", "agents.runs", params).unwrap()["runs"].clone();
    let mut runs = runs.as_array().unwrap().iter();
    let ours = runs.find(|r| r["runId"] == run["runId"]).unwrap();
    ours["state"].as_str().unwrap().to_owned()
}

/// Wait until `run` is listed as stopped: it is once its program ended.
pub fn until_stopped(core: &Core, run: &Value) {
    let start = Instant::now();
    while state_of(core, run) != "stopped" {
        assert!(start.elapsed() < Duration::from_secs(20), "{run} goes on");
        thread::sleep(Duration::from_millis(20));
    }
}

/// End `run`, so no program of a test outlives it.
pub fn end(core: &Core, run: &Value) {
    let params = json!({ "runId": run["runId"], "scope": { "permission": "agents:manage" } });
    call(core, "desk", "agents.stop", params).unwrap();
}
