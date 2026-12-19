//! What is under a point of the screen (ADR 0617). Ask the owner of the topmost window for its
//! deepest element. A system-wide AX hit test could call back into our own view before returning.

use std::ptr::NonNull;

use objc2_application_services::{AXError, AXUIElement};
use objc2_core_foundation::CFRetained;

use super::ax::{application, ax_error, read};
use super::screen;
use crate::ax::Element;
use crate::screen::{Window, WindowScope};
use crate::{Error, Point, not_found};

/// A coordinate as the hit test takes it, a single: the nearest one, a screen's points being far
/// inside its range.
fn single(v: f64) -> f32 {
    v as f32
}

fn target(windows: &[Window], point: Point) -> Result<CFRetained<AXUIElement>, Error> {
    let window = windows
        .iter()
        .find(|w| w.alpha > 0.0 && w.bounds.contains(point))
        .ok_or_else(|| not_found("nothing is under that point"))?;
    application(window.pid)
}

pub(super) fn element_at(point: Point) -> Result<Element, Error> {
    let app = target(&screen::windows(WindowScope::OnScreen, false)?, point)?;
    let mut hit: *const AXUIElement = std::ptr::null();
    // SAFETY: a live element and a valid out-pointer; on success it holds a +1 element.
    let error = unsafe {
        app.copy_element_at_position(single(point.x), single(point.y), NonNull::from(&mut hit))
    };
    match error {
        AXError::Success => {}
        AXError::NoValue => return Err(not_found("nothing is under that point")),
        error => return Err(ax_error(error, "hit-testing the screen")),
    }
    let hit =
        NonNull::new(hit.cast_mut()).ok_or_else(|| not_found("nothing is under that point"))?;
    // SAFETY: the +1 element the hit test answered, released when dropped.
    let hit = unsafe { CFRetained::from_raw(hit) };
    Ok(read(&hit))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{ErrorCode, Rect};

    #[test]
    fn a_local_window_blocks_a_hit_on_the_app_behind_it() {
        let local = Window {
            id: 1,
            pid: i32::try_from(std::process::id()).unwrap(),
            app: String::new(),
            bundle_id: None,
            title: None,
            bounds: Rect::new(0.0, 0.0, 50.0, 50.0),
            layer: 0,
            on_screen: true,
            alpha: 1.0,
        };
        let other = Window {
            id: 2,
            pid: 1,
            bounds: Rect::new(0.0, 0.0, 100.0, 100.0),
            ..local.clone()
        };
        let windows = [local, other];
        let error = target(&windows, Point::new(25.0, 25.0)).unwrap_err();
        assert_eq!(error.code, ErrorCode::PermissionDenied);
        assert!(target(&windows, Point::new(75.0, 75.0)).is_ok());
        let error = target(&windows, Point::new(150.0, 150.0)).unwrap_err();
        assert_eq!(error.code, ErrorCode::NotFound);
    }
}
