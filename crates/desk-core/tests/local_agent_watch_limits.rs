//! The watch of sessions people start is bounded (#869): after its first look (a file's last 64
//! KiB) it reads only appended bytes; it follows 64 sessions at most and the log names one it
//! leaves out; a line that does not parse is skipped and counted; a desk started again goes on with
//! the runs the index holds; and while nothing changes only the minute's check runs. File events
//! and the check are driven through the core's seams on an injected clock.

#[path = "fixtures/local-agents/kit.rs"]
mod kit;
mod support;

use std::fs;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};

use desk_core::{Core, LocalAgents, UsageProbe, UsageReads};
use serde_json::{Value, json};
use support::*;

const OBSERVED: &str = "desk.agents.observed";
/// 2026-11-04T10:00:00Z.
const T0: u64 = 1_793_786_400;

struct Desk {
    core: Arc<Core>,
    clock: Arc<Hand>,
    reads: Arc<Mutex<UsageReads>>,
}

/// A shared core over `home`, its clock at T0, the watch's time beaten by hand. The sessions in `home`
/// are old news to its watch.
fn desk(home: &Path) -> Desk {
    news_told(home);
    let reads = Arc::new(Mutex::new(UsageReads::default()));
    let probe = UsageProbe {
        reads: Some(reads.clone()),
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
    for permission in [
        json!({ "permission": "agents:manage" }),
        json!({ "permission": "data:read", "kinds": ["run"] }),
        json!({ "permission": "log:read" }),
    ] {
        grant(&core, "desk", permission);
    }
    Desk { core, clock, reads }
}

impl Desk {
    fn ask_for_agents(&self) {
        let scope = json!({ "permission": "agents:manage" });
        call(&self.core, "desk", "agents.list", json!({ "scope": scope })).unwrap();
    }

    fn bytes(&self) -> u64 {
        self.reads.lock().unwrap().bytes
    }

    fn runs(&self) -> Vec<Value> {
        let scope = json!({ "permission": "data:read", "kinds": ["run"] });
        let query = json!({ "kinds": ["run"], "sources": [OBSERVED], "limit": 500 });
        let params = json!({ "query": query, "scope": scope });
        let page = call(&self.core, "desk", "data.query", params).unwrap();
        page["items"].as_array().unwrap().clone()
    }
}

fn session(n: usize) -> String {
    format!("5b1c2d3e-0f1a-4b2c-9d3e-{n:012}")
}

fn file(home: &Path, n: usize) -> PathBuf {
    let folder = home.join(".claude/projects/-work-api");
    fs::create_dir_all(&folder).unwrap();
    folder.join(format!("{}.jsonl", session(n)))
}

fn user(secs: u64, said: &str) -> String {
    let at = desk_app_host::rfc3339(UNIX_EPOCH + Duration::from_secs(T0 + secs));
    json!({ "type": "user", "timestamp": at, "cwd": "/work/api",
        "message": { "role": "user", "content": said } })
    .to_string()
}

fn append(path: &Path, lines: &[String]) -> u64 {
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .unwrap();
    let mut written = 0;
    for line in lines {
        writeln!(file, "{line}").unwrap();
        written += line.len() as u64 + 1;
    }
    written
}

#[test]
fn only_appended_bytes_are_read_after_the_first_look() {
    let home = home("watch-bytes");
    let path = file(&home, 1);
    let padding: Vec<String> = (0..400).map(|i| user(i / 10, &"x".repeat(300))).collect();
    append(&path, &padding);
    assert!(fs::metadata(&path).unwrap().len() > 64 * 1024);
    let desk = desk(&home);
    desk.ask_for_agents();
    assert_eq!(
        desk.bytes(),
        64 * 1024,
        "the first look reads the last 64 KiB"
    );

    let ten: Vec<String> = (0..10)
        .map(|i| user(40 + i, &format!("step {i}")))
        .collect();
    let written = append(&path, &ten);
    desk.clock.set(50);
    desk.core.agents_watch_event(&path);
    assert_eq!(desk.bytes(), 64 * 1024 + written);
    assert_eq!(desk.runs().len(), 1);
}

#[test]
fn the_sixty_fifth_session_is_left_unfollowed_and_the_log_says_so() {
    let home = home("watch-many");
    for n in 0..65 {
        append(&file(&home, n), &[user(n as u64, "Work on it")]);
    }
    let desk = desk(&home);
    desk.clock.set(70);
    desk.ask_for_agents();

    let runs = desk.runs();
    assert_eq!(runs.len(), 64);
    assert!(
        runs.iter().all(|r| r["session"] != session(0)),
        "the least recently active"
    );
    let counts = desk.core.agents_watch_counts();
    assert_eq!((counts.followed, counts.left_out), (64, 1));
    let tail = json!({ "channel": "core", "count": 1000, "scope": { "permission": "log:read" } });
    let tail = call(&desk.core, "desk", "log.tail", tail).unwrap();
    let naming: Vec<&Value> = tail["entries"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|e| {
            e["message"]
                .as_str()
                .unwrap_or_default()
                .contains(&session(0))
        })
        .collect();
    assert_eq!(naming.len(), 1, "{tail:#}");
}

#[test]
fn a_record_that_does_not_parse_is_skipped_and_counted() {
    let home = home("watch-broken");
    let path = file(&home, 1);
    let desk = desk(&home);
    desk.ask_for_agents();
    let ask = json!({ "type": "assistant", "timestamp": "2026-11-04T10:00:05Z", "message": {
        "content": [{ "type": "tool_use", "id": "t1", "name": "AskUserQuestion",
        "input": { "questions": [{ "question": "Which file?" }] } }] } });
    append(
        &path,
        &[
            user(0, "Fix it"),
            "{\"type\": \"user\", ".to_owned(),
            ask.to_string(),
        ],
    );
    desk.clock.set(5);
    desk.core.agents_watch_event(&path);

    let runs = desk.runs();
    assert_eq!(
        (&runs[0]["state"], &runs[0]["waitingFor"]),
        (&json!("waiting"), &json!("answer"))
    );
    assert_eq!(desk.core.agents_watch_counts().skipped, 1);
}

#[test]
fn a_restart_observes_open_sessions_again_without_a_second_run() {
    let home = home("watch-restart");
    let (a, b) = (file(&home, 1), file(&home, 2));
    append(&a, &[user(0, "First")]);
    append(&b, &[user(1, "Second")]);
    let first = desk(&home);
    first.clock.set(2);
    first.ask_for_agents();
    assert_eq!(first.runs().len(), 2);
    drop(first);

    append(&a, &[user(30, "And more")]);
    let again = desk(&home);
    again.clock.set(31);
    again.ask_for_agents();
    again.core.agents_watch_event(&a);
    let mut ids: Vec<String> = again
        .runs()
        .iter()
        .map(|r| r["id"].as_str().unwrap().to_owned())
        .collect();
    ids.sort();
    assert_eq!(
        ids,
        [format!("{}.1", session(1)), format!("{}.1", session(2))]
    );
}

#[test]
fn only_the_state_check_runs_while_nothing_changes() {
    let home = home("watch-quiet");
    append(&file(&home, 1), &[user(0, "Think it over")]);
    let desk = desk(&home);
    desk.ask_for_agents();
    let read = desk.bytes();
    for second in 1..=600 {
        desk.clock.set(second);
        desk.core.agents_watch_tick();
    }
    let counts = desk.core.agents_watch_counts();
    assert_eq!(counts.checks, 10);
    assert_eq!(desk.bytes(), read, "a check reads nothing");
}
