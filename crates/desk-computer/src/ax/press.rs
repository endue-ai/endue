//! Numbers for what can be pressed: the visible, enabled controls of a tree in reading order, so a
//! person can say "twelve" instead of pointing. Pure over a tree a walk already read.

use super::{Element, ElementRef, Tree, normalize_role};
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
    /// How to name the control again in `pid`, expecting its role.
    pub fn reference(&self, pid: i32) -> ElementRef {
        self.element.reference(pid)
    }
}

/// Roles a person presses even when the app lists no action for them.
const PRESSED: [&str; 12] = [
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
];

/// Whether a person could press `element`: enabled, with a frame, and a control by its actions
/// or its role.
pub fn pressable(element: &Element) -> bool {
    let has_frame = element
        .frame
        .is_some_and(|frame| frame.width >= 1.0 && frame.height >= 1.0);
    let acts = element.actions.iter().any(|action| {
        matches!(
            normalize_role(action).as_str(),
            "press" | "pick" | "showmenu"
        )
    });
    let role = normalize_role(&element.role);
    element.enabled && has_frame && (acts || PRESSED.contains(&role.as_str()))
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
    // A control that only wraps another at the same place would be numbered twice: keep the
    // deeper one, which is what a press reaches.
    let frames: Vec<(Rect, usize)> = found.iter().map(|(f, e)| (*f, e.path.len())).collect();
    found.retain(|(frame, element)| {
        !frames
            .iter()
            .any(|(other, depth)| *depth > element.path.len() && same_place(*frame, *other))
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
