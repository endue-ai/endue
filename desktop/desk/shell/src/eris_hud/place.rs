//! Where Eris's HUD stands (ADR 0604): one place per display, kept in `desk.eris.hud-places` as
//! `{ last, places: { display: { x, y } } }`, points from the display's top left. It opens on the
//! display it was last left on while that one is connected, else on the main display; at its kept
//! place there, held inside the display, else at the top centre. Reset keeps nothing.

use serde_json::{Map, Value, json};

/// Below the menu bar, from the top of a display.
pub const TOP: f64 = 40.0;

/// A display, in logical points of the desktop: its name and its frame.
#[derive(Clone, Debug, PartialEq)]
pub struct Display {
    pub key: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// The top centre of `display` for a HUD of `size`.
pub fn top_centre(display: &Display, size: (f64, f64)) -> (f64, f64) {
    (display.x + (display.width - size.0) / 2.0, display.y + TOP)
}

/// Where a HUD of `size` opens: `displays` are the ones connected now, the main one first.
pub fn restore(kept: &Value, displays: &[Display], size: (f64, f64)) -> Option<(f64, f64)> {
    let last = kept.get("last").and_then(Value::as_str);
    let display = last
        .and_then(|key| displays.iter().find(|d| d.key == key))
        .or_else(|| displays.first())?;
    let place = kept
        .get("places")
        .and_then(|places| places.get(&display.key))
        .and_then(|at| Some((at.get("x")?.as_f64()?, at.get("y")?.as_f64()?)));
    Some(match place {
        Some((x, y)) => inside(display, (display.x + x, display.y + y), size),
        None => top_centre(display, size),
    })
}

/// What is kept once the HUD was left with its top left at `at` on `display`.
pub fn remember(kept: &Value, display: &Display, at: (f64, f64)) -> Value {
    let mut places = kept
        .get("places")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_else(Map::new);
    places.insert(
        display.key.clone(),
        json!({ "x": at.0 - display.x, "y": at.1 - display.y }),
    );
    json!({ "last": display.key, "places": places })
}

/// The display a HUD at `at` of `size` stands on: the one holding its centre, else the nearest.
pub fn display_at(displays: &[Display], at: (f64, f64), size: (f64, f64)) -> Option<&Display> {
    let centre = (at.0 + size.0 / 2.0, at.1 + size.1 / 2.0);
    let distance = |d: &Display| {
        let dx = (d.x - centre.0).max(centre.0 - (d.x + d.width)).max(0.0);
        let dy = (d.y - centre.1).max(centre.1 - (d.y + d.height)).max(0.0);
        dx * dx + dy * dy
    };
    displays
        .iter()
        .min_by(|a, b| distance(a).total_cmp(&distance(b)))
}

/// The centre of a HUD of `size` with its top left at `at`, from `page`: the top left of the
/// desk's page, in the same points. Where she stood, as the desk's page sees it (ADR 0832).
pub fn seen_from(page: (f64, f64), at: (f64, f64), size: (f64, f64)) -> (f64, f64) {
    (at.0 + size.0 / 2.0 - page.0, at.1 + size.1 / 2.0 - page.1)
}

/// The top left of a HUD `to` wide whose centre is that of one `from` wide with its top left at
/// `at`: her island at rest is narrower than her HUD and stands on the same spot (ADR 0832).
pub fn recentred(at: (f64, f64), from: f64, to: f64) -> (f64, f64) {
    (at.0 + (from - to) / 2.0, at.1)
}

/// `at` moved so that a HUD of `size` lies within `display`.
fn inside(display: &Display, at: (f64, f64), size: (f64, f64)) -> (f64, f64) {
    let right = display.x + (display.width - size.0).max(0.0);
    let bottom = display.y + (display.height - size.1).max(0.0);
    (at.0.clamp(display.x, right), at.1.clamp(display.y, bottom))
}

#[cfg(test)]
#[path = "place_tests.rs"]
mod tests;
