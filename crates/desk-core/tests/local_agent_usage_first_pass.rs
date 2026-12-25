//! The first count of agents.usage (#863) goes on off the request thread: the first call answers at
//! once with what is counted so far, other calls are answered meanwhile, and later calls show the
//! count moving back through the files, most recently changed first, until it is complete.

#[path = "fixtures/local-agents/kit.rs"]
mod kit;
mod support;

use std::fs::File;
use std::time::{Duration, Instant, SystemTime};

use desk_core::UsageProbe;
use kit::*;
use serde_json::json;
use support::*;

const WAIT: Duration = Duration::from_millis(400);

/// Give each session file its own modification time, an hour apart, the Claude ones newest.
fn stagger(home: &std::path::Path) {
    let mut files = Vec::new();
    for dir in [
        ".claude/projects",
        ".codex/sessions",
        ".codex/archived_sessions",
    ] {
        let mut stack = vec![home.join(dir)];
        while let Some(dir) = stack.pop() {
            for entry in std::fs::read_dir(&dir).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    stack.push(path);
                } else {
                    files.push(path);
                }
            }
        }
    }
    files.sort();
    files.reverse();
    let now = SystemTime::now();
    for (n, path) in files.iter().enumerate() {
        let at = now - Duration::from_secs(3600 * (n as u64 + 1));
        File::options()
            .write(true)
            .open(path)
            .unwrap()
            .set_modified(at)
            .unwrap();
    }
}

#[test]
fn the_first_answer_comes_at_once_and_later_ones_show_progress() {
    let home = usage_home("usage-first");
    stagger(&home);
    let probe = UsageProbe {
        chunk_wait: Some(WAIT),
        ..UsageProbe::default()
    };
    let core = desk_with(&home, probe);
    let deliveries = core.events().subscribe_addressed();

    let asked = Instant::now();
    let first = usage(&core, "day");
    assert!(
        asked.elapsed() < WAIT,
        "the first answer waited {:?}",
        asked.elapsed()
    );
    assert_eq!(first["complete"], false);
    assert!(first.get("countedThrough").is_none());

    let asked = Instant::now();
    agents(&core, "agents.list", json!({})).unwrap();
    assert!(asked.elapsed() < WAIT, "another call waited for the count");

    let mut through = Vec::new();
    let mut sizes = Vec::new();
    let last = loop {
        let seen = wait_for(&deliveries, "agents.usage.changed");
        assert!(!seen.data()["accounts"].as_array().unwrap().is_empty());
        let answer = usage(&core, "day");
        sizes.push(total(&answer["rows"], "turns"));
        if answer["complete"] == true {
            break answer;
        }
        if let Some(at) = answer["countedThrough"].as_str() {
            through.push(at.to_owned());
        }
    };
    assert!(through.len() >= 2, "{through:?}");
    assert!(through.windows(2).all(|w| w[0] >= w[1]), "{through:?}");
    assert!(through.first() > through.last(), "{through:?}");
    assert!(sizes.windows(2).all(|w| w[0] <= w[1]), "{sizes:?}");
    assert_eq!(placeheld(&core, &last), table("day"));
}
