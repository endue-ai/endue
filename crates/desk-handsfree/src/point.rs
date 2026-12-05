//! Pointing without a hand: numbers over what can be pressed in the window in front, and a grid
//! that narrows to a point for what accessibility does not describe.

use desk_computer::ax::{Budget, ElementRef, numbered};
use desk_computer::input::{Button, Mouse};
use desk_computer::{Control, Rect};

use crate::act::End;
use crate::screen::{Screen, Tag};
use crate::session::State;

/// Deep and wide enough for a window's controls.
const WINDOW: Budget = Budget {
    depth: 16,
    nodes: 4000,
};
/// The grid is 3 by 3, and the second pick presses.
const SIDE: u32 = 3;
const NARROWINGS: u8 = 2;

/// Number the controls of the window in front and remember what each number stands on.
pub fn numbers(control: &Control, screen: &dyn Screen, state: &mut State) -> End {
    let focus = match control.computer().focused() {
        Ok(focus) => focus,
        Err(error) => return error.into(),
    };
    let pid = focus.app.pid;
    let tree = match control.computer().tree(&ElementRef::app(pid), WINDOW) {
        Ok(tree) => tree,
        Err(error) => return error.into(),
    };
    let within = focus.window.and_then(|window| window.frame);
    let found = numbered(&tree, within);
    if found.is_empty() {
        return End::NotFound("nothing to press".to_owned());
    }
    let tags: Vec<Tag> = found
        .iter()
        .filter_map(|n| {
            n.element.frame.map(|frame| Tag {
                number: n.number,
                frame,
            })
        })
        .collect();
    state.marks.grid = None;
    state.marks.numbers = found
        .iter()
        .map(|n| {
            (
                n.number,
                n.reference(pid),
                n.element.label().unwrap_or_default().to_owned(),
            )
        })
        .collect();
    state.router.set_picking(true);
    screen.numbers(&tags);
    End::Done
}

fn cells(area: Rect) -> Vec<Tag> {
    let (w, h) = (area.width / f64::from(SIDE), area.height / f64::from(SIDE));
    (0..SIDE * SIDE)
        .map(|at| Tag {
            number: at + 1,
            frame: Rect::new(
                area.x + w * f64::from(at % SIDE),
                area.y + h * f64::from(at / SIDE),
                w,
                h,
            ),
        })
        .collect()
}

/// Lay the grid over the main display.
pub fn grid(control: &Control, screen: &dyn Screen, state: &mut State) -> End {
    let displays = match control.computer().displays() {
        Ok(displays) => displays,
        Err(error) => return error.into(),
    };
    let Some(display) = displays.iter().find(|d| d.main).or(displays.first()) else {
        return End::NotFound("no display".to_owned());
    };
    state.marks.numbers.clear();
    state.marks.grid = Some((display.bounds, 0));
    state.router.set_picking(true);
    screen.numbers(&cells(display.bounds));
    End::Done
}

/// Narrow the grid to cell `number`, or click its middle once it was narrowed enough. Answers
/// how it ended and whether the grid is finished.
pub fn cell(control: &Control, screen: &dyn Screen, state: &mut State, number: u32) -> (End, bool) {
    let Some((area, narrowed)) = state.marks.grid else {
        return (End::NotFound(number.to_string()), true);
    };
    let Some(cell) = cells(area).into_iter().find(|tag| tag.number == number) else {
        return (End::NotFound(number.to_string()), false);
    };
    if narrowed + 1 < NARROWINGS {
        state.marks.grid = Some((cell.frame, narrowed + 1));
        screen.numbers(&cells(cell.frame));
        return (End::Done, false);
    }
    let click = Mouse::Click {
        at: cell.frame.center(),
        button: Button::Left,
        count: 1,
    };
    (
        control.mouse(click).map_or_else(End::from, |_| End::Done),
        true,
    )
}
