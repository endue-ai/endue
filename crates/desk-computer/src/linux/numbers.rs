//! Numbers between the crate's and the ones X11, AT-SPI and the pixel code take, each conversion
//! saying what it does with one the other type has no room for (#920). Pure.

/// A size or place the OS gives in 32 bits, as an index into memory: exact, since Linux runs only
/// where `usize` has at least 32 bits.
pub(crate) fn index(n: u32) -> usize {
    usize::try_from(n).unwrap_or(usize::MAX)
}

/// A place in a list, as the 32 bits an element's path or a window's id holds: `u32::MAX` past
/// that, where no list of the desktop's reaches.
pub(crate) fn position(i: usize) -> u32 {
    u32::try_from(i).unwrap_or(u32::MAX)
}

/// A coordinate in X11's 16 bits: the nearest whole pixel, a half away from zero; 0 for NaN, and
/// past `i16`'s ends the end it is past.
pub(crate) fn coordinate(v: f64) -> i16 {
    within(v.round(), i16::MIN, i16::MAX)
}

/// A length in X11's 16 bits: the nearest whole pixel, a half going up; 0 below 0 and for NaN,
/// `u16::MAX` past it.
pub(crate) fn length(v: f64) -> u16 {
    within(v.round(), 0, u16::MAX)
}

/// The pixel that holds position `v`: 0 below 0 and for NaN, `u32::MAX` past it.
pub(crate) fn pixel_in(v: f64) -> u32 {
    within(v.floor(), 0, u32::MAX)
}

/// The pixel edge at or past position `v`: 0 below 0 and for NaN, `u32::MAX` past it.
pub(crate) fn pixel_edge(v: f64) -> u32 {
    within(v.ceil(), 0, u32::MAX)
}

/// The whole number `v` in `T`, `min` and `max` being `T`'s ends: 0 for NaN, and the end it is
/// past for one outside them, as a cast of a float to `T` gives.
fn within<T: TryFrom<i64>>(v: f64, min: T, max: T) -> T {
    // A float's cast ends at i64's ends and is 0 for NaN; i64 holds every whole number the
    // types above hold, so the `try_from` below is what decides what does not fit.
    let whole = v as i64;
    T::try_from(whole).unwrap_or(if whole < 0 { min } else { max })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_and_places_are_exact_and_a_place_past_32_bits_is_the_last() {
        assert_eq!(index(u32::MAX), 4_294_967_295);
        assert_eq!(position(7), 7);
        assert_eq!(position(usize::MAX), u32::MAX);
    }

    #[test]
    fn coordinates_and_lengths_are_what_a_cast_of_the_rounded_float_gives() {
        let values = [
            0.0,
            0.49,
            0.5,
            -0.5,
            -1.5,
            1919.6,
            32_767.4,
            32_767.6,
            -32_768.6,
            65_535.4,
            65_535.6,
            1e300,
            -1e300,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NAN,
        ];
        for v in values {
            assert_eq!(coordinate(v), v.round() as i16, "{v}");
            assert_eq!(length(v), v.round() as u16, "{v}");
        }
        assert_eq!(
            (coordinate(-40_000.0), coordinate(40_000.0)),
            (i16::MIN, i16::MAX)
        );
        assert_eq!(
            (length(-3.0), length(70_000.0), length(f64::NAN)),
            (0, u16::MAX, 0)
        );
    }

    #[test]
    fn pixels_are_what_a_cast_of_the_floor_or_the_ceiling_gives() {
        let values = [
            0.0,
            0.2,
            0.99,
            1.0,
            255.5,
            -0.5,
            -7.0,
            4_294_967_295.2,
            4_294_967_296.0,
            1e30,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NAN,
        ];
        for v in values {
            assert_eq!(pixel_in(v), v.floor() as u32, "{v}");
            assert_eq!(pixel_edge(v), v.ceil() as u32, "{v}");
        }
        assert_eq!((pixel_in(2.7), pixel_edge(2.2)), (2, 3));
        assert_eq!((pixel_in(-0.5), pixel_edge(1e20)), (0, u32::MAX));
    }
}
