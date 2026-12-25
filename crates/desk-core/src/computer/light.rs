//! Where an agent's act shows on the screen (ADR 0925), for the light the shell draws while it acts:
//! the point it takes the pointer to, the middle of a control it presses by name, the end of the field
//! it writes in, so the words stay readable. A window has it on its title bar, and takes it along
//! (`grip`, ADR 0970). An act with no place of its own (an app quit) has none, and neither has a
//! control nobody can see: its app scrolled it away, or another app's window is over it. The shell
//! reads the place here, in the process; no app is told it.
//!
//! The place is said as a step begins, and the light sets off to it by itself: how fast is the
//! shell's (ADR 0953), and no step waits for it (ADR 0978).

use std::time::Duration;

use desk_computer::ax::AxAction;
use desk_computer::input::Mouse;
use desk_computer::{Action, Computer, Place, Point, Rect};

use super::aim::Aim;
use super::grip;
use crate::handler::Core;

/// How far in from a field's end, and down from its top, the light stands at most.
const IN: (f64, f64) = (14.0, 20.0);

/// The hand of the agent that acts, or acted last, and the person's own.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct ComputerHand {
    /// Where the agent's is, and where the desk last put the system's pointer.
    pub place: Place,
    /// Whether the person used the keyboard or the pointer within the time asked for; `None` where
    /// the system cannot say.
    pub person: Option<bool>,
}

/// Whether `action` presses the place it goes to: a window is taken by its title bar, or by the
/// button there.
pub(super) fn presses(action: &Action) -> bool {
    match action {
        Action::Window { .. } => true,
        Action::Perform { action, .. } => matches!(action, AxAction::Press | AxAction::Pick),
        _ => matches!(
            action.mouse(),
            Some(Mouse::Click { .. } | Mouse::Drag { .. })
        ),
    }
}

/// Where `action` goes, `aim` being the control or the window it is aimed at in the app `pid`, and
/// `was` where the light stands.
pub(super) fn place(
    computer: &dyn Computer,
    action: &Action,
    (aim, pid): (&Aim, Option<i32>),
    was: Option<Point>,
) -> Option<Point> {
    if let Some(mouse) = action.mouse() {
        return match mouse {
            Mouse::Click { at, .. } => Some(*at),
            Mouse::Drag { from, .. } => Some(*from),
            Mouse::Move { to } => Some(*to),
            Mouse::Scroll { at, .. } => at.or_else(|| computer.pointer_position().ok()),
        };
    }
    let window = aim.window.as_ref();
    if let Action::Window { act, .. } = action {
        return grip::place(computer, window?, act);
    }
    let told = aim.element.as_ref().and_then(|element| element.frame);
    let Some(frame) = told.filter(|f| f.is_usable()) else {
        // An app that tells no field of its own (a page, a game) still has the keys in its window.
        let typed = matches!(action, Action::Key(_) | Action::Text(_));
        return grip::keys(computer, window.filter(|_| typed)?, was);
    };
    let at = match action {
        Action::Perform { .. } => frame.center(),
        Action::Set { .. } | Action::Key(_) | Action::Text(_) => end(frame),
        _ => return None,
    };
    // A menu and the menu bar lie over the app's windows and are not always its own.
    let over = computer.window_at(at).ok().flatten()?;
    (Some(over.pid) == pid || over.layer > 0).then_some(at)
}

/// The end of a field's first line.
fn end(field: Rect) -> Point {
    Point::new(
        field.x + field.width - IN.0.min(field.width / 2.0),
        field.y + IN.1.min(field.height / 2.0),
    )
}

impl Core {
    /// Where the hand of the agent that acts is, and whether the person used their own `within` that
    /// time (ADR 0925). Nothing before an act, and without a driver. A window an act moved, raised or
    /// opened takes the hand along as this is asked (ADR 0970).
    pub fn computer_hand(&self, within: Duration) -> ComputerHand {
        let Ok(control) = self.computer.control() else {
            return ComputerHand::default();
        };
        self.computer.travel.along(&control);
        ComputerHand {
            place: control.place(),
            person: control.busy(within),
        }
    }
}

#[cfg(test)]
mod tests {
    use desk_computer::ax::{AxAction, Element, ElementRef, Setting};
    use desk_computer::fake::FakeComputer;
    use desk_computer::input::Button;
    use desk_computer::keys::Chord;
    use desk_computer::screen::Window;

    use super::*;

    const NOTES: i32 = 41;

    fn window(id: u32, pid: i32, layer: i32, bounds: Rect) -> Window {
        Window {
            id,
            pid,
            app: format!("app {pid}"),
            bundle_id: None,
            title: None,
            bounds,
            layer,
            on_screen: true,
            alpha: 1.0,
        }
    }

    /// Notes' window, and one of another app over its right half.
    fn screen() -> FakeComputer {
        FakeComputer::new().with_windows(vec![
            window(2, 52, 0, Rect::new(500.0, 0.0, 500.0, 600.0)),
            window(1, NOTES, 0, Rect::new(0.0, 0.0, 1000.0, 600.0)),
        ])
    }

    fn aimed(frame: Rect) -> Aim {
        Aim {
            element: Some(Element::new("AXButton").frame(frame)),
            ..Aim::default()
        }
    }

    fn at(computer: &FakeComputer, action: Action, frame: Rect) -> Option<Point> {
        place(computer, &action, (&aimed(frame), Some(NOTES)), None)
    }

    fn press() -> Action {
        Action::Perform {
            element: ElementRef::new(NOTES, vec![0]),
            action: AxAction::Press,
        }
    }

    #[test]
    fn a_mouse_goes_where_it_says_and_needs_no_look() {
        let (a, b) = (Point::new(1.0, 2.0), Point::new(30.0, 40.0));
        let fake = FakeComputer::new();
        fake.press_at(b);
        let of = |mouse| place(&fake, &Action::Mouse(mouse), (&Aim::default(), None), None);
        let button = Button::Left;
        let click = Mouse::Click {
            at: a,
            button,
            count: 1,
        };
        assert_eq!(of(click), Some(a));
        assert_eq!(of(Mouse::Drag { from: a, to: b }), Some(a), "it starts");
        assert_eq!(of(Mouse::Move { to: b }), Some(b));
        let scroll = |at| Mouse::Scroll { at, dx: 0, dy: 3 };
        assert_eq!(of(scroll(Some(a))), Some(a));
        assert_eq!(of(scroll(None)), Some(b), "where the pointer is");
        assert!(fake.calls().is_empty());
    }

    #[test]
    fn a_press_by_name_is_in_the_middle_and_writing_at_the_fields_end() {
        let fake = screen();
        let button = Rect::new(100.0, 100.0, 80.0, 24.0);
        assert_eq!(at(&fake, press(), button), Some(Point::new(140.0, 112.0)));
        let line = Rect::new(20.0, 40.0, 300.0, 22.0);
        let words = Action::Text("안녕".to_owned());
        assert_eq!(at(&fake, words, line), Some(Point::new(306.0, 51.0)));
        let page = Rect::new(20.0, 40.0, 300.0, 500.0);
        let keys = Action::Key(Chord::parse("cmd+a").unwrap());
        assert_eq!(at(&fake, keys, page), Some(Point::new(306.0, 60.0)));
        let set = Action::Set {
            element: ElementRef::new(NOTES, vec![0]),
            setting: Setting::Value("3".to_owned()),
        };
        let narrow = Rect::new(20.0, 40.0, 10.0, 10.0);
        assert_eq!(at(&fake, set, narrow), Some(Point::new(25.0, 45.0)));
    }

    #[test]
    fn a_click_a_drag_and_a_press_by_name_press_and_the_rest_does_not() {
        let at = Point::new(1.0, 2.0);
        let button = Button::Left;
        let click = Mouse::Click {
            at,
            button,
            count: 1,
        };
        assert!(presses(&Action::Mouse(click)) && presses(&press()));
        assert!(presses(&Action::Mouse(Mouse::Drag { from: at, to: at })));
        for still in [
            Action::Mouse(Mouse::Move { to: at }),
            Action::Text("안녕".to_owned()),
            Action::Perform {
                element: ElementRef::new(NOTES, vec![0]),
                action: AxAction::Raise,
            },
        ] {
            assert!(!presses(&still), "{still:?}");
        }
    }

    #[test]
    fn what_nobody_can_see_shows_nowhere() {
        let fake = screen();
        let covered = Rect::new(600.0, 100.0, 80.0, 24.0);
        assert_eq!(at(&fake, press(), covered), None, "another window over it");
        let away = Rect::new(100.0, 4000.0, 80.0, 24.0);
        assert_eq!(at(&fake, press(), away), None, "scrolled away");
        let folded = Rect::new(100.0, 100.0, 0.0, 0.0);
        assert_eq!(at(&fake, press(), folded), None, "folded away");
        let nowhere = place(&fake, &press(), (&Aim::default(), Some(NOTES)), None);
        assert_eq!(nowhere, None, "no control was read");
        let menu = Rect::new(600.0, 0.0, 200.0, 300.0);
        fake.set_windows(vec![
            window(3, 1, 101, menu),
            window(1, NOTES, 0, Rect::new(0.0, 0.0, 1000.0, 600.0)),
        ]);
        assert!(at(&fake, press(), covered).is_some(), "an open menu");
    }
}
