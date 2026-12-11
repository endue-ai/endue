//! Displays (EnumDisplayMonitors) and top-level windows (EnumWindows, front to back), in physical
//! pixels. Neither needs a permission, and window titles are open to every process.
#![allow(unsafe_code)]

use std::collections::HashMap;

use ::windows::Win32::Foundation::{HWND, LPARAM, RECT};
use ::windows::Win32::Graphics::Dwm::{
    DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute,
};
use ::windows::Win32::Graphics::Gdi::{
    EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO, MONITORINFOEXW,
};
use ::windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GW_OWNER, GWL_EXSTYLE, GetLayeredWindowAttributes, GetSystemMetrics, GetWindow,
    GetWindowLongW, GetWindowRect, GetWindowTextW, IsIconic, IsWindowVisible, LWA_ALPHA,
    MONITORINFOF_PRIMARY, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN,
    SM_YVIRTUALSCREEN, WS_EX_LAYERED, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
};
use ::windows::core::BOOL;

use super::{coords, process};
use crate::screen::{Display, Window, WindowScope};
use crate::{Error, ErrorCode, Rect};

/// A `kCGFloatingWindowLevel`-like layer for always-on-top windows; others are 0.
const TOPMOST_LAYER: i32 = 3;

pub(super) fn rect(rect: RECT) -> Rect {
    Rect::new(
        f64::from(rect.left),
        f64::from(rect.top),
        f64::from(rect.right - rect.left),
        f64::from(rect.bottom - rect.top),
    )
}

/// The virtual screen: every monitor's area together.
pub(super) fn virtual_screen() -> Rect {
    // SAFETY: plain metrics.
    unsafe {
        Rect::new(
            f64::from(GetSystemMetrics(SM_XVIRTUALSCREEN)),
            f64::from(GetSystemMetrics(SM_YVIRTUALSCREEN)),
            f64::from(GetSystemMetrics(SM_CXVIRTUALSCREEN)),
            f64::from(GetSystemMetrics(SM_CYVIRTUALSCREEN)),
        )
    }
}

unsafe extern "system" fn monitor(handle: HMONITOR, _: HDC, _: *mut RECT, data: LPARAM) -> BOOL {
    // SAFETY: `data` is the `Vec` `displays` passed, alive for the enumeration.
    let found = unsafe {
        &mut *std::ptr::with_exposed_provenance_mut::<Vec<HMONITOR>>(data.0.cast_unsigned())
    };
    found.push(handle);
    BOOL(1)
}

pub(super) fn displays() -> Result<Vec<Display>, Error> {
    let mut handles: Vec<HMONITOR> = Vec::new();
    // SAFETY: the callback only pushes into `handles`, which outlives the call.
    let ok = unsafe {
        EnumDisplayMonitors(
            None,
            None,
            Some(monitor),
            LPARAM(
                std::ptr::from_mut(&mut handles)
                    .expose_provenance()
                    .cast_signed(),
            ),
        )
    };
    if !ok.as_bool() {
        return Err(Error::new(
            ErrorCode::IoError,
            "Windows did not list the displays",
        ));
    }
    let mut displays: Vec<Display> = handles
        .into_iter()
        .enumerate()
        .filter_map(|(index, handle)| {
            let mut info = MONITORINFOEXW::default();
            info.monitorInfo.cbSize = coords::byte_size::<MONITORINFOEXW>();
            // SAFETY: a monitor handle from the enumeration and an EX structure sized as such.
            let ok = unsafe {
                GetMonitorInfoW(handle, &mut info as *mut MONITORINFOEXW as *mut MONITORINFO)
            };
            ok.as_bool().then(|| {
                let end = info.szDevice.iter().position(|&u| u == 0).unwrap_or(32);
                let device = String::from_utf16_lossy(&info.szDevice[..end]);
                Display {
                    id: coords::display_number(&device)
                        .unwrap_or_else(|| u32::try_from(index + 1).unwrap_or(u32::MAX)),
                    bounds: rect(info.monitorInfo.rcMonitor),
                    // Without the taskbar and the bars docked to the edges.
                    work: rect(info.monitorInfo.rcWork),
                    scale: 1.0,
                    main: info.monitorInfo.dwFlags & MONITORINFOF_PRIMARY != 0,
                    builtin: false,
                }
            })
        })
        .collect();
    displays.sort_by_key(|d| (!d.main, d.id));
    Ok(displays)
}

/// One top-level window as the window manager sees it.
pub(super) struct Top {
    pub hwnd: HWND,
    pub pid: i32,
    pub minimized: bool,
    /// Hidden by DWM: on another virtual desktop, or a suspended store app's frame.
    pub cloaked: bool,
    /// Owned by another window (a dialog, a palette).
    pub owned: bool,
    pub tool: bool,
    pub topmost: bool,
    pub alpha: f64,
}

impl Top {
    pub(super) fn on_screen(&self) -> bool {
        !self.minimized && !self.cloaked
    }

    /// A window the taskbar shows: unowned, not a tool window, not cloaked.
    pub(super) fn main(&self) -> bool {
        !self.owned && !self.tool && !self.cloaked
    }

    pub(super) fn id(&self) -> u32 {
        id(self.hwnd)
    }
}

/// A window handle as a `Window::id`: handles are 32-bit values on 64-bit Windows too.
pub(super) fn id(hwnd: HWND) -> u32 {
    u32::try_from(hwnd.0.addr() & 0xFFFF_FFFF).unwrap_or(0)
}

unsafe extern "system" fn window(hwnd: HWND, data: LPARAM) -> BOOL {
    // SAFETY: `data` is the `Vec` `top_level` passed, alive for the enumeration.
    let found =
        unsafe { &mut *std::ptr::with_exposed_provenance_mut::<Vec<HWND>>(data.0.cast_unsigned()) };
    found.push(hwnd);
    BOOL(1)
}

/// The visible top-level windows, front to back; minimized and cloaked ones included.
pub(super) fn top_level() -> Vec<Top> {
    let mut handles: Vec<HWND> = Vec::new();
    // SAFETY: the callback only pushes into `handles`, which outlives the call.
    let _ = unsafe {
        EnumWindows(
            Some(window),
            LPARAM(
                std::ptr::from_mut(&mut handles)
                    .expose_provenance()
                    .cast_signed(),
            ),
        )
    };
    handles.into_iter().filter_map(describe).collect()
}

fn describe(hwnd: HWND) -> Option<Top> {
    // SAFETY: each call reads one attribute of a window handle; a stale handle answers 0 or fails.
    unsafe {
        if !IsWindowVisible(hwnd).as_bool() {
            return None;
        }
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE).cast_unsigned();
        let mut cloaked = 0u32;
        let _ = DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            (&mut cloaked as *mut u32).cast(),
            coords::byte_size::<u32>(),
        );
        let mut alpha = 255u8;
        if ex & WS_EX_LAYERED.0 != 0 {
            let mut flags = Default::default();
            let read = GetLayeredWindowAttributes(hwnd, None, Some(&mut alpha), Some(&mut flags));
            if read.is_err() || flags & LWA_ALPHA != LWA_ALPHA {
                alpha = 255;
            }
        }
        Some(Top {
            hwnd,
            pid: process::of_window(hwnd),
            minimized: IsIconic(hwnd).as_bool(),
            cloaked: cloaked != 0,
            owned: GetWindow(hwnd, GW_OWNER).is_ok_and(|owner| !owner.is_invalid()),
            tool: ex & WS_EX_TOOLWINDOW.0 != 0,
            topmost: ex & WS_EX_TOPMOST.0 != 0,
            alpha: f64::from(alpha) / 255.0,
        })
    }
}

/// The window's frame as drawn, without the invisible resize borders.
pub(super) fn bounds(hwnd: HWND) -> Rect {
    let mut frame = RECT::default();
    // SAFETY: a RECT-sized out-pointer for the attribute that is a RECT.
    let drawn = unsafe {
        DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            (&mut frame as *mut RECT).cast(),
            coords::byte_size::<RECT>(),
        )
    };
    if drawn.is_err() {
        // SAFETY: a valid out-pointer.
        let _ = unsafe { GetWindowRect(hwnd, &mut frame) };
    }
    rect(frame)
}

pub(super) fn title(hwnd: HWND) -> Option<String> {
    let mut buffer = [0u16; 512];
    // SAFETY: the call writes at most the buffer's length.
    let length = unsafe { GetWindowTextW(hwnd, &mut buffer) };
    let length = usize::try_from(length).ok()?.min(buffer.len());
    Some(String::from_utf16_lossy(&buffer[..length])).filter(|t| !t.is_empty())
}

/// The windows front to back: on screen ones, or with `All` minimized and cloaked ones too.
pub(super) fn windows(scope: WindowScope) -> Vec<Window> {
    let mut programs: HashMap<i32, Option<String>> = HashMap::new();
    top_level()
        .into_iter()
        .filter(|top| scope == WindowScope::All || top.on_screen())
        .map(|top| {
            let image = programs
                .entry(top.pid)
                .or_insert_with(|| process::image(top.pid))
                .clone();
            Window {
                id: top.id(),
                pid: top.pid,
                app: image
                    .as_deref()
                    .map(process::display_name)
                    .unwrap_or_default(),
                bundle_id: image.as_deref().and_then(process::file_name),
                title: title(top.hwnd),
                bounds: bounds(top.hwnd),
                layer: if top.topmost { TOPMOST_LAYER } else { 0 },
                on_screen: top.on_screen(),
                alpha: top.alpha,
            }
        })
        .collect()
}

/// The top-level window with `id`, if it is still there.
pub(super) fn find(id: u32) -> Option<Top> {
    top_level().into_iter().find(|top| top.id() == id)
}
