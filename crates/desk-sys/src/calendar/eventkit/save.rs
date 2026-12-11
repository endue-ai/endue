//! EventKit writes: a batch saved with `commit: NO` for each change and one `commit:` at the end,
//! and `reset` when any change fails, so nothing of a failed batch reaches the store. An occurrence
//! is found by its item id and start; `Span::All` acts on the first occurrence with future events.
//! Every block calls a setter, a factory or a save with the arguments EventKit documents.

use objc2::rc::{Retained, autoreleasepool};
use objc2_event_kit::{EKCalendarItem, EKEvent, EKEventStore, EKReminder, EKSpan};
use objc2_foundation::{NSError, NSString};
use time::Duration;

use super::fields::{ek_priority, set_due, set_event, set_reminder};
use super::{EventKit, Store, convert};
use crate::calendar::write::{no_entry, read_only, write_denied};
use crate::calendar::{Authorization, Change, Entry, Saved, Span, Writable, parse_time};
use crate::{Error, ErrorCode};

fn failed(what: &str, error: &NSError) -> Error {
    let message = error.localizedDescription().to_string();
    Error::new(
        ErrorCode::IoError,
        format!("EventKit refused {what}: {message}"),
    )
}

fn time(text: &str) -> Result<time::OffsetDateTime, Error> {
    parse_time(text).ok_or_else(|| {
        let bad = format!("{text:?} is not an RFC 3339 time with an offset");
        Error::new(ErrorCode::InvalidParams, bad)
    })
}

fn calendar(
    store: &EKEventStore,
    id: &str,
) -> Result<Retained<objc2_event_kit::EKCalendar>, Error> {
    // SAFETY: a lookup by identifier on the store.
    let found = unsafe { store.calendarWithIdentifier(&NSString::from_str(id)) };
    let found =
        found.ok_or_else(|| Error::new(ErrorCode::NotFound, format!("no calendar {id}")))?;
    // SAFETY: a getter of a calendar the store returned.
    if !unsafe { found.allowsContentModifications() } {
        return Err(read_only(id));
    }
    Ok(found)
}

/// The occurrence of `id` starting at `occurrence`, or the item itself for a single event.
fn event(
    store: &EKEventStore,
    id: &str,
    occurrence: Option<&str>,
) -> Result<Retained<EKEvent>, Error> {
    let Some(at) = occurrence else {
        // SAFETY: a lookup by identifier on the store.
        let item = unsafe { store.calendarItemWithIdentifier(&NSString::from_str(id)) };
        return item
            .and_then(|item| item.downcast::<EKEvent>().ok())
            .ok_or_else(|| no_entry(id));
    };
    let start = time(at)?;
    let (from, to) = (start - Duration::seconds(1), start + Duration::seconds(1));
    let (from, to) = (convert::ns_date(from), convert::ns_date(to));
    // SAFETY: a predicate from the store's own factory over every calendar, then its fetch.
    let found = unsafe {
        let predicate = store.predicateForEventsWithStartDate_endDate_calendars(&from, &to, None);
        store.eventsMatchingPredicate(&predicate)
    };
    found
        .iter()
        .find(|event| {
            let item: &EKCalendarItem = event;
            // SAFETY: getters of an event the store returned.
            let same = unsafe { item.calendarItemIdentifier() }.to_string() == id;
            same && convert::event(event).is_some_and(|(at, _, _)| at == start)
        })
        .ok_or_else(|| no_entry(id))
}

fn reminder(store: &EKEventStore, id: &str) -> Result<Retained<EKReminder>, Error> {
    // SAFETY: a lookup by identifier on the store.
    let item = unsafe { store.calendarItemWithIdentifier(&NSString::from_str(id)) };
    item.and_then(|item| item.downcast::<EKReminder>().ok())
        .ok_or_else(|| no_entry(id))
}

fn entry_of_event(event: &EKEvent) -> Option<Entry> {
    convert::event(event).map(|(_, _, event)| Entry::Event(event))
}

fn writable_item(item: &EKCalendarItem) -> Result<(), Error> {
    // SAFETY: getters of an item the store returned.
    let calendar = unsafe { item.calendar() };
    match calendar {
        Some(calendar) if unsafe { calendar.allowsContentModifications() } => Ok(()),
        Some(calendar) => Err(read_only(
            &unsafe { calendar.calendarIdentifier() }.to_string(),
        )),
        None => Ok(()),
    }
}

fn apply(store: &EKEventStore, change: &Change) -> Result<Saved, Error> {
    let saved = |before, after, series| Saved {
        before,
        after,
        series,
    };
    let span = |span: Span| match span {
        Span::This => EKSpan::ThisEvent,
        Span::Following | Span::All => EKSpan::FutureEvents,
    };
    match change {
        Change::AddEvent {
            calendar: id,
            title,
            start,
            end,
            all_day,
            location,
        } => {
            let calendar = calendar(store, id)?;
            // SAFETY: a new event of this store, its setters and its save with commit NO.
            unsafe {
                let event = EKEvent::eventWithEventStore(store);
                let item: &EKCalendarItem = &event;
                item.setCalendar(Some(&calendar));
                item.setTitle(Some(&NSString::from_str(title)));
                event.setStartDate(Some(&convert::ns_date(time(start)?)));
                event.setEndDate(Some(&convert::ns_date(time(end)?)));
                event.setAllDay(*all_day);
                item.setLocation(location.as_deref().map(NSString::from_str).as_deref());
                store
                    .saveEvent_span_commit_error(&event, EKSpan::ThisEvent, false)
                    .map_err(|e| failed("the new event", &e))?;
                Ok(saved(None, entry_of_event(&event), false))
            }
        }
        Change::UpdateEvent {
            id,
            occurrence,
            span: which,
            fields,
        } => {
            let named = event(store, id, occurrence.as_deref())?;
            writable_item(&named)?;
            let before = entry_of_event(&named);
            let shift = match (&fields.start, convert::event(&named)) {
                (Some(start), Some((at, _, _))) => time(start)? - at,
                _ => Duration::ZERO,
            };
            let target = first_if_all(store, named, *which)?;
            set_event(&target, fields, shift)?;
            // SAFETY: the save of an event of this store, with commit NO.
            unsafe { store.saveEvent_span_commit_error(&target, span(*which), false) }
                .map_err(|e| failed("the change", &e))?;
            let series = *which != Span::This && occurrence.is_some();
            Ok(saved(before, entry_of_event(&target), series))
        }
        Change::DeleteEvent {
            id,
            occurrence,
            span: which,
        } => {
            let named = event(store, id, occurrence.as_deref())?;
            writable_item(&named)?;
            let before = entry_of_event(&named);
            let target = first_if_all(store, named, *which)?;
            // SAFETY: the removal of an event of this store, with commit NO.
            unsafe { store.removeEvent_span_commit_error(&target, span(*which), false) }
                .map_err(|e| failed("the deletion", &e))?;
            Ok(saved(
                before,
                None,
                *which != Span::This && occurrence.is_some(),
            ))
        }
        Change::AddReminder {
            list,
            title,
            due,
            priority,
        } => {
            let calendar = calendar(store, list)?;
            // SAFETY: a new reminder of this store, its setters and its save with commit NO.
            unsafe {
                let reminder = EKReminder::reminderWithEventStore(store);
                let item: &EKCalendarItem = &reminder;
                item.setCalendar(Some(&calendar));
                item.setTitle(Some(&NSString::from_str(title)));
                set_due(&reminder, due.as_deref())?;
                reminder.setPriority(ek_priority(*priority));
                store
                    .saveReminder_commit_error(&reminder, false)
                    .map_err(|e| failed("the new reminder", &e))?;
                Ok(saved(
                    None,
                    Some(Entry::Reminder(convert::reminder(&reminder))),
                    false,
                ))
            }
        }
        Change::UpdateReminder { id, fields } => {
            let reminder = reminder(store, id)?;
            writable_item(&reminder)?;
            let before = Entry::Reminder(convert::reminder(&reminder));
            set_reminder(&reminder, fields)?;
            save_reminder(store, &reminder, before)
        }
        Change::CompleteReminder { id, done } => {
            let reminder = reminder(store, id)?;
            writable_item(&reminder)?;
            let before = Entry::Reminder(convert::reminder(&reminder));
            // SAFETY: a setter of a reminder the store returned.
            unsafe { reminder.setCompleted(*done) };
            save_reminder(store, &reminder, before)
        }
        Change::DeleteReminder { id } => {
            let reminder = reminder(store, id)?;
            writable_item(&reminder)?;
            let before = Entry::Reminder(convert::reminder(&reminder));
            // SAFETY: the removal of a reminder of this store, with commit NO.
            unsafe { store.removeReminder_commit_error(&reminder, false) }
                .map_err(|e| failed("the deletion", &e))?;
            Ok(saved(Some(before), None, false))
        }
    }
}

fn save_reminder(
    store: &EKEventStore,
    reminder: &EKReminder,
    before: Entry,
) -> Result<Saved, Error> {
    // SAFETY: the save of a reminder of this store, with commit NO.
    unsafe { store.saveReminder_commit_error(reminder, false) }
        .map_err(|e| failed("the change", &e))?;
    let after = Some(Entry::Reminder(convert::reminder(reminder)));
    Ok(Saved {
        before: Some(before),
        after,
        series: false,
    })
}

/// For `Span::All`, the series' first occurrence; else `named` itself.
fn first_if_all(
    store: &EKEventStore,
    named: Retained<EKEvent>,
    span: Span,
) -> Result<Retained<EKEvent>, Error> {
    if span != Span::All {
        return Ok(named);
    }
    // SAFETY: getters of an event the store returned, and a lookup by its event identifier.
    let first = unsafe {
        named
            .eventIdentifier()
            .and_then(|id| store.eventWithIdentifier(&id))
    };
    Ok(first.unwrap_or(named))
}

impl EventKit {
    pub(super) fn writable_calendar(&self, id: &str) -> Result<Writable, Error> {
        let store = self.store();
        autoreleasepool(|_| {
            // SAFETY: a lookup by identifier and getters of the calendar it returns.
            unsafe {
                let found = store.0.calendarWithIdentifier(&NSString::from_str(id));
                let found = found
                    .ok_or_else(|| Error::new(ErrorCode::NotFound, format!("no calendar {id}")))?;
                Ok(Writable {
                    account: found.source().map(|source| source.title().to_string()),
                    writable: found.allowsContentModifications(),
                })
            }
        })
    }

    pub(super) fn event_attendees(&self, id: &str) -> Result<Vec<String>, Error> {
        let store = self.store();
        autoreleasepool(|_| {
            let item = unsafe { store.0.calendarItemWithIdentifier(&NSString::from_str(id)) };
            let Some(item) = item else {
                return Err(no_entry(id));
            };
            // SAFETY: getters of an item the store returned and of its participants.
            let people = unsafe { item.attendees() }.map_or_else(Vec::new, |attendees| {
                attendees
                    .iter()
                    .filter(|p| !unsafe { p.isCurrentUser() })
                    .map(|p| unsafe {
                        p.name().map(|n| n.to_string()).unwrap_or_else(|| {
                            p.URL()
                                .absoluteString()
                                .map(|u| u.to_string())
                                .unwrap_or_default()
                                .trim_start_matches("mailto:")
                                .to_owned()
                        })
                    })
                    .collect()
            });
            Ok(people)
        })
    }

    pub(super) fn save_batch(
        &self,
        changes: &[Change],
        authorization: Authorization,
    ) -> Result<Vec<Saved>, Error> {
        if !authorization.can_read() {
            return Err(write_denied(authorization));
        }
        let store: std::sync::MutexGuard<'_, Store> = self.store();
        autoreleasepool(|_| {
            let mut saved = Vec::new();
            for change in changes {
                match apply(&store.0, change) {
                    Ok(one) => saved.push(one),
                    Err(error) => {
                        // SAFETY: drops the store's unsaved changes.
                        unsafe { store.0.reset() };
                        return Err(error);
                    }
                }
            }
            // SAFETY: commits the changes saved above with commit NO.
            if let Err(error) = unsafe { store.0.commit() } {
                unsafe { store.0.reset() };
                return Err(failed("the batch", &error));
            }
            Ok(saved)
        })
    }
}
