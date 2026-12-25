//! The odd sessions a person's computer holds, watched (#869): rollouts Codex runs for itself (an
//! approval guardian's, a review's, a spawned sub-agent's) make no run, even when their first line
//! lies far before the last 64 KiB; a Codex run whose lines hold no request is named by Codex's own
//! index or by its folder, never by what Codex wrote in the person's place; a run left mid-work
//! (its program closed or killed) is stopped once silent too long, and its session's next line
//! begins a new run; and a desk started again stops the open runs whose sessions are gone. File
//! events and the minute's check are driven through the core's seams on an injected clock.

#[path = "fixtures/local-agents/kit.rs"]
mod kit;
mod support;

use std::fs;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};

use desk_core::{Core, LocalAgents, UsageProbe};
use serde_json::{Value, json};
use support::*;

const OBSERVED: &str = "desk.agents.observed";
/// 2026-11-04T10:00:00Z.
const T0: u64 = 1_793_786_400;
const HOUR: u64 = 60 * 60;

struct Desk {
    home: PathBuf,
    core: Arc<Core>,
    clock: Arc<Hand>,
}

/// A shared core over `home`, its clock at T0, the watch's time beaten by hand.
fn desk(home: &Path) -> Desk {
    let probe = UsageProbe {
        hand_ticks: true,
        ..UsageProbe::default()
    };
    let clock = Arc::new(Hand::new(UNIX_EPOCH + Duration::from_secs(T0)));
    let agents = LocalAgents::new(kit::options(home)).with_probe(probe);
    let core = Core::new(roots(home))
        .with_local_agents(agents)
        .with_clock(clock.clone())
        .with_index_file(home.join("index.sqlite"));
    let core = Arc::new(core);
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "agents:manage" }));
    grant(
        &core,
        "desk",
        json!({ "permission": "data:read", "kinds": ["run"] }),
    );
    Desk {
        home: home.to_path_buf(),
        core,
        clock,
    }
}

impl Desk {
    fn ask_for_agents(&self) {
        let scope = json!({ "permission": "agents:manage" });
        call(&self.core, "desk", "agents.list", json!({ "scope": scope })).unwrap();
    }

    /// Append `lines` to `path` at `secs` past T0 on the clock, and tell the watch.
    fn write(&self, secs: u64, path: &Path, lines: &[Value]) {
        self.clock.set(secs);
        append(path, lines);
        self.core.agents_watch_event(path);
    }

    /// The minute's check at `secs` past T0.
    fn check(&self, secs: u64) {
        self.clock.set(secs);
        self.core.agents_watch_tick();
    }

    /// The observed runs, oldest first.
    fn runs(&self) -> Vec<Value> {
        let scope = json!({ "permission": "data:read", "kinds": ["run"] });
        let query = json!({ "kinds": ["run"], "sources": [OBSERVED], "limit": 500,
            "sort": [{ "field": "startedAt", "dir": "asc" }] });
        let params = json!({ "query": query, "scope": scope });
        let page = call(&self.core, "desk", "data.query", params).unwrap();
        page["items"].as_array().unwrap().clone()
    }

    fn run(&self, session: &str) -> Value {
        let all = self.runs();
        let mine: Vec<&Value> = all.iter().filter(|r| r["session"] == session).collect();
        assert_eq!(mine.len(), 1, "{all:#?}");
        mine[0].clone()
    }

    fn codex(&self, id: &str) -> PathBuf {
        let folder = self.home.join(".codex/sessions/2026/11/04");
        fs::create_dir_all(&folder).unwrap();
        folder.join(format!("rollout-2026-11-04T10-00-00-{id}.jsonl"))
    }

    fn claude(&self, id: &str) -> PathBuf {
        let folder = self.home.join(".claude/projects/-work-api");
        fs::create_dir_all(&folder).unwrap();
        folder.join(format!("{id}.jsonl"))
    }
}

fn append(path: &Path, lines: &[Value]) {
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .unwrap();
    for line in lines {
        writeln!(file, "{line}").unwrap();
    }
}

fn codex_id(n: u32) -> String {
    format!("bbbbbbb9-0000-4000-8000-{n:012}")
}

fn claude_id(n: u32) -> String {
    format!("5b1c2d3e-0f1a-4b2c-9d3e-{n:012}")
}

fn time(secs: u64) -> String {
    desk_app_host::rfc3339(UNIX_EPOCH + Duration::from_secs(T0 + secs))
}

fn meta(id: &str, source: Value) -> Value {
    json!({ "type": "session_meta", "timestamp": time(0), "payload": { "id": id,
        "cwd": "/work/api", "source": source, "originator": "codex_cli_rs",
        "git": { "branch": "main" } } })
}

fn codex_user(secs: u64, words: &str) -> Value {
    json!({ "type": "response_item", "timestamp": time(secs), "payload": { "type": "message",
        "role": "user", "content": [{ "type": "input_text", "text": words }] } })
}

fn codex_asked(secs: u64, words: &str) -> Value {
    json!({ "type": "event_msg", "timestamp": time(secs),
        "payload": { "type": "user_message", "message": words } })
}

fn reasoning(secs: u64) -> Value {
    json!({ "type": "response_item", "timestamp": time(secs), "payload": { "type": "reasoning" } })
}

fn claude_user(secs: u64, said: &str) -> Value {
    json!({ "type": "user", "timestamp": time(secs), "cwd": "/work/api",
        "message": { "role": "user", "content": said } })
}

fn claude_tool(secs: u64, id: &str, name: &str, input: Value) -> Value {
    json!({ "type": "assistant", "timestamp": time(secs), "message": { "role": "assistant",
        "content": [{ "type": "tool_use", "id": id, "name": name, "input": input }] } })
}

fn claude_result(secs: u64, id: &str) -> Value {
    json!({ "type": "user", "timestamp": time(secs), "message": { "role": "user",
        "content": [{ "type": "tool_result", "tool_use_id": id, "content": "ok" }] } })
}

const GUARDIAN: &str =
    "The following is the Codex agent history added since your last approval assessment.";

#[test]
fn rollouts_codex_ran_for_itself_make_no_run() {
    let desk = desk(&home("watch-odd-spawned"));
    desk.ask_for_agents();
    let own = [
        json!({ "subagent": { "other": "guardian" } }),
        json!({ "subagent": "review" }),
        json!({ "subagent": { "thread_spawn": { "parent_thread_id": "p", "depth": 1 } } }),
    ];
    for (n, source) in own.into_iter().enumerate() {
        let id = codex_id(u32::try_from(n).unwrap() + 1);
        let lines = [meta(&id, source), codex_asked(1, GUARDIAN), reasoning(2)];
        desk.write(2, &desk.codex(&id), &lines);
    }
    // A guardian's rollout grows long: its first line is far before the last 64 KiB.
    let long = codex_id(4);
    let path = desk.codex(&long);
    let history = "x".repeat(8 * 1024);
    let mut lines = vec![meta(&long, json!({ "subagent": { "other": "guardian" } }))];
    lines.extend((0..20).map(|_| codex_user(1, &format!("{GUARDIAN}\n{history}"))));
    lines.push(reasoning(3));
    append(&path, &lines);
    assert!(fs::metadata(&path).unwrap().len() > 128 * 1024);
    desk.write(3, &path, &[reasoning(3)]);
    // A person's own rollout in the same folder is a run.
    let person = codex_id(5);
    let lines = [
        meta(&person, json!("cli")),
        codex_asked(4, "Fix the flaky upload test"),
    ];
    desk.write(4, &desk.codex(&person), &lines);

    let runs = desk.runs();
    assert_eq!(runs.len(), 1, "{runs:#?}");
    assert_eq!(runs[0]["session"], person);
    assert_eq!(runs[0]["title"], "Fix the flaky upload test");
}

#[test]
fn a_long_guardian_rollout_found_at_the_first_look_makes_no_run() {
    let home = home("watch-odd-first-look");
    let desk = desk(&home);
    let id = codex_id(1);
    let path = desk.codex(&id);
    let mut lines = vec![meta(&id, json!({ "subagent": { "other": "guardian" } }))];
    let history = "기록 ".repeat(4 * 1024);
    lines.extend((0..10).map(|_| codex_user(1, &format!("{GUARDIAN}\n{history}"))));
    lines.push(reasoning(2));
    append(&path, &lines);
    desk.clock.set(3);
    desk.ask_for_agents();
    assert!(desk.runs().is_empty(), "{:#?}", desk.runs());
}

#[test]
fn a_codex_run_without_a_request_is_named_by_codex_or_its_folder() {
    let desk = desk(&home("watch-odd-untitled"));
    let indexed = codex_id(2);
    let line = json!({ "id": indexed, "thread_name": "Sidebar cleanup",
        "updated_at": "2026-11-04T10:00:00Z" });
    fs::create_dir_all(desk.home.join(".codex")).unwrap();
    append(&desk.home.join(".codex/session_index.jsonl"), &[line]);
    desk.ask_for_agents();
    let harness = [
        "# AGENTS.md instructions for /work/api\n\n<INSTRUCTIONS>\nBe brief.\n</INSTRUCTIONS>",
        "<environment_context>\n  <cwd>/work/api</cwd>\n</environment_context>",
        "<user_instructions>Use pnpm</user_instructions>",
    ];
    for id in [codex_id(1), indexed.clone()] {
        let mut lines = vec![meta(&id, json!("cli"))];
        lines.extend(harness.iter().map(|words| codex_user(1, words)));
        lines.push(codex_asked(1, GUARDIAN));
        lines.push(reasoning(2));
        desk.write(2, &desk.codex(&id), &lines);
    }
    assert_eq!(desk.run(&codex_id(1))["title"], "Codex · api");
    assert_eq!(desk.run(&indexed)["title"], "Sidebar cleanup");
    for run in desk.runs() {
        let title = run["title"].as_str().unwrap();
        assert!(
            !title.contains("AGENTS.md") && !title.contains('<'),
            "{title}"
        );
        assert!(!title.contains("approval assessment"), "{title}");
    }
}

#[test]
fn a_run_left_mid_work_is_stopped_and_its_next_line_begins_a_new_run() {
    let desk = desk(&home("watch-odd-silent"));
    desk.ask_for_agents();
    let id = claude_id(1);
    let path = desk.claude(&id);
    let lines = [
        claude_user(0, "Fix the flaky upload test"),
        claude_tool(5, "t1", "Bash", json!({ "command": "cargo test" })),
    ];
    desk.write(5, &path, &lines);
    desk.check(5 + 29 * 60);
    assert_eq!(desk.run(&id)["state"], "running", "a long tool call");
    desk.check(5 + 6 * HOUR + 60);
    let run = desk.run(&id);
    assert_eq!(run["state"], "cancelled", "{run}");
    assert_eq!(run["endedAt"], "2026-11-04T10:00:05.000Z", "its last step");
    assert!(run.get("waitingFor").is_none(), "{run}");
    // The check that stopped it does not stop it again, nor start another.
    desk.check(7 * HOUR);
    assert_eq!(desk.runs().len(), 1);

    // The session goes on the next morning: a new run that keeps what was asked.
    desk.write(
        23 * HOUR,
        &path,
        &[
            claude_result(23 * HOUR, "t1"),
            claude_tool(23 * HOUR + 1, "t2", "Read", json!({})),
        ],
    );
    let runs = desk.runs();
    assert_eq!(runs.len(), 2, "{runs:#?}");
    assert_eq!(
        (&runs[0]["id"], &runs[0]["state"]),
        (&json!(format!("{id}.1")), &json!("cancelled"))
    );
    assert_eq!(
        (&runs[1]["id"], &runs[1]["state"]),
        (&json!(format!("{id}.2")), &json!("running"))
    );
    assert_eq!(runs[1]["title"], "Fix the flaky upload test");
}

#[test]
fn a_question_nobody_answers_for_a_day_is_stopped_once_its_program_is_gone() {
    let desk = desk(&home("watch-odd-waiting"));
    desk.ask_for_agents();
    let id = claude_id(1);
    let question = json!({ "questions": [{ "question": "Keep the old timeout?" }] });
    let lines = [
        claude_user(0, "Fix it"),
        claude_tool(5, "t1", "AskUserQuestion", question),
    ];
    desk.write(5, &desk.claude(&id), &lines);
    desk.check(23 * HOUR);
    assert_eq!(
        desk.run(&id)["state"],
        "waiting",
        "a person away for the night"
    );
    desk.check(24 * HOUR + 60);
    let run = desk.run(&id);
    assert_eq!(run["state"], "cancelled", "{run}");
    assert!(run.get("question").is_none(), "{run}");
}

#[test]
fn a_restart_stops_open_runs_whose_sessions_are_gone() {
    let home = home("watch-odd-restart");
    let first = desk(&home);
    first.ask_for_agents();
    let (gone, kept) = (claude_id(1), claude_id(2));
    first.write(0, &first.claude(&gone), &[claude_user(0, "First")]);
    first.write(1, &first.claude(&kept), &[claude_user(1, "Second")]);
    assert_eq!(first.runs().len(), 2);
    drop(first);

    // While the desk was off, the first session's file went (moved, archived or deleted).
    fs::remove_file(home.join(format!(".claude/projects/-work-api/{gone}.jsonl"))).unwrap();
    let again = desk(&home);
    again.write(30, &again.claude(&kept), &[claude_user(30, "And more")]);
    again.ask_for_agents();
    let run = again.run(&gone);
    assert_eq!(run["state"], "cancelled", "{run}");
    assert_eq!(run["endedAt"], "2026-11-04T10:00:00.000Z");
    assert_eq!(again.run(&kept)["state"], "running");
}
