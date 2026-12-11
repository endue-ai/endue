//! Writes to the calendar (ED-10): a batch of changes to events and reminders, saved whole or not
//! at all. A change of a repeating event names one occurrence by its start and a `Span`: that one,
//! it and the following ones, or every one. What the batch did comes back per change, with the
//! single event or reminder before and after it, so a caller can take the batch back.

use crate::{Error, ErrorCode};

use super::{Authorization, Event, Reminder};

/// Which occurrences of a repeating event a change reaches. A single event is all three.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub enum Span {
    /// The occurrence named.
    #[default]
    This,
    /// It and every later one.
    Following,
    /// Every occurrence, the first included.
    All,
}

/// The fields a change of an event replaces; `None` keeps the old value. `location: Some(None)`
/// removes it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct EventFields {
    pub title: Option<String>,
    /// RFC 3339 with an offset. A new start without a new end keeps the duration.
    pub start: Option<String>,
    pub end: Option<String>,
    pub all_day: Option<bool>,
    pub location: Option<Option<String>>,
}

/// The fields a change of a reminder replaces; `None` keeps the old value, `Some(None)` removes it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ReminderFields {
    pub title: Option<String>,
    pub due: Option<Option<String>>,
    pub priority: Option<Option<u8>>,
}

/// One change of a batch.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    AddEvent {
        calendar: String,
        title: String,
        start: String,
        end: String,
        all_day: bool,
        location: Option<String>,
    },
    /// `occurrence` is the start of the occurrence of a repeating event; `None` for a single one.
    UpdateEvent {
        id: String,
        occurrence: Option<String>,
        span: Span,
        fields: EventFields,
    },
    DeleteEvent {
        id: String,
        occurrence: Option<String>,
        span: Span,
    },
    AddReminder {
        list: String,
        title: String,
        due: Option<String>,
        priority: Option<u8>,
    },
    UpdateReminder {
        id: String,
        fields: ReminderFields,
    },
    CompleteReminder {
        id: String,
        done: bool,
    },
    DeleteReminder {
        id: String,
    },
}

/// An event or a reminder as it was or is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Entry {
    Event(Event),
    Reminder(Reminder),
}

/// What one change did: the entry before it (`None` for an add) and after it (`None` for a
/// deletion). `series` is true when it reached more than the one occurrence.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Saved {
    pub before: Option<Entry>,
    pub after: Option<Entry>,
    pub series: bool,
}

/// What the OS says of a calendar for writing: its account and whether it takes changes.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Writable {
    /// The account it belongs to (iCloud, Google, On My Mac), as the OS names it.
    pub account: Option<String>,
    pub writable: bool,
}

/// The `permission_denied` a write answers before reaching its backend.
pub(crate) fn write_denied(authorization: Authorization) -> Error {
    Error::new(
        ErrorCode::PermissionDenied,
        format!("writing calendars needs full access from the OS; it is {authorization:?}"),
    )
}

pub(crate) fn read_only(calendar: &str) -> Error {
    Error::new(
        ErrorCode::PermissionDenied,
        format!("the calendar {calendar} does not take changes"),
    )
}

pub(crate) fn no_entry(id: &str) -> Error {
    Error::new(ErrorCode::NotFound, format!("no event or reminder {id}"))
}

impl Change {
    /// Whether it deletes an event or a reminder.
    pub fn is_deletion(&self) -> bool {
        matches!(self, Self::DeleteEvent { .. } | Self::DeleteReminder { .. })
    }
}
