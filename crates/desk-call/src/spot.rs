//! The round button of a call in a picture of its window: green places it, red ends it. Its words are
//! an icon, which no text recognition reads.

use desk_computer::picture::Picture;
use desk_computer::{Point, Rect};

/// Looked at every so many points.
const STEP: f64 = 4.0;
/// A button of a call is this wide and high, in points.
const LEAST: f64 = 16.0;
const MOST: f64 = 96.0;

pub(crate) fn green(picture: &Picture, bounds: Rect) -> Option<Point> {
    find(picture, bounds, |[r, g, b]| g > 150 && r < 130 && b < 150)
}

pub(crate) fn red(picture: &Picture, bounds: Rect) -> Option<Point> {
    find(picture, bounds, |[r, g, b]| r > 190 && g < 110 && b < 110)
}

/// The middle of the one round patch of that colour; none where there are several, or a long one.
fn find(picture: &Picture, bounds: Rect, is: impl Fn([u8; 3]) -> bool) -> Option<Point> {
    let mut patches: Vec<(Rect, u32)> = Vec::new();
    let mut y = bounds.y + STEP / 2.0;
    while y < bounds.y + bounds.height {
        let mut x = bounds.x + STEP / 2.0;
        while x < bounds.x + bounds.width {
            let hit = picture.colour_at(x, y);
            if hit.is_some_and(|[r, g, b, a]| a > 200 && is([r, g, b])) {
                join(&mut patches, Point::new(x, y));
            }
            x += STEP;
        }
        y += STEP;
    }
    let mut round = patches.iter().filter(|(patch, dots)| {
        let (wide, high) = (patch.width + STEP, patch.height + STEP);
        let area = wide * high / (STEP * STEP);
        (LEAST..=MOST).contains(&wide)
            && (LEAST..=MOST).contains(&high)
            && (wide - high).abs() <= wide.max(high) * 0.35
            && f64::from(*dots) > area * 0.45
    });
    let one = round.next()?;
    round.next().is_none().then(|| one.0.center())
}

/// Put a dot in the patch beside it, or begin one; patches it touches become one.
fn join(patches: &mut Vec<(Rect, u32)>, at: Point) {
    let reach = STEP * 2.5;
    let mut whole = (Rect::new(at.x, at.y, 0.0, 0.0), 1);
    let mut apart = Vec::with_capacity(patches.len() + 1);
    for (patch, dots) in patches.drain(..) {
        let near = at.x >= patch.x - reach
            && at.x <= patch.x + patch.width + reach
            && at.y >= patch.y - reach
            && at.y <= patch.y + patch.height + reach;
        if near {
            whole = (around(whole.0, patch), whole.1 + dots);
        } else {
            apart.push((patch, dots));
        }
    }
    apart.push(whole);
    *patches = apart;
}

fn around(a: Rect, b: Rect) -> Rect {
    let (x, y) = (a.x.min(b.x), a.y.min(b.y));
    let right = (a.x + a.width).max(b.x + b.width);
    let bottom = (a.y + a.height).max(b.y + b.height);
    Rect::new(x, y, right - x, bottom - y)
}

#[cfg(test)]
mod tests {
    use super::*;
    use desk_computer::screen::Screenshot;

    /// A window of 300 × 120 points at (1000, 40), with a disc of each colour.
    fn window(discs: &[(f64, f64, f64, [u8; 4])]) -> (Picture, Rect) {
        let (width, height) = (300_u32, 120_u32);
        let mut rgba = Vec::new();
        for y in 0..height {
            for x in 0..width {
                let disc = discs
                    .iter()
                    .find(|(cx, cy, r, _)| (f64::from(x) - cx).hypot(f64::from(y) - cy) < *r);
                rgba.extend(disc.map_or([30, 30, 34, 255], |(_, _, _, colour)| *colour));
            }
        }
        let bounds = Rect::new(1000.0, 40.0, 300.0, 120.0);
        let shot = Screenshot::from_rgba(width, height, &rgba, bounds).unwrap();
        (Picture::of(&shot).unwrap(), bounds)
    }

    const GREEN: [u8; 4] = [48, 209, 88, 255];
    const RED: [u8; 4] = [255, 69, 58, 255];

    #[test]
    fn the_round_button_of_each_colour_is_found_where_it_is() {
        let (picture, bounds) = window(&[(250.0, 60.0, 18.0, GREEN), (200.0, 60.0, 18.0, RED)]);
        let green = green(&picture, bounds).unwrap();
        assert!(green.distance(Point::new(1250.0, 100.0)) < 4.0, "{green:?}");
        let red = red(&picture, bounds).unwrap();
        assert!(red.distance(Point::new(1200.0, 100.0)) < 4.0, "{red:?}");
    }

    #[test]
    fn nothing_two_of_them_or_a_dot_is_no_button() {
        let (picture, bounds) = window(&[]);
        assert_eq!(green(&picture, bounds), None);
        let (picture, bounds) = window(&[(250.0, 60.0, 18.0, GREEN), (100.0, 60.0, 18.0, GREEN)]);
        assert_eq!(green(&picture, bounds), None);
        // The badge of what was missed.
        let (picture, bounds) = window(&[(250.0, 60.0, 5.0, RED)]);
        assert_eq!(red(&picture, bounds), None);
    }
}
