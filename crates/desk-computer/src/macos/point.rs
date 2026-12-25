//! What is under a point of the screen (ADR 0617, ADR 0897): the window a press there would reach,
//! and the control in it. The window server says which window that is: one that lets the pointer
//! through, as the desk's own ring round what Eris presses, stands in front of it in the list and is
//! never reached. The control is asked of the window's own app: a system-wide AX hit test could call
//! back into our own view before returning.

use std::ptr::NonNull;
use std::sync::mpsc;
use std::time::Duration;

use dispatch2::DispatchQueue;
use objc2::MainThreadMarker;
use objc2_app_kit::NSWindow;
use objc2_application_services::{AXError, AXUIElement};
use objc2_core_foundation::CFRetained;
use objc2_core_graphics::{CGDisplayBounds, CGMainDisplayID};
use objc2_foundation::NSPoint;

use super::ax::{application, ax_error, read_bare};
use super::focus::path_of;
use super::screen;
use crate::ax::Element;
use crate::screen::{Window, WindowScope};
use crate::{Error, Point, not_found};

/// How long the hit test waits for the main thread, the only one AppKit answers on.
const WAIT: Duration = Duration::from_millis(500);
/// How far inside its row of points a place is asked for, so an edge is not taken for the next one.
const INSIDE: f64 = 0.01;

/// A coordinate as the hit test takes it, a single: the nearest one, a screen's points being far
/// inside its range.
fn single(v: f64) -> f32 {
    v as f32
}

/// The number of the window a press at `point` would reach, 0 for none; `None` when AppKit did not
/// answer.
fn number_at(point: Point) -> Option<u32> {
    // AppKit counts up from the bottom of the main display.
    let tall = CGDisplayBounds(CGMainDisplayID()).size.height;
    let at = NSPoint::new(point.x, tall - point.y - INSIDE);
    let ask = move |mtm| {
        let number = NSWindow::windowNumberAtPoint_belowWindowWithWindowNumber(at, 0, mtm);
        u32::try_from(number).unwrap_or(0)
    };
    if let Some(mtm) = MainThreadMarker::new() {
        return Some(ask(mtm));
    }
    let (send, receive) = mpsc::channel();
    DispatchQueue::main().exec_async(move || {
        // SAFETY: a block the main queue runs is on the main thread.
        let mtm = unsafe { MainThreadMarker::new_unchecked() };
        let _ = send.send(ask(mtm));
    });
    receive.recv_timeout(WAIT).ok()
}

/// The window `number` names; without a number, the first that can be seen at `point`.
fn reached(windows: Vec<Window>, number: Option<u32>, point: Point) -> Option<Window> {
    match number {
        Some(number) => windows.into_iter().find(|window| window.id == number),
        None => Window::first_at(windows, point),
    }
}

pub(super) fn window_at(point: Point, titles: bool) -> Result<Option<Window>, Error> {
    let number = number_at(point);
    let windows = screen::windows(WindowScope::OnScreen, titles)?;
    Ok(reached(windows, number, point))
}

fn target(window: Option<Window>) -> Result<CFRetained<AXUIElement>, Error> {
    let window = window.ok_or_else(|| not_found("nothing is under that point"))?;
    application(window.pid)
}

pub(super) fn element_at(point: Point) -> Result<Element, Error> {
    hit(point).map(|(hit, _)| read_bare(&hit))
}

pub(super) fn path_at(point: Point) -> Result<Vec<u32>, Error> {
    let (hit, app) = hit(point)?;
    path_of(&hit, &app).ok_or_else(|| not_found("the app does not tell where that element is"))
}

/// The element under `point` and the app it is in.
fn hit(point: Point) -> Result<(CFRetained<AXUIElement>, CFRetained<AXUIElement>), Error> {
    let app = target(window_at(point, false)?)?;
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
    Ok((hit, app))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{ErrorCode, Rect};

    fn window(id: u32, pid: i32, bounds: Rect) -> Window {
        Window {
            id,
            pid,
            app: String::new(),
            bundle_id: None,
            title: None,
            bounds,
            layer: 0,
            on_screen: true,
            alpha: 1.0,
        }
    }

    fn windows() -> Vec<Window> {
        let own = i32::try_from(std::process::id()).unwrap();
        vec![
            window(1, own, Rect::new(0.0, 0.0, 50.0, 50.0)),
            window(2, 1, Rect::new(0.0, 0.0, 100.0, 100.0)),
        ]
    }

    #[test]
    fn a_window_that_lets_the_pointer_through_is_not_the_one_a_press_reaches() {
        let over = Point::new(25.0, 25.0);
        let at = |number| reached(windows(), number, over).map(|window| window.id);
        assert_eq!(at(Some(2)), Some(2), "through the desk's ring");
        assert_eq!(at(Some(1)), Some(1), "the desk's own window is in front");
        // The desktop is no window of the list, nor is one that closed meanwhile.
        assert_eq!(at(Some(0)), None);
        assert_eq!(at(Some(9)), None);
        assert_eq!(at(None), Some(1), "nothing says: the first there");
    }

    #[test]
    fn a_window_of_the_desk_blocks_a_hit_on_the_app_behind_it() {
        let hit = |x, y| target(reached(windows(), None, Point::new(x, y)));
        let error = hit(25.0, 25.0).unwrap_err();
        assert_eq!(error.code, ErrorCode::PermissionDenied);
        assert!(hit(75.0, 75.0).is_ok());
        let error = hit(150.0, 150.0).unwrap_err();
        assert_eq!(error.code, ErrorCode::NotFound);
    }
}
