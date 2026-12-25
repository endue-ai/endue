//! Synthesized input through CGEvent, posted at the HID tap as if from a device. Every event is
//! marked with `DESK_MARK` in `kCGEventSourceUserData`, so a later event tap can tell the desk's
//! input from the person's.

use std::sync::Mutex;

use objc2_core_foundation::{CFRetained, CGPoint};
use objc2_core_graphics::{
    CGEvent, CGEventField, CGEventFlags, CGEventSource, CGEventSourceStateID, CGEventTapLocation,
    CGEventType, CGMouseButton, CGScrollEventUnit,
};

use crate::input::{Button, Event};
use crate::keys::{Key, Modifiers, mac_code};
use crate::{Error, ErrorCode, Point, invalid};

/// `desk` in ASCII, in every event's source user data.
pub(crate) const DESK_MARK: i64 = 0x6465_736B;

pub(super) fn point(point: Point) -> CGPoint {
    CGPoint::new(point.x, point.y)
}

pub(super) fn flags(modifiers: Modifiers) -> CGEventFlags {
    let mut flags = CGEventFlags::empty();
    for (held, flag) in [
        (modifiers.command, CGEventFlags::MaskCommand),
        (modifiers.shift, CGEventFlags::MaskShift),
        (modifiers.option, CGEventFlags::MaskAlternate),
        (modifiers.control, CGEventFlags::MaskControl),
        (modifiers.function, CGEventFlags::MaskSecondaryFn),
    ] {
        if held {
            flags |= flag;
        }
    }
    flags
}

fn mouse_type(button: Button, kind: usize) -> (CGEventType, CGMouseButton) {
    // `kind`: 0 down, 1 up, 2 dragged.
    let (types, cg) = match button {
        Button::Left => (
            [
                CGEventType::LeftMouseDown,
                CGEventType::LeftMouseUp,
                CGEventType::LeftMouseDragged,
            ],
            CGMouseButton::Left,
        ),
        Button::Right => (
            [
                CGEventType::RightMouseDown,
                CGEventType::RightMouseUp,
                CGEventType::RightMouseDragged,
            ],
            CGMouseButton::Right,
        ),
        Button::Middle => (
            [
                CGEventType::OtherMouseDown,
                CGEventType::OtherMouseUp,
                CGEventType::OtherMouseDragged,
            ],
            CGMouseButton::Center,
        ),
    };
    (types[kind], cg)
}

/// The key to press for `key` with `held`, and the modifiers it takes: a character's key is where
/// the layout in use types it (ADR 0899), which may need Shift; without an answer from the system,
/// where the US layout has it.
fn key_code(key: Key, held: Modifiers) -> Result<(u16, Modifiers), Error> {
    if let Key::Char(c) = key
        && let Some((code, shift)) = super::layout::press(c, held.shift)
    {
        return Ok((code, held.with(Key::Shift, held.shift || shift)));
    }
    let code = mac_code(key).ok_or_else(|| invalid(format!("{key:?} has no key on the US layout")));
    Ok((code?, held))
}

/// The modifiers the desk holds down now, from the keys it posted: a click made while it holds
/// Command says so itself, since the window server may not have taken the key in yet.
static HELD: Mutex<Option<Modifiers>> = Mutex::new(None);

fn hold(held: Modifiers) {
    let held = Some(held).filter(|held| !held.is_empty());
    *HELD.lock().unwrap_or_else(|e| e.into_inner()) = held;
}

fn failed() -> Error {
    Error::new(
        ErrorCode::IoError,
        "CoreGraphics did not create the input event",
    )
}

pub(super) fn pointer_position() -> Result<Point, Error> {
    let event = CGEvent::new(None).ok_or_else(failed)?;
    let location = CGEvent::location(Some(&event));
    Ok(Point::new(location.x, location.y))
}

/// How long ago the last keyboard, pointer or wheel input reached the window server, the desk's
/// own posted input included (ADR 0784). Needs no permission.
pub(super) fn input_age() -> Result<std::time::Duration, Error> {
    // kCGAnyInputEventType is ~0.
    age(CGEventType(u32::MAX))
}

/// How long ago a key was last pressed, the desk's own posted keys included (ADR 1015).
pub(super) fn typed_age() -> Result<std::time::Duration, Error> {
    age(CGEventType::KeyDown)
}

fn age(kind: CGEventType) -> Result<std::time::Duration, Error> {
    let seconds =
        CGEventSource::seconds_since_last_event_type(CGEventSourceStateID::HIDSystemState, kind);
    if !seconds.is_finite() || seconds < 0.0 {
        return Err(Error::new(
            ErrorCode::IoError,
            "macOS did not say when input last came",
        ));
    }
    Ok(std::time::Duration::from_secs_f64(seconds))
}

/// How many left-button presses reached the window server since it started, the desk's own
/// posted ones included (ADR 0851). A count of one event type, like `input_age`'s time: it says
/// nothing of where or of any key, and needs no permission (no event tap, no Input Monitoring).
pub(super) fn presses() -> u64 {
    let count = CGEventSource::counter_for_event_type(
        CGEventSourceStateID::HIDSystemState,
        CGEventType::LeftMouseDown,
    );
    u64::from(count)
}

/// Whether a button of the pointer is down now, whoever holds it.
pub(super) fn pressing() -> bool {
    [
        CGMouseButton::Left,
        CGMouseButton::Right,
        CGMouseButton::Center,
    ]
    .into_iter()
    .any(|button| CGEventSource::button_state(CGEventSourceStateID::HIDSystemState, button))
}

/// The CGEvents of one event: one for the mouse and keys, a press and a release for text.
pub(super) fn build(
    event: &Event,
    source: Option<&CGEventSource>,
) -> Result<Vec<CFRetained<CGEvent>>, Error> {
    let held = *HELD.lock().unwrap_or_else(|e| e.into_inner());
    let mouse = |kind: CGEventType, at: Point, button: CGMouseButton| {
        let event = CGEvent::new_mouse_event(source, kind, point(at), button).ok_or_else(failed)?;
        if let Some(held) = held {
            CGEvent::set_flags(Some(&*event), flags(held));
        }
        Ok::<_, Error>(event)
    };
    Ok(match event {
        Event::Move { to } => vec![mouse(CGEventType::MouseMoved, *to, CGMouseButton::Left)?],
        Event::Down { at, button, clicks } | Event::Up { at, button, clicks } => {
            let kind = usize::from(matches!(event, Event::Up { .. }));
            let (kind, cg) = mouse_type(*button, kind);
            let event = mouse(kind, *at, cg)?;
            CGEvent::set_integer_value_field(
                Some(&*event),
                CGEventField::MouseEventClickState,
                i64::from(*clicks),
            );
            vec![event]
        }
        Event::Drag { to, button } => {
            let (kind, cg) = mouse_type(*button, 2);
            vec![mouse(kind, *to, cg)?]
        }
        // CG's wheel 1 is vertical and positive up, wheel 2 horizontal and positive left.
        Event::Scroll { dx, dy } => vec![
            CGEvent::new_scroll_wheel_event2(source, CGScrollEventUnit::Line, 2, -dy, -dx, 0)
                .ok_or_else(failed)?,
        ],
        Event::KeyDown { key, modifiers } | Event::KeyUp { key, modifiers } => {
            let down = matches!(event, Event::KeyDown { .. });
            let (code, modifiers) = key_code(*key, *modifiers)?;
            let event = CGEvent::new_keyboard_event(source, code, down).ok_or_else(failed)?;
            CGEvent::set_flags(Some(&*event), flags(modifiers));
            vec![event]
        }
        Event::Text { text } => {
            let units: Vec<u16> = text.encode_utf16().collect();
            let mut pair = Vec::with_capacity(2);
            for down in [true, false] {
                let event = CGEvent::new_keyboard_event(source, 0, down).ok_or_else(failed)?;
                CGEvent::set_flags(Some(&*event), CGEventFlags::empty());
                // SAFETY: `units` holds `units.len()` UTF-16 code units for the call.
                unsafe {
                    CGEvent::keyboard_set_unicode_string(
                        Some(&*event),
                        units.len() as _,
                        units.as_ptr(),
                    );
                }
                pair.push(event);
            }
            pair
        }
    })
}

/// Post one event at the HID tap; a key, once the app the person has in front has the keys.
pub(super) fn post(event: &Event) -> Result<(), Error> {
    if matches!(event, Event::KeyDown { .. } | Event::Text { .. }) {
        super::forward::keys_to_front()?;
    }
    let source = CGEventSource::new(CGEventSourceStateID::HIDSystemState);
    for cg in build(event, source.as_deref())? {
        CGEvent::set_integer_value_field(Some(&*cg), CGEventField::EventSourceUserData, DESK_MARK);
        CGEvent::post(CGEventTapLocation::HIDEventTap, Some(&*cg));
    }
    if let Event::KeyDown { key, modifiers } | Event::KeyUp { key, modifiers } = event
        && Modifiers::default().with(*key, true) != Modifiers::default()
    {
        hold(*modifiers);
    }
    Ok(())
}
