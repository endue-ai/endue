//! Filling and coming back (`filled`, `snapRect`, `unfilled`, `fillWith`, `toggleMaximize` and
//! `toggleFloating` in `packages/runtime/src/shell/windows.ts`). A fill takes the whole app (ADR
//! 0132), or a half or a quarter of the app between the side bars (ADR 0447), stored in the
//! reference frame with the rail shown, and floats the window
//! (ADR 0128): it stays in its part whatever the pan and keeps filling it after the app is resized.
//! Every fill keeps the place and the mode to come back to. Each function takes a placement and
//! gives the changed one; the desk state applies it as a session edit (#79).

use crate::coordinates::{is_floating, screen_rect, stored_rect};
use crate::geometry::{REF, between_bars, clamp_rect, screen_area};
use crate::snap::fill_rect;
use crate::types::{Fill, Offset, Placement, Rect, Restore};

/// Where a fill puts a window on a `vw`×`vh` app whose desktop shows the rail or not (`rail`): the
/// whole app for `Full`, else its half or quarter of the app between the side bars. What a drag's
/// snap preview shows.
pub fn snap_rect(fill: Fill, vw: f64, vh: f64, rail: bool) -> Rect {
    match fill {
        Fill::Full => screen_area(vw, vh),
        part => fill_rect(part, between_bars(vw, vh, rail)),
    }
}

/// `p` taking `fill`: its part of the reference frame, the rail shown as a desktop shows it until
/// it is hidden, floating. Where it is drawn is its fill's, whatever this says (`screen_rect`).
fn filled(p: Placement, fill: Fill) -> Placement {
    let mut p = p;
    p.set_rect(snap_rect(fill, REF.w, REF.h, true));
    p.floating = Some(true);
    p.fill = Some(fill);
    p
}

/// The place to come back to: where the window is now, and in which mode.
fn place_of(p: &Placement) -> Restore {
    Restore {
        x: p.x,
        y: p.y,
        w: p.w,
        h: p.h,
        floating: Some(is_floating(p)),
        fill: None,
    }
}

/// The window out of its fill, back at its restore, in the mode it had before it filled. A restore
/// saved before fills floated names no mode: the window keeps its own.
pub fn unfilled(p: &Placement) -> Placement {
    let back = p.restore.map_or_else(|| p.rect(), |r| r.rect());
    unfilled_at(p, back)
}

/// The mode a window comes out of its fill in: the one it had before it filled, which a restore
/// saved before fills floated does not name (the window keeps its own then); a window that fills
/// nothing is in its own.
pub fn own_floating(p: &Placement) -> bool {
    p.restore
        .and_then(|r| r.floating)
        .unwrap_or_else(|| is_floating(p))
}

/// The same, at `back`: where a drag dropped it.
pub fn unfilled_at(p: &Placement, back: Rect) -> Placement {
    let floating = own_floating(p);
    let mut out = Placement {
        restore: None,
        fill: None,
        floating: floating.then_some(true),
        ..p.clone()
    };
    out.set_rect(back);
    out
}

/// The window filling `fill` (`snapTo`). Its own place and mode stay the one to come back to;
/// filling the whole app from a half or a quarter also keeps that part, which the next restore
/// comes back to.
pub fn fill_with(p: &Placement, fill: Fill) -> Placement {
    let own = Restore {
        fill: None,
        ..p.restore.unwrap_or_else(|| place_of(p))
    };
    let part = match (fill, p.fill) {
        (Fill::Full, Some(from)) if from != Fill::Full => Some(from),
        _ => None,
    };
    let restore = Restore { fill: part, ..own };
    filled(
        Placement {
            restore: Some(restore),
            ..p.clone()
        },
        fill,
    )
}

/// Fill the whole app, keeping the place to come back to; a second call comes back: to the half
/// or quarter it filled from, or to its own place and mode.
pub fn toggle_maximize(p: &Placement) -> Placement {
    match p.restore {
        // Filled (one saved before fills has a restore but no fill): come back.
        Some(restore) if matches!(p.fill, None | Some(Fill::Full)) => match restore.fill {
            Some(part) => fill_with(p, part),
            None => unfilled(p),
        },
        _ => fill_with(p, Fill::Full),
    }
}

/// Switch coordinate spaces while keeping the rect on screen: the window menu's Floating mode (ADR
/// 0255), which also takes a window out of its fill. A half or a quarter comes out where it is
/// drawn with the rail shown: the desk's one caller (`Desk::toggle_floating`) names no rail.
pub fn toggle_floating(p: &Placement, pan: Offset, vw: f64, vh: f64) -> Placement {
    let floating = !is_floating(p);
    let screen = screen_rect(p, pan, vw, vh, true);
    let rect = if floating {
        clamp_rect(screen, vw, vh)
    } else {
        screen
    };
    let mut out = Placement {
        floating: Some(floating),
        restore: None,
        fill: None,
        ..p.clone()
    };
    out.set_rect(stored_rect(rect, floating, pan, vw, vh));
    out
}
