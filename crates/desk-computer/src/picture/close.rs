//! A close-up of a picture, for small print (ADR 0898): one part of it, from the screen's own pixels.

use super::{Picture, pixel, side_of};
use crate::Rect;

/// The most a close-up is enlarged: more only makes the same pixels bigger.
const ENLARGED: u32 = 4;

impl Picture {
    /// Only `part` of the picture (global points), for small print (ADR 0898): enlarged a whole number
    /// of times while it stays within `most` pixels, or made smaller to fit them. `None` when the
    /// picture shows nothing of it.
    pub fn close_up(&self, part: Rect, most: (u32, u32)) -> Option<Self> {
        let area = self.area(part)?;
        let (width, height) = (area.right - area.left, area.bottom - area.top);
        let fits = |side: usize, most: u32| f64::from(most) / f64::from(side_of(side));
        let by = fits(width, most.0).min(fits(height, most.1));
        // Whole times larger, so a letter's edge stays where it is; smaller by whatever it takes.
        let by = if by >= 1.0 {
            by.floor().min(f64::from(ENLARGED))
        } else {
            by
        };
        let sized = |side: usize| pixel(f64::from(side_of(side)) * by, usize::MAX).max(1);
        let (wide, high) = (sized(width), sized(height));
        let mut rgba = Vec::with_capacity(wide * high * 4);
        for y in 0..high {
            let row = (area.top + y * height / high) * self.width;
            for x in 0..wide {
                let at = (row + area.left + x * width / wide) * 4;
                rgba.extend_from_slice(self.rgba.get(at..at + 4)?);
            }
        }
        let along = |from: f64, side: usize| from + f64::from(side_of(side)) / self.scale;
        Some(Self {
            width: wide,
            height: high,
            rgba,
            bounds: Rect::new(
                along(self.bounds.x, area.left),
                along(self.bounds.y, area.top),
                along(0.0, width),
                along(0.0, height),
            ),
            scale: self.scale * by,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::screen::Screenshot;

    /// A white picture with a black square, 10 points wide, at (100, 50).
    fn page(scale: f64) -> Picture {
        let bounds = Rect::new(-20.0, 0.0, 400.0, 200.0);
        let shot = Screenshot::solid(bounds, scale, [255; 4]).unwrap();
        let mut picture = Picture::of(&shot).unwrap();
        assert!(picture.cover(Rect::new(100.0, 50.0, 10.0, 10.0)));
        picture
    }

    #[test]
    fn a_small_part_is_enlarged_whole_times_and_says_where_it_is() {
        for scale in [1.0, 2.0] {
            let picture = page(scale);
            let part = Rect::new(90.0, 40.0, 40.0, 30.0);
            let close = picture.close_up(part, (1280, 800)).unwrap();
            assert_eq!(close.bounds, part);
            assert_eq!(close.scale, scale * 4.0, "no more than four times");
            assert_eq!(close.colour_at(100.5, 50.5), picture.colour_at(100.5, 50.5));
            assert_eq!(close.colour_at(99.5, 49.5), Some([255; 4]));
            assert_eq!(close.colour_at(111.0, 61.0), Some([255; 4]));
            let shot = close.shot().unwrap();
            assert_eq!(f64::from(shot.width), 40.0 * scale * 4.0);
        }
        // Three times as large fits, four times does not.
        let close = page(1.0).close_up(Rect::new(0.0, 0.0, 50.0, 20.0), (190, 800));
        assert_eq!(close.unwrap().scale, 3.0);
    }

    #[test]
    fn a_large_part_is_made_smaller_and_one_outside_is_none() {
        let picture = page(2.0);
        let close = picture.close_up(Rect::new(-20.0, 0.0, 400.0, 200.0), (400, 400));
        let close = close.unwrap();
        assert_eq!((close.width, close.height, close.scale), (400, 200, 1.0));
        assert_eq!(close.bounds, Rect::new(-20.0, 0.0, 400.0, 200.0));
        assert_ne!(close.colour_at(105.0, 55.0), Some([255; 4]));
        assert!(
            picture
                .close_up(Rect::new(500.0, 0.0, 10.0, 10.0), (400, 400))
                .is_none()
        );
        assert!(
            picture
                .close_up(Rect::new(0.0, 0.0, 0.0, 10.0), (400, 400))
                .is_none()
        );
        // One that reaches past the edge is cut there, and one pixel is still a picture.
        let edge = picture.close_up(Rect::new(370.0, 190.0, 100.0, 100.0), (400, 400));
        assert_eq!(edge.unwrap().bounds, Rect::new(370.0, 190.0, 10.0, 10.0));
        let dot = picture
            .close_up(Rect::new(0.0, 0.0, 0.5, 0.5), (1, 1))
            .unwrap();
        assert_eq!((dot.width, dot.height), (1, 1));
    }
}
