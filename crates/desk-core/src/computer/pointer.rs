//! The person's pointer is borrowed, not kept (ADR 0899): after an agent's click, drag or scroll that
//! took it (ADR 1015) it goes back to where their hand had it by then, when they are at the computer and
//! have not moved it since. With nobody there it stays, so a menu that follows the pointer stays open
//! for the next look.

use std::time::Duration;

use desk_computer::input::Mouse;
use desk_computer::{Action, Control};

/// The person is at the computer while their own input is younger than this.
const THERE: Duration = Duration::from_secs(120);
/// How long an app gets to take the click in before the pointer leaves.
const TAKEN: Duration = Duration::from_millis(30);

/// Whether the person is at the computer; `None` where the system cannot say.
pub(super) fn there(control: &Control) -> Option<bool> {
    control.there(THERE)
}

/// The pointer goes back to the person after the acts.
pub(super) struct Home(());

/// Whether the last of `actions` leaves the pointer somewhere; not when a move is what was asked for.
fn leaves(actions: &[Action]) -> bool {
    let last = actions.iter().filter_map(Action::mouse).next_back();
    last.is_some_and(|mouse| !matches!(mouse, Mouse::Move { .. }))
}

impl Home {
    /// Before `actions`: whether what they take is to go back.
    pub(super) fn of(control: &Control, actions: &[Action]) -> Option<Self> {
        (leaves(actions) && there(control) == Some(true)).then_some(Self(()))
    }

    /// After them: put it back to where it was as they took it, which is where the person left it
    /// however long the act waited for them, unless they moved it since or the desk was stopped.
    pub(super) fn put_back(self, control: &Control) {
        let place = control.place();
        if let (Some(back), Some(left)) = (place.took, place.put) {
            std::thread::sleep(TAKEN);
            // A pointer that cannot go back is no failure of the act.
            control.give_back(left, back);
        }
    }
}

#[cfg(test)]
mod tests {
    use desk_computer::Point;
    use desk_computer::input::Button;

    use super::*;

    #[test]
    fn a_click_a_drag_and_a_scroll_leave_the_pointer_and_a_move_was_asked_for() {
        let (a, b) = (Point::new(1.0, 2.0), Point::new(3.0, 4.0));
        let mouse = |mouse| vec![Action::Mouse(mouse)];
        let click = Mouse::Click {
            at: a,
            button: Button::Left,
            count: 1,
        };
        assert!(leaves(&mouse(click)));
        assert!(leaves(&mouse(Mouse::Drag { from: a, to: b })));
        assert!(leaves(&mouse(Mouse::Scroll {
            at: Some(a),
            dx: 0,
            dy: 3
        })));
        assert!(!leaves(&mouse(Mouse::Move { to: a })));
        assert!(!leaves(&[Action::Text("a".to_owned())]));
        assert!(!leaves(&[]));
    }
}
