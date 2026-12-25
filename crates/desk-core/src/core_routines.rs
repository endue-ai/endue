//! routines.* on the core's side (ADR 0500), for the runtime alone: the book (`routines`) kept in
//! the desk's folder, the person's presence as the runtime says it, and the tick that starts what
//! is due, lapses what waited a day and ends a run past its minutes. Running a routine is
//! `core_routines_run`; what a run may call and what it holds is `core_routines_gate`.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, Weak};
use std::time::{Duration, SystemTime};

use desk_bridge::{
    BridgeError, BridgeEvent, ErrorCode, Routine, RoutineHeld, RoutineHeldState, RoutineLimit,
    RoutineRun, RoutinesAnswerParams, RoutinesAnswerResult, RoutinesChangedData,
    RoutinesChangedEvent, RoutinesListParams, RoutinesListResult, RoutinesPresenceParams,
    RoutinesPresenceResult, RoutinesRemoveParams, RoutinesRemoveResult, RoutinesRunParams,
    RoutinesRunResult, RoutinesRunsParams, RoutinesRunsResult, RoutinesSetParams,
    RoutinesSetResult, RoutinesStopParams, RoutinesStopResult,
};

use crate::conversation::Conversation;
use crate::core_routines_events::Watches;
use crate::handler::{Answer, Core, error, json};
use crate::routines::Book;
use crate::time::parse_rfc3339;

/// The caller the runtime calls as: the only one routines.* answer.
const RUNTIME: &str = "desk";
/// The person counts as there this long after the runtime last said so.
const PRESENT_FOR: Duration = Duration::from_secs(300);

/// A run going on, by the turn it is.
pub(crate) struct Active {
    pub(crate) run: String,
    pub(crate) routine: Routine,
    /// The limit that is ending it, once one is.
    pub(crate) limit: Option<RoutineLimit>,
}

/// What the runtime last said of the person: present or not, and when.
#[derive(Default)]
struct Presence {
    said: Option<(bool, SystemTime)>,
}

#[derive(Default)]
pub(crate) struct Seat {
    book: Mutex<Book>,
    dir: OnceLock<PathBuf>,
    pub(crate) turns: Mutex<BTreeMap<String, Active>>,
    /// Each routine's own conversation with the brain.
    pub(crate) sessions: Mutex<BTreeMap<String, Arc<Conversation>>>,
    presence: Mutex<Presence>,
    pub(crate) me: OnceLock<Weak<Core>>,
    /// What the routines events start watch.
    pub(crate) watches: Watches,
    /// Everything is halted (brain.halt): nothing starts until the person resumes.
    pub(crate) halted: AtomicBool,
}

impl Default for Book {
    fn default() -> Self {
        Book::open(None)
    }
}

impl Seat {
    pub(crate) fn book(&self) -> MutexGuard<'_, Book> {
        self.book.lock().unwrap_or_else(|p| p.into_inner())
    }

    pub(crate) fn turns(&self) -> MutexGuard<'_, BTreeMap<String, Active>> {
        self.turns.lock().unwrap_or_else(|p| p.into_inner())
    }

    pub(crate) fn dir(&self) -> Option<&PathBuf> {
        self.dir.get()
    }

    /// Whether the person is at the desk at `now`.
    pub(crate) fn present(&self, now: SystemTime) -> bool {
        let presence = self.presence.lock().unwrap_or_else(|p| p.into_inner());
        matches!(presence.said, Some((true, at)) if now.duration_since(at).unwrap_or_default() < PRESENT_FOR)
    }
}

impl Core {
    /// Keep routines, their runs and held calls in `dir` (`routines/` in the data folder).
    pub fn with_routines_dir(self, dir: PathBuf) -> Self {
        for (name, readable) in crate::routines::FILES {
            self.screen_state_in_folder(&dir.join(name), readable);
        }
        *self.routines.book() = Book::open(Some(dir.clone()));
        let _ = self.routines.dir.set(dir);
        self
    }

    /// Start every routine that is due by the core's clock; the ids of those it started.
    pub fn tick_routines(&self) -> Vec<String> {
        self.tick_routines_at(self.clock.now())
    }

    /// `tick_routines` at `now`: hand the book what happened, lapse what waited a day, end runs
    /// past their minutes, start what is due and the bursts of events whose join has passed.
    /// While everything is halted nothing is due: a time that passes meanwhile follows the
    /// routine's `missed` once the person resumes, and bursts wait.
    pub fn tick_routines_at(&self, now: SystemTime) -> Vec<String> {
        self.routine_events_at(now);
        let held = self.routines.halted.load(Ordering::SeqCst);
        let (lapsed, overdue, due) = {
            let mut book = self.routines.book();
            let mut due = if held { Vec::new() } else { book.due(now) };
            if !held {
                due.extend(book.bursts(now));
            }
            (book.lapse(now), book.overdue(now), due)
        };
        for held in lapsed {
            self.routines_changed(Some(held.routine_id.clone()), None, Some(held));
        }
        for run in overdue {
            self.limit_run(&run, RoutineLimit::Minutes);
        }
        let mut started = Vec::new();
        for start in due {
            started.push(start.routine.id.clone());
            self.start_routine(start);
        }
        started
    }

    pub(crate) fn routines_list(&self, caller: &str, _: RoutinesListParams) -> Answer {
        runtime_only(caller)?;
        let now = self.clock.now();
        let book = self.routines.book();
        json(RoutinesListResult {
            routines: book.list(now),
            held: book.waiting(),
        })
    }

    pub(crate) fn routines_set(&self, caller: &str, params: RoutinesSetParams) -> Answer {
        runtime_only(caller)?;
        let id = params.routine.id.clone();
        let set = self.routines.book().set(params.routine, self.clock.now());
        let routine = set.map_err(|why| error(ErrorCode::InvalidParams, why))?;
        self.arm_routine(&id);
        self.routines_changed(Some(id), None, None);
        json(RoutinesSetResult { routine })
    }

    pub(crate) fn routines_remove(&self, caller: &str, params: RoutinesRemoveParams) -> Answer {
        runtime_only(caller)?;
        let going = self.routines.book().remove(&params.id);
        let going = going.map_err(|why| error(ErrorCode::NotFound, why))?;
        self.disarm_routine(&params.id);
        self.routines.sessions().remove(&params.id);
        if let Some(run) = going {
            self.stop_run(&run);
        }
        self.routines_changed(Some(params.id), None, None);
        json(RoutinesRemoveResult {})
    }

    pub(crate) fn routines_run(&self, caller: &str, params: RoutinesRunParams) -> Answer {
        runtime_only(caller)?;
        if self.routines.halted.load(Ordering::SeqCst) {
            let held = "Everything is stopped: resume first, then run the routine.".to_owned();
            return Err(error(ErrorCode::InvalidParams, held));
        }
        let start = self.routines.book().run_now(&params.id, self.clock.now());
        let start = start.map_err(|why| error(ErrorCode::InvalidParams, why))?;
        let run_id = start.run.run_id.clone();
        self.start_routine(start);
        json(RoutinesRunResult { run_id })
    }

    pub(crate) fn routines_stop(&self, caller: &str, params: RoutinesStopParams) -> Answer {
        runtime_only(caller)?;
        let going = self.routines.book().running(&params.id);
        let stopped = going.is_some_and(|run| self.stop_run(&run).is_some());
        json(RoutinesStopResult { stopped })
    }

    pub(crate) fn routines_runs(&self, caller: &str, params: RoutinesRunsParams) -> Answer {
        runtime_only(caller)?;
        let since = params.since.as_deref().and_then(parse_rfc3339);
        let since = since.and_then(|s| u64::try_from(s).ok());
        let since = since.map(|s| SystemTime::UNIX_EPOCH + Duration::from_secs(s));
        let limit = usize::try_from(params.limit.unwrap_or(50)).unwrap_or(usize::MAX);
        let runs = self
            .routines
            .book()
            .runs(params.id.as_deref(), since, limit);
        json(RoutinesRunsResult { runs })
    }

    /// The person's answer to a held call; an approved one runs now, as Eris, and the answer
    /// says how it went.
    pub(crate) fn routines_answer(&self, caller: &str, params: RoutinesAnswerParams) -> Answer {
        runtime_only(caller)?;
        let now = self.clock.now();
        let answered = self
            .routines
            .book()
            .answer(&params.held_id, params.answer, now);
        let mut held = answered.map_err(|why| error(ErrorCode::InvalidParams, why))?;
        if held.state == RoutineHeldState::Approved {
            let ok = self.run_held(&held);
            held = self
                .routines
                .book()
                .held_ran(&held.held_id, ok)
                .unwrap_or(held);
        }
        self.routines_changed(Some(held.routine_id.clone()), None, Some(held.clone()));
        json(RoutinesAnswerResult { held })
    }

    /// The runtime says whether the person is at the desk. Coming back, the runs that ended
    /// while they were away.
    pub(crate) fn routines_presence(&self, caller: &str, params: RoutinesPresenceParams) -> Answer {
        runtime_only(caller)?;
        let now = self.clock.now();
        let was = self.routines.present(now);
        let away_since = {
            let mut presence = self
                .routines
                .presence
                .lock()
                .unwrap_or_else(|p| p.into_inner());
            let since = match presence.said {
                Some((true, at)) => at + PRESENT_FOR,
                Some((false, at)) => at,
                None => now,
            };
            presence.said = Some((params.present, now));
            since
        };
        let away = if params.present && !was {
            self.routines.book().ended_between(away_since, now)
        } else {
            Vec::new()
        };
        json(RoutinesPresenceResult { away })
    }

    /// Tell the runtime that a routine, a run or a held call changed.
    pub(crate) fn routines_changed(
        &self,
        routine_id: Option<String>,
        run: Option<RoutineRun>,
        held: Option<RoutineHeld>,
    ) {
        let data = RoutinesChangedData {
            routine_id,
            run,
            held,
        };
        self.events().publish_to(
            vec![RUNTIME.to_owned()],
            BridgeEvent::RoutinesChanged(RoutinesChangedEvent {
                event: Default::default(),
                data,
            }),
        );
    }
}

impl Seat {
    pub(crate) fn sessions(&self) -> MutexGuard<'_, BTreeMap<String, Arc<Conversation>>> {
        self.sessions.lock().unwrap_or_else(|p| p.into_inner())
    }
}

fn runtime_only(caller: &str) -> Result<(), BridgeError> {
    if caller == RUNTIME {
        return Ok(());
    }
    let only = "only the desk itself manages routines".to_owned();
    Err(error(ErrorCode::PermissionDenied, only))
}
