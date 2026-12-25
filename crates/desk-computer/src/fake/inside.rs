//! Input that goes into a window of a `FakeComputer`, its pointer left alone (ADR 1015), and the keys
//! the person presses meanwhile.

use std::time::Duration;

use super::computer::need;
use super::{Call, FakeComputer};
use crate::input::Event;
use crate::inside::Inside;
use crate::permissions::Permission;
use crate::{Error, ErrorCode};

impl FakeComputer {
    /// Mouse events can go into one window here, as on a Mac.
    pub fn posting_inside(self) -> Self {
        self.state().inside = true;
        self
    }

    /// Windows that stay behind whatever asks for them.
    pub fn keeping_behind(self, ids: Vec<u32>) -> Self {
        self.state().stay = ids;
        self
    }

    /// Every event that went into a window: the window's id, and the event.
    pub fn inside(&self) -> Vec<(u32, Event)> {
        self.whole_inside()
            .into_iter()
            .map(|(inside, event)| (inside.window.id, event))
            .collect()
    }

    /// The same, with all that was said of where it went.
    pub fn whole_inside(&self) -> Vec<(Inside, Event)> {
        let of = |call| match call {
            Call::PostInside(inside, event) => Some((inside, event)),
            _ => None,
        };
        self.calls().into_iter().filter_map(of).collect()
    }

    /// The person presses a key now, on the fake's clock: it is input as any other, and typing.
    pub fn press_key(&self) {
        let at = self.clock.as_ref().map(|c| c.now()).unwrap_or_default();
        let mut state = self.state();
        state.touches.push(at);
        state.typed.push(at);
    }

    /// `event` goes into a window: what the act does shows, and the pointer stays.
    pub(super) fn goes_inside(&self, inside: &Inside, event: &Event) -> Result<(), Error> {
        let state = self.record(Call::PostInside(inside.clone(), event.clone()));
        need(&state, Permission::Accessibility, "synthesized input")?;
        drop(state);
        if ends(event) {
            self.changed();
        }
        Ok(())
    }

    /// How long ago the last of `times` was; an hour when there is none.
    pub(super) fn since(&self, times: impl Iterator<Item = Duration>) -> Result<Duration, Error> {
        let Some(clock) = &self.clock else {
            return Err(Error::new(
                ErrorCode::Unsupported,
                "the fake tells input's age only with a clock",
            ));
        };
        let now = clock.now();
        let last = times.filter(|at| *at <= now).max();
        Ok(last.map_or(Duration::from_secs(3600), |at| now - at))
    }
}

/// Whether what an act does shows once `event` came: its last one, a release, a wheel's turn or a
/// chunk of text.
pub(super) fn ends(event: &Event) -> bool {
    matches!(
        event,
        Event::Up { .. } | Event::KeyUp { .. } | Event::Scroll { .. } | Event::Text { .. }
    )
}
