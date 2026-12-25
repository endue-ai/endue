//! The overlay's colours, from the theme's tokens: the badges in `primary` with
//! `primaryForeground` on them, the ring in `accent`, the caption in `tooltip` and `tooltipText`,
//! a step's badge and its arrows in `accent` too, an agent's light in her own `eris` gold,
//! and her threads to windows outside the desk in the desk's thread colours (`eris`, `info`,
//! `textMuted`, `warning`, `danger`, ADR 0760).
//! A missing token keeps the overlay's own colour; a number or caption that would not read on its
//! box (under 4.5:1) turns white or near black, whichever reads better.

use desk_compositor::{Color, Tokens};

use crate::strands::Hue;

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
    /// An agent's light and its name's pill, and the name on the pill.
    pub hand: Color,
    pub hand_text: Color,
    /// Her threads, by hue: gold, blue, grey, amber, red.
    pub threads: [Color; 5],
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
            threads: [
                Color::hex(0xe8c98a),
                Color::hex(0x60a5fa),
                Color::hex(0x94a3b8),
                Color::hex(0xf59e0b),
                Color::hex(0xef4444),
            ],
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
        let [gold, blue, grey, amber, red] = own.threads;
        let threads = [
            opaque(color("eris", gold)),
            opaque(color("info", blue)),
            opaque(color("textMuted", grey)),
            opaque(color("warning", amber)),
            opaque(color("danger", red)),
        ];
        Look {
            badge,
            number: readable(color("primaryForeground", own.number), badge),
            ring,
            step_text: readable(INK, opaque(ring)),
            caption,
            caption_text: readable(color("tooltipText", own.caption_text), opaque(caption)),
            hand,
            hand_text: readable(INK, hand),
            threads,
        }
    }

    /// A thread's colour.
    pub fn thread(&self, hue: Hue) -> Color {
        let at = match hue {
            Hue::Gold => 0,
            Hue::Blue => 1,
            Hue::Grey => 2,
            Hue::Amber => 3,
            Hue::Red => 4,
        };
        self.threads[at]
    }
}

/// A deeper shade of `color`, its hue kept: a thin line in it reads on a light desktop and a dark one.
pub fn deeper(color: Color) -> Color {
    shaded(color, 0.825, 0.86)
}

/// `color` at `darker` of its lightness and `calmer` of its saturation, its hue kept.
pub(crate) fn shaded(color: Color, darker: f32, calmer: f32) -> Color {
    let (most, least) = (
        color.r.max(color.g).max(color.b),
        color.r.min(color.g).min(color.b),
    );
    let light = f32::midpoint(most, least);
    let room = 1.0 - (2.0 * light - 1.0).abs();
    let full = if room > 0.0 {
        (most - least) / room
    } else {
        0.0
    };
    let darker = light * darker;
    let spread = (1.0 - (2.0 * darker - 1.0).abs()) * full * calmer;
    let shade = |v: f32| {
        let within = if most > least {
            (v - least) / (most - least)
        } else {
            0.5
        };
        (darker + (within - 0.5) * spread).clamp(0.0, 1.0)
    };
    Color {
        r: shade(color.r),
        g: shade(color.g),
        b: shade(color.b),
        ..color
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
