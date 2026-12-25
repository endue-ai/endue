//! Work requests to the agent programs on this computer (ADR 0110): agents.ask runs the program
//! once, read-only unless asked otherwise, in the folder it names, and reports each step as
//! agents.run to the holders of agents:manage; agents.stop ends a run, and a program that fails
//! says why. Fake programs stand in for Claude Code and Codex. Unix only: they are shell scripts.
#![cfg(unix)]

#[path = "fixtures/local-agents/kit.rs"]
mod kit;
#[path = "fixtures/local-agents/limits_kit.rs"]
mod limits_kit;
mod support;

use std::fs;
use std::path::{Path, PathBuf};

use desk_core::{Core, LocalAgents, LocalAgentsOptions};
use serde_json::{Value, json};
use support::*;

const SESSION: &str = "11111111-1111-4111-8111-111111111111";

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

fn agents(core: &Core, method: &str, mut params: Value) -> Result<Value, desk_bridge::BridgeError> {
    params["scope"] = json!({ "permission": "agents:manage" });
    call(core, "desk", method, params)
}

fn program(bin: &Path, name: &str, script: &str) {
    use std::os::unix::fs::PermissionsExt;
    fs::create_dir_all(bin).unwrap();
    let path = bin.join(name);
    fs::write(&path, script).unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
}

#[test]
fn a_work_request_runs_the_program_read_only_and_reports_each_step() {
    let home = home("agents-ask");
    let bin = home.join("bin");
    let init = json!({ "type": "system", "subtype": "init", "session_id": SESSION });
    let said = json!({ "type": "assistant", "message": { "content": [
        { "type": "text", "text": "Running the tests." },
        { "type": "tool_use", "name": "Bash", "input": { "command": "pnpm test" } }] } });
    let result = json!({ "type": "result", "subtype": "success", "result": "Two tests fail.", "session_id": SESSION });
    let at = bin.display();
    let script = format!(
        "#!/bin/sh\nprintf '%s\\n' \"$@\" > '{at}/args.txt'\npwd > '{at}/cwd.txt'\necho '{init}'\necho '{said}'\necho '{result}'\n"
    );
    program(&bin, "claude", &script);
    let work = home.join("work");
    fs::create_dir_all(&work).unwrap();
    let core = desk(&home, bin.clone());
    let listed = agents(&core, "agents.list", json!({})).unwrap();
    assert_eq!(
        listed["agents"][0]["program"],
        bin.join("claude").display().to_string()
    );
    let deliveries = core.events().subscribe_addressed();

    let ask = json!({ "agent": "claude", "prompt": "-run the tests", "sessionId": SESSION, "cwd": "~/work" });
    let started = agents(&core, "agents.ask", ask).unwrap();
    let run_id = started["run"]["runId"].as_str().unwrap().to_owned();
    assert_eq!(started["run"]["state"], "running");
    assert_eq!(started["run"]["access"], "read-only");
    assert_eq!(started["run"]["caller"], "desk");

    let mut kinds = Vec::new();
    let end = loop {
        let step = wait_for(&deliveries, "agents.run");
        assert!(step.is_for("desk"));
        assert_eq!(step.data()["runId"], run_id.as_str());
        let kind = step.data()["kind"].as_str().unwrap().to_owned();
        kinds.push(kind.clone());
        if kind != "started" && kind != "text" && kind != "tool" {
            break step;
        }
    };
    let run = &end.data()["run"];
    assert_eq!(kinds, ["started", "text", "tool", "done"], "{run}");
    assert_eq!(run["state"], "done");
    assert_eq!(run["text"], "Two tests fail.");
    assert_eq!(run["tools"], 1);
    assert_eq!(run["sessionId"], SESSION);
    assert!(run["endedAt"].is_string());

    let args = fs::read_to_string(bin.join("args.txt")).unwrap();
    let args: Vec<&str> = args.lines().collect();
    assert_eq!(
        args,
        [
            "-p",
            "--output-format",
            "stream-json",
            "--verbose",
            "--permission-mode",
            "plan",
            "--resume",
            SESSION,
            " -run the tests"
        ]
    );
    let cwd = fs::read_to_string(bin.join("cwd.txt")).unwrap();
    assert_eq!(
        fs::canonicalize(cwd.trim()).unwrap(),
        fs::canonicalize(&work).unwrap()
    );

    let runs = agents(&core, "agents.runs", json!({ "agent": "claude" })).unwrap();
    assert_eq!(runs["runs"][0]["state"], "done");
    assert_eq!(
        agents(&core, "agents.runs", json!({ "agent": "codex" })).unwrap()["runs"],
        json!([])
    );
    let ended = agents(&core, "agents.stop", json!({ "runId": run_id })).unwrap_err();
    assert_eq!(serde_json::to_value(ended.code).unwrap(), "not_found");
}

#[test]
fn a_run_that_is_stopped_ends_stopped_and_one_that_fails_says_why() {
    let home = home("agents-stop");
    let bin = home.join("bin");
    // The run's PATH is only `bin`, so the program names sleep by its path.
    program(&bin, "codex", "#!/bin/sh\nexec /bin/sleep 30\n");
    program(
        &bin,
        "claude",
        "#!/bin/sh\necho 'quota reached' >&2\nexit 3\n",
    );
    let core = desk(&home, bin);
    let deliveries = core.events().subscribe_addressed();

    let ask = json!({
        "agent": "codex", "prompt": "Rename the loader", "access": "agent", "sessionId": SESSION,
    });
    let started = agents(&core, "agents.ask", ask.clone()).unwrap();
    let duplicate = agents(&core, "agents.ask", ask).unwrap_err();
    assert_eq!(duplicate.code, desk_bridge::ErrorCode::AlreadyExists);
    let run_id = started["run"]["runId"].as_str().unwrap().to_owned();
    assert_eq!(started["run"]["access"], "agent");
    // Still going a moment later: a program that cannot start would have ended by now.
    std::thread::sleep(std::time::Duration::from_millis(300));
    let going = agents(&core, "agents.runs", json!({ "agent": "codex" })).unwrap();
    assert_eq!(going["runs"][0]["state"], "running");
    let stopped = agents(&core, "agents.stop", json!({ "runId": run_id })).unwrap();
    assert_eq!(stopped["run"]["state"], "stopped");
    let end = loop {
        let step = wait_for(&deliveries, "agents.run");
        if step.data()["kind"] != "started" {
            break step;
        }
    };
    assert_eq!(end.data()["kind"], "stopped");
    assert_eq!(end.data()["run"]["state"], "stopped");

    agents(
        &core,
        "agents.ask",
        json!({ "agent": "claude", "prompt": "hi" }),
    )
    .unwrap();
    let end = loop {
        let step = wait_for(&deliveries, "agents.run");
        if step.data()["kind"] != "started" {
            break step;
        }
    };
    assert_eq!(end.data()["kind"], "failed");
    assert_eq!(end.data()["run"]["error"], "quota reached");
}

#[test]
fn an_agents_ask_runs_read_only_in_a_folder_it_names() {
    let home = home("agents-ask-agent");
    let bin = home.join("bin");
    program(&bin, "claude", "#!/bin/sh\necho '{}'\n");
    fs::create_dir_all(home.join("work")).unwrap();
    let core = desk(&home, bin);
    grant(
        &core,
        "agent:mira",
        json!({ "permission": "agents:manage" }),
    );
    if desk_confine::availability() == desk_confine::Availability::None {
        // Where nothing confines, mira's run starts only once the person let it run unconfined
        // (ADR 0691); this test is about the access and the folder, so that answer is given.
        let unconfined = json!({ "permission": "proc:spawn", "commands": ["claude"],
            "unconfined": true });
        grant(&core, "agent:mira", unconfined);
    }
    let ask = |params: Value| {
        let mut params = params;
        params["scope"] = json!({ "permission": "agents:manage" });
        call(&core, "agent:mira", "agents.ask", params)
    };
    let changes =
        json!({ "agent": "claude", "prompt": "fix it", "cwd": "~/work", "access": "agent" });
    let refused = ask(changes).unwrap_err();
    assert_eq!(refused.code, desk_bridge::ErrorCode::PermissionDenied);
    let anywhere = ask(json!({ "agent": "claude", "prompt": "what is here?" })).unwrap_err();
    assert_eq!(anywhere.code, desk_bridge::ErrorCode::InvalidParams);
    let named = ask(json!({ "agent": "claude", "prompt": "what is here?", "cwd": "~/work" }));
    assert_eq!(named.unwrap()["run"]["access"], "read-only");
}

#[test]
fn a_program_that_reads_its_input_to_the_end_still_runs() {
    let home = home("agents-input");
    let bin = home.join("bin");
    let started = json!({ "type": "thread.started", "thread_id": SESSION });
    // As Codex does with an input that is a pipe: read it to its end, then start.
    program(
        &bin,
        "codex",
        &format!("#!/bin/sh\n/bin/cat > /dev/null\necho '{started}'\n"),
    );
    let core = desk(&home, bin);
    let deliveries = core.events().subscribe_addressed();
    agents(
        &core,
        "agents.ask",
        json!({ "agent": "codex", "prompt": "hello" }),
    )
    .unwrap();
    assert_eq!(
        wait_for(&deliveries, "agents.run").data()["kind"],
        "started"
    );
    let end = wait_for(&deliveries, "agents.run");
    assert_eq!(end.data()["kind"], "done");
    assert_eq!(end.data()["run"]["sessionId"], SESSION);
}

#[test]
fn a_busy_codex_session_can_be_forked_with_the_same_image() {
    const FORK: &str = "22222222-2222-4222-8222-222222222222";
    let home = home("codex-busy");
    let bin = home.join("bin");
    let image = home.join("screen, detail.png");
    fs::write(&image, b"fixture image").unwrap();
    let started = json!({ "type": "thread.started", "thread_id": FORK });
    let args = home.join("args.txt");
    program(
        &bin,
        "codex",
        &format!(
            r#"#!/bin/sh
printf '%s\n' "$@" > '{}'
case " $* " in
    *" resume "*) echo "thread-store conflict: thread {SESSION} already has an active writer" >&2; exit 1 ;;
esac
for arg in "$@"; do
    case "$arg" in
        --image=*) test "$(/bin/cat "${{arg#--image=}}")" = 'fixture image' || exit 2 ;;
    esac
done
echo '{started}'
"#,
            args.display()
        ),
    );
    let core = desk(&home, bin);
    let deliveries = core.events().subscribe_addressed();
    let mut ask = json!({
        "agent": "codex",
        "prompt": "-review this image",
        "sessionId": SESSION,
        "images": [image.display().to_string()],
    });
    agents(&core, "agents.ask", ask.clone()).unwrap();
    wait_for(&deliveries, "agents.run");
    let failed = wait_for(&deliveries, "agents.run");
    assert_eq!(failed.data()["kind"], "failed");
    assert_eq!(failed.data()["run"]["sessionBusy"], true);
    assert_eq!(failed.data()["run"]["sessionId"], SESSION);

    ask["fork"] = json!(true);
    let forked = agents(&core, "agents.ask", ask).unwrap();
    assert!(forked["run"]["sessionId"].is_null());
    wait_for(&deliveries, "agents.run");
    let done = wait_for(&deliveries, "agents.run");
    assert_eq!(done.data()["kind"], "done");
    assert_eq!(done.data()["run"]["sessionId"], FORK);
    let argv = fs::read_to_string(args).unwrap();
    let words: Vec<_> = argv.lines().collect();
    assert_eq!(
        &words[..7],
        [
            "exec",
            "--json",
            "--skip-git-repo-check",
            "--sandbox",
            "read-only",
            "fork",
            SESSION
        ]
    );
    let alias = words[7].strip_prefix("--image=").unwrap();
    assert!(!alias.contains(','));
    assert!(!Path::new(alias).exists());
    assert_eq!(&words[8..], ["--", " -review this image"]);
}

/// The run that ended, once it has.
fn ended(deliveries: &std::sync::mpsc::Receiver<desk_core::Delivery>, run_id: &str) -> Value {
    loop {
        let step = wait_for(deliveries, "agents.run");
        let kind = step.data()["kind"].as_str().unwrap_or_default().to_owned();
        if step.data()["runId"] == run_id && ["done", "failed", "stopped"].contains(&kind.as_str())
        {
            return step.data()["run"].clone();
        }
    }
}

#[test]
fn a_run_that_ends_on_the_programs_limit_message_says_so_with_the_reset_time() {
    let home = limits_kit::limits_home("agents-limit");
    let bin = home.join("bin");
    let started = json!({ "type": "thread.started", "thread_id": SESSION });
    let failed = json!({ "type": "turn.failed", "error": { "message":
        "You\u{2019}ve hit your usage limit. Upgrade to Pro or try again at 1:20 PM." } });
    program(
        &bin,
        "codex",
        &format!("#!/bin/sh\necho '{started}'\necho '{failed}'\nexit 1\n"),
    );
    program(
        &bin,
        "claude",
        "#!/bin/sh\necho 'The model is overloaded.' >&2\nexit 3\n",
    );
    fs::create_dir_all(home.join("work")).unwrap();
    let core = desk(&home, bin);
    // The account's windows are read before the run, as they are while the desk runs.
    let mut read = false;
    for _ in 0..200 {
        let limits = agents(&core, "agents.limits", json!({ "agent": "codex" })).unwrap();
        if !limits["limits"][0]["windows"]
            .as_array()
            .unwrap()
            .is_empty()
        {
            read = true;
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    assert!(read, "Codex's windows were never read");
    let deliveries = core.events().subscribe_addressed();

    let ask = json!({ "agent": "codex", "prompt": "Review the open changes", "cwd": "~/work" });
    let run = agents(&core, "agents.ask", ask).unwrap();
    let run = ended(&deliveries, run["run"]["runId"].as_str().unwrap());
    assert_eq!(run["state"], "failed");
    assert!(
        run["error"]
            .as_str()
            .unwrap()
            .contains("hit your usage limit"),
        "{run}"
    );
    assert_eq!(
        run["limit"],
        json!({ "window": "primary", "resetsAt": "2026-11-05T13:20:00Z" })
    );

    let ask = json!({ "agent": "claude", "prompt": "Review the open changes", "cwd": "~/work" });
    let run = agents(&core, "agents.ask", ask).unwrap();
    let run = ended(&deliveries, run["run"]["runId"].as_str().unwrap());
    assert_eq!(run["state"], "failed");
    assert_eq!(run["error"], "The model is overloaded.");
    assert!(run.get("limit").is_none(), "{run}");
}
