//! What is under a point of the screen (ADR 0617): `AXUIElementCopyElementAtPosition` on the
//! system-wide element answers the deepest element there, in whatever app shows it, read as every
//! element is. A hung app answers `timeout` within the process-wide messaging timeout.

use std::ptr::NonNull;

use objc2_application_services::{AXError, AXUIElement};
use objc2_core_foundation::CFRetained;

use super::ax::{ax_error, read};
use crate::ax::Element;
use crate::{Error, Point, not_found};

/// A coordinate as the hit test takes it, a single: the nearest one, a screen's points being far
/// inside its range.
fn single(v: f64) -> f32 {
    v as f32
}

pub(super) fn element_at(point: Point) -> Result<Element, Error> {
    // SAFETY: makes the system-wide element; nothing is sent until the hit test.
    let system = unsafe { AXUIElement::new_system_wide() };
    let mut hit: *const AXUIElement = std::ptr::null();
    // SAFETY: a live element and a valid out-pointer; on success it holds a +1 element.
    let error = unsafe {
        system.copy_element_at_position(single(point.x), single(point.y), NonNull::from(&mut hit))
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
