//! The arrows between the steps she teaches (ADR 0787): from each numbered mark that stays to the
//! next one, in global points, as a dotted line with a chevron of dots at its tip. Dots need no
//! turned shapes, read as a path over any app, and fall on whichever display holds each one.

use crate::layout::RING_MARGIN;
use crate::marks::{Frame, Ring};

/// The gap between a ring and the arrow's ends, the space between dots and the shortest arrow
/// drawn, in points.
const GAP: f64 = 8.0;
pub const SPACING: f64 = 9.0;
const SHORTEST: f64 = 24.0;
/// The most dots on one arrow's line: a longer one spaces them out.
const MOST: f64 = 200.0;
/// The chevron's arms: how far back each of its dots is, and how far they open from the line.
const ARM: [f64; 2] = [9.0, 18.0];
const OPEN: f64 = 0.65;

/// Where `frame`'s edge is from its middle, along the unit direction `(ux, uy)`.
fn edge(frame: &Frame, (ux, uy): (f64, f64)) -> f64 {
    let (hw, hh) = (frame.width / 2.0, frame.height / 2.0);
    let across = if ux.abs() > f64::EPSILON {
        hw / ux.abs()
    } else {
        f64::INFINITY
    };
    let down = if uy.abs() > f64::EPSILON {
        hh / uy.abs()
    } else {
        f64::INFINITY
    };
    across.min(down)
}

/// The dots of one arrow from ring `from` to ring `to`, in global points; none where they are too
/// close to point from one to the other.
fn arrow(from: &Frame, to: &Frame) -> Vec<(f64, f64)> {
    let (from, to) = (from.grown(RING_MARGIN), to.grown(RING_MARGIN));
    let (a, b) = (from.centre(), to.centre());
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let length = dx.hypot(dy);
    if length < f64::EPSILON {
        return Vec::new();
    }
    let unit = (dx / length, dy / length);
    let start = edge(&from, unit) + GAP;
    let tip = length - edge(&to, (-unit.0, -unit.1)) - GAP;
    let run = tip - start;
    if run < SHORTEST {
        return Vec::new();
    }
    let at = |t: f64| (a.0 + unit.0 * t, a.1 + unit.1 * t);
    let spacing = SPACING.max(run / MOST);
    let mut dots = Vec::new();
    let mut t = tip;
    while t >= start - f64::EPSILON {
        dots.push(at(t));
        t -= spacing;
    }
    let end = at(tip);
    for turn in [OPEN, -OPEN] {
        let (sin, cos) = turn.sin_cos();
        let back = (-unit.0 * cos + unit.1 * sin, -unit.0 * sin - unit.1 * cos);
        dots.extend(ARM.iter().map(|d| (end.0 + back.0 * d, end.1 + back.1 * d)));
    }
    dots
}

/// The dots of every arrow between the numbered marks in `kept`, each to the next step there is.
pub fn arrows(kept: &[Ring]) -> Vec<(f64, f64)> {
    let mut steps: Vec<(u32, &Frame)> = (kept.iter())
        .filter_map(|ring| ring.step.map(|step| (step, &ring.frame)))
        .collect();
    steps.sort_by_key(|(step, _)| *step);
    steps
        .windows(2)
        .flat_map(|pair| arrow(pair[0].1, pair[1].1))
        .collect()
}
