//! Geometry and pixels: SendInput's absolute coordinates over the virtual screen, display ids from
//! GDI device names, and GDI's BGRA rows as the RGBA a screenshot encodes.
//!
//! On Windows the crate's points are physical pixels of the virtual screen, with the origin at the
//! top left of the primary monitor: the space UI Automation, SendInput and GDI share when the
//! calling thread is per-monitor DPI aware (ADR 0490).

use crate::{Point, Rect};

/// SendInput's absolute coordinates run from 0 to this over the virtual screen.
const ABSOLUTE_MAX: f64 = 65_535.0;

/// The absolute coordinates (`MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK`) of the pixel nearest
/// `point` on a virtual screen spanning `screen`. Windows maps an absolute `n` to the pixel
/// `n * width / 65536` (rounded down), so this is the least `n` that lands on the pixel; a point
/// outside the screen lands on its edge.
pub(crate) fn absolute(point: Point, screen: Rect) -> (i32, i32) {
    let axis = |at: f64, start: f64, length: f64| {
        if length.is_nan() || length < 1.0 {
            return 0;
        }
        let pixel = (at - start).round().clamp(0.0, length - 1.0);
        whole((pixel * 65_536.0 / length).ceil().min(ABSOLUTE_MAX))
    };
    (
        axis(point.x, screen.x, screen.width),
        axis(point.y, screen.y, screen.height),
    )
}

/// The whole number nearest `value`, within `i32` (NaN is 0): a pixel for the OS's integer APIs.
#[allow(unsafe_code)]
pub(crate) fn whole(value: f64) -> i32 {
    if value.is_nan() {
        return 0;
    }
    let value = value
        .round()
        .clamp(f64::from(i32::MIN), f64::from(i32::MAX));
    // SAFETY: a finite whole number within i32's range, as `to_int_unchecked` requires.
    unsafe { value.to_int_unchecked() }
}

/// `whole`, at least 0, for sizes.
pub(crate) fn size(value: f64) -> u32 {
    u32::try_from(whole(value)).unwrap_or(0)
}

/// A count the OS gives as `u32`, as an index; Windows runs only where `usize` holds it.
pub(crate) fn count(n: u32) -> usize {
    usize::try_from(n).unwrap_or(usize::MAX)
}

/// A structure's size as the `cbSize` fields and size arguments take it.
pub(crate) fn byte_size<T>() -> u32 {
    u32::try_from(size_of::<T>()).unwrap_or(u32::MAX)
}

/// The number of a GDI display device name: 2 for `\\.\DISPLAY2`.
pub(crate) fn display_number(device: &str) -> Option<u32> {
    let digits = device.trim().trim_end_matches('\0');
    let at = digits.to_ascii_uppercase().rfind("DISPLAY")?;
    digits[at + "DISPLAY".len()..].parse().ok()
}

/// GDI's 32-bit BGRA rows (`width * 4` bytes each; bottom row first when `bottom_up`) as opaque
/// RGBA rows, top row first. GDI leaves the alpha byte undefined, so it is set to 255.
pub(crate) fn bgra_to_rgba(bgra: &[u8], width: u32, height: u32, bottom_up: bool) -> Vec<u8> {
    let (width, height) = (count(width), count(height));
    let row = width * 4;
    let mut rgba = Vec::with_capacity(row * height);
    for y in 0..height {
        let source = if bottom_up { height - 1 - y } else { y };
        let Some(line) = bgra.get(source * row..(source + 1) * row) else {
            break;
        };
        for pixel in line.as_chunks::<4>().0 {
            rgba.extend_from_slice(&[pixel[2], pixel[1], pixel[0], 255]);
        }
    }
    rgba
}

/// The part of `area` inside `screen`, or `None` when they do not meet.
pub(crate) fn clip(area: Rect, screen: Rect) -> Option<Rect> {
    let x = area.x.max(screen.x);
    let y = area.y.max(screen.y);
    let right = (area.x + area.width).min(screen.x + screen.width);
    let bottom = (area.y + area.height).min(screen.y + screen.height);
    let clipped = Rect::new(x, y, right - x, bottom - y);
    clipped.is_usable().then_some(clipped)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The pixel Windows puts the pointer on for absolute `n`.
    fn pixel(n: i32, length: f64) -> f64 {
        ((i64::from(n) * length as i64) >> 16) as f64
    }

    #[test]
    fn absolute_points_span_the_virtual_screen() {
        // One 1920×1080 monitor.
        let one = Rect::new(0.0, 0.0, 1920.0, 1080.0);
        assert_eq!(absolute(Point::new(0.0, 0.0), one), (0, 0));
        let (x, y) = absolute(Point::new(1919.0, 1079.0), one);
        assert!(x <= 65_535 && y <= 65_535);
        assert_eq!((pixel(x, 1920.0), pixel(y, 1080.0)), (1919.0, 1079.0));
        // A second monitor left of the primary and higher: the virtual screen starts at -2560, -360.
        let two = Rect::new(-2560.0, -360.0, 4480.0, 1440.0);
        assert_eq!(absolute(Point::new(-2560.0, -360.0), two), (0, 0));
        for (px, py) in [
            (-2560.0, -360.0),
            (-1.0, 0.0),
            (0.0, 0.0),
            (1919.0, 1079.0),
            (100.4, 7.6),
        ] {
            let (x, y) = absolute(Point::new(px, py), two);
            assert_eq!(
                (pixel(x, two.width) + two.x, pixel(y, two.height) + two.y),
                (f64::round(px), f64::round(py)),
                "({px}, {py})"
            );
        }
        // Outside lands on the edge.
        assert_eq!(absolute(Point::new(-9000.0, -9000.0), two), (0, 0));
        let (x, y) = absolute(Point::new(9000.0, 9000.0), two);
        assert_eq!(
            (pixel(x, two.width), pixel(y, two.height)),
            (4479.0, 1439.0)
        );
        // An empty screen does not divide by zero.
        assert_eq!(absolute(Point::new(5.0, 5.0), Rect::default()), (0, 0));
    }

    #[test]
    fn fractions_become_whole_pixels_within_range() {
        assert_eq!(whole(10.4), 10);
        assert_eq!(whole(10.5), 11);
        assert_eq!(whole(-2.5), -3);
        assert_eq!(whole(f64::NAN), 0);
        assert_eq!(whole(1e20), i32::MAX);
        assert_eq!(whole(f64::NEG_INFINITY), i32::MIN);
        assert_eq!(size(-5.0), 0);
        assert_eq!(size(1919.6), 1920);
        assert_eq!(count(7), 7);
        assert_eq!(byte_size::<u64>(), 8);
    }

    #[test]
    fn display_ids_come_from_device_names() {
        assert_eq!(display_number(r"\\.\DISPLAY1"), Some(1));
        assert_eq!(display_number(r"\\.\DISPLAY12"), Some(12));
        assert_eq!(display_number("\\\\.\\DISPLAY3\0\0"), Some(3));
        assert_eq!(display_number(r"\\.\display4"), Some(4));
        assert_eq!(display_number(r"\\.\DISPLAY"), None);
        assert_eq!(display_number("Generic PnP Monitor"), None);
    }

    #[test]
    fn pixels_turn_bgra_into_rgba() {
        // Two by two: blue, green on the top row; red, white below, alpha left at 0 by GDI.
        let top_down = [
            255, 0, 0, 0, 0, 255, 0, 0, //
            0, 0, 255, 0, 255, 255, 255, 0,
        ];
        let expected = vec![
            0, 0, 255, 255, 0, 255, 0, 255, //
            255, 0, 0, 255, 255, 255, 255, 255,
        ];
        assert_eq!(bgra_to_rgba(&top_down, 2, 2, false), expected);
        let bottom_up = [
            0, 0, 255, 0, 255, 255, 255, 0, //
            255, 0, 0, 0, 0, 255, 0, 0,
        ];
        assert_eq!(bgra_to_rgba(&bottom_up, 2, 2, true), expected);
        // A short buffer gives the rows it holds.
        assert_eq!(bgra_to_rgba(&top_down[..8], 2, 2, false).len(), 8);
    }

    #[test]
    fn areas_are_clipped_to_the_screen() {
        let screen = Rect::new(-1920.0, 0.0, 3840.0, 1080.0);
        assert_eq!(
            clip(Rect::new(-2000.0, -10.0, 200.0, 100.0), screen),
            Some(Rect::new(-1920.0, 0.0, 120.0, 90.0))
        );
        assert_eq!(clip(Rect::new(5000.0, 0.0, 10.0, 10.0), screen), None);
    }
}
