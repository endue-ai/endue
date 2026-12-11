//! agents.usage counts incrementally (#863): after one pass a session file is read again only past
//! the bytes it already counted, a file that shrank or was replaced is counted from its start, the
//! derived cache makes a restart read nothing, and agents.usage.changed names the accounts that
//! moved.

#[path = "fixtures/local-agents/kit.rs"]
mod kit;
mod support;

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use desk_core::{UsageProbe, UsageReads};
use kit::*;
use serde_json::{Value, json};
use support::*;

fn watched() -> (UsageProbe, Arc<Mutex<UsageReads>>) {
    let reads = Arc::new(Mutex::new(UsageReads::default()));
    let probe = UsageProbe {
        reads: Some(reads.clone()),
        ..UsageProbe::default()
    };
    (probe, reads)
}

fn bytes(reads: &Arc<Mutex<UsageReads>>) -> u64 {
    reads.lock().unwrap().bytes
}

fn ten_turns() -> String {
    let turns: Vec<Value> = (0..10)
        .map(|n| {
            claude_turn(
                C1,
                &format!("2026-11-04T09:{n:02}:00Z"),
                &format!("new{n}"),
                1,
                2,
            )
        })
        .collect();
    lines(&turns)
}

/// agents.usage once the count is complete and `done` holds, asking again after each change.
fn until(
    core: &desk_core::Core,
    deliveries: &std::sync::mpsc::Receiver<desk_core::Delivery>,
    done: impl Fn(&Value) -> bool,
) -> Value {
    for _ in 0..50 {
        let answer = usage(core, "day");
        if answer["complete"] == true && done(&answer) {
            return answer;
        }
        let _ = deliveries.recv_timeout(Duration::from_millis(200));
    }
    panic!("the count never took the change in");
}

#[test]
fn ten_appended_records_cost_only_their_bytes() {
    let home = usage_home("usage-append");
    let (probe, reads) = watched();
    let core = desk_with(&home, probe);
    let deliveries = core.events().subscribe_addressed();
    let before = complete(&core, &deliveries, "day");
    let counted = bytes(&reads);
    assert!(counted > 0);

    let again = usage(&core, "day");
    std::thread::sleep(Duration::from_millis(300));
    assert_eq!(bytes(&reads), counted, "an unchanged file is read again");
    assert_eq!(again["rows"], before["rows"]);

    let appended = ten_turns();
    let mut file = OpenOptions::new()
        .append(true)
        .open(claude_file(&home))
        .unwrap();
    file.write_all(appended.as_bytes()).unwrap();
    drop(file);
    let turns = total(&before["rows"], "turns") + 10;
    let after = until(&core, &deliveries, |a| total(&a["rows"], "turns") == turns);
    std::thread::sleep(Duration::from_millis(300));
    assert_eq!(bytes(&reads) - counted, appended.len() as u64);
    assert_eq!(
        total(&after["rows"], "turns"),
        total(&before["rows"], "turns") + 10
    );
    assert_eq!(
        total(&after["rows"], "input"),
        total(&before["rows"], "input") + 10
    );
    assert_eq!(
        total(&after["rows"], "output"),
        total(&before["rows"], "output") + 20
    );
}

#[test]
fn a_file_that_shrank_or_changed_identity_is_counted_from_its_start() {
    let home = usage_home("usage-shrank");
    let (probe, reads) = watched();
    let core = desk_with(&home, probe);
    let deliveries = core.events().subscribe_addressed();
    complete(&core, &deliveries, "day");

    // Shrunk to its first two lines: the prompt and msg_01A.
    let path = claude_file(&home);
    let text = fs::read_to_string(&path).unwrap();
    let head: String = text.lines().take(2).map(|l| format!("{l}\n")).collect();
    fs::write(&path, &head).unwrap();
    let counted = bytes(&reads);
    let fresh_home = usage_home("usage-shrank-fresh");
    fs::write(claude_file(&fresh_home), &head).unwrap();
    let fresh = desk(&fresh_home);
    let fresh_deliveries = fresh.events().subscribe_addressed();
    let expected = placeheld(&fresh, &complete(&fresh, &fresh_deliveries, "day"));
    until(&core, &deliveries, |a| placeheld(&core, a) == expected);
    std::thread::sleep(Duration::from_millis(300));
    assert_eq!(bytes(&reads) - counted, head.len() as u64);

    // Replaced by another file of the same name that is longer than what was counted.
    let other = lines(&[
        claude_turn(C1, "2026-11-03T12:00:00Z", "other1", 7, 70),
        claude_turn(C1, "2026-11-03T12:01:00Z", "other2", 7, 70),
        claude_turn(C1, "2026-11-03T12:02:00Z", "other3", 7, 70),
    ]);
    let spare = path.with_extension("tmp");
    fs::write(&spare, &other).unwrap();
    fs::rename(&spare, &path).unwrap();
    let counted = bytes(&reads);
    let fresh_home = usage_home("usage-replaced-fresh");
    fs::write(claude_file(&fresh_home), &other).unwrap();
    let fresh = desk(&fresh_home);
    let fresh_deliveries = fresh.events().subscribe_addressed();
    let expected = placeheld(&fresh, &complete(&fresh, &fresh_deliveries, "day"));
    until(&core, &deliveries, |a| placeheld(&core, a) == expected);
    std::thread::sleep(Duration::from_millis(300));
    assert_eq!(bytes(&reads) - counted, other.len() as u64);
}

#[test]
fn a_deleted_cache_gives_the_same_totals_after_one_pass() {
    let home = usage_home("usage-cache");
    let first = desk(&home);
    let deliveries = first.events().subscribe_addressed();
    let counted = complete(&first, &deliveries, "day");
    drop(deliveries);
    drop(first);

    let (probe, reads) = watched();
    let restarted = desk_with(&home, probe);
    let deliveries = restarted.events().subscribe_addressed();
    let cached = complete(&restarted, &deliveries, "day");
    assert_eq!(bytes(&reads), 0, "the cache was not used");
    assert_eq!(cached["rows"], counted["rows"]);
    drop(deliveries);
    drop(restarted);

    let cache = home.join("data/agents/usage.json");
    assert!(cache.is_file());
    fs::remove_file(&cache).unwrap();
    let (probe, reads) = watched();
    let rebuilt = desk_with(&home, probe);
    let deliveries = rebuilt.events().subscribe_addressed();
    let again = complete(&rebuilt, &deliveries, "day");
    let sizes: u64 = reads
        .lock()
        .unwrap()
        .opened
        .iter()
        .filter(|p| p.extension().is_some_and(|e| e == "jsonl"))
        .map(|p| fs::metadata(p).unwrap().len())
        .sum();
    assert_eq!(bytes(&reads), sizes, "every session file is read once");
    assert_eq!(again["rows"], counted["rows"]);
}

#[test]
fn usage_changed_names_the_accounts_that_moved() {
    let home = usage_home("usage-changed");
    let core = desk(&home);
    let subscribe = json!({ "permission": "events:subscribe", "names": ["agents.usage.changed"] });
    grant(&core, NOTES, subscribe.clone());
    call(
        &core,
        NOTES,
        "events.subscribe",
        json!({ "names": ["agents.usage.changed"], "scope": subscribe }),
    )
    .unwrap();
    let deliveries = core.events().subscribe_addressed();
    complete(&core, &deliveries, "day");
    let (claude, _) = account_ids(&core);
    std::thread::sleep(Duration::from_millis(300));
    let _ = drain(&deliveries);

    usage(&core, "day");
    std::thread::sleep(Duration::from_millis(500));
    assert!(
        named(&deliveries, "agents.usage.changed").is_empty(),
        "an event without a change"
    );

    let mut file = OpenOptions::new()
        .append(true)
        .open(claude_file(&home))
        .unwrap();
    file.write_all(ten_turns().as_bytes()).unwrap();
    drop(file);
    usage(&core, "day");
    let seen = wait_for(&deliveries, "agents.usage.changed");
    assert_eq!(
        seen.data()["accounts"],
        json!([{ "agent": "claude", "account": claude }])
    );
    assert!(seen.is_for("desk"));
    assert!(seen.is_for(NOTES));
    std::thread::sleep(Duration::from_millis(500));
    assert!(
        named(&deliveries, "agents.usage.changed").is_empty(),
        "more than one event"
    );
}
