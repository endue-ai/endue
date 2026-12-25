//! A run of agents.ask names its program's OS process id while it runs (#848): in the answer of
//! agents.ask, on its started step and in agents.runs. A run that ended or was stopped has none,
//! so a process id the OS gives away again is never taken for the run's. Fake programs write down
//! their own process id. Unix only: they are shell scripts.
#![cfg(unix)]

mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use desk_core::{Core, LocalAgents, LocalAgentsOptions};
use serde_json::{Value, json};
use support::*;

fn desk(home: &Path, bin: PathBuf) -> Core {
    let options = LocalAgentsOptions {
        home: home.to_path_buf(),
        claude_home: home.join(".claude"),
        codex_home: home.join(".codex"),
        app_data: None,
        data: None,
        path: None,
        extra_path: vec![bin],
        app_path: Vec::new(),
    };
    let core = Core::new(roots(home)).with_local_agents(LocalAgents::new(options));
    grant(&core, "desk", json!({ "permission": "agents:manage" }));
    core
}

fn agents(core: &Core, method: &str, mut params: Value) -> Value {
    params["scope"] = json!({ "permission": "agents:manage" });
    call(core, "desk", method, params).unwrap()
}

fn program(bin: &Path, name: &str, script: &str) {
    use std::os::unix::fs::PermissionsExt;
    fs::create_dir_all(bin).unwrap();
    let path = bin.join(name);
    fs::write(&path, script).unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
}

/// The process id a fake program wrote down, once its whole line is there.
fn written(path: &Path) -> u64 {
    let start = Instant::now();
    loop {
        let text = fs::read_to_string(path).unwrap_or_default();
        if let Some(line) = text.strip_suffix('\n') {
            return line.parse().unwrap();
        }
        let waited = start.elapsed() < Duration::from_secs(10);
        assert!(waited, "no process id in {}", path.display());
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// The one run agents.runs keeps of `agent`.
fn kept(core: &Core, agent: &str) -> Value {
    let runs = agents(core, "agents.runs", json!({ "agent": agent }));
    assert_eq!(runs["runs"].as_array().unwrap().len(), 1);
    runs["runs"][0].clone()
}

#[test]
fn a_run_carries_its_programs_pid_while_it_runs_and_none_once_it_ended() {
    let home = home("agents-pid");
    let bin = home.join("bin");
    let at = bin.display();
    let result = json!({ "type": "result", "subtype": "success", "result": "Done." });
    // It answers once the test says go. The run's PATH is only `bin`, so sleep goes by its path.
    let claude = format!(
        "#!/bin/sh\necho $$ > '{at}/claude.pid'\nwhile [ ! -e '{at}/go' ]; do /bin/sleep 0.05; done\necho '{result}'\n"
    );
    program(&bin, "claude", &claude);
    let codex = format!("#!/bin/sh\necho $$ > '{at}/codex.pid'\nexec /bin/sleep 30\n");
    program(&bin, "codex", &codex);
    let core = desk(&home, bin.clone());
    let deliveries = core.events().subscribe_addressed();

    let ask = json!({ "agent": "claude", "prompt": "Run the tests" });
    let started = agents(&core, "agents.ask", ask);
    let pid = written(&bin.join("claude.pid"));
    assert_eq!(started["run"]["state"], "running");
    assert_eq!(started["run"]["pid"], pid);
    let step = wait_for(&deliveries, "agents.run");
    assert_eq!(step.data()["kind"], "started");
    assert_eq!(step.data()["run"]["pid"], pid);
    assert_eq!(kept(&core, "claude")["pid"], pid);

    fs::write(bin.join("go"), "").unwrap();
    let end = wait_for(&deliveries, "agents.run");
    assert_eq!(end.data()["kind"], "done");
    assert!(end.data()["run"].get("pid").is_none(), "{:?}", end.data());
    let ended = kept(&core, "claude");
    assert_eq!(ended["state"], "done");
    assert!(ended.get("pid").is_none(), "{ended}");

    let ask = json!({ "agent": "codex", "prompt": "Rename the loader" });
    let started = agents(&core, "agents.ask", ask);
    let pid = written(&bin.join("codex.pid"));
    assert_eq!(started["run"]["pid"], pid);
    assert_eq!(kept(&core, "codex")["pid"], pid);
    let run_id = started["run"]["runId"].clone();
    // The stop's answer has no process id. Its program may take a while to end, and until then the
    // run is listed as it was, so nothing takes its session.
    let stopped = agents(&core, "agents.stop", json!({ "runId": run_id }));
    assert_eq!(stopped["run"]["state"], "stopped");
    assert!(stopped["run"].get("pid").is_none(), "{stopped}");
    let end = loop {
        let step = wait_for(&deliveries, "agents.run");
        if step.data()["kind"] != "started" {
            break step;
        }
    };
    assert_eq!(end.data()["kind"], "stopped");
    assert!(end.data()["run"].get("pid").is_none(), "{:?}", end.data());
    let ended = kept(&core, "codex");
    assert_eq!(ended["state"], "stopped");
    assert!(ended.get("pid").is_none(), "{ended}");
}
