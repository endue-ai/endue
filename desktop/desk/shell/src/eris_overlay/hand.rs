//! An agent's light over other apps (ADR 0925): which `computer.activity` brings it and what is read
//! while it shows. An agent's act brings it, the stop takes it away, and the person's own acts, with no
//! agent, never show it. While it stands for the system's arrow, which an act took (ADR 1015), the arrow
//! hides (`Arrow`): only once the light is on the screen, and never while the marks are veiled. No act
//! waits for it (ADR 0978).
//!
//! The marks' thread keeps both, and it never waits for the event loop: however long that is busy, the
//! arrow is back at the first look after the person touches anything.

use std::sync::{Arc, Mutex};
use std::time::Instant;

use desk_bridge::{BridgeEvent, ComputerActivityState as S};
use desk_computer::{Computer, ErrorCode, Point};
use desk_core::Core;
use desk_overlay::{Doing, Follow, Hand, LOOK, OFF, Read, Step, name_of};

/// The display whose window has the light as it was drawn last; written by the drawing thread alone.
pub(super) static LIT: Lit = Lit::new();

/// Where the light is on the screen.
pub(super) struct Lit(Mutex<Option<String>>);

impl Lit {
    pub(super) const fn new() -> Self {
        Self(Mutex::new(None))
    }

    /// The window of display `key` was drawn, `with` the light or without it, or is gone.
    pub(super) fn drawn(&self, key: &str, with: bool) {
        let mut on = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if with {
            *on = Some(key.to_owned());
        } else if on.as_deref() == Some(key) {
            *on = None;
        }
    }

    pub(super) fn is_on(&self) -> bool {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).is_some()
    }
}

/// The light, what it reads, and the arrow it stands for.
pub(super) struct Light {
    follow: Follow,
    read: Box<dyn Fn() -> Read>,
    arrow: Arrow,
    /// When to look next.
    next: Option<Instant>,
}

impl Light {
    /// The light of the agents that act through `core`.
    pub(super) fn of(core: &Arc<Core>) -> Self {
        let (core, computer) = (Arc::clone(core), desk_computer::os());
        let arrow = Arc::clone(&computer);
        Self::new(arrow, move || read(&core, computer.as_ref()))
    }

    pub(super) fn new(computer: Arc<dyn Computer>, read: impl Fn() -> Read + 'static) -> Self {
        Self {
            follow: Follow::default(),
            read: Box::new(read),
            arrow: Arrow::new(computer),
            next: None,
        }
    }

    /// What `event` does to it; true when it changed.
    pub(super) fn heard(&mut self, event: &BridgeEvent, now: Instant) -> bool {
        let BridgeEvent::ComputerActivity(activity) = event else {
            return false;
        };
        let data = &activity.data;
        let doing = match data.state {
            S::Stopped => {
                return self
                    .follow
                    .heard(Doing::Stopped, None, &Read::default(), now);
            }
            S::Acting if data.behind == Some(true) => Doing::Behind,
            S::Acting => Doing::Acting,
            S::Waiting => Doing::Waiting,
            S::Done | S::Failed => Doing::Ended,
            // Watching the person (ADR 0851) is no act of hers.
            S::Resumed | S::Watching | S::Watched => return false,
        };
        let Some(agent) = data.agent.as_deref() else {
            return false;
        };
        let read = (self.read)();
        self.follow.heard(doing, name_of(agent), &read, now)
    }

    /// Look if it is time to, and hide or show the arrow: hidden while the light stands for it, is
    /// `lit` on the screen and nothing veils it. True when the light changed.
    pub(super) fn look(&mut self, now: Instant, lit: bool) -> bool {
        let wanted = self.follow.next(now).is_some();
        let mut changed = false;
        if wanted && self.next.is_none_or(|at| at <= now) {
            changed = self.follow.looked(&(self.read)(), now);
            self.next = None;
        }
        self.arrow.hide(self.follow.hides() && lit);
        // A look keeps its time however many events come before it.
        self.next = (self.follow.next(now))
            .or_else(|| self.arrow.hidden.then(|| now + LOOK))
            .map(|next| self.next.unwrap_or(next));
        changed
    }

    /// When to look next, if at all.
    pub(super) fn next(&self) -> Option<Instant> {
        self.next
    }

    /// The light to draw, if any.
    pub(super) fn hand(&self) -> Option<Hand> {
        self.follow.hand()
    }
}

/// Where the agent's hand and the pointer are, and whether the person uses theirs.
fn read(core: &Core, computer: &dyn Computer) -> Read {
    let at = |point: Point| (point.x, point.y);
    let hand = core.computer_hand(OFF);
    let stride = hand.place.stride;
    Read {
        place: hand.place.hand.map(at),
        pointer: computer.pointer_position().ok().map(at),
        put: hand.place.put.map(at),
        took: hand.place.took.is_some(),
        person: hand.person,
        step: Step {
            nth: stride.nth,
            presses: stride.presses,
            along: stride.along,
        },
    }
}

/// The system's arrow, which hides while a light stands for it. It comes back however this ends: a
/// call that failed is made again at the next look, and dropping this shows it.
struct Arrow {
    computer: Arc<dyn Computer>,
    hidden: bool,
    /// The system has no way to hide it, so it is not asked again.
    stays: bool,
}

impl Arrow {
    fn new(computer: Arc<dyn Computer>) -> Self {
        Self {
            computer,
            hidden: false,
            stays: false,
        }
    }

    fn hide(&mut self, hide: bool) {
        if hide == self.hidden || (hide && self.stays) {
            return;
        }
        match self.computer.show_pointer(!hide) {
            Ok(()) => self.hidden = hide,
            Err(why) => self.stays |= why.code == ErrorCode::Unsupported,
        }
    }
}

impl Drop for Arrow {
    fn drop(&mut self) {
        self.hide(false);
    }
}
