//! Whether an act takes the system's pointer (ADR 1015). A control that leaves it to the person sends
//! a click, a move and a turn of the wheel into the window they are aimed at: the one a press there
//! would reach, or, for a wheel with no place, the one under their pointer. A press in a window that is
//! behind brings it forward first, as a hand's does. A drag needs the pointer itself: what an app drags
//! follows it, and would be dropped where the person has it. So does what is no app's window. Such an
//! act is refused unless the person lent the pointer.

use super::{Action, At, Control, HandsState, Step};
use crate::input::{Event, Mouse};
use crate::inside::{Inside, by_hand};
use crate::keys::Modifiers;
use crate::screen::{Window, WindowAct, WindowScope};
use crate::{Error, ErrorCode, Permit};

/// What a control's mouse acts do with the system's pointer.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) enum Pointer {
    /// They take it along, as a hand does.
    #[default]
    Takes,
    /// They leave it, on a computer that knows how.
    Leaves,
}

/// Why an act that only the pointer does is not sent.
const THEIRS: &str = "only the person's own pointer can do this, and nobody lent it";

/// Whether `action` is a press of the mouse.
pub(super) fn presses(action: &Action) -> bool {
    matches!(action.mouse(), Some(Mouse::Click { .. }))
}

impl Control {
    /// Mouse acts leave the system's pointer to the person, on a computer that can hand their events to
    /// a window. What only the pointer does is refused; `with_pointer` is for an act it was lent for.
    pub fn leaving_the_pointer(mut self) -> Self {
        self.pointer = Pointer::Leaves;
        self
    }

    /// This control for an act the person lent their pointer for.
    pub fn with_pointer(&self) -> Self {
        let mut lent = self.clone();
        lent.pointer = Pointer::Takes;
        lent
    }

    /// Whether mouse acts of this control leave the system's pointer alone.
    pub fn leaves_pointer(&self) -> bool {
        self.pointer == Pointer::Leaves && self.computer.posts_inside()
    }

    /// Whether `action` takes the system's pointer: a mouse act, unless there is a window for it to go
    /// into and this control sends it there.
    pub fn takes_pointer(&self, action: &Action) -> bool {
        action.mouse().is_some() && !matches!(self.goes_inside(action), Ok(Some(_)))
    }

    /// Whether `action` brings another window to the front: a press that goes into one behind. What the
    /// person types next would go there.
    pub fn takes_front(&self, action: &Action) -> bool {
        let into = || self.goes_inside(action).ok().flatten();
        presses(action) && into().is_some_and(|into| self.is_behind(&into.window))
    }

    /// The window `action` goes into; `None` for one that goes through the pointer or has no mouse in
    /// it, and `permission_denied` for one that would take a pointer nobody lent.
    pub(super) fn goes_inside(&self, action: &Action) -> Result<Option<Inside>, Error> {
        let Some(mouse) = action.mouse().filter(|_| self.leaves_pointer()) else {
            return Ok(None);
        };
        let at = match mouse {
            Mouse::Click { at, .. } | Mouse::Scroll { at: Some(at), .. } => Some(*at),
            Mouse::Move { to } => Some(*to),
            Mouse::Scroll { at: None, .. } => Some(self.computer.pointer_position()?),
            Mouse::Drag { .. } => None,
        };
        let held = match action {
            Action::Gesture(gesture) => gesture.modifiers,
            _ => Modifiers::default(),
        };
        let into = at.and_then(|at| {
            let window = self.computer.window_at(at).ok().flatten();
            let window = window.filter(|window| !by_hand(window))?;
            Some(Inside { window, at, held })
        });
        let theirs = || Error::new(ErrorCode::PermissionDenied, THEIRS);
        into.map(Some).ok_or_else(theirs)
    }

    /// Whether `window` is behind: its app is not the one in front, or another of its app's windows is
    /// ahead of it. A menu and a panel are where their app has them.
    fn is_behind(&self, window: &Window) -> bool {
        if window.layer != 0 {
            return false;
        }
        match self.computer.front_app() {
            Ok(Some(front)) if front.pid == window.pid => {}
            Ok(Some(_)) => return true,
            _ => return false,
        }
        let windows = self.computer.windows(WindowScope::OnScreen);
        let windows = windows.unwrap_or_default();
        let ordinary = |w: &&Window| w.pid == window.pid && w.layer == 0;
        let first = (windows.iter().filter(ordinary)).find(|w| w.id == window.id || w.works());
        first.is_some_and(|first| first.id != window.id)
    }

    /// Before a press goes into `window`: wait while the person types, whose next key it may take to
    /// another field. A window that is behind comes to the front for it, once their hands rest.
    pub(super) fn makes_way(
        &self,
        window: &Window,
        at: &At<'_>,
        watch: &dyn Fn(HandsState) -> Result<(), Error>,
        permit: &Permit,
    ) -> Result<(), Error> {
        if !self.is_behind(window) {
            return self.yield_to_typing(at, watch);
        }
        self.yield_to_hands(at, watch)?;
        if self.is_behind(window) {
            // One that does not come gets the press where it is, and what it did is looked at.
            let _ = (self.computer).window(window.id, &WindowAct::Raise, permit);
        }
        Ok(())
    }

    /// Send one event of an act: into its window, or through the system's own pointer and keys.
    pub(super) fn sends(
        &self,
        event: &Event,
        inside: &mut Option<Inside>,
        permit: &Permit,
    ) -> Result<(), Error> {
        let Some(inside) = inside else {
            self.takes_from(event);
            self.notes_them();
            let posted = self.computer.post(event, permit);
            self.sent(true);
            posted?;
            self.takes(event);
            return Ok(());
        };
        inside.at = event.place().unwrap_or(inside.at);
        let posted = self.computer.post_inside(inside, event, permit);
        self.sent(false);
        posted?;
        self.goes_to(Some(inside.at));
        Ok(())
    }
}

/// The steps of an act that goes into a window: its events say which keys are held, so none is pressed.
pub(super) fn without_keys(steps: &mut Vec<Step>) {
    let key = |step: &Step| {
        matches!(
            step,
            Step::Post(Event::KeyDown { .. } | Event::KeyUp { .. })
        )
    };
    steps.retain(|step| !key(step));
}
