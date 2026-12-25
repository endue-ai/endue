//! Synthesized input through SendInput. The pointer moves in absolute coordinates over the
//! virtual screen; keys are virtual keys; text is `KEYEVENTF_UNICODE` strokes, which reach the
//! focused window as characters past the keyboard layout and any input method. Every input carries
//! `DESK_MARK` in `dwExtraInfo`, so a hook can tell the desk's input from the person's.
//!
//! SendInput into a window above the desk's integrity level is dropped without an error, so each
//! event first checks the process that would receive it: the window under the pointer for the
//! mouse, the foreground window for keys and text.
#![allow(unsafe_code)]

use ::windows::Win32::Foundation::{HWND, POINT};
use ::windows::Win32::System::SystemInformation::GetTickCount;
use ::windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, GetLastInputInfo, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE,
    KEYBD_EVENT_FLAGS, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE,
    LASTINPUTINFO, MAPVK_VK_TO_VSC, MOUSE_EVENT_FLAGS, MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_HWHEEL,
    MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP,
    MOUSEEVENTF_MOVE, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_VIRTUALDESK,
    MOUSEEVENTF_WHEEL, MOUSEINPUT, MapVirtualKeyW, SendInput, VIRTUAL_KEY, VK_LBUTTON, VK_MBUTTON,
    VK_RBUTTON,
};
use ::windows::Win32::UI::WindowsAndMessaging::{
    GA_ROOT, GetAncestor, GetCursorPos, GetForegroundWindow, WindowFromPoint,
};

use super::{coords, keymap, process, screen};
use crate::input::{Button, Event};
use crate::{Error, ErrorCode, Point, invalid};

/// `desk` in ASCII, in every input's `dwExtraInfo`.
const DESK_MARK: usize = 0x6465_736B;
/// One notch of a wheel.
const WHEEL_DELTA: i32 = 120;

pub(super) fn pointer_position() -> Result<Point, Error> {
    let mut at = POINT::default();
    // SAFETY: a valid out-pointer.
    unsafe { GetCursorPos(&mut at) }.map_err(|e| {
        Error::new(
            ErrorCode::IoError,
            format!("Windows did not say where the pointer is: {}", e.message()),
        )
    })?;
    Ok(Point::new(f64::from(at.x), f64::from(at.y)))
}

/// How long ago the last keyboard or mouse input reached this session, the desk's own SendInput
/// included (ADR 0784).
pub(super) fn input_age() -> Result<std::time::Duration, Error> {
    let failed = || {
        Error::new(
            ErrorCode::IoError,
            "Windows did not say when input last came",
        )
    };
    let size = u32::try_from(std::mem::size_of::<LASTINPUTINFO>()).map_err(|_| failed())?;
    let mut info = LASTINPUTINFO {
        cbSize: size,
        dwTime: 0,
    };
    // SAFETY: a valid out-pointer whose size is set.
    if !unsafe { GetLastInputInfo(&mut info) }.as_bool() {
        return Err(failed());
    }
    // SAFETY: no arguments; both counts are milliseconds since boot and wrap together.
    let now = unsafe { GetTickCount() };
    Ok(std::time::Duration::from_millis(u64::from(
        now.wrapping_sub(info.dwTime),
    )))
}

/// Whether a button of the pointer is down now, whoever holds it.
pub(super) fn pressing() -> bool {
    [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON].iter().any(|button| {
        // SAFETY: reads one key's state; the sign bit says it is down.
        unsafe { GetAsyncKeyState(i32::from(button.0)) < 0 }
    })
}

fn mouse(flags: MOUSE_EVENT_FLAGS, at: Option<Point>, data: i32) -> INPUT {
    let (mut dx, mut dy, mut flags) = (0, 0, flags);
    if let Some(at) = at {
        (dx, dy) = coords::absolute(at, screen::virtual_screen());
        flags |= MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;
    }
    INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx,
                dy,
                mouseData: data.cast_unsigned(),
                dwFlags: flags,
                time: 0,
                dwExtraInfo: DESK_MARK,
            },
        },
    }
}

fn key(vk: u16, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(vk),
                wScan: scan,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: DESK_MARK,
            },
        },
    }
}

fn buttons(button: Button) -> (MOUSE_EVENT_FLAGS, MOUSE_EVENT_FLAGS) {
    match button {
        Button::Left => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
        Button::Right => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
        Button::Middle => (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP),
    }
}

/// The inputs of one event. A double click is two presses in a row at one place; Windows counts
/// them itself, so `clicks` needs no field here.
fn build(event: &Event) -> Result<Vec<INPUT>, Error> {
    Ok(match event {
        Event::Move { to } | Event::Drag { to, .. } => {
            vec![mouse(MOUSE_EVENT_FLAGS(0), Some(*to), 0)]
        }
        Event::Down { at, button, .. } => vec![mouse(buttons(*button).0, Some(*at), 0)],
        Event::Up { at, button, .. } => vec![mouse(buttons(*button).1, Some(*at), 0)],
        // The wheel is positive away from the person (up); `dy` > 0 is down. HWHEEL is positive
        // to the right, as `dx` is.
        Event::Scroll { dx, dy } => {
            let mut inputs = Vec::new();
            if *dy != 0 {
                inputs.push(mouse(MOUSEEVENTF_WHEEL, None, -dy * WHEEL_DELTA));
            }
            if *dx != 0 {
                inputs.push(mouse(MOUSEEVENTF_HWHEEL, None, dx * WHEEL_DELTA));
            }
            inputs
        }
        Event::KeyDown { key: k, .. } | Event::KeyUp { key: k, .. } => {
            let vk = keymap::virtual_key(*k)
                .ok_or_else(|| invalid(format!("{k:?} has no key on Windows")))?;
            let mut flags = KEYBD_EVENT_FLAGS(0);
            if keymap::extended(vk) {
                flags |= KEYEVENTF_EXTENDEDKEY;
            }
            if matches!(event, Event::KeyUp { .. }) {
                flags |= KEYEVENTF_KEYUP;
            }
            // SAFETY: a pure table lookup.
            let scan = u16::try_from(unsafe { MapVirtualKeyW(u32::from(vk), MAPVK_VK_TO_VSC) })
                .unwrap_or(0);
            vec![key(vk, scan, flags)]
        }
        Event::Text { text } => keymap::strokes(text)
            .into_iter()
            .map(|stroke| {
                let mut flags = KEYEVENTF_UNICODE;
                if !stroke.down {
                    flags |= KEYEVENTF_KEYUP;
                }
                key(0, stroke.unit, flags)
            })
            .collect(),
    })
}

/// The top-level window a press at `at` reaches: Windows itself passes over one that lets the mouse
/// through. Null for a point off every window.
pub(super) fn window_at(at: Point) -> HWND {
    let point = POINT {
        x: coords::whole(at.x),
        y: coords::whole(at.y),
    };
    // SAFETY: plain window queries.
    unsafe { GetAncestor(WindowFromPoint(point), GA_ROOT) }
}

/// The top-level window that would receive `event`.
fn receiver(event: &Event) -> HWND {
    let at = match event {
        Event::Move { to } | Event::Drag { to, .. } => Some(*to),
        Event::Down { at, .. } | Event::Up { at, .. } => Some(*at),
        Event::Scroll { .. } => pointer_position().ok(),
        _ => None,
    };
    match at {
        Some(at) => window_at(at),
        // SAFETY: a plain window query.
        None => unsafe { GetForegroundWindow() },
    }
}

/// Post one event, after checking the window that receives it may be driven.
pub(super) fn post(event: &Event) -> Result<(), Error> {
    let inputs = build(event)?;
    let target = receiver(event);
    if !target.is_invalid() {
        let pid = process::of_window(target);
        if pid != 0 {
            process::may_drive(pid, "synthesized input")?;
        }
    }
    let size = i32::try_from(size_of::<INPUT>()).unwrap_or(i32::MAX);
    // SAFETY: a slice of initialized INPUTs and their size.
    let sent = unsafe { SendInput(&inputs, size) };
    if coords::count(sent) != inputs.len() {
        return Err(Error::new(
            ErrorCode::IoError,
            format!(
                "Windows took {sent} of {} inputs; another desktop (a UAC prompt, the lock screen) may have the input",
                inputs.len()
            ),
        ));
    }
    Ok(())
}
