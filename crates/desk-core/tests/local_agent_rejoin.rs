//! A run of agents.ask that outlived the desk (#1176, ADR 0580): its program writes to files of its
//! own in `<data>/agents/runs/`, so a core started again over the same data folder joins the run
//! while its program is alive, under the same id, and never starts it again. One whose program
//! ended while no core was there, or whose process id now names another process, is not joined.
//! Fake programs stand in for Claude Code. Unix only: they are shell scripts.
#![cfg(unix)]

mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

use desk_core::{Core, LocalAgents, LocalAgentsOptions};
use serde_json::{Value, json};
use support::*;

const SESSION: &str = "22222222-2222-4222-8222-222222222222";

fn desk(home: &Path) -> Core {
    let options = LocalAgentsOptions {
        home: home.to_path_buf(),
        claude_home: home.join(".claude"),
        codex_home: home.join(".codex"),
        app_data: None,
        data: Some(home.join("data").join("agents")),
        path: None,
        extra_path: vec![home.join("bin")],
        app_path: Vec::new(),
    };
    let core = Core::new(roots(home)).with_local_agents(LocalAgents::new(options));
    grant(&core, "desk", json!({ "permission": "agents:manage" }));
    core
}

fn agents(core: &Core, method: &str, mut params: Value) -> Result<Value, desk_bridge::BridgeError> {
    params["scope"] = json!({ "permission": "agents:manage" });
    call(core, "desk", method, params)
}

/// Where the desk keeps its runs' files.
fn kept(home: &Path) -> PathBuf {
    home.join("data").join("agents").join("runs")
}

/// The names of the files the desk keeps of its runs.
fn files(home: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(kept(home))
        .map(|entries| {
            entries
                .flatten()
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .collect()
        })
        .unwrap_or_default();
    names.sort();
    names
}

/// A fake Claude Code: it counts its starts, writes down its process id, says its session, and
/// answers once the test says go; asked to end, it writes `termed` first. The run's PATH is only
/// `bin`, so sleep goes by its path.
fn claude(home: &Path) -> PathBuf {
    use std::os::unix::fs::PermissionsExt;
    let bin = home.join("bin");
    fs::create_dir_all(&bin).unwrap();
    let at = bin.display();
    let init = json!({ "type": "system", "subtype": "init", "session_id": SESSION });
    let result = json!({ "type": "result", "subtype": "success", "result": "Two tests fail.", "session_id": SESSION });
    let script = format!(
        "#!/bin/sh\ntrap 'echo term > \"{at}/termed\"; exit 143' TERM\necho x >> '{at}/starts'\necho $$ > '{at}/claude.pid'\necho '{init}'\nwhile [ ! -e '{at}/go' ]; do /bin/sleep 0.05; done\necho '{result}'\n"
    );
    let path = bin.join("claude");
    fs::write(&path, script).unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
    bin
}

/// Wait until `what` holds, or fail saying `why`.
fn until(why: &str, mut what: impl FnMut() -> bool) {
    let start = Instant::now();
    while !what() {
        assert!(start.elapsed() < Duration::from_secs(15), "{why}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// The process id the fake program wrote down, once its whole line is there.
fn pid(bin: &Path) -> u64 {
    let mut pid = 0;
    until("the program never wrote its process id", || {
        let text = fs::read_to_string(bin.join("claude.pid")).unwrap_or_default();
        text.strip_suffix('\n')
            .and_then(|line| line.parse().ok())
            .map(|p| pid = p)
            .is_some()
    });
    pid
}

/// Whether a process with this id is there (a zombie counts).
fn alive(pid: u64) -> bool {
    Command::new("/bin/kill")
        .args(["-0", &pid.to_string()])
        .stderr(std::process::Stdio::null())
        .status()
        .is_ok_and(|s| s.success())
}

/// The runs agents.runs lists.
fn runs(core: &Core) -> Vec<Value> {
    let listed = agents(core, "agents.runs", json!({})).unwrap();
    listed["runs"].as_array().unwrap().clone()
}

/// Ask the fake Claude Code for work; the run's id once its program said its session.
fn ask(core: &Core, home: &Path) -> String {
    let ask = json!({ "agent": "claude", "prompt": "Run the tests", "cwd": "~" });
    let started = agents(core, "agents.ask", ask).unwrap();
    let id = started["run"]["runId"].as_str().unwrap().to_owned();
    until("the program never said its session", || {
        fs::read_to_string(kept(home).join(format!("{id}.out")))
            .is_ok_and(|out| out.contains(SESSION))
    });
    id
}

#[test]
fn a_run_keeps_its_output_in_a_file_of_its_own_while_it_runs() {
    let home = home("agents-rejoin-files");
    let bin = claude(&home);
    let core = desk(&home);
    let id = ask(&core, &home);

    assert_eq!(
        files(&home),
        [
            format!("{id}.err"),
            format!("{id}.json"),
            format!("{id}.out")
        ]
    );
    let record: Value =
        serde_json::from_slice(&fs::read(kept(&home).join(format!("{id}.json"))).unwrap()).unwrap();
    assert_eq!(record["run"]["runId"], id.as_str());
    assert_eq!(record["run"]["pid"], pid(&bin));

    fs::write(bin.join("go"), "").unwrap();
    until("the run never ended", || runs(&core)[0]["state"] == "done");
    assert_eq!(runs(&core)[0]["text"], "Two tests fail.");
    until("the run's files stayed", || files(&home).is_empty());
}

#[test]
fn a_run_that_outlived_the_desk_is_joined_at_the_next_start_and_never_started_twice() {
    let home = home("agents-rejoin-joined");
    let bin = claude(&home);
    let core = desk(&home);
    let id = ask(&core, &home);
    let pid = pid(&bin);
    drop(core);
    assert!(alive(pid), "the program ended with the desk");

    let core = desk(&home);
    let listed = runs(&core);
    assert_eq!(listed.len(), 1, "{listed:?}");
    assert_eq!(listed[0]["runId"], id.as_str());
    assert_eq!(listed[0]["state"], "running");
    assert_eq!(listed[0]["pid"], pid);
    assert_eq!(listed[0]["sessionId"], SESSION);

    fs::write(bin.join("go"), "").unwrap();
    until("the joined run never ended", || {
        runs(&core)[0]["state"] != "running"
    });
    let run = &runs(&core)[0];
    assert_eq!(run["state"], "done", "{run}");
    assert_eq!(run["text"], "Two tests fail.");
    assert!(run.get("pid").is_none(), "{run}");
    assert_eq!(fs::read_to_string(bin.join("starts")).unwrap(), "x\n");
    until("the run's files stayed", || files(&home).is_empty());
}

#[test]
fn a_run_whose_program_ended_while_the_desk_was_closed_is_not_joined() {
    let home = home("agents-rejoin-ended");
    let bin = claude(&home);
    let core = desk(&home);
    let id = ask(&core, &home);
    let pid = pid(&bin);
    drop(core);
    assert!(files(&home).contains(&format!("{id}.json")));
    Command::new("/bin/kill")
        .args(["-KILL", &pid.to_string()])
        .status()
        .unwrap();
    until("the program did not end", || !alive(pid));

    let core = desk(&home);
    assert_eq!(runs(&core), Vec::<Value>::new());
    assert_eq!(files(&home), Vec::<String>::new());
    assert_eq!(fs::read_to_string(bin.join("starts")).unwrap(), "x\n");
}

#[test]
fn a_kept_run_whose_process_id_names_another_process_is_not_joined() {
    let home = home("agents-rejoin-reused");
    let bin = claude(&home);
    let core = desk(&home);
    let id = ask(&core, &home);
    let pid = pid(&bin);
    drop(core);
    // The record now says the program started at another time: the process with its id is
    // another one, as when the OS gives the id away again.
    let path = kept(&home).join(format!("{id}.json"));
    let mut record: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    let start = record["start"].as_u64().unwrap();
    record["start"] = json!(start + 1);
    fs::write(&path, serde_json::to_vec(&record).unwrap()).unwrap();

    let core = desk(&home);
    assert_eq!(runs(&core), Vec::<Value>::new());
    assert!(
        agents(&core, "agents.stop", json!({ "runId": id })).is_err(),
        "a run that is not joined cannot be stopped"
    );
    assert!(alive(pid), "the other process was signalled");
    assert!(!bin.join("termed").exists());
    fs::write(bin.join("go"), "").unwrap();
    until("the program did not end", || !alive(pid));
}

#[test]
fn a_joined_run_is_stopped_as_any_run() {
    let home = home("agents-rejoin-stop");
    let bin = claude(&home);
    let core = desk(&home);
    let id = ask(&core, &home);
    let pid = pid(&bin);
    drop(core);

    let core = desk(&home);
    let stopped = agents(&core, "agents.stop", json!({ "runId": id })).unwrap();
    assert_eq!(stopped["run"]["state"], "stopped");
    assert!(stopped["run"].get("pid").is_none(), "{stopped}");
    until("the program was not asked to end", || {
        bin.join("termed").exists()
    });
    until("the program did not end", || !alive(pid));
    assert_eq!(runs(&core)[0]["state"], "stopped");
    until("the run's files stayed", || files(&home).is_empty());
}
