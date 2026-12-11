//! The routines book: the routines, their runs and the held calls, on the times it is handed.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use desk_bridge::{
    Routine, RoutineHeld, RoutineHeldState, RoutineLimit, RoutineListed, RoutineMissed, RoutineRun,
    RoutineRunState, RoutineStart,
};

use super::events::{Burst, Mark};
use super::files::{self, Entry, Kept};
use super::limits::{Limit, limit, per_hour, problem};
use super::{reads, when};
use crate::time::{parse_rfc3339, rfc3339};

/// An hour, for the cap on runs per hour.
pub(super) const HOUR: Duration = Duration::from_secs(3_600);
/// A due time older than this when it is seen was missed (the computer slept, the desk was off).
const MISSED_AFTER: Duration = Duration::from_secs(120);
/// Runs per day are counted over this long.
pub(super) const DAY: Duration = Duration::from_secs(24 * 3_600);
/// The runs the history keeps.
const KEEP_RUNS: usize = 200;
/// The longest answer a run keeps.
const ANSWER_MAX: usize = 4_000;

/// A run to start now: the routine as it is, and the run as the history has it.
#[derive(Clone, Debug)]
pub struct Start {
    pub routine: Routine,
    pub run: RoutineRun,
    /// What the events that started it brought, in others' words: data, never an instruction.
    pub events: Vec<String>,
}

/// A run going on.
pub(super) struct Going {
    pub(super) routine: String,
    started: SystemTime,
    minutes: u64,
    calls: u64,
}

/// The routines, what came of them and the calls waiting for the person.
pub struct Book {
    pub(super) dir: Option<PathBuf>,
    pub(super) kept: Kept,
    pub(super) runs: Vec<RoutineRun>,
    pub(super) held: Vec<RoutineHeld>,
    pub(super) going: BTreeMap<String, Going>,
    /// The events each routine an event starts gathered for its next run.
    pub(super) gathered: BTreeMap<String, Burst>,
    /// What runs sent and got back, so what they changed never starts them.
    pub(super) marks: Vec<Mark>,
}

impl Book {
    /// The book kept in `dir`, or one in memory only. A run going on when the desk quit failed.
    pub fn open(dir: Option<PathBuf>) -> Self {
        let (kept, mut runs, held) = match &dir {
            Some(dir) => (
                files::read(dir, files::ROUTINES),
                files::read::<Vec<RoutineRun>>(dir, files::RUNS),
                files::read(dir, files::HELD),
            ),
            None => Default::default(),
        };
        for run in runs
            .iter_mut()
            .filter(|r| r.state == RoutineRunState::Running)
        {
            run.state = RoutineRunState::Failed;
            run.answer = Some("The desk quit before the run ended.".to_owned());
        }
        Self {
            dir,
            kept,
            runs,
            held,
            going: BTreeMap::new(),
            gathered: BTreeMap::new(),
            marks: Vec::new(),
        }
    }

    /// Add `routine`, or replace the one with its id; its next time counts from `now`.
    pub fn set(&mut self, routine: Routine, now: SystemTime) -> Result<RoutineListed, String> {
        if let Some(problem) = problem(&routine) {
            return Err(problem);
        }
        let next = routine
            .enabled
            .then(|| when::next(&routine.when, now, now))
            .flatten()
            .map(secs);
        let entry = Entry {
            routine: routine.clone(),
            set_at: secs(now),
            next,
        };
        let id = routine.id.clone();
        self.kept.routines.retain(|e| e.routine.id != id);
        self.kept.routines.push(entry);
        self.kept.routines.sort_by(|a, b| {
            (&a.routine.name, &a.routine.id).cmp(&(&b.routine.name, &b.routine.id))
        });
        self.save();
        self.listed(&id, now)
            .ok_or_else(|| "the routine was not kept".to_owned())
    }

    /// Remove routine `id`: its waiting calls lapse. The run of it going on, for the core to stop.
    pub fn remove(&mut self, id: &str) -> Result<Option<String>, String> {
        if !self.kept.routines.iter().any(|e| e.routine.id == id) {
            return Err(format!("no routine {id}"));
        }
        self.kept.routines.retain(|e| e.routine.id != id);
        self.gathered.remove(id);
        for held in self.held.iter_mut().filter(|h| h.routine_id == id) {
            if held.state == RoutineHeldState::Waiting {
                held.state = RoutineHeldState::Lapsed;
            }
        }
        self.save();
        Ok(self.running(id))
    }

    pub fn routine(&self, id: &str) -> Option<&Routine> {
        self.entry(id).map(|e| &e.routine)
    }

    /// Every routine, by name, as routines.list shows it.
    pub fn list(&self, now: SystemTime) -> Vec<RoutineListed> {
        let ids: Vec<String> = self
            .kept
            .routines
            .iter()
            .map(|e| e.routine.id.clone())
            .collect();
        ids.iter().filter_map(|id| self.listed(id, now)).collect()
    }

    /// Start every routine whose time came by `now`, as its `missed` and its limits say.
    pub fn due(&mut self, now: SystemTime) -> Vec<Start> {
        let mut starts = Vec::new();
        let mut skipped = Vec::new();
        for i in 0..self.kept.routines.len() {
            let entry = &self.kept.routines[i];
            let Some(at) = entry.next.filter(|_| entry.routine.enabled).map(time) else {
                continue;
            };
            if at > now {
                continue;
            }
            let routine = entry.routine.clone();
            let anchor = time(entry.set_at);
            self.kept.routines[i].next = when::next(&routine.when, now, anchor).map(secs);
            let missed = now.duration_since(at).unwrap_or_default() > MISSED_AFTER;
            if self.running(&routine.id).is_some()
                || (missed && routine.missed == RoutineMissed::Skip)
            {
                continue;
            }
            if self.runs_within(&routine.id, DAY, now) >= limit(&routine, Limit::PerDay) {
                skipped.push((routine, now, RoutineLimit::PerDay));
                continue;
            }
            if per_hour(&routine).is_some_and(|cap| self.runs_within(&routine.id, HOUR, now) >= cap)
            {
                skipped.push((routine, now, RoutineLimit::PerHour));
                continue;
            }
            let start = if missed {
                RoutineStart::Missed
            } else {
                RoutineStart::Time
            };
            starts.push(self.begin(routine, start, now));
        }
        for (routine, now, reached) in skipped {
            let mut run = self.record(&routine, RoutineStart::Time, now);
            run.state = RoutineRunState::Skipped;
            run.ended_at = Some(stamp(now));
            run.limit = Some(reached);
            self.push(run);
        }
        self.save();
        starts
    }

    /// Run routine `id` now, as the person's act; refused while a run of it goes on.
    pub fn run_now(&mut self, id: &str, now: SystemTime) -> Result<Start, String> {
        let routine = self
            .routine(id)
            .cloned()
            .ok_or_else(|| format!("no routine {id}"))?;
        if self.running(id).is_some() {
            return Err(format!("{} is running already", routine.name));
        }
        let start = self.begin(routine, RoutineStart::Person, now);
        self.save();
        Ok(start)
    }

    /// Run `run` makes a call of `command`: refused past its calls.
    pub fn call(&mut self, run: &str, command: &str) -> Result<(), RoutineLimit> {
        let Some(going) = self.going.get_mut(run) else {
            return Ok(());
        };
        if going.calls == 0 {
            return Err(RoutineLimit::Calls);
        }
        going.calls -= 1;
        if let Some(record) = self.runs.iter_mut().rev().find(|r| r.run_id == run) {
            record.calls += 1;
            record.did.push(command.to_owned());
        }
        self.save();
        Ok(())
    }

    /// The runs going on past their minutes at `now`.
    pub fn overdue(&self, now: SystemTime) -> Vec<String> {
        self.going
            .iter()
            .filter(|(_, g)| now >= g.started + Duration::from_secs(g.minutes * 60))
            .map(|(id, _)| id.clone())
            .collect()
    }

    /// Run `run` ended as `state`, with what Eris said and the limit that ended it.
    pub fn end(
        &mut self,
        run: &str,
        state: RoutineRunState,
        answer: Option<String>,
        limit: Option<RoutineLimit>,
        now: SystemTime,
    ) -> Option<RoutineRun> {
        self.going.remove(run)?;
        let record = self.runs.iter_mut().rev().find(|r| r.run_id == run)?;
        record.state = state;
        record.ended_at = Some(stamp(now));
        record.answer = answer.map(|a| a.chars().take(ANSWER_MAX).collect());
        record.limit = limit;
        let ended = record.clone();
        self.settle(run, now);
        self.save();
        Some(ended)
    }

    /// The runs, newest first: of routine `id` or of all, started at `since` or later.
    pub fn runs(
        &self,
        id: Option<&str>,
        since: Option<SystemTime>,
        limit: usize,
    ) -> Vec<RoutineRun> {
        let since = since.map(secs);
        self.runs
            .iter()
            .rev()
            .filter(|r| id.is_none_or(|id| r.routine_id == id))
            .filter(|r| since.is_none_or(|s| started(r) >= s))
            .take(limit)
            .cloned()
            .collect()
    }

    /// The runs that ended after `from` and by `to`, oldest first; skipped ones are not counted.
    pub fn ended_between(&self, from: SystemTime, to: SystemTime) -> Vec<RoutineRun> {
        let (from, to) = (secs(from), secs(to));
        let ended = |r: &&RoutineRun| {
            let at = r.ended_at.as_deref().and_then(parse_rfc3339);
            let at = at.and_then(|s| u64::try_from(s).ok());
            r.state != RoutineRunState::Skipped && at.is_some_and(|at| at > from && at <= to)
        };
        self.runs.iter().filter(ended).cloned().collect()
    }

    /// The run of routine `id` going on.
    pub fn running(&self, id: &str) -> Option<String> {
        self.going
            .iter()
            .find(|(_, g)| g.routine == id)
            .map(|(run, _)| run.clone())
    }

    pub(super) fn begin(
        &mut self,
        routine: Routine,
        start: RoutineStart,
        now: SystemTime,
    ) -> Start {
        let run = self.record(&routine, start, now);
        self.going.insert(
            run.run_id.clone(),
            Going {
                routine: routine.id.clone(),
                started: now,
                minutes: limit(&routine, Limit::Minutes),
                calls: limit(&routine, Limit::Calls),
            },
        );
        self.push(run.clone());
        Start {
            routine,
            run,
            events: Vec::new(),
        }
    }

    fn record(&mut self, routine: &Routine, start: RoutineStart, now: SystemTime) -> RoutineRun {
        RoutineRun {
            run_id: self.next_id("r"),
            routine_id: routine.id.clone(),
            name: routine.name.clone(),
            start,
            state: RoutineRunState::Running,
            started_at: stamp(now),
            ended_at: None,
            answer: None,
            calls: 0,
            did: Vec::new(),
            waits: Vec::new(),
            limit: None,
            events: None,
        }
    }

    fn push(&mut self, run: RoutineRun) {
        self.runs.push(run);
        let over = self.runs.len().saturating_sub(KEEP_RUNS);
        self.runs.drain(..over);
    }

    /// Runs of routine `id` started in the `span` before `now`; skipped ones are not counted.
    pub(super) fn runs_within(&self, id: &str, span: Duration, now: SystemTime) -> u64 {
        let from = secs(now.checked_sub(span).unwrap_or(UNIX_EPOCH));
        let counted = self.runs.iter().filter(|r| {
            r.routine_id == id && r.state != RoutineRunState::Skipped && started(r) > from
        });
        u64::try_from(counted.count()).unwrap_or(u64::MAX)
    }

    fn listed(&self, id: &str, now: SystemTime) -> Option<RoutineListed> {
        let entry = self.entry(id)?;
        Some(RoutineListed {
            routine: entry.routine.clone(),
            next_at: entry.next.filter(|_| entry.routine.enabled).map(rfc3339),
            running: self.running(id).is_some(),
            runs_today: self.runs_within(id, DAY, now),
            reads: entry
                .routine
                .when
                .on
                .as_ref()
                .map(reads::reads)
                .filter(|r| !r.is_empty()),
            waiting: entry.routine.when.on.as_ref().map(|_| self.gathered(id)),
        })
    }

    fn entry(&self, id: &str) -> Option<&Entry> {
        self.kept.routines.iter().find(|e| e.routine.id == id)
    }

    pub(super) fn next_id(&mut self, prefix: &str) -> String {
        self.kept.next += 1;
        format!("{prefix}-{}", self.kept.next)
    }

    pub(super) fn save(&self) {
        if let Some(dir) = &self.dir {
            files::save(dir, &self.kept, &self.runs, &self.held);
        }
    }
}

fn started(run: &RoutineRun) -> u64 {
    parse_rfc3339(&run.started_at)
        .and_then(|s| u64::try_from(s).ok())
        .unwrap_or(0)
}

pub(super) fn secs(time: SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

pub(super) fn time(secs: u64) -> SystemTime {
    UNIX_EPOCH + Duration::from_secs(secs)
}

pub(super) fn stamp(time: SystemTime) -> String {
    rfc3339(secs(time))
}
