//! A save's args as desk-sys changes, and the inverse batch that takes a saved batch back, in the
//! same args shape. An event item names an occurrence of a repeating event as `<eventId>@<start>`.

use desk_sys::calendar::{Change, Entry, EventFields, ReminderFields, Saved, Span};
use serde_json::{Map, Value, json};

use crate::calendar_items::CALENDAR;
use crate::time::parse_rfc3339;

/// The item id the connector gives, also from the id Calendar shows a system event by
/// (`system:<connector>/<instance>#<item id>`).
pub(crate) fn item_id_of(id: &str) -> &str {
    match id
        .strip_prefix("system:")
        .and_then(|rest| rest.split_once('#'))
    {
        Some((_, item)) => item,
        None => id,
    }
}

/// The event id and the occurrence's start an item id names.
pub(crate) fn occurrence(id: &str) -> (String, Option<String>) {
    let id = item_id_of(id);
    match id.rsplit_once('@') {
        Some((event, at)) if parse_rfc3339(at).is_some() => (event.to_owned(), Some(at.to_owned())),
        _ => (id.to_owned(), None),
    }
}

/// The changes of `args` for the calendar or list `target` (an id the source knows).
pub(crate) fn changes(
    connector: &str,
    target: &str,
    args: &Map<String, Value>,
) -> Result<Vec<Change>, String> {
    let listed = args.get("changes").and_then(Value::as_array);
    let listed = listed.ok_or("changes lists what to save")?;
    let parse = if connector == CALENDAR {
        event_change
    } else {
        reminder_change
    };
    listed
        .iter()
        .enumerate()
        .map(|(at, change)| {
            let change = change
                .as_object()
                .ok_or_else(|| format!("changes[{at}] is no object"))?;
            parse(target, change).map_err(|why| format!("changes[{at}]: {why}"))
        })
        .collect()
}

fn event_change(calendar: &str, change: &Map<String, Value>) -> Result<Change, String> {
    let text = |key: &str| change.get(key).and_then(Value::as_str).map(str::to_owned);
    let needs = |key: &str| text(key).ok_or_else(|| format!("{key} is missing"));
    let span = match text("span").as_deref() {
        None | Some("this") => Span::This,
        Some("following") => Span::Following,
        Some("all") => Span::All,
        Some(other) => return Err(format!("span {other} is none of this, following, all")),
    };
    let all_day = change.get("allDay").and_then(Value::as_bool);
    match text("do").as_deref() {
        Some("add") => Ok(Change::AddEvent {
            calendar: calendar.to_owned(),
            title: needs("title")?,
            start: needs("start")?,
            end: needs("end")?,
            all_day: all_day.unwrap_or(false),
            location: text("location"),
            notes: text("notes"),
        }),
        Some("update") => {
            let (id, occurrence) = occurrence(&needs("id")?);
            let location = change
                .get("location")
                .map(|l| l.as_str().map(str::to_owned));
            let fields = EventFields {
                title: text("title"),
                start: text("start"),
                end: text("end"),
                all_day,
                location,
            };
            Ok(Change::UpdateEvent {
                id,
                occurrence,
                span,
                fields,
            })
        }
        Some("delete") => {
            let (id, occurrence) = occurrence(&needs("id")?);
            Ok(Change::DeleteEvent {
                id,
                occurrence,
                span,
            })
        }
        _ => Err("do is none of add, update, delete".to_owned()),
    }
}

fn reminder_change(list: &str, change: &Map<String, Value>) -> Result<Change, String> {
    let text = |key: &str| change.get(key).and_then(Value::as_str).map(str::to_owned);
    let id = || {
        text("id")
            .map(|id| item_id_of(&id).to_owned())
            .ok_or("id is missing")
    };
    let priority = |value: &Value| value.as_u64().and_then(|p| u8::try_from(p).ok());
    match text("do").as_deref() {
        Some("add") => Ok(Change::AddReminder {
            list: list.to_owned(),
            title: text("title").ok_or("title is missing")?,
            due: text("due"),
            priority: change.get("priority").and_then(priority),
        }),
        Some("update") => {
            let fields = ReminderFields {
                title: text("title"),
                due: change.get("due").map(|d| d.as_str().map(str::to_owned)),
                priority: change.get("priority").map(priority),
            };
            Ok(Change::UpdateReminder { id: id()?, fields })
        }
        Some("complete") => {
            let done = change.get("done").and_then(Value::as_bool).unwrap_or(true);
            Ok(Change::CompleteReminder { id: id()?, done })
        }
        Some("delete") => Ok(Change::DeleteReminder { id: id()? }),
        _ => Err("do is none of add, update, complete, delete".to_owned()),
    }
}

/// The changes that take `saved` back, newest first, as save args' `changes`; `None` when one of
/// them reached a series or deleted an occurrence of one, which no batch can put back.
pub(crate) fn inverse(changes: &[Change], saved: &[Saved]) -> Option<Vec<Value>> {
    let spans = changes.iter().map(|change| match change {
        Change::UpdateEvent { span, .. } | Change::DeleteEvent { span, .. } => *span,
        _ => Span::This,
    });
    let mut undo = Vec::new();
    for (span, saved) in spans.zip(saved).rev() {
        if saved.series || span != Span::This {
            return None;
        }
        undo.push(undo_one(saved)?);
    }
    Some(undo)
}

fn undo_one(saved: &Saved) -> Option<Value> {
    Some(match (&saved.before, &saved.after) {
        (None, Some(Entry::Event(added))) => json!({ "do": "delete", "id": item_id(added) }),
        (None, Some(Entry::Reminder(added))) => json!({ "do": "delete", "id": added.id }),
        (Some(Entry::Event(was)), Some(Entry::Event(is))) => json!({
            "do": "update", "id": item_id(is), "title": was.title, "start": was.start,
            "end": was.end, "allDay": was.all_day, "location": was.location,
        }),
        (Some(Entry::Reminder(was)), Some(Entry::Reminder(is))) => {
            if was.completed.is_some() != is.completed.is_some() {
                json!({ "do": "complete", "id": is.id, "done": was.completed.is_some() })
            } else {
                json!({ "do": "update", "id": is.id, "title": was.title, "due": was.due,
                    "priority": was.priority })
            }
        }
        // A deleted occurrence of a repeating event cannot be put back into its series.
        (Some(Entry::Event(was)), None) if was.recurrence.is_none() => json!({
            "do": "add", "title": was.title, "start": was.start, "end": was.end,
            "allDay": was.all_day, "location": was.location,
        }),
        (Some(Entry::Reminder(was)), None) => json!({
            "do": "add", "title": was.title, "due": was.due, "priority": was.priority,
        }),
        _ => return None,
    })
}

/// The item id of an event as the connector's items name it.
fn item_id(event: &desk_sys::calendar::Event) -> String {
    match &event.recurrence {
        Some(_) => format!("{}@{}", event.id, event.start),
        None => event.id.clone(),
    }
}

#[cfg(test)]
mod tests {
    use desk_sys::calendar::Change;
    use serde_json::json;

    use super::{changes, occurrence};
    use crate::calendar_items::CALENDAR;

    #[test]
    fn an_item_id_names_an_occurrence_only_by_a_time() {
        assert_eq!(
            occurrence("e1@2026-12-14T15:00:00+09:00"),
            (
                "e1".to_owned(),
                Some("2026-12-14T15:00:00+09:00".to_owned())
            )
        );
        assert_eq!(
            occurrence("someone@example"),
            ("someone@example".to_owned(), None)
        );
        assert_eq!(occurrence("e2"), ("e2".to_owned(), None));
        let shown = "system:desk.calendar/default#e1@2026-12-14T15:00:00+09:00";
        assert_eq!(occurrence(shown).0, "e1");
    }

    #[test]
    fn an_added_event_keeps_its_notes_and_an_update_takes_none() {
        let at = ("2026-12-26T19:30:00+09:00", "2026-12-26T21:30:00+09:00");
        let args = json!({ "changes": [
            { "do": "add", "title": "소담", "start": at.0, "end": at.1, "notes": "룸 · 4명\n02-1234-5678" },
            { "do": "add", "title": "소담", "start": at.0, "end": at.1 },
        ]});
        let read = changes(CALENDAR, "home", args.as_object().unwrap()).unwrap();
        let notes: Vec<Option<&str>> = read
            .iter()
            .map(|change| match change {
                Change::AddEvent { notes, .. } => notes.as_deref(),
                _ => panic!("{change:?}"),
            })
            .collect();
        assert_eq!(notes, [Some("룸 · 4명\n02-1234-5678"), None]);
    }
}
