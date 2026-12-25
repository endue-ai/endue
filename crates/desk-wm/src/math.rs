//! Rounding as the runtime rounds, so the port gives the same pixels: JavaScript's `Math.round`
//! sends halves up (towards +∞), where Rust's `f64::round` sends them away from zero. And a number in
//! another type, each conversion saying what it does with one that type has no room for (#920).

/// `Math.round(v)`: the nearest integer, a half going up (`-2.5` gives `-2`). Never `-0`.
pub(crate) fn round(v: f64) -> f64 {
    let floor = v.floor();
    let r = if v - floor >= 0.5 { floor + 1.0 } else { floor };
    // Adding zero turns -0 into 0, so snapshots never read "-0".
    r + 0.0
}

/// `Math.round(v * 10^digits) / 10^digits`: deterministic numbers in poses and snapshots.
pub(crate) fn round_to(v: f64, digits: i32) -> f64 {
    let k = 10f64.powi(digits);
    round(v * k) / k + 0.0
}

/// [`round`], as an integer: 0 for NaN, and past the integers the last one there is.
#[expect(
    clippy::cast_possible_truncation,
    reason = "a cast of a float ends at the type's ends, and is 0 for NaN"
)]
pub(crate) fn integer(v: f64) -> i64 {
    round(v) as i64
}

/// How many, or which one, where a step back may follow: the most there is past that.
pub(crate) fn signed(n: usize) -> i64 {
    i64::try_from(n).unwrap_or(i64::MAX)
}

/// The place `step` on from place `at` of `n`, round and round; `None` of no places.
pub(crate) fn step_round(at: i64, step: i64, n: usize) -> Option<usize> {
    let n = i128::from(signed(n));
    let to = (i128::from(at) + i128::from(step)).checked_rem_euclid(n)?;
    usize::try_from(to).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_integer_is_the_nearest_and_ends_where_they_end() {
        assert_eq!([2.5, -2.5, -0.4].map(integer), [3, -2, 0]);
        assert_eq!(integer(f64::NAN), 0);
        assert_eq!([-1e30, f64::INFINITY].map(integer), [i64::MIN, i64::MAX]);
    }

    #[test]
    fn a_step_goes_round_whatever_its_length() {
        assert_eq!(step_round(2, 1, 3), Some(0));
        assert_eq!(step_round(0, -1, 3), Some(2));
        assert_eq!(step_round(-1, 1, 3), Some(0), "from before the first");
        assert_eq!(step_round(1, i64::MAX, 3), Some(2));
        assert_eq!(step_round(-1, i64::MIN, 3), Some(0));
        assert_eq!(step_round(0, 1, 0), None);
    }

    #[test]
    fn halves_go_up_as_in_javascript() {
        assert_eq!(round(2.5), 3.0);
        assert_eq!(round(-2.5), -2.0);
        assert_eq!(round(-0.5), 0.0);
        assert!(round(-0.4).is_sign_positive());
        assert_eq!(round(0.49999999999999994), 0.0);
        assert_eq!(round(-7.6), -8.0);
    }

    #[test]
    fn rounds_to_decimals() {
        assert_eq!(round_to(1.005, 2), 1.0);
        assert_eq!(round_to(12.3456, 2), 12.35);
        assert_eq!(round_to(-0.001, 2), 0.0);
        assert!(round_to(-0.001, 2).is_sign_positive());
        assert_eq!(round_to(0.123_456, 4), 0.1235);
    }
}
