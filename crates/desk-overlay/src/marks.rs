//! What is to be drawn, in global display points (y down, the main display's top left at 0, 0), and
//! the displays it is drawn on.

use crate::strands::Strand;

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

    /// The part of it that lies in `other`, if any.
    pub fn clipped(&self, other: &Frame) -> Option<Frame> {
        let (x, y) = (self.x.max(other.x), self.y.max(other.y));
        let (right, bottom) = (
            self.right().min(other.right()),
            self.bottom().min(other.bottom()),
        );
        (right > x && bottom > y).then(|| Frame::new(x, y, right - x, bottom - y))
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

/// What Eris points at, the few words beside it, and its number in steps she teaches (ADR 0787).
#[derive(Clone, Debug, PartialEq)]
pub struct Ring {
    pub frame: Frame,
    pub caption: Option<String>,
    pub step: Option<u32>,
}

/// The most teaching marks that stay at once (ADR 0787).
pub const KEPT: usize = 9;

/// The light that stands for the pointer while an agent operates the computer (ADR 0925): where its
/// act goes, the agent's name (none for Eris, whose light it is), and whether the act runs now (full)
/// or it rests between acts (fainter); and how it came there (ADR 0953).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Hand {
    pub at: (f64, f64),
    pub who: Option<String>,
    pub acting: bool,
    /// Where it sets off from when none shows yet: where it was, or the person's pointer, whose
    /// place it takes; none, and it comes where it stands.
    pub from: Option<(f64, f64)>,
    pub step: Step,
}

/// One step of an agent's, as its light shows it (ADR 0953).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Step {
    /// Which step it is; another place in the same one is a drag that takes the light along.
    pub nth: u32,
    /// Whether it presses what it goes to.
    pub presses: bool,
    /// Whether a window on its way takes the light along (ADR 0970): it is on it, and keeps up.
    pub along: bool,
}

/// Everything over other apps at one moment: the numbers, the ring, the teaching marks that stay
/// (`kept`, oldest first), the hand, and her threads to windows outside the desk (`strands`, ADR
/// 0790) with every window that shows something on the screen, front to back (`covers`), which
/// they keep off; each optional.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Marks {
    pub tags: Vec<Tag>,
    pub ring: Option<Ring>,
    pub kept: Vec<Ring>,
    pub hand: Option<Hand>,
    pub strands: Vec<Strand>,
    pub covers: Vec<Frame>,
}

impl Marks {
    pub fn is_empty(&self) -> bool {
        self.tags.is_empty()
            && self.ring.is_none()
            && self.kept.is_empty()
            && self.hand.is_none()
            && self.strands.is_empty()
    }

    /// Keep `ring` as a teaching mark: the one with its step goes, and past `KEPT` the oldest.
    pub fn keep(&mut self, ring: Ring) {
        if let Some(step) = ring.step {
            self.kept.retain(|kept| kept.step != Some(step));
        }
        self.kept.push(ring);
        let extra = self.kept.len().saturating_sub(KEPT);
        self.kept.drain(..extra);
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
