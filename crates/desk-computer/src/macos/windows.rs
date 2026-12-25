//! Other apps' windows over Accessibility (ADR 0476): the window list's window is the app's
//! `AXWindows` entry with the same frame (and title, when both have one), and each act sets one of
//! its attributes (`AXPosition` and `AXSize`, `AXMinimized`, `AXFullScreen`), performs `AXRaise` or
//! presses its `AXCloseButton`. No private interface: a window the app does not let be set refuses,
//! saying why.

use std::ptr::NonNull;

use objc2_application_services::{AXError, AXUIElement, AXValue, AXValueType};
use objc2_core_foundation::{CFBoolean, CFRetained, CFString, CFType, CGPoint, CGSize};

use super::ax::{application, attribute, ax_error, ax_value};
use super::{cf, screen};
use crate::screen::{Window, WindowAct, WindowScope};
use crate::{Error, ErrorCode, Rect, not_found};

/// How far apart, in points, the window list's frame and the app's may be and still be one window.
const SLACK: f64 = 2.0;

fn refuse(why: &str) -> Error {
    Error::new(ErrorCode::Unsupported, why.to_owned())
}

fn frame_of(element: &AXUIElement) -> Option<Rect> {
    let position = attribute(element, "AXPosition").ok()?;
    let size = attribute(element, "AXSize").ok()?;
    let at = ax_value::<CGPoint>(&position, AXValueType::CGPoint)?;
    let size = ax_value::<CGSize>(&size, AXValueType::CGSize)?;
    Some(Rect::new(at.x, at.y, size.width, size.height))
}

fn near(a: Rect, b: Rect) -> bool {
    (a.x - b.x).abs() <= SLACK
        && (a.y - b.y).abs() <= SLACK
        && (a.width - b.width).abs() <= SLACK
        && (a.height - b.height).abs() <= SLACK
}

pub(super) fn flag(element: &AXUIElement, name: &str) -> bool {
    attribute(element, name)
        .ok()
        .and_then(|value| cf::boolean(&value))
        .unwrap_or(false)
}

/// The app's window that the window list's `window` is.
fn element_of(window: &Window) -> Result<CFRetained<AXUIElement>, Error> {
    let app = application(window.pid)?;
    let all = attribute(&app, "AXWindows").map_err(|e| ax_error(e, "reading the app's windows"))?;
    let all = all
        .downcast::<objc2_core_foundation::CFArray>()
        .map_err(|_| not_found("the app lists no windows"))?;
    let candidates: Vec<CFRetained<AXUIElement>> = cf::items::<AXUIElement>(&all);
    let titled = |element: &AXUIElement| match &window.title {
        Some(title) => attribute(element, "AXTitle")
            .ok()
            .and_then(|t| cf::string(&t))
            .is_none_or(|t| &t == title),
        None => true,
    };
    candidates
        .into_iter()
        .find(|e| frame_of(e).is_some_and(|f| near(f, window.bounds)) && titled(e))
        .ok_or_else(|| {
            not_found(format!(
                "{} does not show window {} to Accessibility",
                window.app, window.id
            ))
        })
}

fn settable(element: &AXUIElement, name: &str) -> bool {
    let name = CFString::from_str(name);
    let mut settable: u8 = 0;
    // SAFETY: a live element, an attribute name and a valid out-pointer.
    let error = unsafe { element.is_attribute_settable(&name, NonNull::from(&mut settable)) };
    error == AXError::Success && settable != 0
}

pub(super) fn set(element: &AXUIElement, name: &str, value: &CFType) -> Result<(), Error> {
    let attribute = CFString::from_str(name);
    // SAFETY: a live element, an attribute name and a CF value of the type it takes.
    let error = unsafe { element.set_attribute_value(&attribute, value) };
    if error == AXError::Success {
        Ok(())
    } else {
        Err(ax_error(error, &format!("setting {name}")))
    }
}

fn value<T>(kind: AXValueType, mut raw: T) -> Result<CFRetained<AXValue>, Error> {
    // SAFETY: `raw` is a value of the layout `kind` names (CGPoint or CGSize), alive for the call.
    unsafe { AXValue::new(kind, NonNull::from(&mut raw).cast()) }
        .ok_or_else(|| Error::new(ErrorCode::Internal, "could not make an AXValue"))
}

fn place(element: &AXUIElement, frame: Rect) -> Result<(), Error> {
    if flag(element, "AXFullScreen") {
        return Err(refuse(
            "the window is in its own full-screen space: take it out of full screen first",
        ));
    }
    if !settable(element, "AXPosition") {
        return Err(refuse("the app does not let this window be moved"));
    }
    let resize = settable(element, "AXSize");
    let at = value(AXValueType::CGPoint, CGPoint::new(frame.x, frame.y))?;
    set(element, "AXPosition", &at)?;
    if resize {
        let size = value(AXValueType::CGSize, CGSize::new(frame.width, frame.height))?;
        set(element, "AXSize", &size)?;
        // A size that pushed the window past the display's edge moved it: set the place again.
        set(element, "AXPosition", &at)?;
    } else if frame_of(element).is_some_and(|now| !near(now.size_rect(), frame.size_rect())) {
        return Err(refuse(
            "the window keeps its own size: it was moved, not sized",
        ));
    }
    Ok(())
}

/// Bring the window in front of every other: back from the Dock when minimised, ahead of its app's
/// other windows, then its app before the rest (a click on the window does the same).
fn raise(element: &AXUIElement, pid: i32) -> Result<(), Error> {
    if flag(element, "AXMinimized") {
        set(element, "AXMinimized", CFBoolean::new(false))?;
    }
    ahead(element)?;
    super::forward::to_front(pid, false)?;
    // The app may have come with all its windows, another of them ahead of this one.
    ahead(element)
}

/// Raise the window in its app and make it the app's main one.
fn ahead(element: &AXUIElement) -> Result<(), Error> {
    let press = CFString::from_str("AXRaise");
    // SAFETY: a live element and an action name.
    let error = unsafe { element.perform_action(&press) };
    if error != AXError::Success {
        return Err(ax_error(error, "raising the window"));
    }
    // A window that cannot be main (a panel) is still raised.
    if settable(element, "AXMain") {
        let _ = set(element, "AXMain", CFBoolean::new(true));
    }
    Ok(())
}

/// The window `id` as it is now, on the screen or not.
fn find(id: u32) -> Result<Option<Window>, Error> {
    let all = screen::windows(WindowScope::All, super::screen_recording())?;
    Ok(all.into_iter().find(|w| w.id == id))
}

/// The button of the window `element` that the attribute `name` names.
fn button_of(element: &AXUIElement, name: &str) -> Option<CFRetained<AXUIElement>> {
    attribute(element, name).ok()?.downcast().ok()
}

/// Where the title bar of window `id` has the button that does `act`.
pub(super) fn button(id: u32, act: &WindowAct) -> Result<Option<Rect>, Error> {
    let name = match act {
        WindowAct::Close => "AXCloseButton",
        WindowAct::Minimize => "AXMinimizeButton",
        WindowAct::FullScreen(true) => "AXFullScreenButton",
        _ => return Ok(None),
    };
    let window = find(id)?.ok_or_else(|| not_found(format!("there is no window {id}")))?;
    let element = element_of(&window)?;
    Ok(button_of(&element, name).and_then(|button| frame_of(&button)))
}

/// Act on the window `id`; the window as it is after, `None` once closed.
pub(super) fn act(id: u32, act: &WindowAct) -> Result<Option<Window>, Error> {
    let window = find(id)?.ok_or_else(|| not_found(format!("there is no window {id}")))?;
    let element = element_of(&window)?;
    match act {
        WindowAct::Frame(frame) => place(&element, *frame)?,
        WindowAct::Minimize | WindowAct::Restore => {
            if !settable(&element, "AXMinimized") {
                return Err(refuse("the app does not let this window be minimised"));
            }
            set(
                &element,
                "AXMinimized",
                CFBoolean::new(*act == WindowAct::Minimize),
            )?;
        }
        WindowAct::Raise => raise(&element, window.pid)?,
        WindowAct::FullScreen(on) => {
            if !settable(&element, "AXFullScreen") {
                return Err(refuse("this window has no full-screen space"));
            }
            set(&element, "AXFullScreen", CFBoolean::new(*on))?;
        }
        WindowAct::Close => {
            let button = button_of(&element, "AXCloseButton")
                .ok_or_else(|| refuse("this window has no close button"))?;
            let press = CFString::from_str("AXPress");
            // SAFETY: a live element and an action name.
            let error = unsafe { button.perform_action(&press) };
            if error != AXError::Success {
                return Err(ax_error(error, "pressing the window's close button"));
            }
            return Ok(None);
        }
    }
    find(id)
}

trait SizeRect {
    fn size_rect(self) -> Rect;
}

impl SizeRect for Rect {
    /// The size alone, at the origin.
    fn size_rect(self) -> Rect {
        Rect::new(0.0, 0.0, self.width, self.height)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_owned_by_this_process_is_refused_before_ax_lookup() {
        let window = Window {
            id: 1,
            pid: i32::try_from(std::process::id()).unwrap(),
            app: String::new(),
            bundle_id: None,
            title: None,
            bounds: Rect::default(),
            layer: 0,
            on_screen: true,
            alpha: 1.0,
        };
        let error = element_of(&window).unwrap_err();
        assert_eq!(error.code, ErrorCode::PermissionDenied);
        assert!(error.message.contains("other apps"), "{error:?}");
    }
}
