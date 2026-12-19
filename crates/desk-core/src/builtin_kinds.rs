//! What each built-in connector is (`core_builtins`): its name where connectors are listed, the
//! item kind it brings in, how long it waits between syncs, and why it cannot read when the OS says
//! no.

use std::time::Duration;

use desk_bridge::ItemKind;

use crate::calendar_items::{CALENDAR, REMINDERS};
use crate::core_contacts::CONTACTS;
use crate::core_sessions::SESSIONS_INTERVAL;
use crate::mail_items::APPLE_MAIL;

/// Between syncs, as the connector default; past two of them an instance loads `stale`.
const INTERVAL: Duration = Duration::from_secs(900);
/// Mail, more often: new mail is what a person waits for.
const MAIL_INTERVAL: Duration = Duration::from_secs(300);

/// How long a built-in waits between syncs.
pub(crate) fn interval(id: &str) -> Duration {
    match id {
        CALENDAR | REMINDERS | CONTACTS => INTERVAL,
        APPLE_MAIL => MAIL_INTERVAL,
        _ => SESSIONS_INTERVAL,
    }
}

/// What a built-in is called where connectors are listed.
pub(crate) fn title_of(id: &str) -> &'static str {
    match id {
        CALENDAR => "Calendar",
        REMINDERS => "Reminders",
        CONTACTS => "Contacts",
        APPLE_MAIL => "Mail on this Mac",
        _ => "Agent sessions",
    }
}

/// The item kind a built-in brings in.
pub(crate) fn kind_of(id: &str) -> ItemKind {
    match id {
        CALENDAR => ItemKind::Event,
        REMINDERS => ItemKind::Task,
        CONTACTS => ItemKind::Person,
        APPLE_MAIL => ItemKind::Message,
        _ => ItemKind::Record,
    }
}

/// Why a built-in cannot read, and where the person changes it.
pub(crate) fn refused(id: &str) -> String {
    if id == APPLE_MAIL {
        return "macOS does not let endue read Mail: allow it in System Settings, Privacy & \
                Security, Automation, endue, Mail, then sync again"
            .to_owned();
    }
    let what = match id {
        CALENDAR => "Calendars",
        CONTACTS => "Contacts",
        _ => "Reminders",
    };
    format!(
        "macOS does not let endue read {}: allow it in System Settings, Privacy & Security, {what}, \
         then sync again",
        what.to_lowercase()
    )
}
