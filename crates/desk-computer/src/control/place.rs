//! Where the desk's hand is (ADR 0925): the place an act goes to, said before its first event, and from
//! then on wherever its own mouse events take the pointer. It is kept apart from the system's pointer,
//! which is the person's: an act gives that back (ADR 0899), and one that presses a control by name
//! or goes into its window (ADR 1015) never takes it. Where the desk last put the pointer tells the
//! person's own moves from its own, and where an act took it from is where it goes back to.

use super::Control;
use crate::Point;
use crate::input::Event;

/// Where the hand is, and where the desk last put the system's pointer.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Place {
    /// Where the act that runs has its hand, or where the last one left it.
    pub hand: Option<Point>,
    /// Where the desk's last mouse event left the pointer, one that gave it back included.
    pub put: Option<Point>,
    /// Where the person had the pointer when the act that runs, or ran last, took it. `None` for one
    /// that left it alone, and once it is given back.
    pub took: Option<Point>,
    pub stride: Stride,
}

/// How the hand goes to the place of the step that runs (ADR 0953). Nothing waits for it: how long
/// it takes is for whoever shows it (ADR 0978).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Stride {
    /// Which step it is, counted from 1.
    pub nth: u32,
    /// Whether the step presses what it goes to.
    pub presses: bool,
    /// Whether a window on its way has the hand on it and takes it along.
    pub along: bool,
}

impl Control {
    /// A step of an act begins, and `hand` is where it goes; `None` for one that goes nowhere on the
    /// screen.
    pub fn begins_at(&self, hand: Option<Point>, presses: bool) {
        let mut place = self.place.lock().unwrap_or_else(|e| e.into_inner());
        place.hand = hand;
        place.stride = Stride {
            nth: place.stride.nth.wrapping_add(1),
            presses,
            along: false,
        };
    }

    /// What the step that runs goes to is at `hand` now.
    pub fn goes_to(&self, hand: Option<Point>) {
        self.place.lock().unwrap_or_else(|e| e.into_inner()).hand = hand;
    }

    /// After step `nth` the hand goes on to `to` with nothing sent: a window moved or opened takes it
    /// `along`, or has it come first (ADR 0970). Which step that is; `None` once another act's began,
    /// whose hand it is by then.
    pub fn goes_on(&self, nth: u32, to: Point, along: bool) -> Option<u32> {
        let mut place = self.place.lock().unwrap_or_else(|e| e.into_inner());
        if place.stride.nth != nth {
            return None;
        }
        place.hand = Some(to);
        place.stride = Stride {
            nth: nth.wrapping_add(1),
            presses: false,
            along,
        };
        Some(place.stride.nth)
    }

    pub fn place(&self) -> Place {
        *self.place.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// An act begins to send: it has not taken the pointer yet.
    pub(super) fn begins(&self) {
        self.place.lock().unwrap_or_else(|e| e.into_inner()).took = None;
    }

    /// Before the act's own `event`: its first one with a place takes the pointer from where the person
    /// has it now, which may be another place than where they had it as the act began to wait.
    pub(super) fn takes_from(&self, event: &Event) {
        if event.place().is_some() && self.place().took.is_none() {
            let had = self.computer.pointer_position().ok();
            self.place.lock().unwrap_or_else(|e| e.into_inner()).took = had;
        }
    }

    /// The act's own `event` went out: a mouse event takes the hand along, a drag all the way.
    pub(super) fn takes(&self, event: &Event) {
        if let Some(at) = event.place() {
            let mut place = self.place.lock().unwrap_or_else(|e| e.into_inner());
            (place.hand, place.put) = (Some(at), Some(at));
        }
    }

    /// The pointer went back to `at`, where the person had it; the hand stays where it pressed.
    pub(super) fn gave_back(&self, at: Point) {
        let mut place = self.place.lock().unwrap_or_else(|e| e.into_inner());
        (place.put, place.took) = (Some(at), None);
    }
}
