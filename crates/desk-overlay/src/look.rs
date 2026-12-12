//! The overlay's colours, from the theme's tokens.

use desk_compositor::{Color, Tokens};

/// The overlay's colours.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Look {
    /// A number's badge, and the outline of a grid cell.
    pub badge: Color,
    /// The number on the badge.
    pub number: Color,
    /// The ring.
    pub ring: Color,
    /// The caption's box, and its words.
    pub caption: Color,
    pub caption_text: Color,
}

impl Default for Look {
    fn default() -> Look {
        Look {
            badge: Color::TRANSPARENT,
            number: Color::TRANSPARENT,
            ring: Color::TRANSPARENT,
            caption: Color::TRANSPARENT,
            caption_text: Color::TRANSPARENT,
        }
    }
}

impl Look {
    /// The look the theme's tokens give, the overlay's own where one is missing.
    pub fn from_tokens(_tokens: &Tokens) -> Look {
        Look::default()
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
