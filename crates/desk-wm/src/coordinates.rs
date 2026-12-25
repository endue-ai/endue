//! The two coordinate spaces a window can live in (`packages/runtime/src/surface/coordinates.ts`).
//!
//! Normal windows keep world coordinates and size on the desktop's canvas, moved by its pan;
//! floating ones keep the reference frame and scale with the app; a filled one takes the whole app,
//! or its half or quarter of the app between the side bars, whatever its size (ADR 0132, ADR
//! 0447), and whatever it stored. The runtime's `appSize` read the DOM: the compositor passes the
//! size it draws at.

use crate::fill::snap_rect;
use crate::geometry::{from_screen, to_screen};
use crate::types::{Offset, Placement, Rect};

/// No pan: the canvas's origin at the app's top left.
pub const ORIGIN: Offset = Offset::new(0.0, 0.0);

/// Normal windows (the default) sit on the desktop's canvas; floating ones are pinned to the app.
pub fn is_floating(p: &Placement) -> bool {
    p.floating == Some(true)
}

/// Where `p` is drawn on a `vw`×`vh` app with the canvas at `pan`, on a desktop that shows the rail
/// or not (`rail`, its layout's `rail.visible`).
pub fn screen_rect(p: &Placement, pan: Offset, vw: f64, vh: f64, rail: bool) -> Rect {
    if !is_floating(p) {
        return Rect::new(p.x + pan.x, p.y + pan.y, p.w, p.h);
    }
    match p.fill {
        Some(fill) => snap_rect(fill, vw, vh, rail),
        None => to_screen(p.rect(), vw, vh),
    }
}

/// Where `p` is seen on screen with the canvas at `pan` and `zoom` (ADR 0550): a normal window
/// zoomed with the canvas, a floating one where `screen_rect` puts it.
pub fn seen_rect(p: &Placement, pan: Offset, zoom: f64, vw: f64, vh: f64, rail: bool) -> Rect {
    let r = screen_rect(p, pan, vw, vh, rail);
    if is_floating(p) {
        r
    } else {
        crate::zoom::zoomed(r, zoom)
    }
}

/// What a window drawn at `r` on screen stores, in the space of its mode.
pub fn stored_rect(r: Rect, floating: bool, pan: Offset, vw: f64, vh: f64) -> Rect {
    if floating {
        from_screen(r, vw, vh)
    } else {
        Rect::new(r.x - pan.x, r.y - pan.y, r.w, r.h)
    }
}
