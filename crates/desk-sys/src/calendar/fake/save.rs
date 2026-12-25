//! The fake's writes, on a copy of its data that `save` keeps only when every change applied. An
//! occurrence of a repeating event is an `Event` sharing its id with the others; a change by span
//! moves the later ones by the same amount, as EventKit does.

use std::collections::BTreeSet;

use time::format_description::well_known::Rfc3339;
use time::{Duration, OffsetDateTime};

use super::Data;
use crate::calendar::write::{no_entry, read_only};
use crate::calendar::{Change, Entry, Event, Reminder, Saved, Span, parse_time};
use crate::{Error, ErrorCode};

fn time(text: &str) -> Result<OffsetDateTime, Error> {
    parse_time(text).ok_or_else(|| {
        let bad = format!("{text:?} is not an RFC 3339 time with an offset");
        Error::new(ErrorCode::InvalidParams, bad)
    })
}

fn text(time: OffsetDateTime) -> String {
    time.format(&Rfc3339).unwrap_or_default()
}

/// `text` moved by `by`, in its own offset.
fn moved(text_at: &str, by: Duration) -> Result<String, Error> {
    Ok(text(time(text_at)? + by))
}

fn writable(read_only_ids: &BTreeSet<String>, calendar: &str) -> Result<(), Error> {
    if read_only_ids.contains(calendar) {
        return Err(read_only(calendar));
    }
    Ok(())
}

/// The indexes of the occurrences a change reaches, the one named first.
fn reached(
    data: &Data,
    id: &str,
    occurrence: Option<&str>,
    span: Span,
) -> Result<Vec<usize>, Error> {
    let named = data.events.iter().position(|e| {
        e.id == id && occurrence.is_none_or(|at| parse_time(at) == parse_time(&e.start))
    });
    let named = named.ok_or_else(|| no_entry(id))?;
    let from = time(&data.events[named].start)?;
    let mut indexes = vec![named];
    for (index, event) in data.events.iter().enumerate() {
        if index == named || event.id != id {
            continue;
        }
        let later = parse_time(&event.start).is_some_and(|start| start > from);
        if span == Span::All || (span == Span::Following && later) {
            indexes.push(index);
        }
    }
    Ok(indexes)
}

fn reminder_at(data: &Data, id: &str) -> Result<usize, Error> {
    data.reminders
        .iter()
        .position(|r| r.id == id)
        .ok_or_else(|| no_entry(id))
}

pub(super) fn apply(
    data: &mut Data,
    change: &Change,
    read_only_ids: &BTreeSet<String>,
) -> Result<Saved, Error> {
    let saved = |before: Option<Entry>, after: Option<Entry>, series: bool| Saved {
        before,
        after,
        series,
    };
    match change {
        Change::AddEvent {
            calendar,
            title,
            start,
            end,
            all_day,
            location,
            notes: _,
        } => {
            writable(read_only_ids, calendar)?;
            if time(end)? < time(start)? {
                return Err(Error::new(
                    ErrorCode::InvalidParams,
                    "the end is before the start",
                ));
            }
            data.next += 1;
            let event = Event {
                id: format!("fake-event-{}", data.next),
                calendar: calendar.clone(),
                title: title.clone(),
                start: start.clone(),
                end: end.clone(),
                all_day: *all_day,
                location: location.clone(),
                recurrence: None,
                attendees: Vec::new(),
            };
            data.events.push(event.clone());
            Ok(saved(None, Some(Entry::Event(event)), false))
        }
        Change::UpdateEvent {
            id,
            occurrence,
            span,
            fields,
        } => {
            let indexes = reached(data, id, occurrence.as_deref(), *span)?;
            let before = data.events[indexes[0]].clone();
            writable(read_only_ids, &before.calendar)?;
            let shift = match &fields.start {
                Some(start) => time(start)? - time(&before.start)?,
                None => Duration::ZERO,
            };
            let stretch = match &fields.end {
                Some(end) => time(end)? - time(&before.end)?,
                None => shift,
            };
            for index in &indexes {
                let event = &mut data.events[*index];
                event.start = moved(&event.start, shift)?;
                event.end = moved(&event.end, stretch)?;
                if let Some(title) = &fields.title {
                    event.title.clone_from(title);
                }
                if let Some(all_day) = fields.all_day {
                    event.all_day = all_day;
                }
                if let Some(location) = &fields.location {
                    event.location.clone_from(location);
                }
                if time(&event.end)? < time(&event.start)? {
                    return Err(Error::new(
                        ErrorCode::InvalidParams,
                        "the end is before the start",
                    ));
                }
            }
            let after = data.events[indexes[0]].clone();
            let series = indexes.len() > 1;
            Ok(saved(
                Some(Entry::Event(before)),
                Some(Entry::Event(after)),
                series,
            ))
        }
        Change::DeleteEvent {
            id,
            occurrence,
            span,
        } => {
            let mut indexes = reached(data, id, occurrence.as_deref(), *span)?;
            let before = data.events[indexes[0]].clone();
            writable(read_only_ids, &before.calendar)?;
            let series = indexes.len() > 1;
            indexes.sort_unstable();
            for index in indexes.into_iter().rev() {
                data.events.remove(index);
            }
            Ok(saved(Some(Entry::Event(before)), None, series))
        }
        Change::AddReminder {
            list,
            title,
            due,
            priority,
        } => {
            writable(read_only_ids, list)?;
            if let Some(due) = due {
                time(due)?;
            }
            data.next += 1;
            let reminder = Reminder {
                id: format!("fake-reminder-{}", data.next),
                list: list.clone(),
                title: title.clone(),
                due: due.clone(),
                completed: None,
                priority: *priority,
            };
            data.reminders.push(reminder.clone());
            Ok(saved(None, Some(Entry::Reminder(reminder)), false))
        }
        Change::UpdateReminder { id, fields } => {
            let index = reminder_at(data, id)?;
            let reminder = &mut data.reminders[index];
            writable(read_only_ids, &reminder.list)?;
            let before = reminder.clone();
            if let Some(title) = &fields.title {
                reminder.title.clone_from(title);
            }
            if let Some(due) = &fields.due {
                reminder.due.clone_from(due);
            }
            if let Some(priority) = fields.priority {
                reminder.priority = priority;
            }
            let after = reminder.clone();
            Ok(saved(
                Some(Entry::Reminder(before)),
                Some(Entry::Reminder(after)),
                false,
            ))
        }
        Change::CompleteReminder { id, done } => {
            let index = reminder_at(data, id)?;
            let reminder = &mut data.reminders[index];
            writable(read_only_ids, &reminder.list)?;
            let before = reminder.clone();
            reminder.completed = done.then(|| text(OffsetDateTime::now_utc()));
            let after = reminder.clone();
            Ok(saved(
                Some(Entry::Reminder(before)),
                Some(Entry::Reminder(after)),
                false,
            ))
        }
        Change::DeleteReminder { id } => {
            let index = reminder_at(data, id)?;
            writable(read_only_ids, &data.reminders[index].list)?;
            let before = data.reminders.remove(index);
            Ok(saved(Some(Entry::Reminder(before)), None, false))
        }
    }
}
