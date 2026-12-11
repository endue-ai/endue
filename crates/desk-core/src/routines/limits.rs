//! A routine's limits (ADR 0500, ADR 0501): calls and minutes per run, runs per day and per hour,
//! with their defaults; and why a routine cannot be kept.

use desk_bridge::Routine;

use super::when;

const CALLS: u64 = 20;
const MINUTES: u64 = 10;
const PER_DAY: u64 = 6;
/// Runs per day of a routine an event starts.
const PER_DAY_ON_EVENTS: u64 = 24;
/// Runs per hour of a routine an event starts.
const PER_HOUR_ON_EVENTS: u64 = 4;

#[derive(Clone, Copy)]
pub(super) enum Limit {
    Calls,
    Minutes,
    PerDay,
}

pub(super) fn limit(routine: &Routine, which: Limit) -> u64 {
    let limits = routine.limits.as_ref();
    let per_day = if routine.when.on.is_some() {
        PER_DAY_ON_EVENTS
    } else {
        PER_DAY
    };
    match which {
        Limit::Calls => limits.and_then(|l| l.calls).unwrap_or(CALLS),
        Limit::Minutes => limits.and_then(|l| l.minutes).unwrap_or(MINUTES),
        Limit::PerDay => limits.and_then(|l| l.per_day).unwrap_or(per_day),
    }
}

/// Runs per hour: a routine an event starts has a cap by default; a timed one only when it sets
/// one.
pub(super) fn per_hour(routine: &Routine) -> Option<u64> {
    let set = routine.limits.as_ref().and_then(|l| l.per_hour);
    set.or_else(|| routine.when.on.as_ref().map(|_| PER_HOUR_ON_EVENTS))
}

/// Why `routine` cannot be kept, in words.
pub(super) fn problem(routine: &Routine) -> Option<String> {
    if routine.line.trim().is_empty() {
        return Some("a routine needs a line for Eris".to_owned());
    }
    if routine.name.trim().is_empty() {
        return Some("a routine needs a name".to_owned());
    }
    when::problem(&routine.when)
}
