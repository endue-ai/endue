//! What the practice window shows now, the same on every system: areas of one colour each.

use super::seen::{
    BAR, FIELD, KNOB, KNOB_AT, KNOB_SIDE, LIST, PAD, PRESSED, Part, STILL, STRIPE, TRACK, part,
};

/// How many bars the field has room for.
const BARS: i16 = 95;

pub struct Shown {
    pressed: bool,
    typed: i16,
    /// Lines the wheel turned; the stripes are four apart.
    turned: i16,
    knob: (i16, i16),
}

impl Shown {
    pub fn new() -> Self {
        Self {
            pressed: false,
            typed: 0,
            turned: 0,
            knob: KNOB_AT,
        }
    }

    /// A press at a point; whether it shows.
    pub fn press(&mut self, x: i16, y: i16) -> bool {
        let shows = PAD.holds(x, y);
        self.pressed ^= shows;
        shows
    }

    /// A move with a button down; whether it shows.
    pub fn drag(&mut self, x: i16, y: i16) -> bool {
        let shows = TRACK.holds(x, y);
        if shows {
            self.knob = (x, y);
        }
        shows
    }

    pub fn turn(&mut self, lines: i32) {
        let turned = (i32::from(self.turned) + lines).rem_euclid(4);
        self.turned = i16::try_from(turned).unwrap_or(0);
    }

    /// Text came in; a full field starts again, so more of it always shows.
    pub fn write(&mut self, text: &str) {
        let more = i16::try_from(text.chars().count()).unwrap_or(BARS);
        self.typed = self.typed.saturating_add(more) % (BARS + 1);
    }

    /// What to fill, one over the other.
    pub fn areas(&self) -> Vec<Part> {
        let color = if self.pressed { PRESSED } else { PAD.color };
        let mut areas = vec![Part { color, ..PAD }, STILL, FIELD, LIST, TRACK];
        areas.extend((0..self.typed).map(|n| {
            let (x, y) = FIELD.at(8 + n * 6, 8);
            part(x, y, 3, FIELD.height - 16, BAR)
        }));
        areas.extend((0..4).map(|n| {
            let (x, y) = LIST.at(0, (n * 4 + 3 - self.turned) * 10);
            part(x, y, LIST.width, 10, STRIPE)
        }));
        let ((x, y), half) = (self.knob, KNOB_SIDE / 2);
        areas.push(part(x - half, y - half, KNOB_SIDE, KNOB_SIDE, KNOB));
        areas
    }
}
