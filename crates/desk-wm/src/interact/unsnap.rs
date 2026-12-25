//! A filled window coming off its fill as a move drags it (ADR 0132): its own size glides back
//! from the filled one over the desk's fast motion, from the moment it came off.

use crate::types::Rect;

use super::gesture::Gesture;
use super::motion::{Easing, Motion};

impl Gesture {
    /// The window's size while a filled one takes its own back: `rect` with its size on the way
    /// from the filled one, at `now`.
    pub fn sized(&self, rect: Rect, now: f64, motion: Motion) -> Rect {
        let Some((from, at)) = self.unsnap() else {
            return rect;
        };
        if motion.fast <= 0.0 {
            return rect;
        }
        let k = Easing::EASE_OUT.at(((now - at) / motion.fast).clamp(0.0, 1.0));
        Rect::new(
            rect.x,
            rect.y,
            from.w + (rect.w - from.w) * k,
            from.h + (rect.h - from.h) * k,
        )
    }

    /// Whether a filled window's size is still on its way back at `now`.
    pub fn sizing(&self, now: f64, motion: Motion) -> bool {
        self.dragging() && self.unsnap().is_some_and(|(_, at)| now - at < motion.fast)
    }
}
