//! Numbers for what can be pressed: the visible, enabled controls of a tree in reading order, so a
//! person can say "twelve" instead of pointing; and what stands in for a press where an app offers
//! none. Pure over a tree a walk already read.

use std::collections::HashSet;

use super::{AxAction, Element, ElementRef, Tree, normalize_role};
use crate::Rect;

/// At most this many controls get a number: more cannot be read on a screen.
pub const MAX_NUMBERED: usize = 300;

/// Controls whose tops are within this many points share a row.
const ROW: f64 = 12.0;

/// A control and the number it carries, from 1.
#[derive(Debug, Clone, PartialEq)]
pub struct Numbered {
    pub number: u32,
    pub element: Element,
}

impl Numbered {
    /// How to name the control again in `pid`, expecting its role and its name: the screen may
    /// change before the number is said.
    pub fn reference(&self, pid: i32) -> ElementRef {
        self.element.named_reference(pid)
    }
}

/// Roles a person presses even when the app lists no action for them.
const PRESSED: [&str; 14] = [
    "button",
    "link",
    "checkbox",
    "radiobutton",
    "popupbutton",
    "menubutton",
    "tab",
    "textfield",
    "textarea",
    "combobox",
    "searchfield",
    "disclosuretriangle",
    "menuitem",
    "menubaritem",
];

/// Whether its role is one a person presses.
fn is_control(element: &Element) -> bool {
    PRESSED.contains(&normalize_role(&element.role).as_str())
}

fn offers(element: &Element, action: AxAction) -> bool {
    let named = |name: &String| AxAction::parse(name) == Some(action);
    element.actions.iter().any(named)
}

/// Whether its app says that a press or a choice does something to it.
fn acts(element: &Element) -> bool {
    offers(element, AxAction::Press) || offers(element, AxAction::Pick)
}

/// Whether a person could press `element`: enabled, with a frame, and a control by its actions
/// or its role. A menu alone makes none: on a page every line of text has one.
pub fn pressable(element: &Element) -> bool {
    let has_frame = element
        .frame
        .is_some_and(|frame| frame.width >= 1.0 && frame.height >= 1.0);
    element.enabled && has_frame && (acts(element) || is_control(element))
}

/// What a person's press comes to on a control whose app offers none.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Instead {
    /// The keys go to it: a field of the Mac's own says it can be confirmed, not pressed.
    Focus,
    /// It is chosen in its list, or its menu opens.
    Act(AxAction),
}

/// What to do for a press on `element`, which offers none; `None` when a press is nothing to it.
pub(crate) fn instead(element: &Element) -> Option<Instead> {
    if element.takes_text() {
        return Some(Instead::Focus);
    }
    if offers(element, AxAction::Pick) {
        return Some(Instead::Act(AxAction::Pick));
    }
    let opens = is_control(element) && offers(element, AxAction::ShowMenu);
    opens.then_some(Instead::Act(AxAction::ShowMenu))
}

/// The controls of `tree` a person could press, numbered from 1 in reading order: rows from the
/// top, each from the left. With `within`, only controls whose centre is inside it (a window's
/// frame, so what scrolled out of view gets no number). The same tree gives the same numbers.
pub fn numbered(tree: &Tree, within: Option<Rect>) -> Vec<Numbered> {
    let mut found: Vec<(Rect, &Element)> = tree
        .root
        .flatten()
        .into_iter()
        .map(|node| &node.element)
        .filter(|element| pressable(element))
        .filter_map(|element| element.frame.map(|frame| (frame, element)))
        .filter(|(frame, _)| within.is_none_or(|area| area.contains(frame.center())))
        .collect();
    // The words and the picture of a link or a button press it: they are no controls of their own.
    let holders: HashSet<&[u32]> = found
        .iter()
        .filter(|(_, element)| is_control(element) && !element.takes_text())
        .map(|(_, element)| element.path.as_slice())
        .collect();
    found.retain(|(_, element)| {
        let path = element.path.as_slice();
        is_control(element) || !(0..path.len()).any(|end| holders.contains(&path[..end]))
    });
    // A control that only wraps another at the same place would be numbered twice: keep the one
    // that says a press does something, and the deeper of two, which is what a press reaches.
    let rank = |element: &Element| (acts(element), element.path.len());
    let ranks: Vec<(Rect, (bool, usize))> = found.iter().map(|(f, e)| (*f, rank(e))).collect();
    found.retain(|(frame, element)| {
        let mine = rank(element);
        !ranks
            .iter()
            .any(|(other, theirs)| *theirs > mine && same_place(*frame, *other))
    });
    // Rows: from the top, a control joins the row whose first control's top is within `ROW`.
    found.sort_by(|(a, ea), (b, eb)| a.y.total_cmp(&b.y).then(ea.path.cmp(&eb.path)));
    let mut row_top = f64::NEG_INFINITY;
    let mut row = 0u32;
    let mut rows: Vec<(u32, Rect, &Element)> = Vec::with_capacity(found.len());
    for (frame, element) in found {
        if frame.y - row_top >= ROW {
            row_top = frame.y;
            row += 1;
        }
        rows.push((row, frame, element));
    }
    rows.sort_by(|(ra, a, ea), (rb, b, eb)| {
        ra.cmp(rb)
            .then(a.x.total_cmp(&b.x))
            .then(ea.path.cmp(&eb.path))
    });
    rows.into_iter()
        .take(MAX_NUMBERED)
        .enumerate()
        .map(|(at, (_, _, element))| Numbered {
            number: at as u32 + 1,
            element: element.clone(),
        })
        .collect()
}

fn same_place(a: Rect, b: Rect) -> bool {
    let close = |x: f64, y: f64| (x - y).abs() < 1.0;
    close(a.x, b.x) && close(a.y, b.y) && close(a.width, b.width) && close(a.height, b.height)
}
