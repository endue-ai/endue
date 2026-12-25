//! The layers wgpu puts in the window, on macOS (#896, ADR 0415). Each surface made for the window
//! adds one to its view's layer, over those there (`raw-window-metal`), and it stays there when the
//! surface goes: the window would keep one more, with its images, for each device made again. The
//! one of a lost device goes once the next shows a frame, so the last picture stays until then.

#[cfg(target_os = "macos")]
pub use mac::{clear, count};

#[cfg(not(target_os = "macos"))]
pub fn clear(_window: &winit::window::Window) {}

#[cfg(not(target_os = "macos"))]
pub fn count(_window: &winit::window::Window) -> Option<usize> {
    None
}

#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
pub mod mac {
    use std::ffi::CStr;

    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, NSObjectProtocol};
    use objc2_quartz_core::CALayer;
    use winit::window::Window;

    /// The class of the layers `raw-window-metal` adds. The view's own layer is never of it.
    const WGPU: &CStr = c"RawWindowMetalLayer";

    /// `window`'s own layer (on the main thread).
    fn root(window: &Window) -> Option<Retained<CALayer>> {
        crate::float::mac::ns_window(window)?.contentView()?.layer()
    }

    /// The layers of `class`, or of one made from it, right in `root`, the lowest first.
    fn of(root: &CALayer, class: &CStr) -> Vec<Retained<CALayer>> {
        let Some(class) = AnyClass::get(class) else {
            return Vec::new();
        };
        // SAFETY: a copy of the list, on the thread that changes it.
        let all = unsafe { root.sublayers() };
        let all = all.map(|all| all.to_vec()).unwrap_or_default();
        all.into_iter()
            .filter(|layer| layer.isKindOfClass(class))
            .collect()
    }

    /// Take the layers of `class` out of `root`, all but the one on top.
    pub fn keep_last(root: &CALayer, class: &CStr) {
        let mut layers = of(root, class);
        layers.pop();
        for layer in layers {
            layer.removeFromSuperlayer();
        }
    }

    /// Take out of `window` the layers of the surfaces before its last.
    pub fn clear(window: &Window) {
        if let Some(root) = root(window) {
            keep_last(&root, WGPU);
        }
    }

    /// How many `window` has, where it can be told.
    pub fn count(window: &Window) -> Option<usize> {
        root(window).map(|root| of(&root, WGPU).len())
    }
}
