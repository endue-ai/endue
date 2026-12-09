//! Which of the desk's windows show. A headless desk (`DESK_COMPOSITOR_HEADLESS`: the gates' and the
//! checks') puts none on the machine's screen and takes no focus there; it keeps which would show.
//! Call on the event loop's thread.

use std::cell::RefCell;
use std::collections::HashSet;

use winit::event_loop::ActiveEventLoop;
use winit::window::{Window, WindowAttributes, WindowId};

use crate::compositor_window::headless;

thread_local! {
    /// The windows of a headless desk that would show.
    static SHOWN: RefCell<HashSet<WindowId>> = RefCell::default();
}

/// Make a window, shown if `attributes` say so.
pub fn open(
    event_loop: &ActiveEventLoop,
    mut attributes: WindowAttributes,
) -> Result<Window, String> {
    let shows = attributes.visible;
    attributes.visible &= !headless();
    let window = event_loop
        .create_window(attributes)
        .map_err(|why| format!("no window ({why})"))?;
    if shows && headless() {
        show(&window, true);
    }
    Ok(window)
}

/// Show `window`, or hide it.
pub fn show(window: &Window, shows: bool) {
    if !headless() {
        window.set_visible(shows);
        return;
    }
    SHOWN.with_borrow_mut(|shown| {
        if shows {
            shown.insert(window.id());
        } else {
            shown.remove(&window.id());
        }
    });
}

/// Whether `window` shows; `None` where the OS does not say.
pub fn shows(window: &Window) -> Option<bool> {
    if !headless() {
        return window.is_visible();
    }
    Some(SHOWN.with_borrow(|shown| shown.contains(&window.id())))
}

/// Give `window` the machine's focus.
pub fn focus(window: &Window) {
    if !headless() {
        window.focus_window();
    }
}
