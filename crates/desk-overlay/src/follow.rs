//! Whether the hand follows the pointer (ADR 0785). It follows while an agent's act runs, stays
//! where the pointer was for `STAYS` after the act ends, so it does not blink between her acts, and
//! goes when the person's hands come (an act `waiting`, ADR 0784), when they move the pointer away
//! from it between acts, and at the stop. The shell reads the pointer every `LOOK` while the hand
//! is shown or an act runs, and never otherwise.

use std::time::{Duration, Instant};

use crate::marks::Hand;

/// How long the hand stays after an act ends: as long as the banner does.
pub const STAYS: Duration = Duration::from_secs(10);
/// How often the pointer is read while it matters.
pub const LOOK: Duration = Duration::from_millis(50);
/// A pointer this far from the hand, in points, has been moved by the person.
const MOVED: f64 = 3.0;

/// What an agent's act is doing, as `computer.activity` tells it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Doing {
    /// It acts, or goes on after waiting.
    Acting,
    /// It waits for the person to let go of the mouse and keys.
    Waiting,
    /// It ended, done or failed.
    Ended,
    /// The stop was raised.
    Stopped,
}

/// The hand's state between the events and the pointer's readings.
#[derive(Clone, Debug, Default)]
pub struct Follow {
    who: Option<String>,
    acting: bool,
    at: Option<(f64, f64)>,
    until: Option<Instant>,
}

impl Follow {
    /// An agent's act, by `who`, is `doing` this now; true when the hand changed.
    pub fn heard(&mut self, doing: Doing, who: &str, now: Instant) -> bool {
        let before = self.hand();
        match doing {
            Doing::Acting => {
                self.who = Some(who.to_owned());
                self.acting = true;
                self.until = None;
            }
            Doing::Waiting => {
                self.acting = false;
                self.at = None;
                self.until = None;
            }
            Doing::Ended => {
                self.acting = false;
                self.until = self.at.map(|_| now + STAYS);
            }
            Doing::Stopped => *self = Follow::default(),
        }
        self.hand() != before
    }

    /// The pointer is at `pointer` now (`None`: it cannot be read); true when the hand changed.
    pub fn looked(&mut self, pointer: Option<(f64, f64)>, now: Instant) -> bool {
        let before = self.hand();
        if self.acting {
            self.at = pointer;
        } else if let Some(at) = self.at {
            let moved = pointer.is_none_or(|(x, y)| (x - at.0).hypot(y - at.1) > MOVED);
            let over = self.until.is_none_or(|until| until <= now);
            if moved || over {
                self.at = None;
                self.until = None;
            }
        }
        self.hand() != before
    }

    /// When the pointer should be read next: while an act runs or the hand is shown.
    pub fn next(&self, now: Instant) -> Option<Instant> {
        (self.acting || self.at.is_some()).then_some(now + LOOK)
    }

    /// The hand to draw, if any.
    pub fn hand(&self) -> Option<Hand> {
        let (at, who) = (self.at?, self.who.clone()?);
        Some(Hand { at, who })
    }
}

/// The name the hand carries for an agent id: Eris, or the id with a capital, as the banner says it.
pub fn name_of(agent: &str) -> String {
    let id = agent.strip_prefix("agent:").unwrap_or(agent);
    if id == "eris" {
        return "Eris".to_owned();
    }
    let mut chars = id.chars();
    chars.next().map_or_else(String::new, |first| {
        first.to_uppercase().chain(chars).collect()
    })
}
