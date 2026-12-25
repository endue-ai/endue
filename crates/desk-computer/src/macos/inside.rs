//! A mouse event handed to one window (ADR 1015). It goes to the app whose window it is, and says which
//! window it is for and where in it, as the window server says of what a hand does. The system's pointer
//! stays where it is, and the system counts no input.
//!
//! An app reads the place in its window from a part of the event that only `CGEventSetWindowLocation` sets,
//! a call of CoreGraphics that no header names. It is looked for once, when it is first needed. On a macOS
//! without it `posts_inside` says no, and every mouse act goes through the pointer.

use std::ffi::c_void;
use std::sync::OnceLock;

use objc2_core_foundation::CGPoint;
use objc2_core_graphics::{CGEvent, CGEventField, CGEventSource, CGEventSourceStateID};

use super::events::{DESK_MARK, build, flags, point};
use crate::input::{Button, Event};
use crate::inside::Inside;
use crate::{Error, ErrorCode};

type SetWindowLocation = unsafe extern "C" fn(*const CGEvent, CGPoint);

/// The number of the window an event is for. The window server fills it in; no header names it.
const WINDOW: CGEventField = CGEventField(51);
/// The subtype of what comes from a trackpad.
const TOUCH: i64 = 3;

fn set_window_location() -> Option<SetWindowLocation> {
    static FOUND: OnceLock<Option<SetWindowLocation>> = OnceLock::new();
    *FOUND.get_or_init(|| {
        let name = c"CGEventSetWindowLocation";
        // SAFETY: a C string, looked for among the libraries this program has.
        let found = unsafe { libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr()) };
        // SAFETY: null is `None`, and the call takes an event and a point wherever there is one.
        unsafe { std::mem::transmute::<*mut c_void, Option<SetWindowLocation>>(found) }
    })
}

pub(super) fn posts_inside() -> bool {
    set_window_location().is_some()
}

/// The number of the button an event is of; a move counts as the left one's.
fn number(event: &Event) -> i64 {
    match event {
        Event::Down { button, .. } | Event::Up { button, .. } | Event::Drag { button, .. } => {
            match button {
                Button::Left => 0,
                Button::Right => 1,
                Button::Middle => 2,
            }
        }
        _ => 0,
    }
}

pub(super) fn post(inside: &Inside, event: &Event) -> Result<(), Error> {
    let Some(set_window_location) = set_window_location() else {
        let why = "this macOS sends input through the pointer alone";
        return Err(Error::new(ErrorCode::Unsupported, why));
    };
    let window = i64::from(inside.window.id);
    let source = CGEventSource::new(CGEventSourceStateID::HIDSystemState);
    for cg in build(event, source.as_deref())? {
        let set = |field, value| CGEvent::set_integer_value_field(Some(&cg), field, value);
        CGEvent::set_location(Some(&cg), point(inside.at));
        CGEvent::set_flags(Some(&cg), flags(inside.held));
        set(CGEventField::EventSourceUserData, DESK_MARK);
        set(CGEventField::MouseEventWindowUnderMousePointer, window);
        set(
            CGEventField::MouseEventWindowUnderMousePointerThatCanHandleThisEvent,
            window,
        );
        set(WINDOW, window);
        if !matches!(event, Event::Scroll { .. }) {
            set(CGEventField::MouseEventSubtype, TOUCH);
            set(CGEventField::MouseEventButtonNumber, number(event));
        }
        // SAFETY: a live event, and the call has this type.
        unsafe { set_window_location(&*cg, point(inside.local())) };
        CGEvent::post_to_pid(inside.window.pid, Some(&cg));
    }
    Ok(())
}
