//! An act goes to what its agent saw (ADR 0897): seconds pass between a look and an act, and a
//! person, a page or another request may have changed the screen. A place on a picture must still be
//! in the same window and look the same; an element's window must be the one its tree was read of;
//! keys must go to the app, the window and the field that had them, and, when the person used the
//! computer since, the window must still look as it did, for another conversation of the same app has
//! the same window and the same field. What nothing tells is no difference. Nothing is sent by a
//! refused act, and the agent looks again.

use std::sync::Arc;
use std::time::Duration;

use desk_bridge::{BridgeError, ComputerSeen, ErrorCode};
use desk_computer::ax::ElementRef;
use desk_computer::input::Mouse;
use desk_computer::screen::{Target, Window};
use desk_computer::{Action, Computer, Control, Point, Rect};

use super::act::{Act, Reach};
use super::aim::{changed, same};
use super::asker::Asker;
use super::looks::{Look, Seen};
use super::scene::{Keys, arrangement, on_screen, reached, under, window_at};
use crate::handler::{Core, error};

/// How much round a point has to look the same, in points.
const SPOT: (f64, f64) = (200.0, 80.0);

/// Why an act is not sent: what the screen has now.
fn refused(now: &str) -> BridgeError {
    error(
        ErrorCode::NotFound,
        format!("{now}: nothing was sent; look again"),
    )
}

fn window_of(window: &Window) -> String {
    // Its title may be the person's: the app says enough.
    format!("another window of {}", window.app)
}

/// The places `actions` press or drag between.
fn places(actions: &[Action]) -> Vec<Point> {
    let of = |mouse: &Mouse| match mouse {
        Mouse::Click { at, .. } => vec![*at],
        Mouse::Drag { from, to } => vec![*from, *to],
        Mouse::Scroll { .. } | Mouse::Move { .. } => Vec::new(),
    };
    actions
        .iter()
        .filter_map(Action::mouse)
        .flat_map(of)
        .collect()
}

/// Where `actions` turn the wheel, if they say a place.
fn wheel(actions: &[Action]) -> Option<Point> {
    actions.iter().find_map(|action| match action.mouse()? {
        Mouse::Scroll { at, .. } => *at,
        _ => None,
    })
}

/// `not_found` when a window other than the one the caller `saw` it in is at `at` now.
fn uncovered(
    computer: &dyn Computer,
    at: Point,
    saw: Option<&ComputerSeen>,
) -> Result<(), BridgeError> {
    let Some(meant) = saw.and_then(|saw| saw.window) else {
        return Ok(());
    };
    let over = reached(computer, at).filter(|now| u64::from(now.id) != meant);
    over.map_or(Ok(()), |over| {
        Err(refused(&format!(
            "{} covers that place: press the control itself, or bring its app forward first",
            window_of(&over)
        )))
    })
}

/// Whether `action` types: text, or a key with nothing held that a menu would take.
fn types(action: &Action) -> bool {
    match action {
        Action::Text(_) => true,
        Action::Key(chord) => !(chord.modifiers.command || chord.modifiers.control),
        _ => false,
    }
}

/// What is round `at`, as far as `window` reaches.
fn spot(at: Point, window: Rect) -> Rect {
    let (left, top) = (at.x - SPOT.0 / 2.0, at.y - SPOT.1 / 2.0);
    let (x, y) = (left.max(window.x), top.max(window.y));
    let right = (left + SPOT.0).min(window.x + window.width);
    let bottom = (top + SPOT.1).min(window.y + window.height);
    Rect::new(x, y, right - x, bottom - y)
}

impl Look {
    /// `cancelled` when the displays are not where they were: a point may be another place.
    fn steady(&self, computer: &dyn Computer) -> Result<(), BridgeError> {
        let now = arrangement(computer);
        if self.displays.is_empty() || now.is_empty() || now == self.displays {
            return Ok(());
        }
        let moved = "the displays changed since the last look, so this point may be another place: \
                     nothing was sent; look again";
        Err(error(ErrorCode::Cancelled, moved.to_owned()))
    }

    /// Whether each of `places` is in the window it was in on the newest picture that shows it, or
    /// in the one the caller `saw` it in, and looks as it did. A place that is a control's own is
    /// held to the control instead of the picture.
    fn places(
        &self,
        computer: &dyn Computer,
        places: &[Point],
        saw: Option<&ComputerSeen>,
    ) -> Result<(), BridgeError> {
        let windows = on_screen(computer);
        if let Some(first) = places.first() {
            uncovered(computer, *first, saw)?;
        }
        let control = saw.is_some_and(|saw| saw.role.is_some() || saw.title.is_some());
        for at in places {
            let shown = |seen: &&Arc<Seen>| seen.shot.bounds.contains(*at);
            let Some(seen) = self.pictures.iter().rev().find(shown) else {
                continue;
            };
            // A window's own picture says nothing of the windows in front of it.
            let whole = !matches!(seen.capture.target, Target::Window(_));
            let then = under(&seen.windows, *at).filter(|_| whole);
            // One that came over it since and lets presses through changes nothing.
            if let (Some(then), Some(first)) = (then, under(&windows, *at))
                && then.id != first.id
                && let Some(now) = reached(computer, *at).filter(|now| now.id != then.id)
            {
                return Err(changed(&window_of(&now)));
            }
            let within = then.map_or(seen.shot.bounds, |window| window.bounds);
            if !control && seen.otherwise(computer, &[spot(*at, within)]) {
                return Err(refused(
                    "that place does not look as it did on the last picture",
                ));
            }
        }
        Ok(())
    }

    /// Whether the keys still go where they went; `touched` when the person used the computer since.
    fn keys(&self, control: &Control, typed: bool, touched: bool) -> Result<(), BridgeError> {
        let computer = control.computer().as_ref();
        let windows = on_screen(computer);
        let now = Keys::now(computer, &windows);
        if let (Some(then), Some(pid)) = (self.keys.pid, now.pid)
            && then != pid
        {
            let front = windows.iter().find(|w| w.pid == pid);
            let app = front.map_or("another app", |w| w.app.as_str());
            return Err(refused(&format!("{app} has the keyboard now")));
        }
        if let (Some(then), Some(window)) = (self.keys.window, now.window)
            && then != window
        {
            return Err(refused("another window has the keyboard now"));
        }
        if let (Some(then), Some(field), true) = (&self.keys.field, &now.field, typed)
            && (then.takes_text() || field.takes_text())
            && !same(then, field)
        {
            return Err(refused("another field has the keyboard now"));
        }
        // The person was here: the same window may show another conversation.
        if touched
            && let Some((face, part)) = self.faced()
            && face.otherwise(computer, &[part])
        {
            return Err(refused(
                "the person used the computer, and the window with the keyboard shows something \
                 else now",
            ));
        }
        Ok(())
    }

    /// Whether `element` is still in the window its tree was read of.
    fn root(&self, computer: &dyn Computer, element: &ElementRef) -> Result<(), BridgeError> {
        let Some(root) = element.path.first().copied() else {
            return Ok(());
        };
        let Some(then) = self.roots.get(&(element.pid, root)).copied() else {
            return Ok(());
        };
        let windows = on_screen(computer);
        match window_at(computer, &windows, element.pid, root) {
            Some(now) if now != then => {
                let window = windows.iter().find(|w| w.id == now);
                Err(changed(
                    &window.map_or_else(|| "another window".to_owned(), window_of),
                ))
            }
            _ => Ok(()),
        }
    }
}

impl Core {
    /// `not_found` when what `act` goes to is not what `asker` saw when it last looked.
    pub(super) fn as_seen(
        &self,
        control: &Control,
        asker: &Asker,
        act: &Act,
    ) -> Result<(), BridgeError> {
        let look = self.computer.looks.of(asker);
        let computer = control.computer().as_ref();
        if act.actions.iter().any(|action| action.mouse().is_some()) {
            look.steady(computer)?;
        }
        let places = places(&act.actions);
        if !places.is_empty() {
            return look.places(computer, &places, act.seen.as_ref());
        }
        // A page moves under the wheel by itself too: only its window has to be the one meant.
        if let Some(at) = wheel(&act.actions) {
            return uncovered(computer, at, act.seen.as_ref());
        }
        let first = act.actions.first();
        if let Some(Action::Perform { element, .. } | Action::Set { element, .. }) = first {
            return look.root(computer, element);
        }
        let keys = matches!(first, Some(Action::Key(_) | Action::Text(_)));
        if keys && matches!(act.reach, Reach::Frontmost) {
            let since = look.at.map(|at| self.clock.now().duration_since(at));
            let touched = |since: Duration| control.busy(since) == Some(true);
            let typed = first.is_some_and(types);
            if !since.and_then(Result::ok).is_some_and(touched) {
                return look.keys(control, typed, false);
            }
            // How the window looked then may still be on its way (ADR 0979).
            self.computer.after.kept();
            return self.computer.looks.of(asker).keys(control, typed, true);
        }
        Ok(())
    }
}
