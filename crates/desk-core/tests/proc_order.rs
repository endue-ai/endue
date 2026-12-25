//! proc.write is applied by the time it answers: calls made one after another, each on a thread of
//! its own as the CEF shell answers a caller's calls (`desktop/desk/shell/src/host/lanes.rs`), reach
//! the program in the order they were made, whatever each carries. A write the program does not read
//! holds up that call alone.
//!
//! The child program is this test binary again (`DESK_CORE_TEST_CHILD` names its role).

mod support;

use std::io::BufRead as _;
use std::sync::Arc;
use std::sync::mpsc::channel;
use std::time::{Duration, Instant};

use desk_core::Core;
use serde_json::{Value, json};
use support::{call, grant, home, roots};

const ROLE: &str = "DESK_CORE_TEST_CHILD";
const TERM: &str = "example.term";
const WAIT: Duration = Duration::from_secs(30);
const WRITES: usize = 100;

/// The child program: `lines` says back each line it reads, until `end`; `deaf` reads nothing.
#[test]
fn proc_order_child() {
    match std::env::var(ROLE).as_deref() {
        Ok("lines") => {}
        Ok("deaf") => std::thread::sleep(Duration::from_secs(60)),
        _ => return,
    }
    for line in std::io::stdin().lock().lines() {
        let line = line.unwrap();
        if line == "end" {
            break;
        }
        println!("got:{line}");
    }
    std::process::exit(0);
}

fn scope() -> Value {
    let program = std::env::current_exe().unwrap().display().to_string();
    json!({ "permission": "proc:spawn", "commands": [program] })
}

fn spawn(core: &Core, caller: &str, role: &str) -> String {
    let params = json!({
        "command": std::env::current_exe().unwrap().display().to_string(),
        "args": ["proc_order_child", "--nocapture", "--test-threads=1"],
        "env": { ROLE: role },
        "scope": scope(),
    });
    let started = call(core, caller, "proc.spawn", params).unwrap();
    started["procId"].as_str().unwrap().to_owned()
}

/// Write `i`: its own number and some bytes more, longer for some than others; most writes end the
/// line before them first, every third goes on with it.
fn written(i: usize) -> String {
    let filler = "x".repeat(i * 37 % 700);
    if i.is_multiple_of(3) {
        format!("{i}:{filler}")
    } else {
        format!("-\n{i}:{filler}")
    }
}

#[test]
fn writes_made_one_after_another_reach_the_program_in_that_order() {
    let core = Arc::new(Core::new(roots(&home("proc-order"))));
    grant(&core, TERM, scope());
    let events = core.events().subscribe_addressed();
    let proc_id = spawn(&core, TERM, "lines");
    let mut sent = String::new();
    for i in 0..WRITES {
        let data = written(i);
        sent.push_str(&data);
        let (core, id) = (Arc::clone(&core), proc_id.clone());
        let params = json!({ "procId": id, "data": data, "scope": scope() });
        std::thread::spawn(move || call(&core, TERM, "proc.write", params))
            .join()
            .unwrap()
            .unwrap();
    }
    let params = json!({ "procId": proc_id, "data": "\nend\n", "scope": scope() });
    call(&core, TERM, "proc.write", params).unwrap();
    sent.push('\n');

    let mut out = String::new();
    let deadline = Instant::now() + WAIT;
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        let delivery = events.recv_timeout(left).expect("the program ended");
        let event = serde_json::to_value(&delivery.event).unwrap();
        if event["data"]["procId"] != proc_id.as_str() {
            continue;
        }
        if event["event"] == "proc.exit" {
            break;
        }
        if event["event"] == "proc.output" && event["data"]["stream"] == "stdout" {
            out.push_str(event["data"]["data"].as_str().unwrap_or_default());
        }
    }
    // libtest's `test child ... ` comes before the first line, on the same line.
    let heard: Vec<&str> = (out.lines())
        .filter_map(|l| l.split_once("got:").map(|(_, line)| line))
        .collect();
    let expected: Vec<&str> = sent.lines().collect();
    assert_eq!(heard.len(), expected.len(), "lines heard: {}", heard.len());
    assert!(
        heard == expected,
        "the program heard the writes out of order"
    );
}

#[test]
fn a_write_the_program_does_not_read_holds_up_no_other_call() {
    let core = Arc::new(Core::new(roots(&home("proc-deaf"))));
    let grant_id = grant(&core, TERM, scope());
    grant(&core, "example.other", scope());
    let deaf = spawn(&core, TERM, "deaf");
    let (wrote, written) = channel();
    let writer = Arc::clone(&core);
    std::thread::spawn(move || {
        // More than a pipe holds.
        let params = json!({ "procId": deaf, "data": "x".repeat(1 << 20), "scope": scope() });
        wrote.send(call(&writer, TERM, "proc.write", params))
    });
    let waits = written.recv_timeout(Duration::from_millis(300));
    waits.expect_err("the program reads nothing");

    let (did, done) = channel();
    std::thread::spawn(move || {
        spawn(&core, "example.other", "deaf");
        call(&core, TERM, "perm.revoke", json!({ "grantId": grant_id })).unwrap();
        did.send(core.process_count())
    });
    let left = done.recv_timeout(WAIT).expect("the other calls answer");
    assert_eq!(left, 1, "the revoke ended the program, not the other app's");
    let ended = written.recv_timeout(WAIT).expect("the write ended with it");
    ended.expect_err("what the program did not read was not written");
}
