//! Where each mark goes: per display, in that display's own points (its top left at 0, 0). A tag
//! goes to the display that holds its centre, the ring to the one it overlaps most; nothing is
//! drawn off a display, and a display with nothing on it has no plan.

use crate::marks::{Display, Frame, Marks};

/// A tag at least this large is a cell of the grid: outlined, its number in its middle.
pub const CELL: (f64, f64) = (120.0, 80.0);
/// A control's badge: its height, and the width of each digit with its padding.
pub const BADGE: f64 = 20.0;
const DIGIT: f64 = 8.0;
const PADDING: f64 = 12.0;
/// A cell's badge is larger.
pub const CELL_BADGE: f64 = 32.0;
const CELL_DIGIT: f64 = 12.0;
/// How far a control's badge sits up and left of its top left corner.
const LIFT: f64 = 6.0;
/// The ring's margin round what it rings, and the caption's gap from the ring.
pub const RING_MARGIN: f64 = 6.0;
const GAP: f64 = 8.0;
/// The caption's box: one line high, between these widths, and its words at most this long.
pub const CAPTION_HEIGHT: f64 = 30.0;
const CAPTION_WIDTH: (f64, f64) = (64.0, 380.0);
const CAPTION_PADDING: f64 = 28.0;
pub const CAPTION_CHARS: usize = 80;
/// Nothing is drawn nearer a display's edge than this.
const EDGE: f64 = 4.0;

/// A number's badge.
#[derive(Clone, Debug, PartialEq)]
pub struct Badge {
    pub number: u32,
    pub frame: Frame,
    /// A cell of the grid: a larger badge in its middle.
    pub cell: bool,
}

/// The ring round what she points at, and its caption's words and box.
#[derive(Clone, Debug, PartialEq)]
pub struct Ringed {
    pub ring: Frame,
    pub caption: Option<(String, Frame)>,
}

/// What one display's window draws.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Plan {
    /// The display's index in the list given.
    pub display: usize,
    /// The outlines of the grid's cells.
    pub cells: Vec<Frame>,
    pub badges: Vec<Badge>,
    pub ring: Option<Ringed>,
}

impl Plan {
    fn is_empty(&self) -> bool {
        self.cells.is_empty() && self.badges.is_empty() && self.ring.is_none()
    }
}

/// What each display draws, in the order of `displays`; a display with nothing on it has no plan,
/// so its window hides.
pub fn plan(_marks: &Marks, _displays: &[Display]) -> Vec<Plan> {
    Vec::new()
}
