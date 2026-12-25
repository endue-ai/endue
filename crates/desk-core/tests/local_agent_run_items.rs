//! Every run of agents.ask is a run item (#868): under `desk.agents.local` with its `runId`, its
//! program as its agent, running then ended; it names its folder, the work tree's project and branch,
//! its session and access; it waits for an answer while its agent's question is open, and for the
//! reset when it ended on a known limit; its last step is written at most once a second; and
//! agent.cancel stops its program. Fake programs stand in for Claude Code and Codex. Unix only:
//! they are shell scripts.
#![cfg(unix)]

#[path = "fixtures/local-agents/kit.rs"]
mod kit;
#[path = "fixtures/local-agents/limits_kit.rs"]
mod limits_kit;
mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use desk_core::{Core, LocalAgents, LocalAgentsOptions};
use desk_index::{Index, ItemIndex};
use serde_json::{Value, json};
use support::*;

const SESSION: &str = "11111111-1111-4111-8111-111111111111";
const LOCAL: &str = "desk.agents.local";

fn options(home: &Path, bin: PathBuf) -> LocalAgentsOptions {
    let data = None;
    let extra_path = vec![bin];
    LocalAgentsOptions {
        data,
        extra_path,
        ..kit::options(home)
    }
}

/// A shared core over `home`'s agents, `bin` holding the fake programs, its runs kept as items.
fn desk_with(home: &Path, bin: PathBuf, change: impl FnOnce(Core) -> Core) -> Arc<Core> {
    let core = Core::new(roots(home)).with_local_agents(LocalAgents::new(options(home, bin)));
    let core = Arc::new(change(core));
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "agents:manage" }));
    grant(&core, "desk", manage());
    let read = json!({ "permission": "data:read", "kinds": ["run"] });
    grant(&core, "desk", read);
    core
}

fn desk(home: &Path, bin: PathBuf) -> Arc<Core> {
    let index = home.join("index.sqlite");
    desk_with(home, bin, |core| core.with_index_file(index))
}

fn agents(core: &Core, method: &str, mut params: Value) -> Value {
    params["scope"] = json!({ "permission": "agents:manage" });
    call(core, "desk", method, params).unwrap()
}

fn ask_with(core: &Core, params: Value) -> String {
    let started = agents(core, "agents.ask", params);
    started["run"]["runId"].as_str().unwrap().to_owned()
}

/// agents.ask of `agent` in `cwd`, read-only: the run's id.
fn ask(core: &Core, agent: &str, prompt: &str, cwd: &str) -> String {
    ask_with(
        core,
        json!({ "agent": agent, "prompt": prompt, "cwd": cwd }),
    )
}

fn program(bin: &Path, name: &str, script: &str) {
    use std::os::unix::fs::PermissionsExt;
    fs::create_dir_all(bin).unwrap();
    let path = bin.join(name);
    fs::write(&path, script).unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
}

/// A line of shell that waits until `gate` exists. The run's PATH is only `bin`, so sleep goes by
/// its path.
fn wait_for_gate(gate: &Path) -> String {
    let at = gate.display();
    format!("while [ ! -f '{at}' ]; do /bin/sleep 0.02; done\n")
}

fn items(core: &Core) -> Vec<Value> {
    let scope = json!({ "permission": "data:read", "kinds": ["run"] });
    let query = json!({ "kinds": ["run"], "sort": [{ "field": "startedAt", "dir": "asc" }] });
    let params = json!({ "query": query, "scope": scope });
    let page = call(core, "desk", "data.query", params).unwrap();
    page["items"].as_array().unwrap().clone()
}

/// The item of local run `id` once `ready` holds for it.
fn item_when(core: &Core, id: &str, ready: impl Fn(&Value) -> bool) -> Value {
    let start = Instant::now();
    loop {
        let found = items(core)
            .into_iter()
            .find(|i| i["id"] == id && i["source"]["connector"] == LOCAL);
        if let Some(item) = found.filter(|i| ready(i)) {
            return item;
        }
        let late = start.elapsed() > Duration::from_secs(10);
        assert!(!late, "{id} never got there: {:?}", items(core));
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn ended(item: &Value) -> bool {
    ["done", "failed", "cancelled"].contains(&item["state"].as_str().unwrap_or_default())
}

fn agent(core: &Core, id: &str) -> Value {
    let listed = call(core, "desk", "agent.list", json!({ "scope": manage() })).unwrap();
    let all = listed["agents"].as_array().unwrap().clone();
    all.into_iter()
        .find(|a| a["id"] == id)
        .unwrap_or_else(|| panic!("no agent {id}"))
}

/// Whether a run's result is Codex's limit message.
fn said_limit(item: &Value) -> bool {
    item["result"]
        .as_str()
        .is_some_and(|r| r.contains("hit your usage limit"))
}

fn said(text: &str) -> Value {
    json!({ "type": "assistant", "message": { "content": [{ "type": "text", "text": text }] } })
}

#[test]
fn a_work_request_is_a_run_item_from_start_to_end() {
    let home = home("run-items-start");
    let bin = home.join("bin");
    let gate = home.join("gate");
    let answer = "A".repeat(600);
    let result = json!({ "type": "result", "subtype": "success", "result": answer });
    let script = format!("#!/bin/sh\n{}echo '{result}'\n", wait_for_gate(&gate));
    program(&bin, "claude", &script);
    fs::create_dir_all(home.join("work")).unwrap();
    let core = desk(&home, bin);

    let prompt = "Which tests fail?\nLook at the upload ones first.";
    let id = ask(&core, "claude", prompt, "~/work");
    let running = item_when(&core, &id, |_| true);
    assert_eq!(
        running["source"],
        json!({ "connector": LOCAL, "instance": "default" })
    );
    assert_eq!(running["kind"], "run");
    assert_eq!(running["agent"], "claude");
    assert_eq!(running["title"], "Which tests fail?");
    assert_eq!(running["state"], "running");
    let claude = agent(&core, "claude");
    assert_eq!(
        (&claude["name"], &claude["source"]),
        (&json!("Claude Code"), &json!("local"))
    );
    assert_eq!(claude["state"], "working");

    fs::write(&gate, "").unwrap();
    let done = item_when(&core, &id, ended);
    assert_eq!(done["state"], "done");
    let result = done["result"].as_str().unwrap();
    assert_eq!(result.chars().count(), 500);
    assert!(result.ends_with('…'));
    assert!(done["endedAt"].is_string());
    assert_eq!(agent(&core, "claude")["state"], "idle");
    assert_eq!(items(&core).len(), 1, "one item for the run");
}

#[test]
fn a_run_in_a_work_tree_names_its_folder_project_branch_session_and_access() {
    let home = home("run-items-tree");
    let bin = home.join("bin");
    let init = json!({ "type": "system", "subtype": "init", "session_id": SESSION });
    let result = json!({ "type": "result", "subtype": "success", "result": "Done." });
    program(
        &bin,
        "claude",
        &format!("#!/bin/sh\necho '{init}'\necho '{result}'\n"),
    );
    let repo = home.join("work/api");
    fs::create_dir_all(repo.join(".git")).unwrap();
    fs::create_dir_all(repo.join("src")).unwrap();
    fs::write(repo.join(".git/HEAD"), "ref: refs/heads/feature-x\n").unwrap();
    let core = desk(&home, bin);

    let params = json!({ "agent": "claude", "prompt": "Tidy src", "cwd": "~/work/api/src", "access": "agent" });
    let id = ask_with(&core, params);
    let item = item_when(&core, &id, ended);
    assert_eq!(item["cwd"], repo.join("src").display().to_string());
    assert_eq!(item["project"], "api");
    assert_eq!(item["branch"], "feature-x");
    assert_eq!(item["session"], SESSION);
    assert_eq!(item["access"], "agent");
}

#[test]
fn a_run_outside_a_work_tree_carries_its_folder_alone() {
    let home = home("run-items-plain");
    let bin = home.join("bin");
    let result = json!({ "type": "result", "subtype": "success", "result": "Done." });
    program(&bin, "claude", &format!("#!/bin/sh\necho '{result}'\n"));
    fs::create_dir_all(home.join("plain")).unwrap();
    let core = desk(&home, bin);

    let id = ask(&core, "claude", "Look", "~/plain");
    let item = item_when(&core, &id, ended);
    assert_eq!(item["cwd"], home.join("plain").display().to_string());
    assert_eq!(item["access"], "read-only");
    for field in ["project", "branch", "session", "waitingFor", "shares"] {
        assert!(item.get(field).is_none(), "{field}: {item}");
    }
}

#[test]
fn a_question_makes_the_run_wait_for_an_answer_until_its_next_step() {
    let home = home("run-items-question");
    let bin = home.join("bin");
    let (first, second) = (home.join("gate-1"), home.join("gate-2"));
    let question = format!("Keep the old timeout? {}", "x".repeat(600));
    let asks = json!({ "type": "assistant", "message": { "content": [{ "type": "tool_use",
        "name": "AskUserQuestion", "input": { "questions": [{ "question": question,
        "header": "Timeout", "options": [{ "label": "Yes" }, { "label": "No" }] }] } }] } });
    let result = json!({ "type": "result", "subtype": "success", "result": "Kept it." });
    let script = format!(
        "#!/bin/sh\necho '{asks}'\n{}echo '{}'\n{}echo '{result}'\n",
        wait_for_gate(&first),
        said("Keeping the old timeout."),
        wait_for_gate(&second),
    );
    program(&bin, "claude", &script);
    fs::create_dir_all(home.join("work")).unwrap();
    let core = desk(&home, bin);

    let id = ask(&core, "claude", "Fix retries", "~/work");
    let waiting = item_when(&core, &id, |i| i["state"] == "waiting");
    assert_eq!(waiting["waitingFor"], "answer");
    let asked = waiting["question"].as_str().unwrap();
    assert!(asked.starts_with("Keep the old timeout?"));
    assert_eq!(asked.chars().count(), 500);
    assert_eq!(agent(&core, "claude")["state"], "waiting");

    fs::write(&first, "").unwrap();
    let going = item_when(&core, &id, |i| i["state"] == "running");
    assert!(going.get("waitingFor").is_none(), "{going}");
    assert!(going.get("question").is_none(), "{going}");
    fs::write(&second, "").unwrap();
    assert_eq!(item_when(&core, &id, ended)["state"], "done");
}

#[test]
fn a_run_that_ends_on_its_limit_waits_for_the_reset_only_when_the_reset_is_known() {
    let failed = json!({ "type": "turn.failed", "error": { "message":
        "You\u{2019}ve hit your usage limit. Upgrade to Pro or try again at 1:20 PM." } });
    let codex = format!("#!/bin/sh\necho '{failed}'\nexit 1\n");

    // The account's newest window names its reset: the run waits for it.
    let known = limits_kit::limits_home("run-items-limit");
    let bin = known.join("bin");
    program(&bin, "codex", &codex);
    program(
        &bin,
        "claude",
        "#!/bin/sh\necho 'The model is overloaded.' >&2\nexit 3\n",
    );
    fs::create_dir_all(known.join("work")).unwrap();
    let core = desk(&known, bin);
    let read = (0..200).any(|_| {
        let limits = agents(&core, "agents.limits", json!({ "agent": "codex" }));
        let windows = !limits["limits"][0]["windows"]
            .as_array()
            .unwrap()
            .is_empty();
        if !windows {
            std::thread::sleep(Duration::from_millis(50));
        }
        windows
    });
    assert!(read, "Codex's windows were never read");
    let id = ask(&core, "codex", "Review", "~/work");
    let item = item_when(&core, &id, ended);
    let runs = agents(&core, "agents.runs", json!({ "agent": "codex" }));
    let run = &runs["runs"][0];
    assert_eq!(item["state"], "failed");
    assert_eq!(item["waitingFor"], "limit");
    assert_eq!(item["resumesAt"], run["limit"]["resetsAt"]);
    assert_eq!(item["resumesAt"], "2026-11-05T13:20:00Z");
    assert!(said_limit(&item), "{item}");
    // A run that fails otherwise waits for nothing.
    let id = ask(&core, "claude", "Review", "~/work");
    let item = item_when(&core, &id, ended);
    assert_eq!(
        (&item["state"], &item["result"]),
        (&json!("failed"), &json!("The model is overloaded."))
    );
    assert!(item.get("waitingFor").is_none(), "{item}");

    // No reset on record: failed with its text, and no waitingFor.
    let unknown = home("run-items-limit-unknown");
    let bin = unknown.join("bin");
    program(&bin, "codex", &codex);
    fs::create_dir_all(unknown.join("work")).unwrap();
    let core = desk(&unknown, bin);
    let id = ask(&core, "codex", "Review", "~/work");
    let item = item_when(&core, &id, ended);
    assert_eq!(item["state"], "failed");
    assert!(said_limit(&item), "{item}");
    for field in ["waitingFor", "resumesAt"] {
        assert!(item.get(field).is_none(), "{field}: {item}");
    }
}

#[test]
fn a_hundred_steps_in_one_second_write_active_at_once() {
    let home = home("run-items-steps");
    let bin = home.join("bin");
    let mut script = "#!/bin/sh\n".to_owned();
    for n in 0..100 {
        script.push_str(&format!("echo '{}'\n", said(&format!("Step {n}."))));
    }
    let result = json!({ "type": "result", "subtype": "success", "result": "All done." });
    script.push_str(&format!("echo '{result}'\n"));
    program(&bin, "claude", &script);
    fs::create_dir_all(home.join("work")).unwrap();
    let counting = Arc::new(Counting::new(
        Index::open(home.join("index.sqlite")).unwrap(),
        LOCAL,
    ));
    let clock = Arc::new(Creeping(Mutex::new(limits_kit::on_the_day(9, 0))));
    let index = Arc::clone(&counting) as Arc<dyn ItemIndex>;
    let core = desk_with(&home, bin, |core| core.with_index(index).with_clock(clock));

    let id = ask(&core, "claude", "Count", "~/work");
    let done = item_when(&core, &id, ended);
    let writes = counting.writes.load(Ordering::SeqCst);
    assert!(
        (2..=3).contains(&writes),
        "{writes} writes for a start, 100 steps and an end"
    );
    assert_eq!(done["state"], "done");
    assert_eq!(done["activeAt"], done["endedAt"]);
    assert!(
        done["activeAt"].as_str() > done["startedAt"].as_str(),
        "{done}"
    );
}

#[test]
fn stopping_a_local_run_from_the_registry_ends_its_program() {
    let home = home("run-items-stop");
    let bin = home.join("bin");
    program(
        &bin,
        "claude",
        &format!(
            "#!/bin/sh\necho '{}'\nexec /bin/sleep 30\n",
            said("Working.")
        ),
    );
    fs::create_dir_all(home.join("work")).unwrap();
    let core = desk(&home, bin);

    let id = ask(&core, "claude", "Wait", "~/work");
    item_when(&core, &id, |i| i["state"] == "running");
    // The same id without the source is a command run of the core's, and there is none.
    let bare = json!({ "runId": id, "scope": manage() });
    let missing = call(&core, "desk", "agent.cancel", bare).unwrap_err();
    assert_eq!(serde_json::to_value(missing.code).unwrap(), "not_found");

    let source = json!({ "connector": LOCAL, "instance": "default" });
    let cancel = json!({ "runId": id, "source": source, "scope": manage() });
    let answered = call(&core, "desk", "agent.cancel", cancel.clone()).unwrap();
    assert_eq!(answered, json!({ "cancelled": true }));
    assert_eq!(item_when(&core, &id, ended)["state"], "cancelled");
    let runs = agents(&core, "agents.runs", json!({}));
    assert_eq!(runs["runs"][0]["state"], "stopped");
    assert!(runs["runs"][0].get("pid").is_none());
    assert_eq!(
        call(&core, "desk", "agent.cancel", cancel).unwrap(),
        json!({ "cancelled": false })
    );
}
