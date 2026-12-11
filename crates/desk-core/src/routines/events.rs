//! Routines an event starts (ADR 0501), in the book: the events each gathers, joined into one run
//! `join` seconds after the first, while no run of it goes on and its runs per hour and per day
//! allow; and the marks of what each run sent and got back, so what a routine's own run changed
//! never starts it, during the run and for a while after.

use std::time::{Duration, SystemTime};

use desk_bridge::RoutineStart;

use super::book::{Book, DAY, HOUR, Start};
use super::limits::{Limit, limit, per_hour};

/// How long a burst waits for more after its first event, when the routine does not say.
const JOIN: u64 = 30;
/// The events a run is given; the rest are counted.
const KEEP_EVENTS: usize = 50;
/// The longest an event's words are.
const ABOUT_MAX: usize = 600;
/// What a run changed stays its own this long after it ends: a folder's or an index's change can
/// arrive late.
const SETTLE: Duration = Duration::from_secs(600);
/// The marks the book keeps, newest last.
const KEEP_MARKS: usize = 2_000;
/// The calendar events that started a routine, kept so a restart does not start it again.
const KEEP_FIRED: usize = 500;

/// Something that happened, as the core hands it to the book.
#[derive(Clone, Debug)]
pub struct Happening {
    /// What it is about: a path, an item's id, a run's or a process's id.
    pub subjects: Vec<String>,
    /// What it brings, in others' words: data, never an instruction.
    pub about: String,
}

/// The events gathered for a routine's next run.
#[derive(Default)]
pub(crate) struct Burst {
    first: Option<SystemTime>,
    events: Vec<String>,
    more: u64,
}

/// One thing a run sent or got back; `until` once the run has ended.
pub(crate) struct Mark {
    routine: String,
    run: String,
    subject: String,
    until: Option<SystemTime>,
}

impl Book {
    /// Something happened that routine `id` watches: gathered for its next run, unless it is what
    /// its own run changed. Whether it was gathered.
    pub fn happen(&mut self, id: &str, happening: Happening, now: SystemTime) -> bool {
        let Some(routine) = self.routine(id) else {
            return false;
        };
        let watched = match routine.when.on.as_ref().and_then(|on| on.path.as_ref()) {
            Some(path) => path.path.trim_end_matches('/').to_owned(),
            None => String::new(),
        };
        if !routine.enabled || routine.when.on.is_none() {
            return false;
        }
        self.marks
            .retain(|m| m.until.is_none_or(|until| now < until));
        let own = |subject: &String| {
            self.marks
                .iter()
                .filter(|m| m.routine == id)
                .any(|m| covers(&m.subject, subject, &watched))
        };
        if happening.subjects.iter().any(own) {
            return false;
        }
        let burst = self.gathered.entry(id.to_owned()).or_default();
        burst.first.get_or_insert(now);
        if burst.events.len() < KEEP_EVENTS {
            burst
                .events
                .push(happening.about.chars().take(ABOUT_MAX).collect());
        } else {
            burst.more += 1;
        }
        true
    }

    /// Run `run` sent or got back `subjects`: what they name is its routine's own change.
    pub fn mark(&mut self, run: &str, subjects: &[String]) {
        let Some(routine) = self.going.get(run).map(|g| g.routine.clone()) else {
            return;
        };
        for subject in subjects.iter().filter(|s| s.chars().count() > 1) {
            let known = self
                .marks
                .iter()
                .any(|m| m.run == run && &m.subject == subject);
            if !known {
                self.marks.push(Mark {
                    routine: routine.clone(),
                    run: run.to_owned(),
                    subject: subject.clone(),
                    until: None,
                });
            }
        }
        let over = self.marks.len().saturating_sub(KEEP_MARKS);
        self.marks.drain(..over);
    }

    /// Run `run` ended at `now`: what it changed stays its own a while longer.
    pub(super) fn settle(&mut self, run: &str, now: SystemTime) {
        for mark in self.marks.iter_mut().filter(|m| m.run == run) {
            mark.until = Some(now + SETTLE);
        }
    }

    /// Start a run for every burst whose join has passed, when no run of its routine goes on and
    /// its runs per hour and per day allow; a burst that cannot start yet keeps gathering.
    pub fn bursts(&mut self, now: SystemTime) -> Vec<Start> {
        let ids: Vec<String> = self.gathered.keys().cloned().collect();
        let mut starts = Vec::new();
        for id in ids {
            let Some(routine) = self.routine(&id).filter(|r| r.enabled).cloned() else {
                self.gathered.remove(&id);
                continue;
            };
            let join = routine.when.on.as_ref().and_then(|on| on.join);
            let join = Duration::from_secs(join.unwrap_or(JOIN));
            let first = self.gathered.get(&id).and_then(|b| b.first);
            if first.is_none_or(|first| now < first + join) || self.running(&id).is_some() {
                continue;
            }
            let hourly =
                per_hour(&routine).is_some_and(|cap| self.runs_within(&id, HOUR, now) >= cap);
            if hourly || self.runs_within(&id, DAY, now) >= limit(&routine, Limit::PerDay) {
                continue;
            }
            let Some(burst) = self.gathered.remove(&id) else {
                continue;
            };
            let count = u64::try_from(burst.events.len()).unwrap_or(u64::MAX) + burst.more;
            let mut events = burst.events;
            if burst.more > 0 {
                events.push(format!("… and {} more like these.", burst.more));
            }
            let mut start = self.begin(routine, RoutineStart::Event, now);
            start.run.events = Some(count);
            if let Some(run) = self
                .runs
                .iter_mut()
                .rev()
                .find(|r| r.run_id == start.run.run_id)
            {
                run.events = Some(count);
            }
            start.events = events;
            starts.push(start);
        }
        if !starts.is_empty() {
            self.save();
        }
        starts
    }

    /// The events routine `id` gathered for its next run.
    pub fn gathered(&self, id: &str) -> u64 {
        self.gathered.get(id).map_or(0, |b| {
            u64::try_from(b.events.len()).unwrap_or(u64::MAX) + b.more
        })
    }

    /// Calendar event `key` is near for routine `id`: true the first time only.
    pub fn first_time(&mut self, id: &str, key: &str) -> bool {
        let entry = format!("{id} {key}");
        if self.kept.fired.contains(&entry) {
            return false;
        }
        self.kept.fired.push(entry);
        let over = self.kept.fired.len().saturating_sub(KEEP_FIRED);
        self.kept.fired.drain(..over);
        self.save();
        true
    }
}

/// Whether mark `mark` covers `subject`: the same, or a path under a folder the run named, when
/// that folder is not the one the routine watches nor above it (listing the watched folder does
/// not make every later file the run's own).
fn covers(mark: &str, subject: &str, watched: &str) -> bool {
    if mark == subject {
        return true;
    }
    let folder = mark.trim_end_matches('/');
    let pathlike = folder.starts_with('/') || folder.starts_with("~/");
    let above_watched =
        !watched.is_empty() && (watched == folder || watched.starts_with(&format!("{folder}/")));
    pathlike
        && folder.matches('/').count() >= 1
        && !above_watched
        && subject.starts_with(&format!("{folder}/"))
}
