//! Display geometry for the shell (Tauri's `cursor_position`,
//! `monitor_from_point` and `work_area`, which winit has no call for): the display under the
//! pointer and its work area (the screen less the menu bar, the Dock, the taskbar or the panels) in
//! physical pixels of winit's global space.
//!
//! macOS asks AppKit for the pointer and the work area. Windows reads each display's work area
//! (`GetMonitorInfoW`'s `rcWork`). Linux on X11 clips the display to the current desktop's
//! `_NET_WORKAREA`; Wayland has no portable work area (each compositor keeps its panels to itself),
//! so there the whole display stays. Elsewhere than macOS the pointer's display is the primary one
//! (a documented gap until the compositor, #32).

use winit::monitor::MonitorHandle;
use winit::window::Window;

mod area;

pub use area::WorkArea;

/// The display under the pointer, else the primary one, else any.
pub fn cursor_monitor(window: &Window) -> Option<MonitorHandle> {
    let mut monitors = window.available_monitors();
    #[cfg(target_os = "macos")]
    if let Some((x, y)) = mac::pointer()
        && let Some(found) = window.available_monitors().find(|m| {
            let scale = m.scale_factor();
            let at = m.position().to_logical::<f64>(scale);
            let size = m.size().to_logical::<f64>(scale);
            x >= at.x && x < at.x + size.width && y >= at.y && y < at.y + size.height
        })
    {
        return Some(found);
    }
    window.primary_monitor().or_else(|| monitors.next())
}

/// The part of `monitor` windows may use, in physical pixels.
pub fn work_area(monitor: &MonitorHandle) -> WorkArea {
    let (origin, size) = (monitor.position(), monitor.size());
    let whole = WorkArea {
        x: origin.x,
        y: origin.y,
        width: size.width,
        height: size.height,
    };
    #[cfg(target_os = "macos")]
    if let Some(area) = mac::visible(monitor) {
        return area;
    }
    #[cfg(windows)]
    if let Some(area) = win::work(monitor) {
        return area;
    }
    #[cfg(target_os = "linux")]
    if let Some(desktop) = x11::workarea() {
        return area::clip(whole, desktop);
    }
    whole
}

/// Where the pointer is, in winit's global logical space (points from the top left of the primary
/// display). Only macOS says so, whichever app is in front.
pub fn pointer() -> Option<(f64, f64)> {
    #[cfg(target_os = "macos")]
    return mac::pointer();
    #[cfg(not(target_os = "macos"))]
    None
}

/// How wide the notch at the top of `monitor` is, in points; none where there is no notch, and
/// none elsewhere than macOS.
pub fn notch(monitor: &MonitorHandle) -> f64 {
    #[cfg(target_os = "macos")]
    if let Some(wide) = mac::notch(monitor) {
        return wide;
    }
    let _ = monitor;
    0.0
}

#[cfg(windows)]
mod win {
    use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, HMONITOR, MONITORINFO};
    use winit::monitor::MonitorHandle;
    use winit::platform::windows::MonitorHandleExtWindows;

    use super::WorkArea;

    /// `monitor`'s work area (less the taskbar and docked bars), in physical pixels: the shell is
    /// per-monitor DPI aware, as winit makes it.
    #[allow(unsafe_code)]
    pub fn work(monitor: &MonitorHandle) -> Option<WorkArea> {
        let handle = monitor.hmonitor() as HMONITOR;
        // SAFETY: an all-zero MONITORINFO with its size set is what the call fills.
        let mut info: MONITORINFO = unsafe { std::mem::zeroed() };
        info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        // SAFETY: `handle` names a display winit enumerated; `info` outlives the call.
        if unsafe { GetMonitorInfoW(handle, &mut info) } == 0 {
            return None;
        }
        let work = info.rcWork;
        Some(WorkArea {
            x: work.left,
            y: work.top,
            width: u32::try_from(work.right - work.left).ok()?,
            height: u32::try_from(work.bottom - work.top).ok()?,
        })
    }
}

#[cfg(target_os = "linux")]
mod x11 {
    use std::sync::{Mutex, OnceLock};

    use x11rb::connection::Connection;
    use x11rb::protocol::xproto::{AtomEnum, ConnectionExt as _, Window};
    use x11rb::rust_connection::RustConnection;

    use super::{WorkArea, area};

    /// The X server and its root window, once; `None` on Wayland or without a display.
    fn server() -> Option<&'static Mutex<(RustConnection, Window)>> {
        static SERVER: OnceLock<Option<Mutex<(RustConnection, Window)>>> = OnceLock::new();
        SERVER
            .get_or_init(|| {
                // winit takes Wayland when the session has it, and then X11's work area is not ours.
                if desk_env::named("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty()) {
                    return None;
                }
                let (conn, screen) = x11rb::connect(None).ok()?;
                let root = conn.setup().roots.get(screen)?.root;
                Some(Mutex::new((conn, root)))
            })
            .as_ref()
    }

    /// The current desktop's `_NET_WORKAREA`, in root window pixels (winit's physical pixels).
    pub fn workarea() -> Option<WorkArea> {
        let guard = server()?.lock().unwrap_or_else(|e| e.into_inner());
        let (conn, root) = (&guard.0, guard.1);
        let cardinals = |name: &str| -> Option<Vec<u32>> {
            let atom = conn
                .intern_atom(true, name.as_bytes())
                .ok()?
                .reply()
                .ok()?
                .atom;
            let reply = conn
                .get_property(false, root, atom, AtomEnum::CARDINAL, 0, 1024)
                .ok()?
                .reply()
                .ok()?;
            Some(reply.value32()?.collect())
        };
        let current = cardinals("_NET_CURRENT_DESKTOP")
            .and_then(|values| values.first().copied())
            .unwrap_or(0);
        area::net_workarea(&cardinals("_NET_WORKAREA")?, usize::try_from(current).ok()?)
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use objc2::rc::Retained;
    use objc2_app_kit::{NSEvent, NSScreen};
    use objc2_foundation::{MainThreadMarker, NSNumber, NSRect, NSString};
    use winit::monitor::MonitorHandle;
    use winit::platform::macos::MonitorHandleExtMacOS;

    use super::WorkArea;

    /// The primary screen's height in points: AppKit's y grows up from its bottom edge.
    fn primary_height(mtm: MainThreadMarker) -> Option<f64> {
        let screens = NSScreen::screens(mtm);
        let first = screens.firstObject()?;
        Some(first.frame().size.height)
    }

    /// The pointer in winit's global logical space (top-left origin, points).
    pub fn pointer() -> Option<(f64, f64)> {
        let mtm = MainThreadMarker::new()?;
        let at = NSEvent::mouseLocation();
        Some((at.x, primary_height(mtm)? - at.y))
    }

    /// AppKit's screen for `monitor`.
    fn screen(mtm: MainThreadMarker, monitor: &MonitorHandle) -> Option<Retained<NSScreen>> {
        let id = monitor.native_id();
        let key = NSString::from_str("NSScreenNumber");
        let screens = NSScreen::screens(mtm);
        screens.iter().find(|screen| {
            screen
                .deviceDescription()
                .objectForKey(&key)
                .and_then(|value| value.downcast::<NSNumber>().ok())
                .is_some_and(|number| number.unsignedIntValue() == id)
        })
    }

    /// The width of `monitor`'s notch in points: what its two top areas beside the camera housing
    /// leave of the screen. None on a screen whose top is all its own.
    pub fn notch(monitor: &MonitorHandle) -> Option<f64> {
        let mtm = MainThreadMarker::new()?;
        let screen = screen(mtm, monitor)?;
        if screen.safeAreaInsets().top <= 0.0 {
            return None;
        }
        let beside =
            screen.auxiliaryTopLeftArea().size.width + screen.auxiliaryTopRightArea().size.width;
        let wide = screen.frame().size.width - beside;
        (beside > 0.0 && wide > 0.0).then_some(wide)
    }

    /// `monitor`'s visible frame (less the menu bar and the Dock) in physical pixels.
    pub fn visible(monitor: &MonitorHandle) -> Option<WorkArea> {
        let mtm = MainThreadMarker::new()?;
        let screen = screen(mtm, monitor)?;
        let frame: NSRect = screen.visibleFrame();
        let scale = monitor.scale_factor();
        let top = primary_height(mtm)? - (frame.origin.y + frame.size.height);
        Some(WorkArea {
            x: (frame.origin.x * scale).round() as i32,
            y: (top * scale).round() as i32,
            width: (frame.size.width * scale).round() as u32,
            height: (frame.size.height * scale).round() as u32,
        })
    }
}
