//! Where in another app's window her work lies (ADR 0792): as on the desk (ADR 0760), a short tick
//! in the margin seven points outside the window's frame, on the side that faces her, beside each
//! region of her latest answer there, and a small dot beside each region she read there earlier in
//! the task. A tick spans its region's height, cut to the window's, and is at least six points
//! long. None is drawn where another window lies in that margin, so nothing is drawn over a window.

use crate::marks::Frame;

/// How far outside the frame a tick lies (the rim lies three points out), as on the desk.
pub const MARGIN: f64 = 7.0;
/// The shortest tick, so a one-line region still shows.
pub const LEAST: f64 = 6.0;
/// How thick a tick is.
pub const TICK: f64 = 2.0;
/// How wide an earlier read's dot is.
pub const SPOT: f64 = 3.0;
/// How much of the margin, either side of a tick, must be clear of other windows.
const STRIP: f64 = 4.0;

/// A region of a window her answer named, in points from the window's top left corner.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Region {
    pub frame: Frame,
    /// She wrote there; else she read.
    pub write: bool,
    /// A region of her latest answer; else one she read earlier.
    pub now: bool,
}

/// A mark in a window's margin, in global points: a tick beside a region now, else a dot.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Tick {
    pub frame: Frame,
    pub write: bool,
    pub now: bool,
}

/// The marks beside `window` for `regions`, on the side that faces `from` (the right without her),
/// none where a frame of `others` lies in the margin there.
pub fn ticks(
    window: &Frame,
    from: Option<(f64, f64)>,
    regions: &[Region],
    others: &[Frame],
) -> Vec<Tick> {
    let left = from.is_some_and(|(x, _)| x < window.centre().0);
    let x = if left {
        window.x - MARGIN
    } else {
        window.right() + MARGIN
    };
    (regions.iter())
        .filter_map(|r| {
            let top = window.y + r.frame.y.max(0.0);
            let bottom = window.bottom().min(window.y + r.frame.bottom());
            if bottom <= top {
                return None;
            }
            let middle = (top + bottom) / 2.0;
            let half = (bottom - top).max(LEAST) / 2.0;
            let strip = Frame::new(x - STRIP, middle - half, 2.0 * STRIP, 2.0 * half);
            if others.iter().any(|f| f.overlap(&strip) > 0.0) {
                return None;
            }
            let frame = if r.now {
                Frame::new(x - TICK / 2.0, middle - half, TICK, 2.0 * half)
            } else {
                Frame::new(x - SPOT / 2.0, middle - SPOT / 2.0, SPOT, SPOT)
            };
            Some(Tick {
                frame,
                write: r.write,
                now: r.now,
            })
        })
        .collect()
}
