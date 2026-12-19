//! Where Eris's HUD stands while it shows live subtitles (ADR 0832): under the largest window of
//! the app she hears, centred on it, as wide as most of it within `WIDTHS`, and inside the display
//! that window is on; inside the window's bottom edge when that display has no room below it, as
//! subtitles over a video. The windows are desk-computer's, in the desktop's points; this is pure.

use super::place::Display;

/// Between the window's edge and the subtitles, in points.
pub const GAP: f64 = 8.0;
/// The subtitles' narrowest and widest, in points.
pub const WIDTHS: (f64, f64) = (360.0, 720.0);

/// A window's frame on the desktop, in points from the main display's top left.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Frame {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Frame {
    fn area(&self) -> f64 {
        self.width.max(0.0) * self.height.max(0.0)
    }
}

/// The HUD's width under a window `width` points wide.
pub fn width(window: f64) -> f64 {
    (window * 0.9).clamp(WIDTHS.0, WIDTHS.1)
}

/// The largest of an app's windows on screen: where its call or video is.
pub fn largest(windows: &[Frame]) -> Option<Frame> {
    windows
        .iter()
        .copied()
        .filter(|w| w.area() > 0.0)
        .max_by(|a, b| a.area().total_cmp(&b.area()))
}

/// Where a HUD of `size` stands under `window` on `displays`; `None` with no display.
pub fn under(window: Frame, size: (f64, f64), displays: &[Display]) -> Option<(f64, f64)> {
    let display = holding(window, displays)?;
    let bottom = display.y + display.height;
    let x = window.x + (window.width - size.0) / 2.0;
    let below = window.y + window.height + GAP;
    let y = if below + size.1 <= bottom {
        below
    } else {
        window.y + window.height - size.1 - GAP
    };
    let right = display.x + (display.width - size.0).max(0.0);
    let lowest = display.y + (bottom - display.y - size.1).max(0.0);
    Some((x.clamp(display.x, right), y.clamp(display.y, lowest)))
}

/// The display that holds most of `window`, else the nearest to its centre.
fn holding(window: Frame, displays: &[Display]) -> Option<&Display> {
    let overlap = |d: &Display| {
        let w = (window.x + window.width).min(d.x + d.width) - window.x.max(d.x);
        let h = (window.y + window.height).min(d.y + d.height) - window.y.max(d.y);
        w.max(0.0) * h.max(0.0)
    };
    let centre = (
        window.x + window.width / 2.0,
        window.y + window.height / 2.0,
    );
    let distance = |d: &Display| {
        let dx = (d.x - centre.0).max(centre.0 - (d.x + d.width)).max(0.0);
        let dy = (d.y - centre.1).max(centre.1 - (d.y + d.height)).max(0.0);
        dx * dx + dy * dy
    };
    displays
        .iter()
        .filter(|d| overlap(d) > 0.0)
        .max_by(|a, b| overlap(a).total_cmp(&overlap(b)))
        .or_else(|| {
            displays
                .iter()
                .min_by(|a, b| distance(a).total_cmp(&distance(b)))
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn built_in() -> Display {
        Display {
            key: "Built-in Retina Display".into(),
            x: 0.0,
            y: 0.0,
            width: 1512.0,
            height: 982.0,
        }
    }

    fn studio() -> Display {
        Display {
            key: "Studio Display".into(),
            x: 1512.0,
            y: -200.0,
            width: 2560.0,
            height: 1440.0,
        }
    }

    const SIZE: (f64, f64) = (600.0, 80.0);

    fn frame(x: f64, y: f64, width: f64, height: f64) -> Frame {
        Frame {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn subtitles_stand_centred_under_the_window() {
        let call = frame(200.0, 100.0, 800.0, 500.0);
        let at = under(call, SIZE, &[built_in(), studio()]);
        assert_eq!(at, Some((300.0, 100.0 + 500.0 + GAP)));
    }

    #[test]
    fn with_no_room_below_they_stand_inside_the_windows_bottom() {
        let full = frame(0.0, 0.0, 1512.0, 982.0);
        let at = under(full, SIZE, &[built_in()]).unwrap();
        assert_eq!(at, ((1512.0 - 600.0) / 2.0, 982.0 - 80.0 - GAP));
    }

    #[test]
    fn they_stay_inside_the_display_the_window_is_on() {
        // Mostly on the studio display, hanging off its left edge.
        let call = frame(1400.0, 1000.0, 900.0, 200.0);
        let (x, y) = under(call, SIZE, &[built_in(), studio()]).unwrap();
        assert!(x >= 1512.0, "{x}");
        assert!(y + SIZE.1 <= -200.0 + 1440.0, "{y}");
        assert_eq!(under(call, SIZE, &[]), None);
    }

    #[test]
    fn the_largest_window_is_the_call_and_the_width_follows_it() {
        let small = frame(0.0, 0.0, 300.0, 200.0);
        let big = frame(10.0, 10.0, 1200.0, 700.0);
        assert_eq!(largest(&[small, big]), Some(big));
        assert_eq!(largest(&[frame(0.0, 0.0, 0.0, 10.0)]), None);
        assert_eq!(width(1200.0), WIDTHS.1);
        assert_eq!(width(200.0), WIDTHS.0);
        assert_eq!(width(600.0), 540.0);
    }
}
