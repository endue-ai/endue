//! app.processes (ADR 0464) through `Core::handle`: perm:manage reads the desk's own processes,
//! the desk's first, and a program an app started is a `program` with that app; no command line
//! comes back. The test binary is the desk here, and its child program is the binary again
//! (`DESK_CORE_TEST_CHILD`).
#![cfg(unix)]

mod support;

use std::io::Write as _;
use std::time::{Duration, Instant};

use desk_bridge::ErrorCode;
use desk_core::Core;
use serde_json::{Value, json};
use support::{call, grant, home, manage, roots};

const ROLE: &str = "DESK_CORE_TEST_CHILD";
const TERM: &str = "example.term";

/// The child program: says it is ready, then waits to be ended.
#[test]
fn app_processes_child() {
    if std::env::var(ROLE).as_deref() != Ok("sleep") {
        return;
    }
    println!("ready");
    std::io::stdout().flush().unwrap();
    std::thread::sleep(Duration::from_secs(60));
}

fn processes(core: &Core) -> Vec<Value> {
    let listed = call(core, "desk", "app.processes", json!({ "scope": manage() })).unwrap();
    listed["processes"].as_array().unwrap().clone()
}

#[test]
fn the_desk_and_a_program_an_app_started_are_listed_without_their_command_lines() {
    let core = Core::new(roots(&home("processes")));
    let refused = call(&core, "desk", "app.processes", json!({ "scope": manage() })).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    grant(&core, "desk", manage());

    let program = std::env::current_exe().unwrap().display().to_string();
    let scope = json!({ "permission": "proc:spawn", "commands": [program] });
    grant(&core, TERM, scope.clone());
    let params = json!({ "command": program, "scope": scope, "env": { ROLE: "sleep" },
        "args": ["app_processes_child", "--nocapture", "--test-threads=1", "secret-word"] });
    let started = call(&core, TERM, "proc.spawn", params).unwrap();
    let pid = started["pid"].as_u64().unwrap();

    let deadline = Instant::now() + Duration::from_secs(30);
    let listed = loop {
        let listed = processes(&core);
        if listed.iter().any(|p| p["pid"] == pid) || Instant::now() > deadline {
            break listed;
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let desk = &listed[0];
    assert_eq!(desk["pid"], u64::from(std::process::id()));
    assert_eq!(desk["kind"], "desk");
    assert!(desk["rssBytes"].as_u64().unwrap() > 0, "{desk}");
    let child = listed
        .iter()
        .find(|p| p["pid"] == pid)
        .expect("the program is listed");
    assert_eq!(child["kind"], "program");
    assert_eq!(child["startedBy"], TERM);
    assert_eq!(child["parentPid"], desk["pid"]);
    assert!(!json!(listed).to_string().contains("secret-word"));

    let kill = json!({ "procId": started["procId"], "scope": { "permission": "proc:spawn", "commands": [program] } });
    call(&core, TERM, "proc.kill", kill).unwrap();
}
