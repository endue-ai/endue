//! The overlay's colours, from the theme's tokens: the badges in `primary` with
//! `primaryForeground` on them, the ring in `accent`, the caption in `tooltip` and `tooltipText`,
//! a step's badge and its arrows in `accent` too, the hand on the pointer in her own `eris` gold.
//! A missing token keeps the overlay's own colour; a number or caption that would not read on its
//! box (under 4.5:1) turns white or near black, whichever reads better.

use desk_compositor::{Color, Tokens};

/// The least contrast of words on their box (WCAG AA for normal text).
pub const READABLE: f32 = 4.5;

/// The overlay's colours.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Look {
    /// A number's badge, and the outline of a grid cell.
    pub badge: Color,
    /// The number on the badge.
    pub number: Color,
    /// The ring, a teaching mark's ring and its arrows' dots, and the step's number on its badge.
    pub ring: Color,
    pub step_text: Color,
    /// The caption's box, and its words.
    pub caption: Color,
    pub caption_text: Color,
    /// The hand on the pointer: its ring and pill, and the name on the pill.
    pub hand: Color,
    pub hand_text: Color,
}

const INK: Color = Color::new(0.067, 0.071, 0.086, 1.0);

impl Default for Look {
    fn default() -> Look {
        Look {
            badge: Color::hex(0x1d4ed8),
            number: Color::WHITE,
            ring: Color::hex(0x38bdf8),
            step_text: INK,
            caption: Color::new(0.067, 0.094, 0.153, 0.94),
            caption_text: Color::hex(0xf8fafc),
            // Her gold, as the desk's own theme gives `eris`.
            hand: Color::hex(0xe8c98a),
            hand_text: INK,
        }
    }
}

impl Look {
    /// The look the theme's tokens give, the overlay's own where one is missing.
    pub fn from_tokens(tokens: &Tokens) -> Look {
        let own = Look::default();
        let color = |name: &str, or: Color| tokens.color(name).unwrap_or(or);
        let badge = opaque(color("primary", own.badge));
        let caption = color("tooltip", own.caption);
        let hand = opaque(color("eris", own.hand));
        let ring = color("accent", own.ring);
        Look {
            badge,
            number: readable(color("primaryForeground", own.number), badge),
            ring,
            step_text: readable(INK, opaque(ring)),
            caption,
            caption_text: readable(color("tooltipText", own.caption_text), opaque(caption)),
            hand,
            hand_text: readable(INK, hand),
        }
    }
}

fn opaque(color: Color) -> Color {
    Color { a: 1.0, ..color }
}

/// `text` if it reads on `on`, else white or ink, whichever reads better.
fn readable(text: Color, on: Color) -> Color {
    if contrast(opaque(text), on) >= READABLE {
        return text;
    }
    if contrast(Color::WHITE, on) >= contrast(INK, on) {
        Color::WHITE
    } else {
        INK
    }
}

/// The WCAG contrast ratio of two opaque colours.
pub fn contrast(a: Color, b: Color) -> f32 {
    let luminance = |c: Color| {
        let lin = |v: f32| {
            if v <= 0.040_45 {
                v / 12.92
            } else {
                ((v + 0.055) / 1.055).powf(2.4)
            }
        };
        0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)
    };
    let (l1, l2) = (luminance(a), luminance(b));
    (l1.max(l2) + 0.05) / (l1.min(l2) + 0.05)
}
