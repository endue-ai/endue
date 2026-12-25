//! What the mouse does for a spoken line (ADR 0900): a click, a double click, a right click and a
//! drag, on a control, a cell of the grid or where the pointer is. What an act reaches is named
//! before it, so it asks as a press by name does.

use desk_computer::ax::Budget;
use desk_computer::input::{Button, Mouse};
use desk_computer::{Control, Point};
use desk_spoken::{Click, Risk, Tier, press_tier};

use crate::act::{self, End};
use crate::point::Target;

/// The longest name shown back.
const NAME: usize = 60;

/// One act of the mouse, ready to run.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Act {
    Click(Click, Target),
    /// From one place to another.
    Drag(Target, Target),
}

/// What an act reaches, as the screen says it now.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Reach {
    pub name: Option<String>,
    /// What it waits for.
    pub tier: Tier,
}

impl Act {
    /// What it reaches and what that waits for: a press on what sends or pays, a drop on the
    /// Trash. A right click shows a menu and waits for nothing.
    pub fn reach(&self, control: &Control) -> Reach {
        let (Act::Click(_, target) | Act::Drag(_, target)) = self;
        let (name, press) = match target {
            Target::Control(_, title) => (title.clone(), press_tier(title)),
            Target::Place(at) => {
                let Ok(element) = control.computer().element_at(*at) else {
                    return Reach {
                        name: None,
                        tier: Tier::Now,
                    };
                };
                let name = element.name().unwrap_or_default().to_owned();
                let risk = Risk::control(&element.role, &name);
                (name, risk.map_or(Tier::Now, Risk::tier))
            }
        };
        let tier = match self {
            Act::Click(Click::Right, _) => Tier::Now,
            Act::Click(..) => press,
            Act::Drag(..) => Risk::dropped_on(&name).map_or(Tier::Now, Risk::tier),
        };
        Reach {
            name: (!name.trim().is_empty()).then_some(name),
            tier,
        }
    }

    pub fn run(&self, control: &Control) -> End {
        match self {
            // As a press by name is made: with no pointer, wherever it scrolled to.
            Act::Click(Click::Once, Target::Control(element, title)) => {
                missing(act::perform(control, element.clone()), title)
            }
            Act::Click(kind, target) => match place(control, target) {
                Ok(at) => {
                    let (button, count) = match kind {
                        Click::Once => (Button::Left, 1),
                        Click::Double => (Button::Left, 2),
                        Click::Right => (Button::Right, 1),
                    };
                    act::done(control.mouse(Mouse::Click { at, button, count }))
                }
                Err(end) => end,
            },
            Act::Drag(from, to) => match (place(control, from), place(control, to)) {
                (Ok(from), Ok(to)) if from == to => {
                    End::Failed("a drag ends where it starts".to_owned())
                }
                (Ok(from), Ok(to)) => act::done(control.mouse(Mouse::Drag { from, to })),
                (Err(end), _) | (_, Err(end)) => end,
            },
        }
    }
}

/// `end`, with what the person calls it for a control that is not there: the driver's own words
/// name its place in a tree.
fn missing(end: End, title: &str) -> End {
    match end {
        End::NotFound(_) => End::NotFound(title.to_owned()),
        end => end,
    }
}

/// Where `target` is now: the middle of a control's frame, read again, since a window may have
/// moved or scrolled since its number was drawn. `NotFound` for one that is gone, that is out of
/// the window in front, or whose display went away.
fn place(control: &Control, target: &Target) -> Result<Point, End> {
    let computer = control.computer();
    let (at, name) = match target {
        Target::Place(at) => (*at, String::new()),
        Target::Control(element, title) => {
            let gone = || End::NotFound(title.clone());
            let now = computer.tree(element, Budget::new(0, 1).bare());
            let now = now.map_err(|failed| missing(failed.into(), title))?;
            let now = now.root.element;
            let frame = now.frame.filter(|frame| frame.is_usable());
            let at = frame.ok_or_else(gone)?.center();
            let focus = computer.focused()?;
            let window = focus.window.and_then(|window| window.frame);
            if focus.app.pid != element.pid || window.is_some_and(|window| !window.contains(at)) {
                return Err(gone());
            }
            (at, title.clone())
        }
    };
    let displays = computer.displays()?;
    if displays.iter().any(|display| display.bounds.contains(at)) {
        Ok(at)
    } else {
        Err(End::NotFound(name))
    }
}

/// What is shown for a line about `name`: a number alone says nothing, so the name stands for it;
/// a click or a drag is said with what it reaches.
pub(crate) fn about(heard: &str, name: Option<&str>, number: bool) -> String {
    let Some(name) = name.map(str::trim).filter(|name| !name.is_empty()) else {
        return heard.to_owned();
    };
    let name = match name.char_indices().nth(NAME) {
        Some((end, _)) => format!("{}…", name[..end].trim_end()),
        None => name.to_owned(),
    };
    if number {
        name
    } else if heard.contains(name.as_str()) {
        heard.to_owned()
    } else {
        format!("{}: {name}", heard.trim_end_matches(['.', '。', '!', '！']))
    }
}
