//! Where Eris's island hangs (ADR 0846): from the top centre of the main display, its top edge on
//! the display's own, whatever its width; nothing moves it and no place is kept. Where she is
//! drawn in it, as the desk's page sees that point, so that the desk opens from her (ADR 0832).
//! And whether the pointer is on it.

/// The top left of an island `wide` hung from the top centre of a display `across` wide whose top
/// left is `display`, in points. On whole points: half a point would blur its edges.
pub fn hung(display: (f64, f64), across: f64, wide: f64) -> (f64, f64) {
    (display.0 + ((across - wide) / 2.0).round(), display.1)
}

/// Where she is drawn in an island of `size`: where its page says, held inside it, else its middle.
pub fn within(drawn: Option<(f64, f64)>, size: (f64, f64)) -> (f64, f64) {
    let held = |at: f64, side: f64| at.clamp(0.0, side.max(0.0));
    match drawn {
        Some((x, y)) if x.is_finite() && y.is_finite() => (held(x, size.0), held(y, size.1)),
        _ => (size.0 / 2.0, size.1 / 2.0),
    }
}

/// The point `within` an island with its top left at `at`, from `page`: the top left of the desk's
/// page, in the same points. Where she stood, as the desk's page sees it (ADR 0832).
pub fn seen_from(page: (f64, f64), at: (f64, f64), within: (f64, f64)) -> (f64, f64) {
    (at.0 + within.0 - page.0, at.1 + within.1 - page.1)
}

/// Whether `point` is on an island of `size` with its top left at `at`, in the same points. Its
/// top and left edges are on it, since the display's own top edge is where it hangs.
pub fn holds(at: (f64, f64), size: (f64, f64), point: (f64, f64)) -> bool {
    let on = |p: f64, from: f64, long: f64| p >= from && p < from + long;
    on(point.0, at.0, size.0) && on(point.1, at.1, size.1)
}

#[cfg(test)]
#[path = "place_tests.rs"]
mod tests;
