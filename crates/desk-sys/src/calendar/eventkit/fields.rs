//! Setting an EventKit event's and reminder's fields from a change.

use objc2_event_kit::{EKCalendarItem, EKEvent, EKReminder};
use objc2_foundation::{NSCalendar, NSCalendarUnit, NSString};
use time::Duration;

use super::convert;
use crate::calendar::{EventFields, ReminderFields, parse_time};
use crate::{Error, ErrorCode};

fn time(text: &str) -> Result<time::OffsetDateTime, Error> {
    parse_time(text).ok_or_else(|| {
        let bad = format!("{text:?} is not an RFC 3339 time with an offset");
        Error::new(ErrorCode::InvalidParams, bad)
    })
}

/// Set the fields of `event`; `shift` moves its start, its end by the same unless one is given.
pub(super) fn set_event(
    event: &EKEvent,
    fields: &EventFields,
    shift: Duration,
) -> Result<(), Error> {
    let (start, end) = convert::event(event)
        .map(|(start, end, _)| (start, end))
        .ok_or_else(|| Error::new(ErrorCode::IoError, "EventKit gave the event no dates"))?;
    let new_start = start + shift;
    let new_end = match &fields.end {
        Some(end) => time(end)?,
        None => end + shift,
    };
    if new_end < new_start {
        return Err(Error::new(
            ErrorCode::InvalidParams,
            "the end is before the start",
        ));
    }
    let item: &EKCalendarItem = event;
    // SAFETY: setters of an event the store returned, with live values.
    unsafe {
        event.setStartDate(Some(&convert::ns_date(new_start)));
        event.setEndDate(Some(&convert::ns_date(new_end)));
        if let Some(title) = &fields.title {
            item.setTitle(Some(&NSString::from_str(title)));
        }
        if let Some(all_day) = fields.all_day {
            event.setAllDay(all_day);
        }
        if let Some(location) = &fields.location {
            item.setLocation(location.as_deref().map(NSString::from_str).as_deref());
        }
    }
    Ok(())
}

pub(super) fn set_due(reminder: &EKReminder, due: Option<&str>) -> Result<(), Error> {
    let components = match due {
        Some(due) => {
            let date = convert::ns_date(time(due)?);
            let units = NSCalendarUnit::Year
                | NSCalendarUnit::Month
                | NSCalendarUnit::Day
                | NSCalendarUnit::Hour
                | NSCalendarUnit::Minute;
            Some(NSCalendar::currentCalendar().components_fromDate(units, &date))
        }
        None => None,
    };
    // SAFETY: a setter of a reminder the store returned, with live components or nil.
    unsafe { reminder.setDueDateComponents(components.as_deref()) };
    Ok(())
}

/// `specs/item/v0` priority 1 (high) to 4 as EventKit's 1, 5, 9 and 0.
pub(super) fn ek_priority(priority: Option<u8>) -> usize {
    match priority {
        Some(1) => 1,
        Some(2) => 5,
        Some(3) => 9,
        _ => 0,
    }
}

pub(super) fn set_reminder(reminder: &EKReminder, fields: &ReminderFields) -> Result<(), Error> {
    let item: &EKCalendarItem = reminder;
    if let Some(title) = &fields.title {
        // SAFETY: a setter of a reminder the store returned.
        unsafe { item.setTitle(Some(&NSString::from_str(title))) };
    }
    if let Some(due) = &fields.due {
        set_due(reminder, due.as_deref())?;
    }
    if let Some(priority) = fields.priority {
        // SAFETY: as above.
        unsafe { reminder.setPriority(ek_priority(priority)) };
    }
    Ok(())
}
