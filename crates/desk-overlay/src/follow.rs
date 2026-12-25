//! Whether an agent's light shows, and whether the system's arrow hides for it (ADR 0925). The light
//! stands where an agent's act goes while it runs, and rests there for `STAYS` after it ends, so it
//! does not blink between acts. It goes when the person's hands come: while the act waits for them
//! (ADR 0784), and between acts once it was there for `SEEN`: most acts take a tenth of a second, and
//! a person who reads along moves their pointer (ADR 1006). The arrow hides while the light shows in its
//! place, which is while the act has the pointer (ADR 1015), and their hands have been off for `OFF`; it
//! is back at the first `LOOK` after they touch anything, and stays for an act in a window behind theirs
//! (ADR 0830). A window the act moved or opened takes the light along, and brings it when it had none
//! (ADR 0970). The shell looks while an act runs, the light shows or such a window may still come, and
//! never otherwise.

use std::time::{Duration, Instant};

use crate::marks::{Hand, Step};

/// How long the light rests after an act ends: as long as the banner stays.
pub const STAYS: Duration = Duration::from_secs(10);
/// How long after an act ends its light is still to be seen, whatever the person's hands do.
pub const SEEN: Duration = Duration::from_millis(1500);
/// How long after an act that had no place a window it opened may still bring the light: as long as
/// the core waits for one (`COMES` in `desk-core`'s `grip.rs`).
pub const BRINGS: Duration = Duration::from_secs(3);
/// How often the shell looks while it matters.
pub const LOOK: Duration = Duration::from_millis(50);
/// How long the person's hands are off before the arrow hides: as long as an act waits for them.
pub const OFF: Duration = Duration::from_secs(1);
/// The pointer is where it was, or where the desk put it, within this many points.
const SLACK: f64 = 2.0;

/// A place, in global points.
type At = (f64, f64);

/// What an agent's act is doing, as `computer.activity` tells it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Doing {
    /// It acts, or goes on after waiting.
    Acting,
    /// It acts in a window behind the one the person has in front, whose pointer stays theirs.
    Behind,
    /// It waits for the person to let go of the mouse and keys.
    Waiting,
    /// It ended, done or failed.
    Ended,
    /// The stop was raised.
    Stopped,
}

/// What the shell reads at a look.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Read {
    /// Where the agent's act goes; `None` for one that goes nowhere on the screen.
    pub place: Option<At>,
    /// Where the system's pointer is, where the desk last put it, and whether an act took it and has
    /// not given it back.
    pub pointer: Option<At>,
    pub put: Option<At>,
    pub took: bool,
    /// Whether the person used the keyboard or the pointer within `OFF`; `None` where the system
    /// cannot say.
    pub person: Option<bool>,
    /// The step the agent is at: which, whether it presses, and whether a window takes it along.
    pub step: Step,
}

/// The light's state between the events and the looks.
#[derive(Clone, Debug, Default)]
pub struct Follow {
    who: Option<String>,
    acting: bool,
    behind: bool,
    at: Option<At>,
    /// Where the light sets off from, and the step it is at (ADR 0953).
    from: Option<At>,
    step: Step,
    /// The last step of an act there was anything of, which the light's going does not forget.
    nth: u32,
    until: Option<Instant>,
    /// Until when the person's hands do not take it away.
    seen: Option<Instant>,
    /// Where the pointer rests and where the desk had put it by then, and when the person last
    /// moved it from there.
    rests: Option<(At, Option<At>)>,
    moved: Option<Instant>,
    /// Whether the person's hands are off, and whether an act has their pointer.
    off: bool,
    took: bool,
}

fn far(a: At, b: At) -> bool {
    (a.0 - b.0).hypot(a.1 - b.1) > SLACK
}

impl Follow {
    /// An act of the agent named `who` (`None`: Eris) that goes where `read` says is `doing` this
    /// now; true when the light changed.
    pub fn heard(&mut self, doing: Doing, who: Option<String>, read: &Read, now: Instant) -> bool {
        let before = self.hand();
        let place = read.place;
        match doing {
            Doing::Acting | Doing::Behind => {
                if self.who != who {
                    self.at = None;
                }
                self.who = who;
                self.acting = true;
                self.behind = doing == Doing::Behind;
                (self.until, self.seen) = (None, None);
                // It takes the place of the person's pointer, which an act behind theirs leaves be.
                let pointer = read.pointer.filter(|_| !self.behind);
                self.goes(read, pointer);
            }
            Doing::Waiting => {
                self.nth = read.step.nth;
                self.gone();
            }
            Doing::Ended => {
                self.acting = false;
                // The end of a drag may have come after the last look.
                self.at = self.at.map(|at| place.unwrap_or(at));
                self.until = Some(now + if self.at.is_some() { STAYS } else { BRINGS });
                self.seen = self.at.map(|_| now + SEEN);
            }
            Doing::Stopped => *self = Follow::default(),
        }
        self.hand() != before
    }

    /// What a look `read`; true when the light changed.
    pub fn looked(&mut self, read: &Read, now: Instant) -> bool {
        let before = self.hand();
        if self.moves(read) {
            self.moved = Some(now);
        }
        let moved = self.moved.is_some_and(|at| now < at + OFF);
        self.off = !moved && read.person == Some(false);
        self.took = read.took;
        if self.acting {
            self.goes(read, None);
        } else if self.until.is_none_or(|until| until <= now)
            || ((moved || read.person == Some(true)) && self.seen.is_none_or(|seen| seen <= now))
        {
            self.gone();
        } else if self.nth != read.step.nth && read.place.is_some() {
            self.goes(read, read.pointer.filter(|_| !self.behind));
            self.until = Some(now + STAYS);
        }
        self.hand() != before
    }

    /// The light goes where `read` says the act does, from where it stands or else from `pointer`.
    fn goes(&mut self, read: &Read, pointer: Option<At>) {
        if self.step != read.step {
            self.from = self.at.or(pointer);
            self.step = read.step;
        }
        self.nth = read.step.nth;
        self.at = read.place.or(self.at);
    }

    /// Whether the person moved the pointer: it left where it rested, and the desk did not take it.
    /// What the system says of the person's input misses this while the desk types without a pause.
    fn moves(&mut self, read: &Read) -> bool {
        let Some(is) = read.pointer else {
            return false;
        };
        let (was, put) = self.rests.unzip();
        let desks = put != Some(read.put) || read.put.is_some_and(|put| !far(is, put));
        let moved = !desks && was.is_some_and(|was| far(was, is));
        if desks || moved {
            self.rests = Some((is, read.put));
        }
        moved
    }

    /// The light is gone, and nothing is read until the next act.
    fn gone(&mut self) {
        *self = Follow {
            who: self.who.take(),
            nth: self.nth,
            ..Follow::default()
        };
    }

    /// When to look next: while an act runs, the light shows or a window may still bring it.
    pub fn next(&self, now: Instant) -> Option<Instant> {
        (self.acting || self.until.is_some()).then_some(now + LOOK)
    }

    /// The light to draw, if any: full while an act runs, fainter while it rests.
    pub fn hand(&self) -> Option<Hand> {
        Some(Hand {
            at: self.at?,
            who: self.who.clone(),
            acting: self.acting,
            from: self.from,
            step: self.step,
        })
    }

    /// Whether the system's arrow is to hide: the light stands for it, and nobody holds it. One that the
    /// act left to the person stays (ADR 1015).
    pub fn hides(&self) -> bool {
        self.at.is_some() && self.took && self.off && !self.behind
    }
}

/// The name an agent's light carries: none for Eris, whose light it is; for another its id with a
/// capital, as the banner says it.
pub fn name_of(agent: &str) -> Option<String> {
    let id = agent.strip_prefix("agent:").unwrap_or(agent);
    let mut chars = id.chars();
    let first = chars.next().filter(|_| id != "eris")?;
    Some(first.to_uppercase().chain(chars).collect())
}
