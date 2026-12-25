//! A screenshot painted on before it leaves the desk (ADR 0896, ADR 0898): what the person keeps
//! out is covered with one colour, and controls get a number at their corner. Pure: pixels in,
//! pixels out, so what is hidden is hidden the same way on every system.

mod alike;
mod close;

use crate::screen::{Screenshot, encode_png};
use crate::{Error, ErrorCode, Rect, invalid};

/// What covers a window that is kept out.
const COVER: [u8; 4] = [120, 120, 128, 255];
/// A number's plate and its digits.
const PLATE: [u8; 4] = [255, 214, 10, 255];
const INK: [u8; 4] = [0, 0, 0, 255];
/// The digits 0 to 9, three dots wide and five high, a row in each three bits.
const DIGITS: [u16; 10] = [
    0b111_101_101_101_111,
    0b010_110_010_010_111,
    0b111_001_111_100_111,
    0b111_001_111_001_111,
    0b101_101_111_001_001,
    0b111_100_111_001_111,
    0b111_100_111_101_111,
    0b111_001_010_010_010,
    0b111_101_111_101_111,
    0b111_101_111_001_111,
];

/// Straight RGBA pixels, top row first, of an area in global points.
#[derive(Debug, Clone, PartialEq)]
pub struct Picture {
    width: usize,
    height: usize,
    rgba: Vec<u8>,
    bounds: Rect,
    scale: f64,
}

/// Pixels from `left` to `right` and `top` to `bottom`, the last ones left out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Area {
    left: usize,
    top: usize,
    right: usize,
    bottom: usize,
}

impl Picture {
    /// The pixels of `shot`; `io_error` for bytes that are no PNG.
    pub fn of(shot: &Screenshot) -> Result<Self, Error> {
        let (width, height, rgba) = decode_png(&shot.png)?;
        Ok(Self {
            width: size(width),
            height: size(height),
            rgba,
            bounds: shot.bounds,
            scale: shot.scale,
        })
    }

    /// The pixels `frame` touches, `None` when it is outside the picture.
    fn area(&self, frame: Rect) -> Option<Area> {
        let shown = Rect::new(
            (frame.x - self.bounds.x) * self.scale,
            (frame.y - self.bounds.y) * self.scale,
            frame.width * self.scale,
            frame.height * self.scale,
        );
        let area = Area {
            left: pixel(shown.x.floor(), self.width),
            top: pixel(shown.y.floor(), self.height),
            right: pixel((shown.x + shown.width).ceil(), self.width),
            bottom: pixel((shown.y + shown.height).ceil(), self.height),
        };
        (frame.is_usable() && area.left < area.right && area.top < area.bottom).then_some(area)
    }

    fn fill(&mut self, area: Area, colour: [u8; 4]) {
        for row in area.top..area.bottom.min(self.height) {
            let (from, to) = (area.left, area.right.min(self.width));
            let start = (row * self.width + from) * 4;
            let end = start + to.saturating_sub(from) * 4;
            if let Some(line) = self.rgba.get_mut(start..end) {
                line.as_chunks_mut().0.fill(colour);
            }
        }
    }

    /// Cover `frame` (global points) so nothing of it shows; whether any of it was in the picture.
    pub fn cover(&mut self, frame: Rect) -> bool {
        let area = self.area(frame);
        if let Some(area) = area {
            self.fill(area, COVER);
        }
        area.is_some()
    }

    /// Draw `n` on a plate at the corner of `frame`; whether the frame is in the picture.
    pub fn mark(&mut self, n: u32, frame: Rect) -> bool {
        let Some(area) = self.area(frame) else {
            return false;
        };
        // A dot is two pixels in a picture of the usual size, so a digit is ten high.
        let dot = (self.height / 400).clamp(1, 4) + usize::from(self.height >= 240);
        let digits: Vec<usize> = n
            .to_string()
            .bytes()
            .map(|digit| usize::from(digit.saturating_sub(b'0')))
            .collect();
        let (wide, high) = ((digits.len() * 4 + 1) * dot, 7 * dot);
        // Half above the control's corner, so its own words stay readable.
        let left = area.left.min(self.width.saturating_sub(wide));
        let top = (area.top.saturating_sub(high / 2)).min(self.height.saturating_sub(high));
        self.fill(plate(left, top, wide, high), PLATE);
        for (at, digit) in digits.iter().enumerate() {
            let shape = DIGITS.get(*digit).copied().unwrap_or_default();
            for index in 0..15 {
                if shape >> (14 - index) & 1 == 1 {
                    let x = left + (1 + at * 4 + index % 3) * dot;
                    let y = top + (1 + index / 3) * dot;
                    self.fill(plate(x, y, dot, dot), INK);
                }
            }
        }
        true
    }

    /// The colour of the pixel at a global point, for tests and for telling a blank picture.
    pub fn colour_at(&self, x: f64, y: f64) -> Option<[u8; 4]> {
        let area = self.area(Rect::new(x, y, 0.5, 0.5))?;
        let start = (area.top * self.width + area.left) * 4;
        self.rgba.get(start..start + 4)?.try_into().ok()
    }

    /// Whether every pixel is the same: the system gave a picture of nothing.
    pub fn is_blank(&self) -> bool {
        let (pixels, _) = self.rgba.as_chunks::<4>();
        pixels.iter().all(|pixel| Some(pixel) == pixels.first())
    }

    /// The picture as a screenshot again, of the same area at the same scale.
    pub fn shot(self) -> Result<Screenshot, Error> {
        let side = |n: usize| u32::try_from(n).map_err(|_| invalid("the picture is too large"));
        let (width, height) = (side(self.width)?, side(self.height)?);
        Ok(Screenshot {
            png: encode_png(width, height, &self.rgba)?,
            width,
            height,
            scale: self.scale,
            bounds: self.bounds,
        })
    }
}

fn plate(left: usize, top: usize, width: usize, height: usize) -> Area {
    Area {
        left,
        top,
        right: left + width,
        bottom: top + height,
    }
}

fn size(n: u32) -> usize {
    usize::try_from(n).unwrap_or(usize::MAX)
}

fn side_of(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

/// A place along a side of `most` pixels, inside it.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a whole number between 0 and the side's own length"
)]
fn pixel(at: f64, most: usize) -> usize {
    let most = u32::try_from(most).unwrap_or(u32::MAX);
    if at.is_nan() {
        return 0;
    }
    size(at.clamp(0.0, f64::from(most)) as u32)
}

/// What of `frame` no frame of `fronts` covers, as frames that do not overlap.
pub fn uncovered(frame: Rect, fronts: &[Rect]) -> Vec<Rect> {
    let mut open = vec![frame];
    for front in fronts.iter().filter(|front| front.is_usable()) {
        open = open
            .into_iter()
            .flat_map(|part| cut(part, *front))
            .collect();
    }
    open.retain(|part| part.is_usable());
    open
}

/// `part` without what `front` covers of it: up to four frames round the hole.
fn cut(part: Rect, front: Rect) -> Vec<Rect> {
    if part.overlap(front) <= 0.0 {
        return vec![part];
    }
    let (left, top) = (part.x.max(front.x), part.y.max(front.y));
    let right = (part.x + part.width).min(front.x + front.width);
    let bottom = (part.y + part.height).min(front.y + front.height);
    let (far, low) = (part.x + part.width, part.y + part.height);
    vec![
        Rect::new(part.x, part.y, part.width, top - part.y),
        Rect::new(part.x, bottom, part.width, low - bottom),
        Rect::new(part.x, top, left - part.x, bottom - top),
        Rect::new(right, top, far - right, bottom - top),
    ]
}

/// A PNG's width, height and straight RGBA pixels, whatever form it keeps them in.
pub(crate) fn decode_png(bytes: &[u8]) -> Result<(u32, u32, Vec<u8>), Error> {
    let failed = |e: png::DecodingError| {
        Error::new(ErrorCode::IoError, format!("reading the screenshot: {e}"))
    };
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().map_err(failed)?;
    let mut buffer = vec![0; reader.output_buffer_size().unwrap_or(0)];
    let info = reader.next_frame(&mut buffer).map_err(failed)?;
    buffer.truncate(info.buffer_size());
    let rgba = match info.color_type {
        png::ColorType::Rgba => buffer,
        png::ColorType::Rgb => (buffer.chunks(3))
            .flat_map(|p| [p[0], p[1], p[2], 255])
            .collect(),
        png::ColorType::GrayscaleAlpha => (buffer.chunks(2))
            .flat_map(|p| [p[0], p[0], p[0], p[1]])
            .collect(),
        png::ColorType::Grayscale => buffer.iter().flat_map(|&g| [g, g, g, 255]).collect(),
        png::ColorType::Indexed => {
            return Err(invalid("the screenshot's palette was not expanded"));
        }
    };
    Ok((info.width, info.height, rgba))
}

#[cfg(test)]
mod tests {
    use super::*;

    const WHITE: [u8; 4] = [255; 4];

    fn white(bounds: Rect, scale: f64) -> Picture {
        Picture::of(&Screenshot::solid(bounds, scale, WHITE).unwrap()).unwrap()
    }

    #[test]
    fn a_kept_out_window_is_covered_where_it_is_and_nowhere_else() {
        // The display left of the main one: its points are below zero.
        let mut picture = white(Rect::new(-200.0, 0.0, 200.0, 100.0), 2.0);
        assert!(picture.is_blank());
        assert!(picture.cover(Rect::new(-150.0, 20.0, 50.0, 30.0)));
        assert_eq!(picture.colour_at(-149.5, 20.5), Some(COVER));
        assert_eq!(picture.colour_at(-101.0, 49.0), Some(COVER));
        assert_eq!(picture.colour_at(-151.0, 20.5), Some(WHITE));
        assert_eq!(picture.colour_at(-99.0, 49.0), Some(WHITE));
        assert!(!picture.is_blank());
        // One that reaches past the edge is covered up to it; one outside changes nothing.
        assert!(picture.cover(Rect::new(-10.0, 90.0, 500.0, 500.0)));
        assert_eq!(picture.colour_at(-1.0, 99.0), Some(COVER));
        assert!(!picture.cover(Rect::new(0.0, 0.0, 50.0, 50.0)));
        assert!(!picture.cover(Rect::new(-50.0, 10.0, 0.0, 5.0)));
        let shot = picture.clone().shot().unwrap();
        assert_eq!((shot.width, shot.height, shot.scale), (400, 200, 2.0));
        assert_eq!(Picture::of(&shot).unwrap(), picture);
    }

    #[test]
    fn a_number_is_drawn_at_its_control_and_stays_in_the_picture() {
        let mut picture = white(Rect::new(0.0, 0.0, 1280.0, 800.0), 1.0);
        assert!(picture.mark(7, Rect::new(100.0, 100.0, 80.0, 24.0)));
        let plated = |p: &Picture, at: (f64, f64)| {
            (0..30).any(|n| p.colour_at(at.0 + f64::from(n), at.1) == Some(PLATE))
        };
        assert!(plated(&picture, (100.0, 95.0)));
        assert_eq!(picture.colour_at(170.0, 120.0), Some(WHITE));
        // At the corner of the screen, two digits still fit.
        assert!(picture.mark(48, Rect::new(1270.0, 790.0, 10.0, 10.0)));
        assert!(plated(&picture, (1245.0, 799.0)));
        assert!(!picture.mark(1, Rect::new(2000.0, 10.0, 10.0, 10.0)));
        // A picture smaller than the plate is no failure.
        let mut small = white(Rect::new(0.0, 0.0, 3.0, 3.0), 1.0);
        assert!(small.mark(12, Rect::new(0.0, 0.0, 3.0, 3.0)));
    }

    #[test]
    fn what_is_in_front_of_a_window_leaves_the_rest_of_it() {
        let frame = Rect::new(0.0, 0.0, 100.0, 100.0);
        assert_eq!(uncovered(frame, &[]), [frame]);
        assert!(uncovered(frame, &[Rect::new(-5.0, -5.0, 200.0, 200.0)]).is_empty());
        let middle = uncovered(frame, &[Rect::new(25.0, 25.0, 50.0, 50.0)]);
        let left: f64 = middle.iter().map(|r| r.width * r.height).sum();
        assert_eq!((middle.len(), left), (4, 7_500.0));
        assert!(
            middle
                .iter()
                .all(|r| r.overlap(Rect::new(25.0, 25.0, 50.0, 50.0)) == 0.0)
        );
        let twice = uncovered(
            frame,
            &[
                Rect::new(0.0, 0.0, 50.0, 100.0),
                Rect::new(50.0, 0.0, 50.0, 100.0),
            ],
        );
        assert!(twice.is_empty(), "{twice:?}");
    }

    #[test]
    fn bytes_that_are_no_picture_are_an_error() {
        let shot = Screenshot {
            png: b"not a png".to_vec(),
            width: 1,
            height: 1,
            scale: 1.0,
            bounds: Rect::new(0.0, 0.0, 1.0, 1.0),
        };
        assert_eq!(Picture::of(&shot).unwrap_err().code, ErrorCode::IoError);
    }
}
