//! When the minute's check stops a run left mid-work (`stale`), over every standing, quiet time and
//! answer the process table can give: the odd cases of docs/qa/TESTING.md.

use std::path::Path;
use std::sync::Mutex;
use std::time::SystemTime;

use super::*;

const MINUTE: i64 = 60_000;
const HOUR: i64 = 60 * MINUTE;

/// A board whose process table answers `alive`, and which counts how often it was asked.
struct Table {
    alive: Option<bool>,
    asked: Mutex<u32>,
}

impl Board for Table {
    fn now(&self) -> SystemTime {
        SystemTime::UNIX_EPOCH
    }
    fn last_run(&self, _: &str) -> Option<(u32, bool)> {
        None
    }
    fn claim(&self, _: &str) -> Claim {
        Claim::No
    }
    fn show(&self, _: &Shown, _: bool) {}
    fn forget(&self, _: &str, _: u32) {}
    fn left_out(&self, _: LocalAgentId, _: &str, _: &Path) {}
    fn alive(&self, _: LocalAgentId, _: Option<&str>) -> Option<bool> {
        *self.asked.lock().unwrap() += 1;
        self.alive
    }
    fn stop_others(&self, _: &[String]) {}
}

fn table(alive: Option<bool>) -> Table {
    Table {
        alive,
        asked: Mutex::new(0),
    }
}

/// A followed session last heard at 0, in `/work/api`.
fn followed() -> Followed {
    let path = Path::new("/p/5b1c2d3e-0f1a-4b2c-9d3e-4f5a6b7c8d9e.jsonl");
    let mut f = Followed::of(LocalAgentId::Claude, path).unwrap();
    f.heard.last_at = Some(0);
    f.heard.cwd = Some("/work/api".to_owned());
    f
}

#[test]
fn a_run_at_work_stops_once_its_program_is_gone_for_half_an_hour() {
    let f = followed();
    let running = Standing::Running;
    for (quiet, alive, stops) in [
        (29 * MINUTE, Some(false), false),
        (30 * MINUTE, Some(false), true),
        (30 * MINUTE, Some(true), false),
        (30 * MINUTE, None, false),
        (5 * HOUR, Some(true), false),
        (5 * HOUR, None, false),
        // No step of a turn takes six hours: silent that long, it stops whatever the table says.
        (6 * HOUR, Some(true), true),
        (6 * HOUR, None, true),
        (30 * 24 * HOUR, None, true),
    ] {
        let board = table(alive);
        assert_eq!(
            stale(&board, &f, &running, quiet),
            stops,
            "quiet {quiet} ms, alive {alive:?}"
        );
    }
}

#[test]
fn a_run_that_waits_for_the_person_stops_only_after_a_day_with_its_program_not_seen() {
    let f = followed();
    for waiting in [
        Standing::Answer("Keep it?".into()),
        Standing::Approval("rm -rf build".into()),
    ] {
        for (quiet, alive, stops) in [
            (23 * HOUR, Some(false), false),
            (24 * HOUR, Some(true), false),
            (24 * HOUR, Some(false), true),
            (24 * HOUR, None, true),
        ] {
            assert_eq!(
                stale(&table(alive), &f, &waiting, quiet),
                stops,
                "{waiting:?} quiet {quiet} ms, alive {alive:?}"
            );
        }
    }
}

#[test]
fn an_ended_run_or_one_never_heard_is_never_stopped_and_asks_no_table() {
    let mut f = followed();
    for ended in [
        Standing::Done,
        Standing::Stopped,
        Standing::Failed {
            why: "boom".into(),
            limit: false,
        },
    ] {
        let board = table(Some(false));
        assert!(!stale(&board, &f, &ended, 365 * 24 * HOUR));
        assert_eq!(*board.asked.lock().unwrap(), 0);
    }
    f.heard.last_at = None;
    assert!(!stale(
        &table(Some(false)),
        &f,
        &Standing::Running,
        365 * 24 * HOUR
    ));
    // A run quiet for less than half an hour does not read the process table at all.
    let board = table(Some(false));
    f.heard.last_at = Some(0);
    assert!(!stale(&board, &f, &Standing::Running, 10 * MINUTE));
    assert_eq!(*board.asked.lock().unwrap(), 0);
}

#[test]
fn untitled_runs_name_their_program_and_folder_in_no_language() {
    assert_eq!(untitled(LocalAgentId::Codex, Some("api")), "Codex · api");
    assert_eq!(
        untitled(LocalAgentId::Claude, Some("Desk")),
        "Claude Code · Desk"
    );
    assert_eq!(untitled(LocalAgentId::Codex, Some("  ")), "Codex");
    assert_eq!(untitled(LocalAgentId::Codex, None), "Codex");
    for agent in [LocalAgentId::Codex, LocalAgentId::Claude] {
        assert!(!untitled(agent, Some("x")).contains("session"));
    }
}
