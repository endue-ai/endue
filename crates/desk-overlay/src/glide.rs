//! How long her light and her threads take to move (ADR 0953), and along which curve. No act waits for
//! them (ADR 0978), so the light takes the time an eye needs to go along with it (ADR 1006): it sets off
//! as an act begins, is there in under half a second and draws a short tail behind it.

use std::time::Duration;

/// Her light comes in this long and goes in this long, and a thread comes and goes.
pub const COMES: Duration = Duration::from_millis(150);
pub const GOES: Duration = Duration::from_millis(300);
pub const STRAND_COMES: Duration = Duration::from_millis(400);
pub const STRAND_GOES: Duration = Duration::from_millis(350);
/// Her light shrinks this long once it is there, to press, and grows back in as long again.
pub const PRESS: Duration = Duration::from_millis(80);
/// How long the ring a press leaves takes to spread and fade.
pub const RIPPLE: Duration = Duration::from_millis(450);
/// How long a light on the way along a thread takes from her to the window, and how many there are.
pub const ALONG: Duration = Duration::from_secs(2);
pub const GRAINS: u8 = 3;
/// How long her light stays full once an act is over, before it dims to its rest, and how long the
/// dimming takes.
pub const FULL: Duration = Duration::from_millis(1200);
pub const DIMS: Duration = Duration::from_millis(400);
/// A drag, or a control that moves, takes the light along: it is there by the next look.
pub(crate) const TAKEN: Duration = Duration::from_millis(60);

/// Her light's tail ends where the light was this long ago.
pub const TAIL: Duration = Duration::from_millis(150);

/// A place nearer than this is the same one.
const HERE: f64 = 4.0;
/// How long the shortest and the longest way take, and how far the longest is, in points.
const WAY: (Duration, Duration, f64) = (
    Duration::from_millis(220),
    Duration::from_millis(420),
    800.0,
);

/// How long her light takes over `far` points.
pub fn takes(far: f64) -> Duration {
    if far.is_nan() || far < HERE {
        return Duration::ZERO;
    }
    WAY.0 + (WAY.1 - WAY.0).mul_f64((far / WAY.2).min(1.0))
}

/// How far along a move is, `p` of its time gone: softly off and softly there, and never so quick on
/// its way that an eye loses it.
pub fn ease(p: f64) -> f64 {
    let p = p.clamp(0.0, 1.0);
    p * p * (3.0 - 2.0 * p)
}

/// How much of `lasts` is gone, 0 to 1; all of nothing.
pub(crate) fn gone(since: Duration, lasts: Duration) -> f64 {
    if lasts.is_zero() {
        return 1.0;
    }
    (since.as_secs_f64() / lasts.as_secs_f64()).clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_longest_way_and_its_press_take_half_a_second() {
        let ms = |far| takes(far).as_millis();
        assert_eq!((ms(0.0), ms(3.9), ms(f64::NAN)), (0, 0, 0), "there already");
        assert_eq!((ms(4.0), ms(400.0)), (221, 320));
        assert_eq!((ms(800.0), ms(9000.0), ms(f64::INFINITY)), (420, 420, 420));
        assert!(takes(9000.0) + PRESS <= Duration::from_millis(500));
    }

    #[test]
    fn it_goes_softly_and_never_leaps() {
        assert_eq!(
            (ease(-1.0), ease(0.0), ease(1.0), ease(7.0)),
            (0.0, 0.0, 1.0, 1.0)
        );
        assert_eq!(gone(Duration::from_secs(1), Duration::ZERO), 1.0);
        // From one frame of a 60 Hz display to the next, over the whole of the quickest way.
        let (far, frame) = (800.0, 1.0 / 60.0);
        let whole = takes(far).as_secs_f64();
        let mut at = 0.0;
        for n in 1..=30 {
            let next = ease(f64::from(n) * frame / whole);
            assert!((next - at) * far < 50.0, "frame {n}: {}", (next - at) * far);
            at = next;
        }
        assert_eq!(at, 1.0);
    }
}
