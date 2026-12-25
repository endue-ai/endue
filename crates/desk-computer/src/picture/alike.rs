//! Whether a part of the screen looks as it did in an earlier picture of it (ADR 0897): what tells
//! one conversation of an app from another when its window and its field are the same. A blinking
//! text cursor and what a system rounds are no difference; another word is.

use super::{Area, Picture, pixel, plate};
use crate::Rect;

/// Pixels are compared in dots of this many across and down, which blurs what a system rounds.
const DOT: usize = 2;
/// How far the three colours of a dot may be apart together.
const APART: usize = 60;
/// A text cursor's height in points: as many dots as it covers may differ.
const CARET: f64 = 22.0;
/// How wide one is at most, and how far a pixel's three colours may be apart together, where nothing
/// but a cursor may differ.
const CARET_WIDE: f64 = 2.0;
const FAINT: usize = 30;
/// In a large part more may: one dot in this many, up to `MOST`.
const ONE_IN: usize = 330;
const MOST: usize = 80;

impl Picture {
    /// Whether `part` (global points) looks the same in both pictures. Pictures of another area or
    /// size are not alike; a part neither of them shows is.
    pub fn alike(&self, other: &Self, part: Rect) -> bool {
        if (self.width, self.height) != (other.width, other.height) || self.bounds != other.bounds {
            return false;
        }
        let Some(area) = self.area(part) else {
            return true;
        };
        let (across, down) = (
            (area.right - area.left).div_ceil(DOT),
            (area.bottom - area.top).div_ceil(DOT),
        );
        let caret = pixel((CARET * self.scale).ceil(), usize::MAX);
        let most = caret.max((across * down / ONE_IN).min(MOST));
        let differs = |row: usize, column: usize| {
            let (left, top) = (area.left + column * DOT, area.top + row * DOT);
            let dot = Area {
                left,
                top,
                right: (left + DOT).min(area.right),
                bottom: (top + DOT).min(area.bottom),
            };
            let (a, b) = (self.colour(dot), other.colour(dot));
            let apart: usize = a.iter().zip(b).map(|(a, b)| a.abs_diff(b)).sum();
            apart > APART
        };
        let different = (0..down)
            .flat_map(|row| (0..across).map(move |column| (row, column)))
            .filter(|(row, column)| differs(*row, *column))
            .take(most + 1)
            .count();
        different <= most
    }

    /// Whether nothing changed between the two pictures but a text cursor, which blinks by itself:
    /// all that differs fits into one. Pictures of another area or size are not the same.
    pub fn same_but_for_a_cursor(&self, other: &Self) -> bool {
        if (self.width, self.height) != (other.width, other.height) || self.bounds != other.bounds {
            return false;
        }
        // One pixel more, for a cursor that stands between two.
        let most = |points: f64| pixel((points * self.scale).ceil(), usize::MAX) + 1;
        let (wide, high) = (most(CARET_WIDE), most(CARET));
        let line = self.width * 4;
        let rows = (self.rgba.chunks(line.max(1))).zip(other.rgba.chunks(line.max(1)));
        let mut differs: Option<Area> = None;
        for (row, (a, b)) in rows.enumerate().filter(|(_, (a, b))| a != b) {
            let pixels = a.as_chunks::<4>().0.iter().zip(b.as_chunks::<4>().0);
            for (column, (a, b)) in pixels.enumerate() {
                let by = |(a, b): (&u8, &u8)| usize::from(a.abs_diff(*b));
                let apart: usize = a.iter().zip(b).map(by).sum();
                if apart <= FAINT {
                    continue;
                }
                let found = differs.get_or_insert(plate(column, row, 1, 1));
                found.left = found.left.min(column);
                found.right = found.right.max(column + 1);
                found.bottom = row + 1;
                if found.right - found.left > wide || found.bottom - found.top > high {
                    return false;
                }
            }
        }
        true
    }

    /// The colour of `dot`: its pixels' red, green and blue on average.
    fn colour(&self, dot: Area) -> [usize; 3] {
        let mut sum = [0; 3];
        for row in dot.top..dot.bottom {
            let from = (row * self.width + dot.left) * 4;
            let to = (row * self.width + dot.right) * 4;
            let row = self.rgba.get(from..to).unwrap_or_default();
            for pixel in row.as_chunks::<4>().0 {
                for (sum, one) in sum.iter_mut().zip(pixel) {
                    *sum += usize::from(*one);
                }
            }
        }
        let pixels = (dot.bottom - dot.top) * (dot.right - dot.left);
        sum.map(|all| all / pixels.max(1))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::screen::Screenshot;

    const WINDOW: Rect = Rect {
        x: -20.0,
        y: 0.0,
        width: 600.0,
        height: 400.0,
    };

    /// A white window with black frames on it.
    fn window(scale: f64, drawn: &[Rect]) -> Picture {
        let shot = Screenshot::solid(WINDOW, scale, [255; 4]).unwrap();
        let mut picture = Picture::of(&shot).unwrap();
        for frame in drawn {
            let area = picture.area(*frame).unwrap();
            picture.fill(area, [0, 0, 0, 255]);
        }
        picture
    }

    #[test]
    fn another_word_is_a_difference_and_a_text_cursor_is_none() {
        for scale in [0.5, 0.889, 1.0, 2.0] {
            let line = Rect::new(40.0, 20.0, 200.0, 80.0);
            let name = Rect::new(60.0, 40.0, 40.0, 14.0);
            let then = window(scale, &[name]);
            assert!(then.alike(&window(scale, &[name]), line), "{scale}");
            let caret = Rect::new(120.0, 38.0, 1.5, 18.0);
            assert!(then.alike(&window(scale, &[name, caret]), line), "{scale}");
            let other = Rect::new(60.0, 40.0, 70.0, 14.0);
            assert!(!then.alike(&window(scale, &[other]), line), "{scale}");
            assert!(!then.alike(&window(scale, &[]), line), "{scale}");
            // What changed elsewhere in the window does not matter for this place.
            let far = Rect::new(400.0, 300.0, 100.0, 60.0);
            assert!(then.alike(&window(scale, &[name, far]), line), "{scale}");
            assert!(!then.alike(&window(scale, &[name, far]), WINDOW), "{scale}");
        }
    }

    #[test]
    fn only_a_text_cursor_that_blinked_is_nothing() {
        for scale in [0.25, 0.45, 1.0, 2.0] {
            let name = Rect::new(60.0, 40.0, 40.0, 14.0);
            let then = window(scale, &[name]);
            assert!(then.same_but_for_a_cursor(&then), "{scale}");
            // Wherever between two pixels it stands.
            for x in [120.0, 120.7, 121.3] {
                let now = window(scale, &[name, Rect::new(x, 36.0, 1.5, 20.0)]);
                assert!(then.same_but_for_a_cursor(&now), "{scale}, {x}");
                assert!(now.same_but_for_a_cursor(&then), "it went: {scale}, {x}");
            }
            let mark = |frame: Rect| window(scale, &[name, frame]);
            let others = [
                // A tick in a small box, a line under a word, a second cursor, one word more.
                vec![Rect::new(200.0, 60.0, 14.0, 14.0)],
                vec![Rect::new(60.0, 56.0, 40.0, 2.0)],
                vec![Rect::new(60.0, 100.0, 70.0, 14.0)],
            ];
            for drawn in others {
                let now = mark(drawn[0]);
                assert!(!then.same_but_for_a_cursor(&now), "{scale}: {drawn:?}");
            }
            let two = [
                name,
                Rect::new(120.0, 36.0, 1.5, 20.0),
                Rect::new(400.0, 300.0, 1.5, 20.0),
            ];
            assert!(!then.same_but_for_a_cursor(&window(scale, &two)), "{scale}");
        }
    }

    #[test]
    fn what_the_system_rounds_is_no_difference_and_another_shade_is() {
        let grey = |level: u8| {
            let shot = Screenshot::solid(WINDOW, 1.0, [level, level, level, 255]).unwrap();
            Picture::of(&shot).unwrap()
        };
        assert!(grey(200).alike(&grey(215), WINDOW));
        assert!(!grey(200).alike(&grey(240), WINDOW));
    }

    #[test]
    fn a_window_that_moved_or_grew_does_not_look_the_same() {
        let then = window(1.0, &[]);
        let at = |bounds: Rect| {
            let shot = Screenshot::solid(bounds, 1.0, [255; 4]).unwrap();
            Picture::of(&shot).unwrap()
        };
        let part = Rect::new(0.0, 0.0, 50.0, 50.0);
        assert!(!then.alike(&at(Rect::new(40.0, 0.0, 600.0, 400.0)), part));
        assert!(!then.alike(&at(Rect::new(-20.0, 0.0, 600.0, 500.0)), part));
        assert!(then.alike(&at(WINDOW), part));
        // Nothing of the part is on either picture.
        assert!(then.alike(&at(WINDOW), Rect::new(900.0, 0.0, 50.0, 50.0)));
        assert!(then.alike(&at(WINDOW), Rect::new(0.0, 0.0, 0.0, 50.0)));
        assert!(!then.same_but_for_a_cursor(&at(Rect::new(40.0, 0.0, 600.0, 400.0))));
        assert!(!then.same_but_for_a_cursor(&at(Rect::new(-20.0, 0.0, 600.0, 500.0))));
    }
}
