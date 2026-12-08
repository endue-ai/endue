//! The display's own beat (#899, ADR 0418). Where a display link tells the display's refreshes
//! (`link.rs`), the slots frames are laid out on (`clock.rs`) keep to them, each a quarter of a
//! frame before one. The render thread draws a frame of a run three quarters of a frame behind its
//! slot (`Behind`): halfway between two refreshes, so a frame a few milliseconds early or late is
//! still handed over between the same two. The display shows a frame by the refresh it was handed
//! over before, so one handed over beside a refresh is shown sometimes a refresh later, and a beat
//! of the desk's own came to that place every few minutes, as it drifted against the display's.
//!
//! A frame from rest is drawn at once, wherever it falls: it counts as the frame of the refresh it
//! is handed over in, and the next frame of its run is drawn in the next one. From the last refresh
//! told, the slots go on by its interval, so a link may rest. With none told (off screen, macOS 13,
//! the other platforms: #61) the beat is the desk's own (`Due::beat`).

// Only macOS has a link that tells.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use std::time::{Duration, Instant};

use crate::web_host::frames::{MOST_RATE, interval};

/// The longest a display's refresh lasts.
const LONGEST: Duration = Duration::from_millis(50);

/// A refresh of the display: when, and how long before the next.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Refresh {
    at: Instant,
    every: Duration,
}

impl Refresh {
    /// The refresh at `at`, the next `every` after it: `None` where no display does that.
    pub fn new(at: Instant, every: Duration) -> Option<Refresh> {
        let least = interval(MOST_RATE) * 9 / 10;
        (least..=LONGEST)
            .contains(&every)
            .then_some(Refresh { at, every })
    }
}

/// What a display link told last.
#[derive(Debug, Default)]
pub(super) struct Told {
    last: Option<Refresh>,
    changed: bool,
}

impl Told {
    pub fn tell(&mut self, refresh: Refresh) {
        let before = self.last.replace(refresh).map(|last| last.every);
        let same = before.is_some_and(|b| b.abs_diff(refresh.every) <= refresh.every / 16);
        self.changed |= !same;
    }

    /// Whether the refreshes came at another interval since this was last asked: the window may be
    /// on another display, or its display at another rate.
    pub fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    /// The beat of frames about `every` apart: one a refresh, one to so many refreshes of a faster
    /// display, or so many to one where the link tells only some of them. `None` with none told, or
    /// where no such number comes near `every`: it is another display's, then.
    pub fn beat(&self, every: Duration) -> Option<Beat> {
        let told = self.last?;
        let times = |a: Duration, b: Duration| {
            let (a, b) = (a.as_nanos(), b.as_nanos().max(1));
            u32::try_from((a + b / 2) / b).unwrap_or(u32::MAX).max(1)
        };
        let refresh = told.every / times(told.every, every);
        let frame = refresh * times(every, refresh);
        (frame.abs_diff(every) <= every / 16).then_some(Beat {
            at: told.at,
            refresh,
            frame,
        })
    }
}

/// The slots of frames on a display's refreshes.
#[derive(Clone, Copy, Debug)]
pub(super) struct Beat {
    /// A refresh, how far apart they are, and how far apart the frames are: one or more of them.
    at: Instant,
    refresh: Duration,
    frame: Duration,
}

impl Beat {
    /// The slot after `last`: the one nearest to a frame on, however `last` itself was found.
    pub fn after(&self, last: Instant) -> Instant {
        let first = before(self.at, self.frame / 4);
        let (refresh, half) = (nanos(self.refresh), nanos(self.refresh / 2));
        let n = (apart(first, last + self.frame) + half).div_euclid(refresh);
        moved(first, n * refresh)
    }

    /// The slot of the frame laid out at `now`, the one before on `last`: the one it is due on,
    /// when it comes within a frame of it, or a moment before (another refresh was told since it
    /// was due). A frame from rest, or after one was missed, starts again on the slot of the refresh
    /// it is handed over in, about an eighth of a frame on, and never on one before `last`.
    pub fn slot(&self, last: Instant, now: Instant) -> Instant {
        let (due, moment) = (self.after(last), self.frame / 8);
        if (before(due, moment)..due + self.frame).contains(&now) {
            return due;
        }
        let refresh = nanos(self.refresh);
        let n = apart(self.at, now + moment).div_euclid(refresh);
        before(moved(self.at, n * refresh), self.frame / 4).max(last)
    }
}

fn nanos(time: Duration) -> i64 {
    i64::try_from(time.as_nanos()).unwrap_or(i64::MAX).max(1)
}

/// The nanoseconds from `from` to `to`, below zero when it is before.
fn apart(from: Instant, to: Instant) -> i64 {
    match to.checked_duration_since(from) {
        Some(after) => i64::try_from(after.as_nanos()).unwrap_or(i64::MAX / 2),
        None => -nanos(from - to),
    }
}

/// `at`, `by` nanoseconds on or, below zero, back.
fn moved(at: Instant, by: i64) -> Instant {
    let time = Duration::from_nanos(by.unsigned_abs());
    if by < 0 { before(at, time) } else { at + time }
}

fn before(at: Instant, by: Duration) -> Instant {
    at.checked_sub(by).unwrap_or(at)
}

#[cfg(test)]
#[path = "beat_tests.rs"]
mod tests;
