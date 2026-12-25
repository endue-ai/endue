//! How large an agent's light is on a display (ADR 1006). On a laptop it has its own size (`LIGHT`). A large
//! screen shown without scaling is as high as two laptops, its points no larger, and it is looked at from
//! further off: there the light, its tail and the ring of a press grow with it.

use crate::marks::Frame;

/// The shorter side, in points, up to which a display shows it in its own size, and the most it grows.
const PLAIN: f64 = 1080.0;
const MOST: f64 = 1.5;

/// How many times its own size the light is on a display of `frame`.
pub(crate) fn grows(frame: &Frame) -> f64 {
    (frame.width.min(frame.height) / PLAIN).clamp(1.0, MOST)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_grows_with_a_large_screen_and_no_further_than_half_again() {
        let on = |width, height| grows(&Frame::new(0.0, 0.0, width, height));
        for (width, height) in [
            (1470.0, 956.0),
            (1920.0, 1080.0),
            (3440.0, 1080.0),
            (0.0, 0.0),
        ] {
            assert!((on(width, height) - 1.0).abs() < 1e-9, "{width} {height}");
        }
        assert!((on(2560.0, 1440.0) - 4.0 / 3.0).abs() < 1e-9);
        // A 4K screen shown as it is, one on its side, and one twice as large.
        for (width, height) in [(3840.0, 2160.0), (2160.0, 3840.0), (7680.0, 4320.0)] {
            assert!((on(width, height) - MOST).abs() < 1e-9, "{width} {height}");
        }
    }
}
