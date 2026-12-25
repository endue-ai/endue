//! Windows that float over every app (ADR 0120): the computer-use banner, the palette, Eris's
//! HUD (ADR 0604) and her marks over other apps (ADR 0635).
//! On macOS they join every Space (the banner also joins full-screen Spaces),
//! stay put in Mission Control, out of ⌘` cycling and out of the Window menu, and show without taking the focus
//! from the app in front (`orderFrontRegardless`), the AppKit parts winit has no option for. Elsewhere
//! winit's always-on-top level and a hidden taskbar entry are what there is.

use winit::window::{Window, WindowAttributes, WindowLevel};

/// How a floating window starts: no frame, on top, hidden, not focused, out of the taskbar.
pub fn attributes(title: &str, size: (f64, f64)) -> WindowAttributes {
    let attributes = Window::default_attributes()
        .with_title(title)
        .with_inner_size(winit::dpi::LogicalSize::new(size.0, size.1))
        .with_decorations(false)
        .with_resizable(false)
        .with_window_level(WindowLevel::AlwaysOnTop)
        .with_visible(false)
        .with_active(false);
    #[cfg(target_os = "windows")]
    let attributes = {
        use winit::platform::windows::WindowAttributesExtWindows;
        attributes.with_skip_taskbar(true)
    };
    attributes
}

/// Which Spaces a floating window joins on macOS.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Spaces {
    /// Every Space (the palette, as Tauri's `visible_on_all_workspaces`).
    All,
    /// Every Space and full-screen Space, fixed in Mission Control, out of window cycling.
    Over,
}

/// Make `window` join `spaces`. Call on the main thread.
pub fn join(window: &Window, spaces: Spaces) {
    #[cfg(target_os = "macos")]
    mac::join(window, spaces);
    let _ = (window, spaces);
}

/// Show `window` over the others without making it key or activating the desk.
pub fn show_quietly(window: &Window) {
    #[cfg(target_os = "macos")]
    if !crate::compositor_window::headless() && mac::order_front(window) {
        return;
    }
    crate::sight::show(window, true);
}

/// Ask the OS to leave `window` out of screen captures and sharing. Windows honours it; macOS
/// 15.4 and later still capture it through ScreenCaptureKit; Linux has nothing to ask.
pub fn keep_out_of_captures(window: &Window) {
    #[cfg(target_os = "macos")]
    mac::keep_out_of_captures(window);
    #[cfg(target_os = "windows")]
    windows::keep_out_of_captures(window);
    let _ = window;
}

/// Let every press and the pointer through `window` to what is under it (Eris's marks, ADR 0635):
/// winit's hit test off (macOS `ignoresMouseEvents`, Windows `WS_EX_TRANSPARENT`, an empty input
/// region elsewhere). On macOS it also stands over the menu bar, so numbers there show.
pub fn click_through(window: &Window) {
    if let Err(why) = window.set_cursor_hittest(false) {
        desk_boot::report::Channel::Shell
            .warn(format!("a floating window takes the pointer ({why})"))
            .say();
    }
    #[cfg(target_os = "macos")]
    mac::over_menu_bar(window);
}

/// A press on a floating window made the desk the app in front: give the focus back to the app
/// the person was in. Call on the main thread.
pub fn give_back_focus() {
    #[cfg(target_os = "macos")]
    mac::give_back_focus();
}

#[cfg(target_os = "windows")]
mod windows {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE,
    };
    use winit::window::Window;

    #[allow(unsafe_code)]
    pub fn keep_out_of_captures(window: &Window) {
        let Ok(handle) = window.window_handle() else {
            return;
        };
        let RawWindowHandle::Win32(handle) = handle.as_raw() else {
            return;
        };
        // SAFETY: winit's live top-level window; the call only sets its display affinity.
        unsafe {
            SetWindowDisplayAffinity(handle.hwnd.get() as _, WDA_EXCLUDEFROMCAPTURE);
        }
    }
}

#[cfg(target_os = "macos")]
pub(crate) mod mac {
    use objc2::rc::Retained;
    use objc2_app_kit::{
        NSApplication, NSView, NSWindow, NSWindowCollectionBehavior, NSWindowSharingType,
    };
    use objc2_foundation::MainThreadMarker;
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use winit::window::Window;

    use super::Spaces;

    /// The `NSWindow` around winit's view, on the main thread.
    #[allow(unsafe_code)]
    pub(crate) fn ns_window(window: &Window) -> Option<Retained<NSWindow>> {
        MainThreadMarker::new()?;
        let RawWindowHandle::AppKit(handle) = window.window_handle().ok()?.as_raw() else {
            return None;
        };
        let view = handle.ns_view.as_ptr().cast::<NSView>();
        // SAFETY: winit's handle is its live content view, and this runs on the main thread.
        let view = unsafe { view.as_ref() }?;
        view.window()
    }

    pub fn join(window: &Window, spaces: Spaces) {
        let Some(ns_window) = ns_window(window) else {
            return;
        };
        let mut behavior =
            ns_window.collectionBehavior() | NSWindowCollectionBehavior::CanJoinAllSpaces;
        if spaces == Spaces::Over {
            behavior |= NSWindowCollectionBehavior::FullScreenAuxiliary
                | NSWindowCollectionBehavior::Stationary
                | NSWindowCollectionBehavior::IgnoresCycle;
        }
        ns_window.setCollectionBehavior(behavior);
        // The Window menu lists the desk and its windows out of the canvas, not what floats (#235).
        ns_window.setExcludedFromWindowsMenu(true);
    }

    pub fn over_menu_bar(window: &Window) {
        if let Some(ns_window) = ns_window(window) {
            ns_window.setLevel(objc2_app_kit::NSStatusWindowLevel);
        }
    }

    pub fn keep_out_of_captures(window: &Window) {
        if let Some(ns_window) = ns_window(window) {
            ns_window.setSharingType(NSWindowSharingType::None);
        }
    }

    pub fn give_back_focus() {
        let app = MainThreadMarker::new().map(NSApplication::sharedApplication);
        if let Some(app) = app.filter(|app| app.isActive()) {
            app.deactivate();
        }
    }

    pub fn order_front(window: &Window) -> bool {
        let Some(ns_window) = ns_window(window) else {
            return false;
        };
        ns_window.orderFrontRegardless();
        true
    }
}
