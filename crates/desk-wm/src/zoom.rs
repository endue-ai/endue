//! The canvas's zoom (ADR 0550): Command + wheel scales the normal windows of the desktop in front
//! about the pointer, as the pan moves them (ADR 0082). A normal window laid out at `r`, the pan
//! already in it, is drawn at `zoom × r`: its page keeps its size and is not laid out again, the
//! compositor scales its picture. Floating and filled windows, the bars and the map are not
//! zoomed. Everything that meets the person's pointer or the screen goes through here: where a
//! window is on screen (`zoomed`), where a screen point is among the laid-out windows
//! (`unzoomed`), and what part of the canvas is in sight (`in_sight`).

use crate::pan::bounded;
use crate::types::{Offset, Point, Rect, Size};

/// The furthest the canvas zooms out.
pub const ZOOM_LEAST: f64 = 0.25;
/// The furthest the canvas zooms in: a window's picture twice its size.
pub const ZOOM_MOST: f64 = 2.0;
/// The canvas as laid out: 100%.
pub const UNZOOMED: f64 = 1.0;
/// A wheel of this many CSS pixels zooms by e, the spread's factor (`Spread::zoom`).
pub const WHEEL: f64 = 200.0;

/// `zoom` within its ends; anything that is not a zoom is 100%.
pub fn bounded_zoom(zoom: f64) -> f64 {
    if zoom.is_finite() && zoom > 0.0 {
        zoom.clamp(ZOOM_LEAST, ZOOM_MOST)
    } else {
        UNZOOMED
    }
}

/// The zoom after a step by `factor` from `from`: within its ends, and on 100% where the step
/// crosses it, so windows come back to their own pixels on the way through.
pub fn zoom_stepped(from: f64, factor: f64) -> f64 {
    let from = bounded_zoom(from);
    let to = bounded_zoom(from * factor);
    let crossed = (from < UNZOOMED && to > UNZOOMED) || (from > UNZOOMED && to < UNZOOMED);
    if crossed { UNZOOMED } else { to }
}

/// The factor of a wheel of `dy` CSS pixels, signed as the DOM's: a wheel turned away from the
/// person (a negative `dy`) zooms in.
pub fn wheel_factor(dy: f64) -> f64 {
    if dy.is_finite() {
        (-dy / WHEEL).exp()
    } else {
        1.0
    }
}

/// The pan at which zoom `to` keeps the canvas point under screen point `at` where it was at
/// `pan` and `zoom`: on screen a canvas point `c` is at `zoom × (c + pan)`.
pub fn pan_zoomed_at(pan: Offset, zoom: f64, to: f64, at: Point) -> Offset {
    let (zoom, to) = (bounded_zoom(zoom), bounded_zoom(to));
    let (cx, cy) = (at.x / zoom - pan.x, at.y / zoom - pan.y);
    bounded(Offset::new(at.x / to - cx, at.y / to - cy))
}

/// Where a normal window's rect laid out at `r` is drawn on screen.
pub fn zoomed(r: Rect, zoom: f64) -> Rect {
    Rect::new(r.x * zoom, r.y * zoom, r.w * zoom, r.h * zoom)
}

/// Where screen point `at` lies among the normal windows as they are laid out.
pub fn unzoomed(at: Point, zoom: f64) -> Point {
    let zoom = bounded_zoom(zoom);
    Point::new(at.x / zoom, at.y / zoom)
}

/// How much of the laid-out canvas a `screen`-sized app shows at `zoom`.
pub fn in_sight(screen: Size, zoom: f64) -> Size {
    let zoom = bounded_zoom(zoom);
    Size {
        w: screen.w / zoom,
        h: screen.h / zoom,
    }
}

/// Screen rects (the edge bars') where they lie among the laid-out normal windows.
pub fn unzoomed_rects(rects: &[Rect], zoom: f64) -> Vec<Rect> {
    let k = 1.0 / bounded_zoom(zoom);
    rects.iter().map(|r| zoomed(*r, k)).collect()
}
