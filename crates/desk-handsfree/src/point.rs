//! Pointing without a hand: numbers over what can be pressed in the window in front, and a grid
//! over every display that narrows to a point for what accessibility does not describe.

use desk_computer::ax::{Budget, ElementRef, MAX_NUMBERED, numbered};
use desk_computer::{Control, Point, Rect};
use desk_spoken::Click;

use crate::act::End;
use crate::screen::{Screen, Tag};
use crate::session::State;

/// Deep and wide enough for a window's controls.
const WINDOW: Budget = Budget::new(16, 4000);
/// The grid is 3 by 3 on each display, and the second pick presses.
const SIDE: u32 = 3;
const CELLS: u32 = SIDE * SIDE;
const NARROWINGS: u8 = 2;

/// What a number, a name or the pointer stands on.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Target {
    /// A control and what it is called.
    Control(ElementRef, String),
    /// A place on a screen: the middle of a cell, or where the pointer is.
    Place(Point),
}

/// What is on screen to pick from, and what the next number is for.
#[derive(Default)]
pub(crate) struct Marks {
    /// The numbers on screen and what each stands on.
    numbers: Vec<(u32, ElementRef, String)>,
    /// The grid's cells on screen and how often it was narrowed.
    grid: Option<(Vec<Tag>, u8)>,
    /// The click said before the number it is for.
    pub click: Option<Click>,
    /// What was taken hold of, until the number it goes to.
    pub held: Option<Target>,
}

impl Marks {
    /// Whether there is a number to pick.
    pub fn on_screen(&self) -> bool {
        self.grid.is_some() || !self.numbers.is_empty()
    }

    /// What `number` stands on: a control, or the middle of a cell.
    pub fn at(&self, number: u32) -> Option<Target> {
        if let Some((cells, _)) = &self.grid {
            let cell = cells.iter().find(|cell| cell.number == number)?;
            return Some(Target::Place(cell.frame.center()));
        }
        let (_, element, title) = self.numbers.iter().find(|(n, ..)| *n == number)?;
        Some(Target::Control(element.clone(), title.clone()))
    }

    /// The cells to draw next, inside cell `number`; `None` when the grid is narrow enough to
    /// press, has no such cell, or is not on screen.
    pub fn narrow(&mut self, number: u32) -> Option<Vec<Tag>> {
        let (cells, narrowed) = self.grid.as_mut()?;
        if *narrowed + 1 >= NARROWINGS {
            return None;
        }
        let cell = cells.iter().find(|cell| cell.number == number)?;
        *cells = split(cell.frame, 0);
        *narrowed += 1;
        Some(cells.clone())
    }

    /// Whether the grid is on screen.
    pub fn is_grid(&self) -> bool {
        self.grid.is_some()
    }
}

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

/// The cells of `area`, numbered on from `after`.
fn split(area: Rect, after: u32) -> Vec<Tag> {
    let (w, h) = (area.width / f64::from(SIDE), area.height / f64::from(SIDE));
    (0..CELLS)
        .map(|at| Tag {
            number: after + at + 1,
            frame: Rect::new(
                area.x + w * f64::from(at % SIDE),
                area.y + h * f64::from(at / SIDE),
                w,
                h,
            ),
        })
        .collect()
}

/// Lay the grid over every display at once: 1 to 9 on the main one, then on the others from the
/// left. A mirror shows what another display does and gets no cells of its own.
pub fn grid(control: &Control, screen: &dyn Screen, state: &mut State) -> End {
    let mut displays = match control.computer().displays() {
        Ok(displays) => displays,
        Err(error) => return error.into(),
    };
    displays.retain(|display| display.bounds.is_usable());
    displays.sort_by(|a, b| {
        let place = a.bounds.x.total_cmp(&b.bounds.x);
        b.main
            .cmp(&a.main)
            .then(place)
            .then(a.bounds.y.total_cmp(&b.bounds.y))
    });
    let mut areas: Vec<Rect> = Vec::with_capacity(displays.len());
    for display in displays {
        if !areas.contains(&display.bounds) {
            areas.push(display.bounds);
        }
    }
    let starts = (0..).map(|n: u32| n.saturating_mul(CELLS));
    let cells: Vec<Tag> = starts
        .zip(areas)
        .flat_map(|(after, area)| split(area, after))
        .take(MAX_NUMBERED)
        .collect();
    if cells.is_empty() {
        return End::NotFound("no display".to_owned());
    }
    screen.numbers(&cells);
    state.marks.numbers.clear();
    state.marks.grid = Some((cells, 0));
    state.router.set_picking(true);
    End::Done
}
