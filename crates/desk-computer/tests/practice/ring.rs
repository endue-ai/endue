//! What stands over the practice window: a window that lets every press through, as the desk's own
//! ring round what Eris presses does (ADR 0785). It is first in the list of windows wherever a check
//! acts, and never the one that is pressed.

#[cfg(target_os = "macos")]
pub use mac::over;
#[cfg(target_os = "linux")]
pub use x11::over;

#[cfg(target_os = "linux")]
mod x11 {
    use x11rb::connection::Connection as _;
    use x11rb::protocol::shape::{ConnectionExt as _, SK, SO};
    use x11rb::protocol::xproto::{
        AtomEnum, ClipOrdering, ConnectionExt as _, CreateWindowAux, PropMode, Window, WindowClass,
    };
    use x11rb::rust_connection::RustConnection;
    use x11rb::wrapper::ConnectionExt as _;

    use super::super::seen::{HEIGHT, WIDTH};
    use super::super::x11::{Answer, atom};

    /// A ring over a practice window at `at`. It is of whoever started the window, as the desk's is
    /// of the desk, and draws nothing: this display mixes no windows.
    pub fn over(conn: &RustConnection, at: (i16, i16)) -> Answer<Window> {
        let ring = conn.generate_id()?;
        let (width, height) = (WIDTH.unsigned_abs(), HEIGHT.unsigned_abs());
        conn.create_window(
            0,
            ring,
            conn.setup().roots[0].root,
            at.0,
            at.1,
            width,
            height,
            0,
            WindowClass::INPUT_ONLY,
            x11rb::COPY_FROM_PARENT,
            &CreateWindowAux::new(),
        )?;
        let order = ClipOrdering::UNSORTED;
        conn.shape_rectangles(SO::SET, SK::INPUT, order, ring, 0, 0, &[])?;
        let (owner, pid) = (
            atom(conn, "_NET_WM_PID")?,
            [std::os::unix::process::parent_id()],
        );
        conn.change_property32(PropMode::REPLACE, ring, owner, AtomEnum::CARDINAL, &pid)?;
        conn.map_window(ring)?;
        Ok(ring)
    }
}

#[cfg(target_os = "macos")]
mod mac {
    // An initialiser of AppKit's; it says why it holds.
    #![allow(unsafe_code)]

    use objc2::rc::Retained;
    use objc2::{MainThreadMarker, MainThreadOnly as _};
    use objc2_app_kit::{
        NSBackingStoreType, NSColor, NSStatusWindowLevel, NSWindow, NSWindowStyleMask,
    };

    /// A ring over `window`, made as the desk's own is.
    pub fn over(window: &NSWindow, mtm: MainThreadMarker) -> Retained<NSWindow> {
        // SAFETY: an ordinary window with no title; whoever asked keeps it, and it does not release
        // itself when closed.
        let ring = unsafe {
            let ring = NSWindow::initWithContentRect_styleMask_backing_defer(
                NSWindow::alloc(mtm),
                window.frame(),
                NSWindowStyleMask::Borderless,
                NSBackingStoreType::Buffered,
                false,
            );
            ring.setReleasedWhenClosed(false);
            ring
        };
        ring.setOpaque(false);
        ring.setBackgroundColor(Some(&NSColor::clearColor()));
        ring.setIgnoresMouseEvents(true);
        ring.setLevel(NSStatusWindowLevel);
        ring.orderFrontRegardless();
        ring
    }
}
