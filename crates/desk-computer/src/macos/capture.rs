//! Screenshots: ScreenCaptureKit's `SCScreenshotManager` (`kit`) on macOS 14 and later, and
//! `CGWindowListCreateImage` before it, where ScreenCaptureKit has no single-frame capture. The
//! target is resolved through CoreGraphics first, so both paths agree on what a capture covers.

use objc2_core_foundation::{CFRetained, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{
    CGDirectDisplayID, CGDisplayBounds, CGImage, CGMainDisplayID, CGWindowID, CGWindowImageOption,
    CGWindowListOption, kCGNullWindowID,
};

use super::{image, screen};
use crate::screen::{Capture, Screenshot, Target};
use crate::{Error, ErrorCode, Rect, invalid, not_found};

pub(super) mod kit;

/// What a capture is of.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Of {
    Display(CGDirectDisplayID),
    Window(CGWindowID),
}

/// What a capture covers: a display or a window, all of it or a region of it.
pub(super) struct Area {
    pub(super) of: Of,
    region: Option<Rect>,
}

impl Area {
    fn all(of: Of) -> Self {
        Self { of, region: None }
    }
}

pub(super) fn screenshot(capture: &Capture) -> Result<Screenshot, Error> {
    let (area, bounds, scale) = resolve(capture.target)?;
    let (width, height) = capture.pixels(bounds, scale)?;
    let image = if objc2::available!(macos = 14.0) {
        kit::picture(&area, bounds, width, height)?
    } else {
        legacy(&area, bounds)?
    };
    let pixels = image::rgba(&image, width, height)?;
    Screenshot::from_rgba(width, height, &pixels, bounds)
}

/// The area, its bounds in global points and the pixels per point of the display it is on.
pub(super) fn resolve(target: Target) -> Result<(Area, Rect, f64), Error> {
    let displays = screen::display_ids()?;
    if displays.is_empty() {
        // The list is of the displays that draw, and one that sleeps does not.
        return Err(not_found(
            "every display of this Mac sleeps: there is nothing to see until someone wakes it",
        ));
    }
    let display_of = |id: CGDirectDisplayID| (screen::rect(CGDisplayBounds(id)), screen::scale(id));
    match target {
        Target::MainDisplay => {
            let id = CGMainDisplayID();
            let (bounds, scale) = display_of(id);
            Ok((Area::all(Of::Display(id)), bounds, scale))
        }
        Target::Display(id) => {
            if !displays.contains(&id) {
                return Err(not_found(format!("there is no active display {id}")));
            }
            let (bounds, scale) = display_of(id);
            Ok((Area::all(Of::Display(id)), bounds, scale))
        }
        Target::Window(id) => {
            let window = screen::window(id, false)?
                .ok_or_else(|| not_found(format!("there is no window {id}")))?;
            let scale = nearest(&displays, window.bounds).map_or(1.0, |(_, _, scale)| scale);
            Ok((Area::all(Of::Window(id)), window.bounds, scale))
        }
        Target::Region(region) => {
            if !region.is_usable() {
                return Err(invalid(format!("{region} is not an area to capture")));
            }
            let (id, display, scale) = nearest(&displays, region)
                .ok_or_else(|| invalid(format!("{region} is outside every display")))?;
            let x = region.x.max(display.x);
            let y = region.y.max(display.y);
            let clipped = Rect::new(
                x,
                y,
                (region.x + region.width).min(display.x + display.width) - x,
                (region.y + region.height).min(display.y + display.height) - y,
            );
            let area = Area {
                of: Of::Display(id),
                region: Some(clipped),
            };
            Ok((area, clipped, scale))
        }
    }
}

/// The display `area` overlaps most, if it overlaps any.
fn nearest(displays: &[CGDirectDisplayID], area: Rect) -> Option<(CGDirectDisplayID, Rect, f64)> {
    displays
        .iter()
        .map(|&id| (id, screen::rect(CGDisplayBounds(id))))
        .filter(|(_, bounds)| bounds.overlap(area) > 0.0)
        .max_by(|a, b| a.1.overlap(area).total_cmp(&b.1.overlap(area)))
        .map(|(id, bounds)| (id, bounds, screen::scale(id)))
}

fn cg_rect(rect: Rect) -> CGRect {
    CGRect::new(
        CGPoint::new(rect.x, rect.y),
        CGSize::new(rect.width, rect.height),
    )
}

/// Before macOS 14: the window server's image of the area, at the display's best resolution.
#[allow(deprecated)]
fn legacy(area: &Area, bounds: Rect) -> Result<CFRetained<CGImage>, Error> {
    let best = CGWindowImageOption::BestResolution;
    let image = match area.of {
        Of::Display(_) => objc2_core_graphics::CGWindowListCreateImage(
            cg_rect(bounds),
            CGWindowListOption::OptionOnScreenOnly,
            kCGNullWindowID,
            best,
        ),
        Of::Window(id) => objc2_core_graphics::CGWindowListCreateImage(
            cg_rect(bounds),
            CGWindowListOption::OptionIncludingWindow,
            id,
            best | CGWindowImageOption::BoundsIgnoreFraming,
        ),
    };
    let image = image
        .ok_or_else(|| Error::new(ErrorCode::IoError, "the window server returned no image"))?;
    if image::size(&image).0 == 0 {
        return Err(Error::new(
            ErrorCode::IoError,
            "the window server returned an empty image",
        ));
    }
    Ok(image)
}
