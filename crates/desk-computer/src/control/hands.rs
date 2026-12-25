//! The person's hands win (ADR 0784). Before each input event, a `Control` with `Hands` asks the
//! computer how long ago the last keyboard or pointer input reached the OS. Input newer than the
//! desk's own last event (give or take `MARGIN`, the OS's lag in taking the desk's input in) and
//! newer than `Hands::still` is the person's: the event waits until they have let go for `still`.
//! A button or key the act holds would mix with theirs, so then the act stops instead, and so
//! does a wait longer than `Hands::give_up`. A computer that cannot say when input came never
//! waits. `busy` tells by the same rule whether the person worked within a span (ADR 0830). A
//! button the person holds down is their drag, however still they hold it: an act does not begin
//! until they let go (ADR 0899). The keys they ask with are no work of theirs: what came up to
//! `LEAVING` after `asked` does not count (ADR 0954). An act that goes into the window in front leaves
//! them the pointer and waits for nothing but their typing, whose keys a press may take to another field
//! (ADR 1015). `there` tells whether they are at the computer, at work or not: the system knows only its
//! last input, so theirs is noted before the desk's own goes out over it.

use std::sync::atomic::Ordering;
use std::time::Duration;

use super::{Control, stopped};
use crate::input::Event;
use crate::{Error, ErrorCode, Permit, Point};

/// The desk's own input may reach the OS this long after it was posted.
pub(crate) const MARGIN: Duration = Duration::from_millis(50);
/// The pointer is where an act left it within this many points.
const SLACK: f64 = 2.0;
/// How long the person's hands take to leave the keys they asked with.
const LEAVING: Duration = Duration::from_millis(400);
/// How long a wait sleeps before it looks again.
const POLL: Duration = Duration::from_millis(50);

/// How long the person must leave the keyboard and pointer alone before an act goes on, and how
/// long it waits at most.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Hands {
    pub still: Duration,
    pub give_up: Duration,
}

impl Default for Hands {
    /// One second still, thirty seconds at most.
    fn default() -> Self {
        Self {
            still: Duration::from_secs(1),
            give_up: Duration::from_secs(30),
        }
    }
}

/// What a wait for the person's hands is doing, told to the act's watcher.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HandsState {
    /// The person's input came: the act's next event waits.
    Waiting,
    /// They let go: the act goes on, unless the watcher answers an error, which ends it.
    Back,
}

/// Where an event of an act stands: what it is in words, which of how many, and whether the act
/// holds a key or a button down.
pub(super) struct At<'a> {
    pub(super) what: &'a str,
    pub(super) index: usize,
    pub(super) total: usize,
    pub(super) holding: bool,
}

impl Control {
    /// Before an input event: wait while the person's hands are on the computer.
    pub(super) fn yield_to_hands(
        &self,
        at: &At<'_>,
        watch: &dyn Fn(HandsState) -> Result<(), Error>,
    ) -> Result<(), Error> {
        let on = |still| self.touched(still) || (at.index == 0 && self.dragging());
        self.yield_while(&on, at, watch)
    }

    /// Before a press in the window in front: wait while the person types, whatever their hand on the
    /// pointer does.
    pub(super) fn yield_to_typing(
        &self,
        at: &At<'_>,
        watch: &dyn Fn(HandsState) -> Result<(), Error>,
    ) -> Result<(), Error> {
        let typed = |still| {
            let age = self.computer.typed_age();
            age.is_ok_and(|age| self.theirs(age, still))
        };
        self.yield_while(&typed, at, watch)
    }

    /// Wait while `on` says that the person's hands were on the computer within the time given to it.
    fn yield_while(
        &self,
        on: &dyn Fn(Duration) -> bool,
        at: &At<'_>,
        watch: &dyn Fn(HandsState) -> Result<(), Error>,
    ) -> Result<(), Error> {
        let Some(hands) = self.hands else {
            return Ok(());
        };
        let start = self.clock.now();
        let mut waited = false;
        loop {
            if self.stop.is_raised() {
                return Err(stopped(at.what, at.index, at.total));
            }
            if !on(hands.still) {
                break;
            }
            if at.holding {
                return Err(Error::new(
                    ErrorCode::Cancelled,
                    format!(
                        "{}: stopped: you used the keyboard or pointer while it held a key or \
                         button down",
                        at.what
                    ),
                ));
            }
            if !waited {
                waited = true;
                watch(HandsState::Waiting)?;
            }
            if self.clock.now().saturating_sub(start) >= hands.give_up {
                return Err(Error::new(
                    ErrorCode::Cancelled,
                    format!(
                        "{}: stopped: you kept using the keyboard or pointer for {} s",
                        at.what,
                        hands.give_up.as_secs()
                    ),
                ));
            }
            self.clock.sleep(POLL);
        }
        if waited {
            watch(HandsState::Back)?;
        }
        Ok(())
    }

    /// Wait, before `what`, while the person's hands are on the computer, as an act's first event
    /// does: for a caller about to take the front from them.
    pub fn wait_for_hands(
        &self,
        what: &str,
        watch: &dyn Fn(HandsState) -> Result<(), Error>,
    ) -> Result<(), Error> {
        let at = At {
            what,
            index: 0,
            total: 0,
            holding: false,
        };
        self.yield_to_hands(&at, watch)
    }

    /// Whether the person is working now (ADR 0830): their own keyboard or pointer input came
    /// within `within`, as `touched` tells it. `None` where the computer cannot say when input came.
    pub fn busy(&self, within: Duration) -> Option<bool> {
        let age = self.computer.input_age().ok()?;
        Some(self.theirs(age, within))
    }

    /// Whether the person is at the computer (ADR 1015): their own input came within `within`, the keys
    /// they asked with included and whatever the desk sent since. `None` as `busy` says it.
    pub fn there(&self, within: Duration) -> Option<bool> {
        let age = self.computer.input_age().ok()?;
        Some(self.last_of_them(age).is_some_and(|age| age < within))
    }

    /// How long ago the person's own last input came, `age` being how long ago the system's last did.
    fn last_of_them(&self, age: Duration) -> Option<Duration> {
        if !self.ours(age) {
            return Some(age);
        }
        let noted = *self.noted.lock().unwrap_or_else(|e| e.into_inner());
        noted.map(|(at, age)| age + self.clock.now().saturating_sub(at))
    }

    /// The desk's own event is about to go out over the person's last input: note when that was.
    pub(super) fn notes_them(&self) {
        let age = (self.hands.is_some()).then(|| self.computer.input_age().ok());
        if let Some(last) = age.flatten().and_then(|age| self.last_of_them(age)) {
            let noted = (self.clock.now(), last);
            *self.noted.lock().unwrap_or_else(|e| e.into_inner()) = Some(noted);
        }
    }

    /// Put the pointer back at `back`, where the person's hand had it, when it is still at `left`,
    /// where an act left it (ADR 0899); whether it went. It asks nobody and waits for nothing: it
    /// only undoes what the act did to the pointer. Not while the stop is raised.
    pub fn give_back(&self, left: Point, back: Point) -> bool {
        let there = |at: Point| at.distance(left) <= SLACK;
        if self.stop.is_raised() || !self.computer.pointer_position().is_ok_and(there) {
            return false;
        }
        let _queue = self.queue();
        self.notes_them();
        let went = self
            .computer
            .post(&Event::Move { to: back }, &Permit::new());
        self.sent(true);
        self.gave_back(back);
        went.is_ok()
    }

    /// Whether the person's input came within `still`: newer than that, and newer than the desk's
    /// own last event by more than `MARGIN`.
    fn touched(&self, still: Duration) -> bool {
        self.computer
            .input_age()
            .is_ok_and(|age| self.theirs(age, still))
    }

    /// Whether the person holds a button of the pointer down. Just after the desk's own event the
    /// button may still be the desk's.
    fn dragging(&self) -> bool {
        let out = *self.out.lock().unwrap_or_else(|e| e.into_inner());
        let ours = out.is_some_and(|out| self.clock.now().saturating_sub(out) < MARGIN);
        !ours && self.computer.pressing().is_ok_and(|pressing| pressing)
    }

    /// The person asked for something now: the keys they asked it with, and their hands leaving them,
    /// are no work of theirs that an act has to wait for (ADR 0954).
    pub fn asked(&self) {
        if self.hands.is_some() {
            *self.asked.lock().unwrap_or_else(|e| e.into_inner()) = Some(self.clock.now());
        }
    }

    /// Whether input `age` old is the person's and came within `within`.
    fn theirs(&self, age: Duration, within: Duration) -> bool {
        if age >= within {
            return false;
        }
        let came = self.clock.now().saturating_sub(age);
        let asked = *self.asked.lock().unwrap_or_else(|e| e.into_inner());
        if asked.is_some_and(|asked| came <= asked + LEAVING) {
            return false;
        }
        !self.ours(age)
    }

    /// Whether input `age` old is the desk's own last event: no newer than it, give or take `MARGIN`.
    fn ours(&self, age: Duration) -> bool {
        let out = *self.out.lock().unwrap_or_else(|e| e.into_inner());
        out.is_some_and(|out| age + MARGIN >= self.clock.now().saturating_sub(out))
    }

    /// How many events the desk sent so far: whether one went out since is how an act that waited for
    /// the person knows it has not begun.
    pub fn sent_so_far(&self) -> u64 {
        self.count.load(Ordering::Relaxed)
    }

    /// The desk's own event went out now, and `counts` as input to the system or does not.
    pub(super) fn sent(&self, counts: bool) {
        self.count.fetch_add(1, Ordering::Relaxed);
        if counts && self.hands.is_some() {
            *self.out.lock().unwrap_or_else(|e| e.into_inner()) = Some(self.clock.now());
        }
    }
}
