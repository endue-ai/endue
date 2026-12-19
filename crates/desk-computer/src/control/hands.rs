//! The person's hands win (ADR 0784). Before each input event, a `Control` with `Hands` asks the
//! computer how long ago the last keyboard or pointer input reached the OS. Input newer than the
//! desk's own last event (give or take `MARGIN`, the OS's lag in taking the desk's input in) and
//! newer than `Hands::still` is the person's: the event waits until they have let go for `still`.
//! A button or key the act holds would mix with theirs, so then the act stops instead, and so
//! does a wait longer than `Hands::give_up`. A computer that cannot say when input came never
//! waits. `busy` tells by the same rule whether the person worked within a span (ADR 0830).

use std::time::Duration;

use super::{Control, stopped};
use crate::{Error, ErrorCode};

/// The desk's own input may reach the OS this long after it was posted.
pub(crate) const MARGIN: Duration = Duration::from_millis(50);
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
        let Some(hands) = self.hands else {
            return Ok(());
        };
        let start = self.clock.now();
        let mut waited = false;
        loop {
            if self.stop.is_raised() {
                return Err(stopped(at.what, at.index, at.total));
            }
            if !self.touched(hands.still) {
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

    /// Whether the person is working now (ADR 0830): their own keyboard or pointer input came
    /// within `within`, as `touched` tells it. `None` where the computer cannot say when input came.
    pub fn busy(&self, within: Duration) -> Option<bool> {
        let age = self.computer.input_age().ok()?;
        Some(self.theirs(age, within))
    }

    /// Whether the person's input came within `still`: newer than that, and newer than the desk's
    /// own last event by more than `MARGIN`.
    fn touched(&self, still: Duration) -> bool {
        self.computer
            .input_age()
            .is_ok_and(|age| self.theirs(age, still))
    }

    /// Whether input `age` old is the person's and came within `within`.
    fn theirs(&self, age: Duration, within: Duration) -> bool {
        if age >= within {
            return false;
        }
        let out = *self.out.lock().unwrap_or_else(|e| e.into_inner());
        match out {
            None => true,
            Some(out) => age + MARGIN < self.clock.now().saturating_sub(out),
        }
    }

    /// The desk's own event went out now.
    pub(super) fn sent(&self) {
        if self.hands.is_some() {
            *self.out.lock().unwrap_or_else(|e| e.into_inner()) = Some(self.clock.now());
        }
    }
}
