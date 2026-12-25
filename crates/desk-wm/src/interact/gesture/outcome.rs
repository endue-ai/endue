//! What a gesture shows while it runs, and how it ends.

use crate::types::{Fill, Offset, Point, Rect};

/// What a gesture shows while it runs.
#[derive(Clone, Debug, PartialEq)]
pub enum Live {
    /// The window drawn at `rect` on screen, aiming at `aim` (a move's snap).
    Window {
        id: String,
        rect: Rect,
        aim: Option<Fill>,
    },
    /// The preview of the window that would take the tab.
    Tab { window: String, rect: Option<Rect> },
    /// The canvas of `desktop` panned to `pan`.
    Pan { desktop: String, pan: Offset },
}

/// How a gesture ended.
#[derive(Clone, Debug, PartialEq)]
pub enum Done {
    /// Dropped at `rect` on screen, kept in the mode `floating` says; out of any fill.
    Place {
        id: String,
        rect: Rect,
        floating: bool,
    },
    /// Dropped at `from` with the pointer at an edge or a corner: it fills `fill`.
    Snap { id: String, fill: Fill, from: Rect },
    /// A tab dropped outside its strip.
    DetachTab {
        window: String,
        tab: String,
        at: Point,
    },
    /// The canvas of `desktop` at `pan`: where the drop left it, or where it started again.
    Pan { desktop: String, pan: Offset },
    /// Cancelled: the window is drawn where it was again.
    Back { id: String },
}
