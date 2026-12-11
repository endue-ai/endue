//! Screenshots through GDI: the screen's device context for a display or a region (with
//! `CAPTUREBLT`, so layered windows show), and `PrintWindow` with `PW_RENDERFULLCONTENT` for one
//! window without what covers it. GDI needs no permission, draws no capture border and works on
//! every Windows 10 and 11, where Windows.Graphics.Capture would need a D3D device, an async
//! frame pool and, before Windows 11, a yellow border around what it captures (ADR 0490).
#![allow(unsafe_code)]

use ::windows::Win32::Foundation::{HWND, RECT};
use ::windows::Win32::Graphics::Gdi::{
    BI_RGB, BITMAPINFO, BITMAPINFOHEADER, CAPTUREBLT, CreateCompatibleDC, CreateDIBSection,
    DIB_RGB_COLORS, DeleteDC, DeleteObject, GetDC, HALFTONE, HBITMAP, HDC, HGDIOBJ, ReleaseDC,
    SRCCOPY, SelectObject, SetBrushOrgEx, SetStretchBltMode, StretchBlt,
};
use ::windows::Win32::Storage::Xps::{PRINT_WINDOW_FLAGS, PrintWindow};
use ::windows::Win32::UI::WindowsAndMessaging::{GetWindowRect, PW_RENDERFULLCONTENT};

use super::{coords, screen};
use crate::screen::{Capture, Screenshot, Target};
use crate::{Error, ErrorCode, Rect, invalid, not_found};

fn failed(what: &str) -> Error {
    Error::new(ErrorCode::IoError, format!("GDI: {what} failed"))
}

/// A memory device context drawing into a top-down 32-bit DIB we can read.
struct Canvas {
    dc: HDC,
    bitmap: HBITMAP,
    previous: HGDIOBJ,
    bits: *mut u8,
    width: u32,
    height: u32,
}

impl Canvas {
    fn new(like: HDC, width: u32, height: u32) -> Result<Self, Error> {
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: coords::byte_size::<BITMAPINFOHEADER>(),
                biWidth: i32::try_from(width).unwrap_or(i32::MAX),
                // Negative: rows top first.
                biHeight: -i32::try_from(height).unwrap_or(i32::MAX),
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        // SAFETY: a DC compatible with `like`, a DIB section selected into it, both released in
        // `drop`; `bits` points at the section's `width * height * 4` bytes while it lives.
        unsafe {
            let dc = CreateCompatibleDC(Some(like));
            if dc.is_invalid() {
                return Err(failed("a memory device context"));
            }
            let mut bits = std::ptr::null_mut();
            let bitmap = match CreateDIBSection(Some(dc), &info, DIB_RGB_COLORS, &mut bits, None, 0)
            {
                Ok(bitmap) if !bits.is_null() => bitmap,
                _ => {
                    let _ = DeleteDC(dc);
                    return Err(failed(&format!("a bitmap of {width}×{height}")));
                }
            };
            let previous = SelectObject(dc, bitmap.into());
            Ok(Self {
                dc,
                bitmap,
                previous,
                bits: bits.cast(),
                width,
                height,
            })
        }
    }

    /// Copy `source` from `from` into the whole canvas, scaled with halftoning.
    fn draw(&self, from: HDC, source: Rect) -> Result<(), Error> {
        // SAFETY: both DCs are live; the rectangles are within i32.
        let ok = unsafe {
            SetStretchBltMode(self.dc, HALFTONE);
            let _ = SetBrushOrgEx(self.dc, 0, 0, None);
            StretchBlt(
                self.dc,
                0,
                0,
                i32::try_from(self.width).unwrap_or(i32::MAX),
                i32::try_from(self.height).unwrap_or(i32::MAX),
                Some(from),
                coords::whole(source.x),
                coords::whole(source.y),
                coords::whole(source.width),
                coords::whole(source.height),
                SRCCOPY | CAPTUREBLT,
            )
        };
        if ok.as_bool() {
            Ok(())
        } else {
            Err(failed("copying the pixels"))
        }
    }

    fn rgba(&self) -> Vec<u8> {
        let length = coords::count(self.width) * coords::count(self.height) * 4;
        // SAFETY: the DIB section holds `length` bytes until `drop`.
        let bgra = unsafe { std::slice::from_raw_parts(self.bits, length) };
        coords::bgra_to_rgba(bgra, self.width, self.height, false)
    }
}

impl Drop for Canvas {
    fn drop(&mut self) {
        // SAFETY: undo `new` in reverse: put the old object back, then delete ours.
        unsafe {
            SelectObject(self.dc, self.previous);
            let _ = DeleteObject(self.bitmap.into());
            let _ = DeleteDC(self.dc);
        }
    }
}

/// The screen's device context, released on drop.
struct ScreenDc(HDC);

impl ScreenDc {
    fn get() -> Result<Self, Error> {
        // SAFETY: the DC of the whole virtual screen.
        let dc = unsafe { GetDC(None) };
        if dc.is_invalid() {
            return Err(failed("the screen's device context"));
        }
        Ok(Self(dc))
    }
}

impl Drop for ScreenDc {
    fn drop(&mut self) {
        // SAFETY: the DC `get` took.
        unsafe { ReleaseDC(None, self.0) };
    }
}

pub(super) fn screenshot(capture: &Capture) -> Result<Screenshot, Error> {
    let displays = screen::displays()?;
    let area = match capture.target {
        Target::MainDisplay => {
            let main = displays.iter().find(|d| d.main).or(displays.first());
            main.ok_or_else(|| not_found("there is no display"))?.bounds
        }
        Target::Display(id) => {
            displays
                .iter()
                .find(|d| d.id == id)
                .ok_or_else(|| not_found(format!("there is no active display {id}")))?
                .bounds
        }
        Target::Region(region) => {
            if !region.is_usable() {
                return Err(invalid(format!("{region} is not an area to capture")));
            }
            coords::clip(region, screen::virtual_screen())
                .ok_or_else(|| invalid(format!("{region} is outside every display")))?
        }
        Target::Window(id) => return window(capture, id),
    };
    let (width, height) = capture.pixels(area, 1.0)?;
    let screen = ScreenDc::get()?;
    let canvas = Canvas::new(screen.0, width, height)?;
    canvas.draw(screen.0, area)?;
    Screenshot::from_rgba(width, height, &canvas.rgba(), area)
}

/// One window as it draws itself, covered or not.
fn window(capture: &Capture, id: u32) -> Result<Screenshot, Error> {
    let top = screen::find(id).ok_or_else(|| not_found(format!("there is no window {id}")))?;
    if top.minimized {
        return Err(invalid(format!(
            "window {id} is minimized; bring its app forward first"
        )));
    }
    let bounds = screen::bounds(top.hwnd);
    let mut whole = RECT::default();
    // SAFETY: a valid out-pointer.
    unsafe { GetWindowRect(top.hwnd, &mut whole) }
        .map_err(|_| not_found(format!("there is no window {id}")))?;
    let whole = screen::rect(whole);
    if !whole.is_usable() || !bounds.is_usable() {
        return Err(invalid(format!("window {id} has no area to capture")));
    }
    let (width, height) = capture.pixels(bounds, 1.0)?;
    let screen = ScreenDc::get()?;
    let full = Canvas::new(
        screen.0,
        coords::size(whole.width),
        coords::size(whole.height),
    )?;
    if !print(top.hwnd, full.dc) {
        return Err(failed(&format!("drawing window {id}")));
    }
    // The drawn frame inside the whole window, which has invisible resize borders around it.
    let inside = Rect::new(
        bounds.x - whole.x,
        bounds.y - whole.y,
        bounds.width,
        bounds.height,
    );
    let canvas = Canvas::new(screen.0, width, height)?;
    canvas.draw(full.dc, inside)?;
    Screenshot::from_rgba(width, height, &canvas.rgba(), bounds)
}

fn print(hwnd: HWND, dc: HDC) -> bool {
    // SAFETY: a window and a DC whose bitmap is the window's size.
    unsafe { PrintWindow(hwnd, dc, PRINT_WINDOW_FLAGS(PW_RENDERFULLCONTENT)) }.as_bool()
}
