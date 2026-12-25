//! Routines an event starts (ADR 0501), in the book on a fake clock: a burst joined into one run
//! that gets the list, the cap on runs per hour, and that what a routine's own run changed never
//! starts it.

#[path = "routine_events/mod.rs"]
mod events;
#[path = "routines/mod.rs"]
mod fixtures;

use desk_bridge::{RoutineRunState, RoutineStart};
use desk_core::routines::Book;
use events::*;
use fixtures::*;
use serde_json::json;
use std::time::Duration;

fn secs(n: u64) -> Duration {
    Duration::from_secs(n)
}

fn downloads(join: u64, extra: serde_json::Value) -> desk_bridge::Routine {
    on(
        "downloads",
        json!({ "path": { "path": "~/Downloads" } }),
        join,
        extra,
    )
}

#[test]
fn events_close_together_make_one_run_with_the_list() {
    let mut book = Book::open(None);
    let at = utc(2026, 12, 11, 10, 0);
    let listed = book.set(downloads(30, json!({})), at).unwrap();
    assert!(listed.next_at.is_none(), "an event routine has no time");
    assert!(book.due(at + minutes(60)).is_empty(), "nor is it ever due");
    for (n, file) in ["a.pdf", "b.pdf", "c.pdf"].iter().enumerate() {
        let path = format!("~/Downloads/{file}");
        assert!(book.happen("downloads", landed(&path), at + secs(n as u64 * 10)));
    }
    assert_eq!(book.list(at + secs(20))[0].waiting, Some(3));
    assert!(book.bursts(at + secs(29)).is_empty(), "it waits for more");
    let started = book.bursts(at + secs(30));
    assert_eq!(started.len(), 1, "one run for the burst");
    let run = &started[0].run;
    assert_eq!(run.start, RoutineStart::Event);
    assert_eq!(run.events, Some(3));
    assert_eq!(started[0].events.len(), 3);
    assert!(started[0].events[2].contains("c.pdf"));
    assert_eq!(book.list(at + secs(30))[0].waiting.unwrap_or(0), 0);

    // An event while the run goes on waits for it to end, then starts the next.
    assert!(book.happen("downloads", landed("~/Downloads/d.pdf"), at + secs(40)));
    assert!(book.bursts(at + secs(80)).is_empty(), "one run at a time");
    let id = run.run_id.clone();
    book.end(&id, RoutineRunState::Done, None, None, at + secs(90));
    let next = book.bursts(at + secs(91));
    assert_eq!(next.len(), 1);
    assert_eq!(next[0].events.len(), 1);
    assert!(next[0].events[0].contains("d.pdf"));
}

#[test]
fn a_routine_runs_no_more_than_its_cap_per_hour() {
    let mut book = Book::open(None);
    let at = utc(2026, 12, 11, 10, 0);
    book.set(downloads(0, json!({ "limits": { "perHour": 2 } })), at)
        .unwrap();
    for n in 0..2u64 {
        let now = at + minutes(n * 10);
        assert!(book.happen("downloads", landed(&format!("~/Downloads/{n}")), now));
        let started = book.bursts(now);
        assert_eq!(started.len(), 1, "run {n}");
        let id = started[0].run.run_id.clone();
        book.end(&id, RoutineRunState::Done, None, None, now + secs(5));
    }
    let third = at + minutes(30);
    assert!(book.happen("downloads", landed("~/Downloads/x"), third));
    assert!(book.happen("downloads", landed("~/Downloads/y"), third + secs(1)));
    assert!(book.bursts(third + secs(2)).is_empty(), "past two an hour");
    assert_eq!(
        book.list(third + secs(2))[0].waiting,
        Some(2),
        "kept, not dropped"
    );
    assert!(book.bursts(at + minutes(59)).is_empty());
    let later = book.bursts(at + minutes(60) + secs(1));
    assert_eq!(later.len(), 1, "the hour freed up");
    assert_eq!(later[0].events.len(), 2, "joined into one run");

    // A timed routine has no cap of its own per hour.
    let mut book = Book::open(None);
    book.set(every("often", 5, json!({ "limits": { "perDay": 50 } })), at)
        .unwrap();
    for n in 1..=6u64 {
        let due = book.due(at + minutes(n * 5));
        assert_eq!(due.len(), 1, "time {n}");
        let id = due[0].run.run_id.clone();
        book.end(
            &id,
            RoutineRunState::Done,
            None,
            None,
            at + minutes(n * 5) + secs(1),
        );
    }
}

#[test]
fn what_a_routines_own_run_changed_never_starts_it() {
    let mut book = Book::open(None);
    let at = utc(2026, 12, 11, 10, 0);
    book.set(downloads(0, json!({})), at).unwrap();
    assert!(book.happen("downloads", landed("~/Downloads/a.pdf"), at));
    let started = book.bursts(at);
    let run = started[0].run.run_id.clone();
    // The run moves the file into Documents: what it sent and what came back are its own.
    book.mark(
        &run,
        &[
            "~/Downloads/a.pdf".to_owned(),
            "~/Documents/Bills".to_owned(),
        ],
    );
    let own = |p: &str| landed(p);
    assert!(!book.happen("downloads", own("~/Downloads/a.pdf"), at + secs(1)));
    assert!(
        !book.happen("downloads", own("~/Documents/Bills/a.pdf"), at + secs(2)),
        "under a folder it named"
    );
    book.end(&run, RoutineRunState::Done, None, None, at + secs(10));
    assert!(
        !book.happen("downloads", own("~/Downloads/a.pdf"), at + minutes(5)),
        "nor just after"
    );
    assert_eq!(book.list(at + minutes(5))[0].waiting.unwrap_or(0), 0);
    assert!(book.bursts(at + minutes(5)).is_empty());
    // Someone else's file still starts it, and so does the same path once the run is long over.
    assert!(book.happen("downloads", landed("~/Downloads/b.pdf"), at + minutes(6)));
    assert_eq!(book.bursts(at + minutes(6)).len(), 1);
    let mut book2 = Book::open(None);
    book2.set(downloads(0, json!({})), at).unwrap();
    assert!(book2.happen("downloads", landed("~/Downloads/a.pdf"), at));
    let first = book2.bursts(at)[0].run.run_id.clone();
    book2.mark(&first, &["~/Downloads/a.pdf".to_owned()]);
    book2.end(&first, RoutineRunState::Done, None, None, at + secs(10));
    assert!(book2.happen("downloads", landed("~/Downloads/a.pdf"), at + minutes(11)));
    // A mark of another routine's run is not this one's.
    assert!(
        !book2.happen("nobody", landed("~/Downloads/z"), at),
        "no such routine"
    );
}
