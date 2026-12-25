//! When a routine runs (ADR 0500): its times of the day in its time zone, on the days it names,
//! or every so many minutes from when it was set; one an event starts (ADR 0501) has no time.
//! Times come from the system's time zone database through jiff; a time a daylight-saving change
//! skips runs at the moment after the gap.

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use desk_bridge::{RoutineDay, RoutineOn, RoutineWhen};
use jiff::civil::{Date, Time, Weekday};
use jiff::tz::TimeZone;
use jiff::{Timestamp, ZonedDateTime};

/// The floor of `every`, as the schema has it.
const EVERY_MIN: u64 = 5;
/// How many days ahead a time of the day is looked for: a week holds every named day.
const DAYS_AHEAD: i64 = 8;

/// Why `when` cannot be used, in words; `None` when it can.
pub(crate) fn problem(when: &RoutineWhen) -> Option<String> {
    if let Some(on) = &when.on {
        let alone = when.every.is_none() && when.at.is_none() && when.zone.is_none();
        if !alone || when.days.is_some() {
            return Some("a routine starts on an event or at times, not both".to_owned());
        }
        return on_problem(on);
    }
    match (&when.every, &when.at, &when.zone) {
        (Some(every), None, None) if when.days.is_none() => (*every < EVERY_MIN)
            .then(|| format!("a routine runs at most every {EVERY_MIN} minutes")),
        (None, Some(at), Some(zone)) => {
            if at.is_empty() {
                return Some("name at least one time of the day".to_owned());
            }
            if let Some(bad) = at.iter().find(|t| time(t).is_none()) {
                return Some(format!("{bad} is not a time of the day (HH:MM)"));
            }
            TimeZone::get(zone)
                .err()
                .map(|_| format!("{zone} is not a time zone this computer knows"))
        }
        _ => Some("say when: at times of the day in a zone, or every so many minutes".to_owned()),
    }
}

/// The first time after `after` that `when` names; `anchor` is when an `every` routine was set.
pub(crate) fn next(
    when: &RoutineWhen,
    after: SystemTime,
    anchor: SystemTime,
) -> Option<SystemTime> {
    if let Some(every) = when.every {
        let step = every.max(EVERY_MIN) * 60;
        let since = after.duration_since(anchor).unwrap_or_default().as_secs();
        return Some(anchor + Duration::from_secs((since / step + 1) * step));
    }
    let zone = TimeZone::get(when.zone.as_deref()?).ok()?;
    let mut times: Vec<Time> = when.at.as_ref()?.iter().filter_map(|t| time(t)).collect();
    times.sort();
    let after_ts = timestamp(after)?;
    let today = after_ts.to_zoned_datetime(zone.clone()).date();
    for ahead in 0..DAYS_AHEAD {
        let day = today.checked_add(jiff::Span::new().days(ahead)).ok()?;
        if !named(when.days.as_deref(), day) {
            continue;
        }
        for at in &times {
            let zoned: ZonedDateTime = day.to_datetime(*at).to_zoned_datetime(zone.clone()).ok()?;
            if zoned.timestamp() > after_ts {
                return system(zoned.timestamp());
            }
        }
    }
    None
}

/// Why event start `on` cannot be used: it names exactly one kind of event.
fn on_problem(on: &RoutineOn) -> Option<String> {
    let kinds = [
        on.items.is_some(),
        on.calendar.is_some(),
        on.path.is_some(),
        on.ended.is_some(),
    ];
    if kinds.iter().filter(|k| **k).count() != 1 {
        return Some("name one kind of event: items, calendar, path or ended".to_owned());
    }
    if on.items.as_ref().is_some_and(|i| i.kinds.is_empty()) {
        return Some("name the kinds of items to watch".to_owned());
    }
    let ended = on.ended.as_ref();
    if ended.is_some_and(|e| e.run.is_some() == e.command.is_some()) {
        return Some("name a run or a program, one of them".to_owned());
    }
    None
}

fn time(text: &str) -> Option<Time> {
    let (h, m) = text.split_once(':')?;
    if h.len() != 2 || m.len() != 2 {
        return None;
    }
    Time::new(h.parse().ok()?, m.parse().ok()?, 0, 0).ok()
}

fn named(days: Option<&[RoutineDay]>, date: Date) -> bool {
    let Some(days) = days else { return true };
    let weekday = match date.weekday() {
        Weekday::Monday => RoutineDay::Mon,
        Weekday::Tuesday => RoutineDay::Tue,
        Weekday::Wednesday => RoutineDay::Wed,
        Weekday::Thursday => RoutineDay::Thu,
        Weekday::Friday => RoutineDay::Fri,
        Weekday::Saturday => RoutineDay::Sat,
        Weekday::Sunday => RoutineDay::Sun,
    };
    days.contains(&weekday)
}

fn timestamp(time: SystemTime) -> Option<Timestamp> {
    let since = time.duration_since(UNIX_EPOCH).ok()?;
    Timestamp::new(i64::try_from(since.as_secs()).ok()?, 0).ok()
}

fn system(ts: Timestamp) -> Option<SystemTime> {
    let secs = u64::try_from(ts.as_second()).ok()?;
    Some(UNIX_EPOCH + Duration::from_secs(secs))
}
