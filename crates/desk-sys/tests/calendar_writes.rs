//! Writes to the calendar (ED-10, #1105) through `FakeCalendar`: events added, changed and deleted
//! by span, reminders added, changed, completed and deleted, a batch saved whole or not at all, and
//! nothing written without full access.

use desk_sys::ErrorCode;
use desk_sys::calendar::fake::FakeCalendar;
use desk_sys::calendar::{
    Authorization, Calendar, CalendarSource, Change, Entry, Event, EventFields, Reminder,
    ReminderFields, Span, Status,
};

const RANGE: (&str, &str) = ("2026-12-01T00:00:00+09:00", "2027-01-31T00:00:00+09:00");

fn calendar(id: &str, title: &str) -> Calendar {
    Calendar {
        id: id.into(),
        title: title.into(),
        color: None,
    }
}

fn event(id: &str, start: &str, end: &str, weekly: bool) -> Event {
    Event {
        id: id.into(),
        calendar: "work".into(),
        title: "Standup".into(),
        start: start.into(),
        end: end.into(),
        all_day: false,
        location: None,
        recurrence: weekly.then(|| "FREQ=WEEKLY".to_owned()),
        attendees: Vec::new(),
    }
}

/// A single 15:00 meeting and a weekly standup on four Mondays.
fn fake() -> FakeCalendar {
    let mut events = vec![event(
        "one",
        "2026-12-14T15:00:00+09:00",
        "2026-12-14T16:00:00+09:00",
        false,
    )];
    for day in [7, 14, 21, 28] {
        let start = format!("2026-12-{day:02}T09:00:00+09:00");
        let end = format!("2026-12-{day:02}T09:15:00+09:00");
        events.push(event("standup", &start, &end, true));
    }
    let reminder = Reminder {
        id: "bank".into(),
        list: "todo".into(),
        title: "Call the bank".into(),
        due: None,
        completed: None,
        priority: None,
    };
    FakeCalendar::new()
        .with_calendars(vec![
            calendar("work", "Work"),
            calendar("todo", "To do"),
            calendar("holidays", "Holidays"),
        ])
        .with_accounts(&[("work", "iCloud")])
        .with_read_only(&["holidays"])
        .with_events(events)
        .with_reminders(vec![reminder])
}

fn starts(source: &FakeCalendar, id: &str) -> Vec<String> {
    let events = source.events(RANGE.0, RANGE.1).unwrap();
    events
        .into_iter()
        .filter(|e| e.id == id)
        .map(|e| e.start)
        .collect()
}

fn hour_later(occurrence: &str) -> EventFields {
    let start = occurrence.replace("T09:", "T10:");
    EventFields {
        start: Some(start),
        ..EventFields::default()
    }
}

fn update(occurrence: &str, span: Span) -> Change {
    Change::UpdateEvent {
        id: "standup".into(),
        occurrence: Some(occurrence.into()),
        span,
        fields: hour_later(occurrence),
    }
}

#[test]
fn the_fake_adds_changes_and_deletes_events_by_span() {
    let source = fake();
    assert_eq!(
        source.writable("work").unwrap().account.as_deref(),
        Some("iCloud")
    );
    assert!(!source.writable("holidays").unwrap().writable);

    // The 15:00 meeting moves to 16:00 and keeps its hour.
    let moved = Change::UpdateEvent {
        id: "one".into(),
        occurrence: None,
        span: Span::This,
        fields: EventFields {
            start: Some("2026-12-14T16:00:00+09:00".into()),
            ..EventFields::default()
        },
    };
    let saved = source.save(&[moved]).unwrap();
    let Some(Entry::Event(after)) = &saved[0].after else {
        panic!("an event")
    };
    assert_eq!(after.end, "2026-12-14T17:00:00+09:00");
    assert!(
        matches!(&saved[0].before, Some(Entry::Event(e)) if e.start == "2026-12-14T15:00:00+09:00")
    );
    assert!(!saved[0].series);

    let second = "2026-12-14T09:00:00+09:00";
    source.save(&[update(second, Span::This)]).unwrap();
    assert_eq!(
        starts(&source, "standup"),
        [
            "2026-12-07T09:00:00+09:00",
            "2026-12-14T10:00:00+09:00",
            "2026-12-21T09:00:00+09:00",
            "2026-12-28T09:00:00+09:00"
        ]
    );
    let third = "2026-12-21T09:00:00+09:00";
    let saved = source.save(&[update(third, Span::Following)]).unwrap();
    assert!(saved[0].series);
    assert_eq!(
        starts(&source, "standup"),
        [
            "2026-12-07T09:00:00+09:00",
            "2026-12-14T10:00:00+09:00",
            "2026-12-21T10:00:00+09:00",
            "2026-12-28T10:00:00+09:00"
        ]
    );
    source
        .save(&[update("2026-12-07T09:00:00+09:00", Span::All)])
        .unwrap();
    assert_eq!(starts(&source, "standup")[0], "2026-12-07T10:00:00+09:00");
    assert_eq!(starts(&source, "standup")[3], "2026-12-28T11:00:00+09:00");

    let delete = |at: &str, span| Change::DeleteEvent {
        id: "standup".into(),
        occurrence: Some(at.into()),
        span,
    };
    source
        .save(&[delete("2026-12-28T11:00:00+09:00", Span::This)])
        .unwrap();
    assert_eq!(starts(&source, "standup").len(), 3);
    source
        .save(&[delete("2026-12-14T11:00:00+09:00", Span::Following)])
        .unwrap();
    assert_eq!(starts(&source, "standup"), ["2026-12-07T10:00:00+09:00"]);
    source
        .save(&[delete("2026-12-07T10:00:00+09:00", Span::All)])
        .unwrap();
    assert!(starts(&source, "standup").is_empty());

    let add = Change::AddEvent {
        calendar: "work".into(),
        title: "Dentist".into(),
        start: "2026-12-15T10:00:00+09:00".into(),
        end: "2026-12-15T11:00:00+09:00".into(),
        all_day: false,
        location: Some("Main St".into()),
        notes: Some("Bring the card".into()),
    };
    let saved = source.save(&[add]).unwrap();
    assert!(saved[0].before.is_none());
    let Some(Entry::Event(added)) = &saved[0].after else {
        panic!("an event")
    };
    assert_eq!(starts(&source, &added.id), ["2026-12-15T10:00:00+09:00"]);
}

#[test]
fn the_fake_adds_changes_completes_and_deletes_reminders() {
    let source = fake();
    let add = Change::AddReminder {
        list: "todo".into(),
        title: "Pay rent".into(),
        due: Some("2026-12-12T09:00:00+09:00".into()),
        priority: None,
    };
    let saved = source.save(&[add]).unwrap();
    let Some(Entry::Reminder(rent)) = &saved[0].after else {
        panic!("a reminder")
    };
    let rent = rent.id.clone();
    let fields = ReminderFields {
        title: Some("Call the bank at 10".into()),
        ..ReminderFields::default()
    };
    source
        .save(&[Change::UpdateReminder {
            id: "bank".into(),
            fields,
        }])
        .unwrap();
    source
        .save(&[Change::CompleteReminder {
            id: rent.clone(),
            done: true,
        }])
        .unwrap();
    let open = source.reminders(Status::Open).unwrap();
    assert_eq!(
        open.iter().map(|r| r.title.as_str()).collect::<Vec<_>>(),
        ["Call the bank at 10"]
    );
    let done = source.reminders(Status::Completed).unwrap();
    assert_eq!(done[0].id, rent);
    source
        .save(&[Change::DeleteReminder { id: "bank".into() }])
        .unwrap();
    assert_eq!(source.reminders(Status::All).unwrap().len(), 1);
}

#[test]
fn a_batch_saves_whole_or_not_at_all() {
    let source = fake();
    let move_one = Change::UpdateEvent {
        id: "one".into(),
        occurrence: None,
        span: Span::This,
        fields: EventFields {
            title: Some("Moved".into()),
            ..EventFields::default()
        },
    };
    let unknown = Change::DeleteEvent {
        id: "nothing".into(),
        occurrence: None,
        span: Span::This,
    };
    let err = source.save(&[move_one.clone(), unknown]).unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFound);
    let into_holidays = Change::AddEvent {
        calendar: "holidays".into(),
        title: "Party".into(),
        start: "2026-12-24T18:00:00+09:00".into(),
        end: "2026-12-24T21:00:00+09:00".into(),
        all_day: false,
        location: None,
        notes: None,
    };
    let err = source.save(&[move_one, into_holidays]).unwrap_err();
    assert_eq!(err.code, ErrorCode::PermissionDenied);
    let events = source.events(RANGE.0, RANGE.1).unwrap();
    assert!(
        events.iter().all(|e| e.title == "Standup"),
        "nothing of either batch was saved"
    );
    assert_eq!(source.saves(), 0);
}

#[test]
fn a_write_needs_full_access() {
    for authorization in [
        Authorization::NotDetermined,
        Authorization::Denied,
        Authorization::WriteOnly,
    ] {
        let source = fake().with_authorization(authorization);
        let err = source
            .save(&[Change::DeleteReminder { id: "bank".into() }])
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::PermissionDenied, "{authorization:?}");
        assert_eq!(source.saves(), 0);
    }
}
