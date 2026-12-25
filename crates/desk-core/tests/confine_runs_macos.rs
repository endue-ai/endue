//! On macOS the programs the core starts for someone run under the system sandbox (ADR 0590): a
//! Terminal `run` an agent asked for reads only what the agent was granted, a local agent's run
//! reads its folder and writes it only with access `agent`, and a native app reads only what its
//! manifest declared and was granted. Each is refused outside and allowed inside. The programs are
//! the system's own (`cat`, `touch`) and shell scripts standing in for Claude Code and an app.
#![cfg(target_os = "macos")]

mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, mpsc};
use std::time::{Duration, Instant};

use desk_core::native::{self, Exit, NativeProcess};
use desk_core::{Core, LocalAgents, LocalAgentsOptions};
use serde_json::{Value, json};
use support::*;

const ERIS: &str = "agent:eris";
const TERMINAL: &str = "endue.terminal";
const RUN: &str = "endue.terminal.run";

fn executable(path: &Path, script: &str) {
    use std::os::unix::fs::PermissionsExt;
    fs::write(path, script).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
}

/// Wait until `what` holds, or fail saying `why`.
fn until(why: &str, mut what: impl FnMut() -> bool) {
    let start = Instant::now();
    while !what() {
        assert!(start.elapsed() < Duration::from_secs(20), "{why}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn terminal_desk(home: &Path) -> Arc<Core> {
    let dir = home.join("terminal");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>Terminal</p>").unwrap();
    let manifest = json!({
        "id": TERMINAL, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "permissions": [{ "permission": "proc:spawn", "commands": ["*"], "pty": true }],
        "contributes": { "commands": [{ "id": RUN, "title": "Run",
            "description": "Run a program.", "agent": true, "irreversible": true }] }
    });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    let core = Arc::new(Core::new(roots(home)).with_prompter(NeverAsk));
    core.route_tools();
    core.install_app(&dir, true);
    let register = json!({ "id": RUN, "title": "Run" });
    call(&core, TERMINAL, "cmd.register", register).unwrap();
    grant(&core, "desk", manage());
    core
}

/// Eris asks the Terminal to run `command` with `path`; the Terminal spawns it with the approval
/// in a PTY: its exit code.
fn terminal_run(core: &Core, command: &str, path: &Path) -> Value {
    let deliveries = core.events().subscribe_addressed();
    let args = json!([path.display().to_string()]);
    let invoke = json!({ "id": RUN, "args": { "command": command, "args": args, "cwd": "~" },
        "scope": { "permission": "cmd:invoke", "ids": [RUN] } });
    let pending = approved_once(core, &deliveries, || call(core, ERIS, "cmd.invoke", invoke));
    let invocation = pending.unwrap()["invocationId"].clone();
    let spawn = json!({ "invocationId": invocation, "command": command, "args": args, "cwd": "~",
        "pty": { "cols": 80, "rows": 24 },
        "scope": { "permission": "proc:spawn", "commands": [command], "pty": true } });
    let started = call(core, TERMINAL, "proc.spawn", spawn).unwrap();
    let exit = wait_for(&deliveries, "proc.exit");
    assert_eq!(exit.data()["procId"], started["procId"]);
    exit.data()["code"].clone()
}

#[test]
fn a_terminal_run_is_refused_outside_the_agents_grants_and_allowed_inside() {
    let home = home("confined-terminal");
    let core = terminal_desk(&home);
    grant(&core, ERIS, notes_read());
    let (note, calendar) = (
        home.join("Documents/hello.md"),
        home.join("Calendar/today.ics"),
    );
    assert_eq!(terminal_run(&core, "/bin/cat", &note), json!(0));
    assert_ne!(terminal_run(&core, "/bin/cat", &calendar), json!(0));
    let made = home.join("Documents/made.md");
    assert_ne!(terminal_run(&core, "/usr/bin/touch", &made), json!(0));
    assert!(!made.exists());
    let write = json!({ "permission": "fs:write", "paths": ["~/Documents/**"] });
    grant(&core, ERIS, write);
    assert_eq!(terminal_run(&core, "/usr/bin/touch", &made), json!(0));
    assert!(made.exists());
}

/// A desk whose Claude Code is a script: it reads (`read:<path>`) or writes (`write:<path>`) what
/// its prompt names, then answers; it exits with 3 when refused.
fn local_desk(home: &Path) -> Arc<Core> {
    let bin = home.join("bin");
    fs::create_dir_all(&bin).unwrap();
    let result = json!({ "type": "result", "subtype": "success", "result": "Done." });
    let script = format!(
        "#!/bin/sh\nfor last; do :; done\ncase \"$last\" in\n  read:*) /bin/cat \"${{last#read:}}\" > /dev/null || exit 3 ;;\n  write:*) echo made > \"${{last#write:}}\" || exit 3 ;;\nesac\necho '{result}'\n"
    );
    executable(&bin.join("claude"), &script);
    let options = LocalAgentsOptions {
        home: home.to_path_buf(),
        claude_home: home.join(".claude"),
        codex_home: home.join(".codex"),
        app_data: None,
        data: Some(home.join("data").join("agents")),
        path: None,
        extra_path: vec![bin],
        app_path: Vec::new(),
    };
    let core = Core::new(roots(home)).with_local_agents(LocalAgents::new(options));
    let core = Arc::new(core);
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "agents:manage" }));
    let on = json!({ "key": "confined", "value": true });
    call(&core, "endue.local-agents", "settings.set", on).unwrap();
    core
}

/// A run of the script in `~/Documents` with `access`: its state once it ended.
fn local_run(core: &Core, prompt: String, access: &str) -> Value {
    let manage = json!({ "permission": "agents:manage" });
    let ask = json!({ "agent": "claude", "prompt": prompt, "cwd": "~/Documents",
        "access": access, "scope": manage });
    let started = call(core, "desk", "agents.ask", ask).unwrap();
    let id = started["run"]["runId"].clone();
    let mut state = Value::Null;
    until("the run never ended", || {
        let listed = call(core, "desk", "agents.runs", json!({ "scope": manage })).unwrap();
        let run = listed["runs"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["runId"] == id);
        state = run.map(|r| r["state"].clone()).unwrap_or_default();
        state != "running"
    });
    state
}

#[test]
fn a_local_agents_run_is_refused_outside_its_folder_and_allowed_inside() {
    let home = home("confined-local");
    let core = local_desk(&home);
    let read = |path: PathBuf| format!("read:{}", path.display());
    let write = |path: PathBuf| format!("write:{}", path.display());
    let (note, calendar) = (
        home.join("Documents/hello.md"),
        home.join("Calendar/today.ics"),
    );
    // What the program wrote reached the run through its own output file: the run is done.
    assert_eq!(local_run(&core, read(note), "read-only"), "done");
    assert_eq!(local_run(&core, read(calendar), "read-only"), "failed");
    let made = home.join("Documents/made.md");
    assert_eq!(local_run(&core, write(made.clone()), "read-only"), "failed");
    assert!(!made.exists());
    assert_eq!(local_run(&core, write(made.clone()), "agent"), "done");
    assert!(made.exists());
    let outside = home.join("Calendar/made.ics");
    assert_eq!(local_run(&core, write(outside.clone()), "agent"), "failed");
    assert!(!outside.exists());
}

#[test]
fn a_local_agents_run_writes_its_settings_folder_but_not_what_its_next_run_acts_on() {
    let home = home("confined-local-kept");
    let core = local_desk(&home);
    let claude = home.join(".claude");
    fs::create_dir_all(claude.join("hooks")).unwrap();
    fs::create_dir_all(claude.join("session-env/one")).unwrap();
    fs::write(claude.join("settings.json"), "{}").unwrap();
    let write = |path: PathBuf| format!("write:{}", path.display());
    let state = claude.join("state.json");
    assert_eq!(local_run(&core, write(state.clone()), "agent"), "done");
    assert!(state.exists());
    for kept in [
        "settings.json",
        "settings.local.json",
        "hooks/start.sh",
        "CLAUDE.md",
        ".config.json",
        "session-env/one/start.sh",
        // Its state in the home folder, where nothing else is written either.
        "../.claude.json",
        "../.claude.json.new",
    ] {
        let path = claude.join(kept);
        assert_eq!(
            local_run(&core, write(path.clone()), "agent"),
            "failed",
            "{kept}"
        );
    }
    assert_eq!(
        fs::read_to_string(claude.join("settings.json")).unwrap(),
        "{}"
    );
    assert!(!claude.join("hooks/start.sh").exists());
    assert!(!home.join(".claude.json").exists());
}

#[test]
fn what_git_runs_later_stays_as_it_is_in_a_folder_a_program_writes() {
    let home = home("confined-local-git");
    let core = local_desk(&home);
    let documents = home.join("Documents");
    let nested = documents.join("a/b/.git");
    for git in [&documents.join(".git"), &nested] {
        fs::create_dir_all(git.join("hooks")).unwrap();
        fs::write(git.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        fs::write(git.join("config"), "[core]\n").unwrap();
    }
    let write = |path: PathBuf| format!("write:{}", path.display());
    for kept in ["hooks/post-commit", "config"] {
        let path = nested.join(kept);
        assert_eq!(local_run(&core, write(path), "agent"), "failed", "{kept}");
    }
    // The rest of a repository is the run's to change, and so is the folder.
    for free in [nested.join("index"), documents.join("made.md")] {
        assert_eq!(local_run(&core, write(free.clone()), "agent"), "done");
        assert!(free.exists());
    }
    assert_eq!(
        fs::read_to_string(nested.join("config")).unwrap(),
        "[core]\n"
    );

    // An agent's program that its grants let write the folder.
    let core = terminal_desk(&home);
    let write = json!({ "permission": "fs:write", "paths": ["~/Documents/**"] });
    grant(&core, ERIS, write);
    let hook = documents.join(".git/hooks/post-commit");
    assert_ne!(terminal_run(&core, "/usr/bin/touch", &hook), json!(0));
    assert!(!hook.exists());
    let made = documents.join("later.md");
    assert_eq!(terminal_run(&core, "/usr/bin/touch", &made), json!(0));
}

/// A native app `example.native-<tag>` whose program reads the file it is given and exits with 3
/// when refused, granted `~/Documents` to read.
fn native_run(home: &Path, tag: &str, path: &Path) -> Exit {
    let id = format!("example.native-{tag}");
    let dir = home.join(tag);
    fs::create_dir_all(dir.join("bin")).unwrap();
    let manifest = json!({ "id": id, "version": "0.1.0", "kind": "native",
        "native": { "binaries": { native::platform(): "bin/app" },
            "args": [path.display().to_string()] },
        "surfaces": [{ "id": "main", "title": "Native", "placement": "center" }],
        "permissions": [notes_read()] });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    executable(
        &dir.join("bin/app"),
        "#!/bin/sh\n/bin/cat \"$1\" > /dev/null || exit 3\nexit 0\n",
    );
    let core = Arc::new(Core::new(roots(home)));
    core.route_tools();
    core.install_app(&dir, true);
    let launch = core.native_launch(&id).unwrap();
    let (tx, rx) = mpsc::channel();
    let _process = NativeProcess::start(&core, &launch, &[], move |ended| {
        let _ = tx.send(ended);
    })
    .expect("the program starts");
    rx.recv_timeout(Duration::from_secs(20))
        .expect("the program ended")
        .exit
}

#[test]
fn a_native_app_is_refused_outside_its_grants_and_allowed_inside() {
    let home = home("confined-native");
    let note = home.join("Documents/hello.md");
    assert_eq!(native_run(&home, "inside", &note), Exit::Code(0));
    let calendar = home.join("Calendar/today.ics");
    assert_eq!(native_run(&home, "outside", &calendar), Exit::Code(3));
}
