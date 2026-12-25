//! brain.stop (FT-06, ADR 0409): the person stops a turn of Eris's. Each turn has a flag the turn
//! loop, its sink and the wait on a command read; brain.stop raises it, stops the local agent runs
//! the turn's calls asked for, and ends the turn at once as `stopped`. A call already sent to a
//! command runs on: it cannot be taken back, and its row says so; but none of its acts on the
//! computer still to come is made (`was_stopped`, ADR 0976). A run the person starts themself
//! meanwhile, or one of a task she handed on, is no turn's: it goes on. A routine's stop and a halt
//! end their turns the same way.

use std::collections::{HashMap, VecDeque};
use std::mem;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use desk_bridge::{
    BrainStopParams, BrainStopResult, BrainTurnKind, BrainTurnReason, ErrorCode, Permission,
};

use crate::conversation_sink::Sink;
use crate::handler::{Answer, Core, error, json};
use crate::perm::Target;
use crate::sync::lock;

/// What Eris says when the person stopped her turn.
pub const STOPPED_LINE: &str = "Stopped.";
/// How many stopped turns are remembered once they are over, for the calls that run on.
const STOPPED_KEPT: usize = 64;

#[derive(Default)]
struct Turn {
    /// Who said the line; only they may stop it.
    caller: Option<String>,
    stop: Arc<AtomicBool>,
    /// Raised once it said completed or failed (ADR 0779).
    done: Arc<AtomicBool>,
    /// The local agent runs its calls asked for.
    runs: Vec<String>,
    /// The person's line, when the person said it: what their words asked for (ADR 0470).
    line: Option<String>,
}

/// The turns going on, by id, and the last ones that ended stopped.
#[derive(Default)]
pub(crate) struct TurnStops(Mutex<HashMap<String, Turn>>, Mutex<VecDeque<String>>);

impl TurnStops {
    fn lock(&self) -> MutexGuard<'_, HashMap<String, Turn>> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Turn `turn`'s flag: raised once it is stopped.
    pub(crate) fn flag(&self, turn: &str) -> Arc<AtomicBool> {
        Arc::clone(&self.lock().entry(turn.to_owned()).or_default().stop)
    }

    /// Turn `turn`'s end: raised once it said completed or failed.
    pub(crate) fn done_flag(&self, turn: &str) -> Arc<AtomicBool> {
        Arc::clone(&self.lock().entry(turn.to_owned()).or_default().done)
    }

    /// `caller` said turn `turn`'s line; `line` is its text when the person said it.
    pub(crate) fn said(&self, turn: &str, caller: &str, line: Option<&str>) {
        let mut turns = self.lock();
        let entry = turns.entry(turn.to_owned()).or_default();
        entry.caller = Some(caller.to_owned());
        entry.line = line.map(str::to_owned);
    }

    /// The person's line of turn `turn` while it goes on, when the person said it.
    pub(crate) fn line(&self, turn: &str) -> Option<String> {
        self.lock().get(turn).and_then(|t| t.line.clone())
    }

    /// Who said turn `turn`'s line, while it goes on.
    pub(crate) fn caller_of(&self, turn: &str) -> Option<String> {
        self.lock().get(turn).and_then(|t| t.caller.clone())
    }

    /// The person's lines still going and not stopped, oldest first, each with its turn.
    pub(crate) fn going(&self) -> Vec<(String, String)> {
        let turns = self.lock();
        let mut going: Vec<(String, String)> = turns
            .iter()
            .filter(|(_, t)| !t.stop.load(Ordering::SeqCst) && !t.done.load(Ordering::SeqCst))
            .filter_map(|(id, t)| Some((id.clone(), t.line.clone()?)))
            .collect();
        let number = |id: &str| {
            id.trim_start_matches('t')
                .parse::<u64>()
                .unwrap_or(u64::MAX)
        };
        going.sort_by_key(|(id, _)| number(id));
        going
    }

    /// A call of turn `turn` started local agent run `run`: false when the turn was stopped, so the
    /// run is not to go on. One that outlives a turn that ended by itself does.
    pub(crate) fn ran(&self, turn: &str, run: &str) -> bool {
        let mut turns = self.lock();
        let Some(entry) = turns.get_mut(turn) else {
            return !self.over_stopped(turn);
        };
        entry.runs.push(run.to_owned());
        !entry.stop.load(Ordering::SeqCst)
    }

    /// Raise turn `turn`'s flag: the local agent runs its calls asked for, or None when it was
    /// raised before.
    pub(crate) fn raise(&self, turn: &str) -> Option<Vec<String>> {
        let mut turns = self.lock();
        let entry = turns.entry(turn.to_owned()).or_default();
        let raised = !entry.stop.swap(true, Ordering::SeqCst);
        raised.then(|| mem::take(&mut entry.runs))
    }

    pub(crate) fn stopped(&self, turn: &str) -> bool {
        self.lock()
            .get(turn)
            .is_some_and(|t| t.stop.load(Ordering::SeqCst))
    }

    /// Whether the person stopped turn `turn`, also once it is over: a command it sent runs on.
    pub(crate) fn was_stopped(&self, turn: &str) -> bool {
        self.stopped(turn) || self.over_stopped(turn)
    }

    /// Whether turn `turn` is one of the last that ended stopped.
    fn over_stopped(&self, turn: &str) -> bool {
        lock(&self.1).iter().any(|stopped| stopped == turn)
    }

    /// Turn `turn` ended: nothing is left to stop.
    pub(crate) fn ended(&self, turn: &str) {
        let mut turns = self.lock();
        let ended = turns.remove(turn);
        if ended.is_some_and(|t| t.stop.load(Ordering::SeqCst)) {
            let mut stopped = lock(&self.1);
            stopped.push_back(turn.to_owned());
            let over = stopped.len().saturating_sub(STOPPED_KEPT);
            stopped.drain(..over);
        }
    }

    /// Raise every turn's flag that is not raised yet (brain.halt): those turns, each with the
    /// local agent runs its calls asked for.
    pub(crate) fn stop_all(&self) -> Vec<(String, Vec<String>)> {
        let mut turns = self.lock();
        let going = turns.iter_mut();
        let raised = going.filter(|(_, t)| !t.stop.swap(true, Ordering::SeqCst));
        raised
            .map(|(id, t)| (id.clone(), mem::take(&mut t.runs)))
            .collect()
    }
}

impl Core {
    pub(crate) fn brain_stop(&self, caller: &str, params: BrainStopParams) -> Answer {
        self.check(
            caller,
            &Permission::BrainConverse(params.scope),
            &Target::None,
        )?;
        let turn = params.turn_id;
        let runs = {
            let mut turns = self.turn_stops.lock();
            let Some(going) = turns.get_mut(&turn) else {
                return json(BrainStopResult { stopped: false });
            };
            if going.caller.as_deref() != Some(caller) {
                let why = format!("turn {turn} is not one {caller} started");
                return Err(error(ErrorCode::PermissionDenied, why));
            }
            if going.stop.swap(true, Ordering::SeqCst) {
                return json(BrainStopResult { stopped: false });
            }
            mem::take(&mut going.runs)
        };
        self.end_stopped(&turn, &runs);
        json(BrainStopResult { stopped: true })
    }

    /// Turn `turn` was stopped: stop the local agent `runs` its calls asked for, take back what it
    /// asks the person and the hands they lent, and end it as `stopped`. The names of the agents that
    /// were going on.
    pub(crate) fn end_stopped(&self, turn: &str, runs: &[String]) -> Vec<String> {
        let agents = runs.iter().filter_map(|run| self.stop_named(run)).collect();
        self.stop_lines(Some(turn));
        self.hands_back();
        let reason = Some(BrainTurnReason::Stopped);
        Sink::new(self.events(), turn).publish_why(
            BrainTurnKind::Error,
            Some(STOPPED_LINE),
            reason,
        );
        agents
    }
}
