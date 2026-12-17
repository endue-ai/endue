//! Lines that follow a turn (ADR 0779). A line said `after` a turn that goes on waits for that turn
//! to end, then runs in the same brain session, so the brain hears all that turn did, its tool
//! results among them: one line of work, one session. A turn that ran on a lane (ADR 0727) hands
//! its lane to the line that waits for it instead of letting it go; one that ran on the
//! conversation's own session leaves the line to take that session again. A line stopped while it
//! waits still waits its turn, then hands on what it was given, so the lines after it keep their
//! order. A turn that ended before the line came leaves it to run as any other.

use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};

use super::{Conversation, Fallback, Line};

/// Where a going turn runs, and what it hands on when it ends.
#[derive(Default)]
pub(crate) struct Place {
    state: Mutex<Spot>,
    ended: Condvar,
}

#[derive(Default)]
struct Spot {
    ended: bool,
    /// It ran on a lane, not on the conversation's own session.
    on_lane: bool,
    /// Lines that wait for it to end.
    followers: usize,
    /// The lane it handed on, until a follower takes it.
    lane: Option<Arc<Conversation>>,
}

/// What a line that follows a turn runs on.
pub(crate) enum Followed {
    /// The lane the turn ran on, handed on.
    Lane(Arc<Conversation>),
    /// The conversation's own session, where the turn ran.
    Session,
    /// Nothing: the turn had ended and let its lane go. The line runs as any other.
    Free,
}

impl Place {
    fn lock(&self) -> MutexGuard<'_, Spot> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Wait for the turn to end and take what it hands on.
    pub(crate) fn follow(&self) -> Followed {
        let mut spot = self.lock();
        if spot.ended {
            return match spot.lane.take() {
                Some(lane) => Followed::Lane(lane),
                None if spot.on_lane => Followed::Free,
                None => Followed::Session,
            };
        }
        spot.followers += 1;
        while !spot.ended {
            spot = self
                .ended
                .wait(spot)
                .unwrap_or_else(PoisonError::into_inner);
        }
        spot.followers -= 1;
        match spot.lane.take() {
            Some(lane) => Followed::Lane(lane),
            // Another line that followed the same turn took the lane first.
            None if spot.on_lane => Followed::Free,
            None => Followed::Session,
        }
    }

    /// The turn ended on `lane` (none: on the conversation's own session). The lane goes to a line
    /// that waits for it; else it comes back, to be let go.
    pub(crate) fn end(&self, lane: Option<Arc<Conversation>>) -> Option<Arc<Conversation>> {
        let mut spot = self.lock();
        spot.ended = true;
        spot.on_lane = lane.is_some();
        let back = if spot.followers > 0 {
            spot.lane = lane;
            None
        } else {
            lane
        };
        self.ended.notify_all();
        back
    }
}

/// The places of a conversation's going turns, by id.
#[derive(Default)]
pub(crate) struct Places(Mutex<HashMap<String, Arc<Place>>>);

impl Places {
    fn lock(&self) -> MutexGuard<'_, HashMap<String, Arc<Place>>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Turn `turn` goes on from now.
    pub(crate) fn open(&self, turn: &str) -> Arc<Place> {
        let place = Arc::new(Place::default());
        self.lock().insert(turn.to_owned(), Arc::clone(&place));
        place
    }

    /// Turn `turn`'s place while it goes on.
    pub(crate) fn get(&self, turn: &str) -> Option<Arc<Place>> {
        self.lock().get(turn).cloned()
    }

    /// Turn `turn` ended and handed on what it had.
    pub(crate) fn close(&self, turn: &str) {
        self.lock().remove(turn);
    }
}

impl Conversation {
    /// Start turn `turn` at `place`. A line that follows no turn asks `quick` first, so what the
    /// decision model said of it chooses who runs it: a line it is sure needs words alone stays
    /// with a brain that answers in words only (ADR 0799). A line that follows asks once its turn
    /// has come, where the turn before it ran.
    pub(super) fn start_placed(
        self: &Arc<Self>,
        turn: &str,
        line: Line<'_>,
        fallback: Option<Fallback>,
        (before, place): (Option<Arc<Place>>, &Place),
        quick: impl Fn() -> bool,
    ) {
        let first = before.is_none();
        if first && quick() {
            return self.hand_on(place, None);
        }
        let (runs, fallback) = self.runner(turn, fallback);
        let quick = || !first && quick();
        runs.run_placed(turn, line, fallback.as_ref(), (before, place), quick);
    }

    /// Run turn `turn` at `place`: after the turn at `before` when it is given, else as it comes
    /// (`run_free`). A line stopped while it waited does not run. `quick` may answer the line
    /// without the brain (ADR 0472); a line that follows asks it only once its turn has come.
    pub(super) fn run_placed(
        self: &Arc<Self>,
        turn: &str,
        line: Line<'_>,
        fallback: Option<&Fallback>,
        (before, place): (Option<Arc<Place>>, &Place),
        quick: impl FnOnce() -> bool,
    ) {
        let Some(before) = before else {
            if quick() {
                return self.hand_on(place, None);
            }
            return self.run_free(turn, line, fallback, place);
        };
        let followed = before.follow();
        let stopped = self
            .tools()
            .and_then(|tools| tools.stop(turn))
            .is_some_and(|flag| flag.load(Ordering::SeqCst));
        // Where it runs heard all that was said before: it reads nothing first.
        let here = Line {
            primer: None,
            ..line
        };
        match followed {
            Followed::Lane(lane) => {
                if !stopped && !quick() {
                    lane.run(turn, here, fallback, None);
                }
                self.hand_on(place, Some(lane));
            }
            Followed::Session => {
                if !stopped && !quick() {
                    self.run(turn, here, fallback, None);
                }
                self.hand_on(place, None);
            }
            Followed::Free => {
                if stopped || quick() {
                    self.hand_on(place, None);
                } else {
                    self.run_free(turn, line, fallback, place);
                }
            }
        }
    }

    /// A turn at `place` ended on `lane`: it goes to the line that follows, or is let go.
    pub(super) fn hand_on(&self, place: &Place, lane: Option<Arc<Self>>) {
        if let Some(lane) = place.end(lane) {
            lane.let_go();
            self.lanes.fetch_sub(1, Ordering::SeqCst);
        }
    }
}
