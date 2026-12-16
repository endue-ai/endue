//! What is to be drawn, in global display points (y down, the main display's top left at 0, 0), and
//! the displays it is drawn on.

/// A rectangle in points; x and y are its top left corner.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Frame {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Frame {
    pub const fn new(x: f64, y: f64, width: f64, height: f64) -> Frame {
        Frame {
            x,
            y,
            width,
            height,
        }
    }

    pub fn right(&self) -> f64 {
        self.x + self.width
    }

    pub fn bottom(&self) -> f64 {
        self.y + self.height
    }

    /// Its middle.
    pub fn centre(&self) -> (f64, f64) {
        (self.x + self.width / 2.0, self.y + self.height / 2.0)
    }

    /// Whether `(x, y)` lies in it, its right and bottom edges left out.
    pub fn holds(&self, (x, y): (f64, f64)) -> bool {
        x >= self.x && x < self.right() && y >= self.y && y < self.bottom()
    }

    /// The area it shares with `other`.
    pub fn overlap(&self, other: &Frame) -> f64 {
        let width = self.right().min(other.right()) - self.x.max(other.x);
        let height = self.bottom().min(other.bottom()) - self.y.max(other.y);
        width.max(0.0) * height.max(0.0)
    }

    /// The same frame, `by` larger on every side.
    pub fn grown(&self, by: f64) -> Frame {
        Frame::new(
            self.x - by,
            self.y - by,
            self.width + 2.0 * by,
            self.height + 2.0 * by,
        )
    }

    /// The same frame moved by `(dx, dy)`.
    pub fn moved(&self, (dx, dy): (f64, f64)) -> Frame {
        Frame::new(self.x + dx, self.y + dy, self.width, self.height)
    }
}

/// A hands-free number and what it stands on: a control, or a cell of the grid.
#[derive(Clone, Debug, PartialEq)]
pub struct Tag {
    pub number: u32,
    pub frame: Frame,
}

/// What Eris points at, and the few words beside it.
#[derive(Clone, Debug, PartialEq)]
pub struct Ring {
    pub frame: Frame,
    pub caption: Option<String>,
}

/// The mark on the pointer while an agent operates the computer (ADR 0785): where the pointer's
/// tip is, and the agent's name.
#[derive(Clone, Debug, PartialEq)]
pub struct Hand {
    pub at: (f64, f64),
    pub who: String,
}

/// Everything over other apps at one moment: the numbers, the ring and the hand, each optional.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Marks {
    pub tags: Vec<Tag>,
    pub ring: Option<Ring>,
    pub hand: Option<Hand>,
}

impl Marks {
    pub fn is_empty(&self) -> bool {
        self.tags.is_empty() && self.ring.is_none() && self.hand.is_none()
    }
}

/// A display, as the shell knows it: a key that names it, its frame in global points and how many
/// pixels a point is.
#[derive(Clone, Debug, PartialEq)]
pub struct Display {
    pub key: String,
    pub frame: Frame,
    pub scale: f64,
}
