//! An observed run names the desk terminal tab that holds its program (#869): a session whose
//! program runs under a pseudo-terminal that `endue.terminal` spawned carries `open` with that app
//! and the tab's process; one whose program runs elsewhere carries none. The program is a copy of
//! this test binary named `claude`, which sleeps in its `child` role, in the session's folder: macOS
//! ends a copy of a system program such as `/bin/sleep` as it starts. Unix only: it reads the OS
//! process table.
#![cfg(any(target_os = "linux", target_os = "macos"))]

#[path = "fixtures/local-agents/kit.rs"]
mod kit;
mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;

use desk_core::{Core, LocalAgents, UsageProbe};
use serde_json::{Value, json};
use support::*;

const TERMINAL: &str = "endue.terminal";
const ROLE: &str = "DESK_CORE_TEST_CHILD";
const A: &str = "5b1c2d3e-0f1a-4b2c-9d3e-00000000000a";
const B: &str = "5b1c2d3e-0f1a-4b2c-9d3e-00000000000b";

/// The program: this test binary again, sleeping while its run is looked for.
#[test]
fn watch_open_child() {
    if std::env::var(ROLE).as_deref() == Ok("sleep") {
        std::thread::sleep(std::time::Duration::from_secs(30));
        std::process::exit(0);
    }
}

/// How the program is started: only its `child` test, in its sleeping role.
const CHILD: [&str; 3] = ["watch_open_child", "--nocapture", "--test-threads=1"];

fn session(home: &Path, id: &str, cwd: &Path) -> PathBuf {
    let folder = home.join(".claude/projects/-work");
    fs::create_dir_all(&folder).unwrap();
    let path = folder.join(format!("{id}.jsonl"));
    let line = json!({ "type": "user", "timestamp": "2026-11-04T10:00:00Z",
        "cwd": cwd.display().to_string(), "message": { "role": "user", "content": "Go" } });
    fs::write(&path, format!("{line}\n")).unwrap();
    path
}

fn runs(core: &Core) -> Vec<Value> {
    let scope = json!({ "permission": "data:read", "kinds": ["run"] });
    let query = json!({ "kinds": ["run"], "sources": ["desk.agents.observed"] });
    let page = call(
        core,
        "desk",
        "data.query",
        json!({ "query": query, "scope": scope }),
    )
    .unwrap();
    page["items"].as_array().unwrap().clone()
}

#[test]
fn a_session_under_a_desk_terminal_names_its_tab_in_open() {
    use std::os::unix::fs::PermissionsExt;
    let home = home("watch-open");
    let program = home.join("bin/claude");
    fs::create_dir_all(home.join("bin")).unwrap();
    fs::copy(std::env::current_exe().unwrap(), &program).unwrap();
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
    let (a, b) = (home.join("work/a"), home.join("work/b"));
    fs::create_dir_all(&a).unwrap();
    fs::create_dir_all(&b).unwrap();

    let probe = UsageProbe {
        hand_ticks: true,
        ..UsageProbe::default()
    };
    let agents = LocalAgents::new(kit::options(&home)).with_probe(probe);
    let index = home.join("index.sqlite");
    let core = Core::new(roots(&home))
        .with_local_agents(agents)
        .with_index_file(index);
    let core = Arc::new(core);
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "agents:manage" }));
    grant(
        &core,
        "desk",
        json!({ "permission": "data:read", "kinds": ["run"] }),
    );
    let command = program.display().to_string();
    let scope = json!({ "permission": "proc:spawn", "commands": [command], "pty": true });
    grant(&core, TERMINAL, scope.clone());
    let spawn = json!({ "command": command, "args": CHILD, "cwd": a.display().to_string(),
        "env": { ROLE: "sleep" }, "pty": { "cols": 80, "rows": 24 }, "scope": scope });
    let tab = call(&core, TERMINAL, "proc.spawn", spawn).unwrap();
    let mut outside = Command::new(&program)
        .args(CHILD)
        .env(ROLE, "sleep")
        .current_dir(&b)
        .stdin(Stdio::null())
        .spawn()
        .unwrap();

    session(&home, A, &a);
    session(&home, B, &b);
    let scope = json!({ "permission": "agents:manage" });
    call(&core, "desk", "agents.list", json!({ "scope": scope })).unwrap();
    let all = runs(&core);
    let _ = outside.kill();
    let _ = outside.wait();
    // The copy is as large as this binary: it goes with the test.
    let _ = fs::remove_file(&program);

    let of = |id: &str| all.iter().find(|r| r["session"] == id).cloned().unwrap();
    let open = &of(A)["open"];
    assert_eq!(open["app"], TERMINAL, "{all:#?}");
    assert_eq!(open["process"], tab["procId"]);
    assert!(of(B).get("open").is_none(), "{all:#?}");
}
