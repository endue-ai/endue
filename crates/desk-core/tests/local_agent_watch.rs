//! Sessions people start themselves are runs on the board (#869): once the desk asks for its
//! agents, appended session records move a run under `desk.agents.observed` through running,
//! waiting and done; the run names its session's folder, project, branch and title; a session the
//! desk started is one run; work taken up again after done is a second run; and the desk never
//! stops one. File events and the minute's check are driven through the core's seams on an
//! injected clock, so nothing here sleeps on the watch.

#[path = "fixtures/local-agents/kit.rs"]
mod kit;
mod support;

use std::fs;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};

use desk_core::{Core, LocalAgents, LocalAgentsOptions, UsageProbe, UsageReads};
use serde_json::{Value, json};
use support::*;

const S: &str = "5b1c2d3e-0f1a-4b2c-9d3e-4f5a6b7c8d9e";
const OBSERVED: &str = "desk.agents.observed";
/// 2026-11-04T10:00:00Z.
const T0: u64 = 1_793_786_400;

struct Desk {
    home: PathBuf,
    core: Arc<Core>,
    clock: Arc<Hand>,
    reads: Arc<Mutex<UsageReads>>,
}

fn options(home: &Path) -> LocalAgentsOptions {
    LocalAgentsOptions {
        extra_path: vec![home.join("bin")],
        ..kit::options(home)
    }
}

/// A shared core over a fresh home whose Claude Code keeps its sessions in `projects/`.
fn desk(tag: &str) -> Desk {
    let home = home(tag);
    fs::create_dir_all(home.join(".claude/projects/-work-api")).unwrap();
    desk_at(home, |core| core)
}

fn desk_at(home: PathBuf, change: impl FnOnce(Core) -> Core) -> Desk {
    let reads = Arc::new(Mutex::new(UsageReads::default()));
    let probe = UsageProbe {
        reads: Some(reads.clone()),
        hand_ticks: true,
        ..UsageProbe::default()
    };
    let clock = Arc::new(Hand::new(UNIX_EPOCH + Duration::from_secs(T0)));
    let agents = LocalAgents::new(options(&home)).with_probe(probe);
    let core = Core::new(roots(&home))
        .with_local_agents(agents)
        .with_clock(clock.clone())
        .with_index_file(home.join("index.sqlite"));
    let core = Arc::new(change(core));
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "agents:manage" }));
    grant(&core, "desk", manage());
    let runs = json!({ "permission": "data:read", "kinds": ["run"] });
    grant(&core, "desk", runs);
    Desk {
        home,
        core,
        clock,
        reads,
    }
}

impl Desk {
    /// agents.list: the desk asks for its agents.
    fn ask_for_agents(&self) {
        let scope = json!({ "permission": "agents:manage" });
        call(&self.core, "desk", "agents.list", json!({ "scope": scope })).unwrap();
    }

    fn session(&self) -> PathBuf {
        self.home
            .join(format!(".claude/projects/-work-api/{S}.jsonl"))
    }

    /// Append `lines` to `path` at `secs` past T0 on the clock, and tell the watch.
    fn write(&self, secs: u64, path: &Path, lines: &[Value]) {
        self.clock.set(secs);
        let mut file = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
            .unwrap();
        for line in lines {
            writeln!(file, "{line}").unwrap();
        }
        drop(file);
        self.core.agents_watch_event(path);
    }

    /// The observed runs, oldest first.
    fn runs(&self) -> Vec<Value> {
        let query = json!({ "kinds": ["run"], "sources": [OBSERVED],
            "sort": [{ "field": "startedAt", "dir": "asc" }] });
        self.query(query)
    }

    fn query(&self, query: Value) -> Vec<Value> {
        let scope = json!({ "permission": "data:read", "kinds": ["run"] });
        let params = json!({ "query": query, "scope": scope });
        let page = call(&self.core, "desk", "data.query", params).unwrap();
        page["items"].as_array().unwrap().clone()
    }

    fn run(&self) -> Value {
        let runs = self.runs();
        assert_eq!(runs.len(), 1, "{runs:#?}");
        runs[0].clone()
    }
}

fn time(secs: u64) -> String {
    let at = UNIX_EPOCH + Duration::from_secs(T0 + secs);
    desk_app_host::rfc3339(at)
}

fn user(secs: u64, cwd: &str, said: &str) -> Value {
    json!({ "type": "user", "timestamp": time(secs), "cwd": cwd, "gitBranch": "feature-x",
        "sessionId": S, "message": { "role": "user", "content": said } })
}

fn tool(secs: u64, id: &str, name: &str, input: Value) -> Value {
    json!({ "type": "assistant", "timestamp": time(secs), "sessionId": S, "message": {
        "role": "assistant", "content": [{ "type": "tool_use", "id": id, "name": name, "input": input }] } })
}

fn result(secs: u64, id: &str) -> Value {
    json!({ "type": "user", "timestamp": time(secs), "sessionId": S, "message": {
        "role": "user", "content": [{ "type": "tool_result", "tool_use_id": id, "content": "ok" }] } })
}

fn answer(secs: u64, said: &str) -> Value {
    json!({ "type": "assistant", "timestamp": time(secs), "sessionId": S, "message": {
        "role": "assistant", "stop_reason": "end_turn", "content": [{ "type": "text", "text": said }] } })
}

fn turn_end(secs: u64) -> Value {
    json!({ "type": "system", "subtype": "turn_duration", "timestamp": time(secs), "durationMs": 1000 })
}

#[test]
fn nothing_is_watched_while_watching_or_local_agents_are_off() {
    let desk = desk("watch-off");
    desk.write(0, &desk.session(), &[user(0, "/work/api", "Fix it")]);
    assert_eq!(
        desk.core.agents_watch_counts().watches,
        0,
        "no agents.* call yet"
    );
    assert!(desk.reads.lock().unwrap().opened.is_empty());

    let off = json!({ "key": "agents.watch", "value": false });
    call(&desk.core, "desk", "settings.set", off).unwrap();
    desk.ask_for_agents();
    desk.write(1, &desk.session(), &[user(1, "/work/api", "And this")]);
    assert_eq!(
        desk.core.agents_watch_counts().watches,
        0,
        "the setting is off"
    );
    assert!(desk.reads.lock().unwrap().opened.is_empty());
    assert!(desk.runs().is_empty());

    // A desk that serves no agents.* watches nothing either.
    let bare = Core::new(roots(&desk.home));
    assert_eq!(bare.agents_watch_counts().watches, 0);

    let on = json!({ "key": "agents.watch", "value": true });
    call(&desk.core, "desk", "settings.set", on).unwrap();
    assert_eq!(
        desk.core.agents_watch_counts().watches,
        1,
        "on again after the desk asked"
    );
    assert_eq!(desk.run()["state"], "running");
}

#[test]
fn appended_records_move_the_run_through_its_states() {
    let desk = desk("watch-states");
    desk.ask_for_agents();
    let file = desk.session();
    desk.write(
        0,
        &file,
        &[user(0, "/work/api", "Fix the flaky upload test")],
    );
    assert_eq!(desk.run()["state"], "running");

    let question = json!({ "questions": [{ "question": "Keep the old timeout?" }] });
    desk.write(5, &file, &[tool(5, "t1", "AskUserQuestion", question)]);
    let run = desk.run();
    assert_eq!(
        (&run["state"], &run["waitingFor"]),
        (&json!("waiting"), &json!("answer"))
    );
    assert_eq!(run["question"], "Keep the old timeout?");

    desk.write(
        20,
        &file,
        &[
            result(20, "t1"),
            tool(21, "t2", "Bash", json!({ "command": "ls" })),
        ],
    );
    let run = desk.run();
    assert_eq!(run["state"], "running");
    assert!(run.get("waitingFor").is_none(), "{run}");

    let plan = json!({ "plan": "Move the retry into the client" });
    desk.write(
        25,
        &file,
        &[result(24, "t2"), tool(25, "t3", "ExitPlanMode", plan)],
    );
    let run = desk.run();
    assert_eq!(
        (&run["state"], &run["waitingFor"]),
        (&json!("waiting"), &json!("approval"))
    );
    assert_eq!(run["question"], "Move the retry into the client");

    desk.write(
        46,
        &file,
        &[result(40, "t3"), answer(45, "Done."), turn_end(46)],
    );
    assert_eq!(
        desk.run()["state"],
        "running",
        "the turn ended less than a minute ago"
    );
    desk.clock.set(106);
    desk.core.agents_watch_tick();
    let run = desk.run();
    assert_eq!(run["state"], "done");
    assert_eq!(run["result"], "Done.");
    assert_eq!(run["endedAt"], "2026-11-04T10:00:46.000Z");
}

#[test]
fn an_observed_run_names_its_session_folder_project_branch_and_title() {
    let desk = desk("watch-names");
    let work = desk.home.join("work/api");
    fs::create_dir_all(work.join(".git")).unwrap();
    fs::write(work.join(".git/HEAD"), "ref: refs/heads/feature-x\n").unwrap();
    let cwd = work.display().to_string();
    desk.ask_for_agents();
    let mut late = answer(12, "Looking.");
    late["timestamp"] = json!("2026-11-04T10:00:12.500Z");
    late["message"]["stop_reason"] = Value::Null;
    let title = json!({ "type": "ai-title", "aiTitle": "Flaky upload test", "sessionId": S });
    desk.write(
        12,
        &desk.session(),
        &[user(0, &cwd, "Fix the flaky upload test"), title, late],
    );

    let run = desk.run();
    assert_eq!(run["id"], format!("{S}.1"));
    assert_eq!(run["agent"], "claude");
    assert_eq!(run["title"], "Flaky upload test");
    assert_eq!(run["cwd"], cwd);
    assert_eq!(run["project"], "api");
    assert_eq!(run["branch"], "feature-x");
    assert_eq!(run["session"], S);
    assert_eq!(run["startedAt"], "2026-11-04T10:00:00.000Z");
    assert_eq!(run["activeAt"], "2026-11-04T10:00:12.500Z");

    let listed = call(
        &desk.core,
        "desk",
        "agent.list",
        json!({ "scope": manage() }),
    )
    .unwrap();
    let claude = listed["agents"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["id"] == "claude");
    assert_eq!(claude.unwrap()["source"], "local", "{listed}");
}

#[cfg(unix)]
#[test]
fn a_session_the_desk_started_is_one_run() {
    use std::os::unix::fs::PermissionsExt;
    let desk = desk("watch-ask");
    desk.ask_for_agents();
    let file = desk.session();
    let lines = [user(0, "/work/api", "Review it"), answer(1, "Fine.")]
        .map(|l| format!("printf '%s\\n' '{l}' >> '{}'", file.display()))
        .join("\n");
    let script = format!(
        "#!/bin/sh\necho '{{\"type\":\"system\",\"subtype\":\"init\",\"session_id\":\"{S}\"}}'\n/bin/sleep 0.3\n{lines}\necho '{{\"type\":\"result\",\"subtype\":\"success\",\"result\":\"Fine.\",\"session_id\":\"{S}\"}}'\n"
    );
    let bin = desk.home.join("bin");
    fs::create_dir_all(&bin).unwrap();
    fs::write(bin.join("claude"), script).unwrap();
    fs::set_permissions(bin.join("claude"), fs::Permissions::from_mode(0o755)).unwrap();

    let scope = json!({ "permission": "agents:manage" });
    let ask = json!({ "agent": "claude", "prompt": "Review it", "scope": scope });
    let started = call(&desk.core, "desk", "agents.ask", ask).unwrap();
    let run_id = started["run"]["runId"].as_str().unwrap().to_owned();
    let ended = || {
        let all = json!({ "kinds": ["run"], "sources": ["desk.agents.local"] });
        desk.query(all)
            .first()
            .is_some_and(|run| run["state"] == "done")
    };
    let until = std::time::Instant::now() + Duration::from_secs(20);
    while !ended() {
        assert!(std::time::Instant::now() < until, "the run never ended");
        std::thread::sleep(Duration::from_millis(50));
    }
    desk.write(2, &file, &[]);

    let all =
        json!({ "kinds": ["run"], "where": [{ "field": "session", "op": "eq", "value": S }] });
    let items = desk.query(all);
    assert_eq!(items.len(), 1, "{items:#?}");
    assert_eq!(items[0]["id"], run_id);
    assert_eq!(items[0]["source"]["connector"], "desk.agents.local");
}

#[test]
fn a_session_taken_up_again_after_done_is_a_second_run() {
    let desk = desk("watch-again");
    desk.ask_for_agents();
    let file = desk.session();
    desk.write(
        6,
        &file,
        &[
            user(0, "/work/api", "Fix it"),
            answer(5, "Fixed."),
            turn_end(6),
        ],
    );
    desk.clock.set(70);
    desk.core.agents_watch_tick();
    assert_eq!(desk.run()["state"], "done");

    desk.write(120, &file, &[user(120, "/work/api", "Now the docs")]);
    let runs = desk.runs();
    assert_eq!(runs.len(), 2, "{runs:#?}");
    assert_eq!(
        (&runs[0]["id"], &runs[0]["state"]),
        (&json!(format!("{S}.1")), &json!("done"))
    );
    assert_eq!(
        (&runs[1]["id"], &runs[1]["state"]),
        (&json!(format!("{S}.2")), &json!("running"))
    );
    assert_eq!(runs[1]["session"], S);
    assert_eq!(runs[1]["title"], "Now the docs");
}

#[test]
fn cancelling_an_observed_run_is_unsupported_and_signals_nothing() {
    let desk = desk("watch-cancel");
    desk.ask_for_agents();
    desk.write(0, &desk.session(), &[user(0, "/work/api", "Fix it")]);
    let before = desk.run();
    let deliveries = desk.core.events().subscribe_addressed();

    let cancel = json!({ "runId": format!("{S}.1"), "scope": manage(),
        "source": { "connector": OBSERVED, "instance": "default" } });
    let refused = call(&desk.core, "desk", "agent.cancel", cancel).unwrap_err();
    assert_eq!(refused.code, desk_bridge::ErrorCode::Unsupported);
    assert!(
        refused.message.contains(' '),
        "a sentence: {}",
        refused.message
    );
    assert!(named(&deliveries, "agent.cancelled").is_empty());
    assert_eq!(desk.run(), before);
}
