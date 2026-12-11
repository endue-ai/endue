//! The routines book (ADR 0500) on a fake clock: when a routine is due, what a missed time does,
//! no overlap, each limit, held calls approved later or lapsing, and what lasts across a restart.

#[path = "routines/mod.rs"]
mod fixtures;
mod support;

use desk_bridge::{RoutineAnswer, RoutineHeldState, RoutineLimit, RoutineRunState, RoutineStart};
use desk_core::routines::Book;
use fixtures::*;
use serde_json::json;
use support::home;

#[test]
fn a_routine_runs_when_its_time_comes() {
    let mut book = Book::open(None);
    // Friday 11 December 2026, 08:00 in Seoul (23:00 UTC the day before).
    let friday = utc(2026, 12, 10, 23, 0);
    book.set(routine("morning", json!({})), friday).unwrap();
    assert!(book.due(friday + minutes(59)).is_empty(), "not before nine");
    let due = book.due(friday + minutes(60));
    assert_eq!(due.len(), 1);
    assert_eq!(due[0].run.start, RoutineStart::Time);
    assert_eq!(due[0].run.state, RoutineRunState::Running);
    let run = due[0].run.run_id.clone();
    book.end(
        &run,
        RoutineRunState::Done,
        Some("Two meetings.".into()),
        None,
        friday + minutes(61),
    );
    // Saturday and Sunday nine o'clock pass by; Monday's comes.
    let listed = book.list(friday + minutes(62));
    assert_eq!(listed[0].next_at.as_deref(), Some("2026-12-14T00:00:00Z"));
    assert!(
        book.due(utc(2026, 12, 11, 23, 59)).is_empty(),
        "not on Saturday"
    );
    assert!(book.due(utc(2026, 12, 13, 0, 0)).is_empty(), "nor Sunday");
    // Monday 09:00 KST is Monday 00:00 UTC.
    assert_eq!(book.due(utc(2026, 12, 14, 0, 0)).len(), 1);

    let mut book = Book::open(None);
    let at = utc(2026, 12, 11, 10, 0);
    book.set(every("often", 30, json!({})), at).unwrap();
    assert!(book.due(at + minutes(29)).is_empty());
    let due = book.due(at + minutes(30));
    assert_eq!(due.len(), 1);
    book.end(
        &due[0].run.run_id,
        RoutineRunState::Done,
        None,
        None,
        at + minutes(31),
    );
    assert_eq!(book.due(at + minutes(60)).len(), 1, "each interval");
}

#[test]
fn a_missed_time_runs_once_or_is_skipped() {
    let set = utc(2026, 12, 11, 10, 0);
    let back = set + minutes(95); // three times went by while the computer slept
    let mut book = Book::open(None);
    book.set(every("once", 30, json!({ "missed": "once" })), set)
        .unwrap();
    book.set(every("skip", 30, json!({ "missed": "skip" })), set)
        .unwrap();
    let due = book.due(back);
    assert_eq!(due.len(), 1, "one run, not three, and none of skip");
    assert_eq!(due[0].routine.id, "once");
    assert_eq!(due[0].run.start, RoutineStart::Missed);
    // skip keeps its next time, after now.
    let skip = book
        .list(back)
        .into_iter()
        .find(|l| l.routine.id == "skip")
        .unwrap();
    assert_eq!(skip.next_at.as_deref(), Some("2026-12-11T12:00:00Z"));
    assert_eq!(book.due(utc(2026, 12, 11, 12, 0)).len(), 1);
}

#[test]
fn one_routine_never_runs_twice_at_once() {
    let at = utc(2026, 12, 11, 10, 0);
    let mut book = Book::open(None);
    book.set(every("slow", 5, json!({ "limits": { "minutes": 60 } })), at)
        .unwrap();
    let first = book.due(at + minutes(5));
    assert_eq!(first.len(), 1);
    assert!(book.due(at + minutes(10)).is_empty(), "still running");
    assert!(
        book.run_now("slow", at + minutes(11)).is_err(),
        "Run now waits too"
    );
    book.end(
        &first[0].run.run_id,
        RoutineRunState::Done,
        None,
        None,
        at + minutes(12),
    );
    assert_eq!(book.due(at + minutes(15)).len(), 1);
}

#[test]
fn each_limit_ends_the_run_and_says_so() {
    let at = utc(2026, 12, 11, 10, 0);
    let mut book = Book::open(None);
    let limits = json!({ "limits": { "calls": 2, "minutes": 3, "perDay": 2 } });
    book.set(every("tight", 5, limits), at).unwrap();
    // Calls: the third is refused, and the run ends limited by calls.
    let run = book.due(at + minutes(5)).remove(0).run.run_id;
    book.call(&run, "example.mail.latest").unwrap();
    book.call(&run, "example.mail.latest").unwrap();
    assert_eq!(
        book.call(&run, "example.mail.latest"),
        Err(RoutineLimit::Calls)
    );
    let ended = book
        .end(
            &run,
            RoutineRunState::Limited,
            None,
            Some(RoutineLimit::Calls),
            at + minutes(6),
        )
        .unwrap();
    assert_eq!(ended.limit, Some(RoutineLimit::Calls));
    assert_eq!(ended.calls, 2);
    assert_eq!(ended.did, ["example.mail.latest", "example.mail.latest"]);
    // Minutes: a run past its minutes is overdue.
    let run = book.due(at + minutes(10)).remove(0).run.run_id;
    assert!(book.overdue(at + minutes(12)).is_empty());
    assert_eq!(book.overdue(at + minutes(14)), std::slice::from_ref(&run));
    book.end(
        &run,
        RoutineRunState::Limited,
        None,
        Some(RoutineLimit::Minutes),
        at + minutes(14),
    );
    // Runs per day: two ran in these 24 hours, so the third time is skipped and says why.
    let due = book.due(at + minutes(15));
    assert!(due.is_empty());
    let runs = book.runs(Some("tight"), None, 10);
    assert_eq!(runs[0].state, RoutineRunState::Skipped);
    assert_eq!(runs[0].limit, Some(RoutineLimit::PerDay));
    // A day later it runs again.
    assert_eq!(book.due(at + minutes(5 + 24 * 60 + 5)).len(), 1);
}

#[test]
fn a_held_call_runs_when_approved_and_lapses_after_a_day() {
    let at = utc(2026, 12, 11, 10, 0);
    let mut book = Book::open(None);
    book.set(every("mail", 30, json!({})), at).unwrap();
    let run = book.due(at + minutes(30)).remove(0).run.run_id;
    let args = json!({ "to": "someone" }).as_object().cloned().unwrap();
    let first = book
        .hold(
            &run,
            "example.mail.send",
            "Send mail",
            args.clone(),
            at + minutes(31),
        )
        .unwrap();
    let second = book
        .hold(
            &run,
            "example.mail.send",
            "Send mail",
            args,
            at + minutes(31),
        )
        .unwrap();
    assert_eq!(first.state, RoutineHeldState::Waiting);
    assert_eq!(
        first.lapses_at,
        "2026-12-11T10:31:00Z".replace("11T10", "12T10")
    );
    let ended = book
        .end(&run, RoutineRunState::Done, None, None, at + minutes(32))
        .unwrap();
    assert_eq!(ended.waits, [first.held_id.clone(), second.held_id.clone()]);
    assert_eq!(book.waiting().len(), 2);
    // Approved: it is the core's to run now, once.
    let approved = book
        .answer(&first.held_id, RoutineAnswer::Approve, at + minutes(40))
        .unwrap();
    assert_eq!(approved.state, RoutineHeldState::Approved);
    assert!(
        book.answer(&first.held_id, RoutineAnswer::Approve, at + minutes(41))
            .is_err()
    );
    assert_eq!(book.held_ran(&first.held_id, true).unwrap().ok, Some(true));
    // Not answered within a day: lapsed, and it cannot be approved any more.
    assert!(book.lapse(at + minutes(31 + 24 * 60 - 1)).is_empty());
    let lapsed = book.lapse(at + minutes(31 + 24 * 60));
    assert_eq!(lapsed.len(), 1);
    assert_eq!(lapsed[0].state, RoutineHeldState::Lapsed);
    assert!(
        book.answer(
            &second.held_id,
            RoutineAnswer::Approve,
            at + minutes(32 + 24 * 60)
        )
        .is_err()
    );
    assert!(book.waiting().is_empty());
}

#[test]
fn routines_last_across_restarts() {
    let dir = home("routines-restart").join("routines");
    let at = utc(2026, 12, 11, 10, 0);
    let held = {
        let mut book = Book::open(Some(dir.clone()));
        book.set(every("kept", 30, json!({})), at).unwrap();
        let run = book.due(at + minutes(30)).remove(0).run.run_id;
        let args = json!({}).as_object().cloned().unwrap();
        let held = book
            .hold(
                &run,
                "example.mail.send",
                "Send mail",
                args,
                at + minutes(31),
            )
            .unwrap();
        book.end(
            &run,
            RoutineRunState::Done,
            Some("Done.".into()),
            None,
            at + minutes(32),
        );
        held
    };
    let mut book = Book::open(Some(dir));
    assert_eq!(book.list(at + minutes(33))[0].routine.id, "kept");
    assert_eq!(
        book.runs(None, None, 10)[0].answer.as_deref(),
        Some("Done.")
    );
    assert_eq!(book.waiting()[0].held_id, held.held_id);
    // A run going on when the desk quit is not running after it.
    assert!(!book.list(at + minutes(33))[0].running);
    assert_eq!(book.due(at + minutes(60)).len(), 1);
}

#[test]
fn a_routine_must_say_when_and_what() {
    let at = utc(2026, 12, 11, 10, 0);
    let mut book = Book::open(None);
    let bad_zone = json!({ "when": { "at": ["09:00"], "zone": "Mars/Olympus" } });
    assert!(book.set(routine("zone", bad_zone), at).is_err());
    assert!(
        book.set(routine("blank", json!({ "line": "   " })), at)
            .is_err()
    );
    assert!(
        book.set(routine("paused", json!({ "enabled": false })), at)
            .is_ok()
    );
    assert_eq!(
        book.list(at)[0].next_at,
        None,
        "a paused routine has no next time"
    );
    assert!(book.due(utc(2026, 12, 14, 0, 0)).is_empty());
}
