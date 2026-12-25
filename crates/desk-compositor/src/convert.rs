//! A number in another type, each conversion saying what it does with one that type has no room
//! for (#920). A plain `as` cuts it without a word: a width of 2^32 + 16 became 16. So clippy's
//! cast lints are on in this crate, and a cast that stays says why nothing is lost.

use std::time::Duration;

use glam::Vec2;

/// A size the surface protocol states, in 64 bits, as a texture's; `None` for one no texture has.
pub fn texture_size(width: u64, height: u64) -> Option<(u32, u32)> {
    Some((u32::try_from(width).ok()?, u32::try_from(height).ok()?))
}

/// The pixel that holds position `v`, or the whole pixels in length `v`: 0 below 0 and for NaN, the
/// last one there is past it.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a cast of a float ends at the type's ends, and is 0 for NaN"
)]
pub fn px_in(v: impl Into<f64>) -> u32 {
    v.into() as u32
}

/// The pixel nearest to `v`, a half going up: 0 below 0 and for NaN, the last one there is past it.
pub fn px_near(v: impl Into<f64>) -> u32 {
    px_in(v.into().round())
}

/// [`px_near`], of a position that may be left of the first pixel or above it.
#[expect(
    clippy::cast_possible_truncation,
    reason = "a cast of a float ends at the type's ends, and is 0 for NaN"
)]
pub fn px_near_signed(v: impl Into<f64>) -> i32 {
    v.into().round() as i32
}

/// The byte nearest to `v`: 0 below 0 and for NaN, 255 past it.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a cast of a float ends at the type's ends, and is 0 for NaN"
)]
pub fn byte_near(v: f32) -> u8 {
    v.round() as u8
}

/// The `u16` nearest to `v`, held to the type's ends; 0 for NaN.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a cast of a float ends at the type's ends, and is 0 for NaN"
)]
pub fn short_near(v: f32) -> u16 {
    v.round() as u16
}

/// The single nearest to `v`, which is what a scene is in: it holds a thousandth of a pixel up to
/// 8192 of them, and is infinite past the last one.
#[expect(
    clippy::cast_possible_truncation,
    reason = "a cast to a single rounds to the nearest"
)]
pub fn single(v: f64) -> f32 {
    v as f32
}

/// A place a page or the OS tells, in a scene's numbers.
pub fn point(x: f64, y: f64) -> Vec2 {
    Vec2::new(single(x), single(y))
}

/// How many, in 32 bits, which is what the GPU and CEF count in: the most there is past that. `n` is
/// of an unsigned type.
pub fn count(n: impl TryInto<u32>) -> u32 {
    n.try_into().unwrap_or(u32::MAX)
}

/// The whole milliseconds in `time`: the most there are past that.
pub fn millis(time: Duration) -> u64 {
    u64::try_from(time.as_millis()).unwrap_or(u64::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_size_past_32_bits_is_none() {
        let most = u64::from(u32::MAX);
        assert_eq!(texture_size(0, 0), Some((0, 0)));
        assert_eq!(texture_size(most, most), Some((u32::MAX, u32::MAX)));
        assert_eq!(texture_size(most + 1, 16), None);
        assert_eq!(texture_size(16, most + 17), None);
        assert_eq!(texture_size(u64::MAX, u64::MAX), None);
    }

    #[test]
    fn a_position_is_in_the_pixel_it_is_past_the_start_of() {
        assert_eq!([0.0, 0.99, 1.0, 1.5, 255.999].map(px_in), [0, 0, 1, 1, 255]);
        assert_eq!(px_in(7.75f32), 7);
    }

    #[test]
    fn the_nearest_pixel_is_the_one_whose_start_is_nearest_and_a_half_goes_up() {
        assert_eq!([0.49, 0.5, 1.49, 1.5, 2.5].map(px_near), [0, 1, 1, 2, 3]);
        assert_eq!(px_near(2.5f32), 3);
        assert_eq!([-0.4, -1.6, 3.6].map(px_near_signed), [0, -2, 4]);
    }

    #[test]
    fn a_position_with_no_pixel_is_the_first_or_the_last_there_is() {
        for px in [px_in as fn(f64) -> u32, px_near] {
            assert_eq!([-0.6, -1e9, f64::NEG_INFINITY, f64::NAN].map(px), [0; 4]);
            assert_eq!(
                [4_294_967_296.0, 1e30, f64::INFINITY].map(px),
                [u32::MAX; 3]
            );
        }
        assert_eq!(px_near_signed(f64::NAN), 0);
        assert_eq!([-1e30, 1e30].map(px_near_signed), [i32::MIN, i32::MAX]);
    }

    #[test]
    fn the_nearest_byte_ends_at_0_and_255() {
        assert_eq!(
            [0.0, 0.5, 127.4, 254.5, 255.0].map(byte_near),
            [0, 1, 127, 255, 255]
        );
        assert_eq!(
            [-1.0, f32::NAN, 256.0, f32::INFINITY].map(byte_near),
            [0, 0, 255, 255]
        );
    }

    #[test]
    fn a_place_is_the_nearest_the_scene_has() {
        assert_eq!(point(510.4, -3.25), Vec2::new(510.4, -3.25));
        assert_eq!(point(1e300, 0.0), Vec2::new(f32::INFINITY, 0.0));
    }

    #[test]
    fn a_count_and_a_time_end_at_the_most_there_is() {
        assert_eq!([0u64, 7, 1 << 32].map(count), [0, 7, u32::MAX]);
        assert_eq!(count(7usize), 7);
        assert_eq!(millis(Duration::from_micros(1_999)), 1);
        assert_eq!(millis(Duration::MAX), u64::MAX);
    }
}
