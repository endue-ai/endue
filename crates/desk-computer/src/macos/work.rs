//! Each display's work area: `NSScreen.visibleFrame`, the screen without the menu bar and the Dock,
//! turned from AppKit's coordinates (origin at the bottom left of the first screen, y up) into the
//! global points the rest of the crate uses (origin at the top left of the main display, y down).
//! AppKit answers screens on the main thread only: the read is sent there and waited for a short
//! while; a main thread that does not answer in time leaves each work area at its bounds.

use std::collections::HashMap;
use std::sync::mpsc;
use std::time::Duration;

use dispatch2::DispatchQueue;
use objc2::MainThreadMarker;
use objc2_app_kit::NSScreen;
use objc2_foundation::{NSNumber, NSString};

use crate::Rect;

/// How long a read waits for the main thread.
const WAIT: Duration = Duration::from_millis(500);

fn read(mtm: MainThreadMarker) -> HashMap<u32, Rect> {
    let screens = NSScreen::screens(mtm);
    let Some(first) = screens.firstObject() else {
        return HashMap::new();
    };
    let top = first.frame().size.height;
    let key = NSString::from_str("NSScreenNumber");
    screens
        .iter()
        .filter_map(|screen| {
            let number = screen.deviceDescription().objectForKey(&key)?;
            let id = number.downcast::<NSNumber>().ok()?.unsignedIntValue();
            let visible = screen.visibleFrame();
            let y = top - (visible.origin.y + visible.size.height);
            let area = Rect::new(visible.origin.x, y, visible.size.width, visible.size.height);
            Some((id, area))
        })
        .collect()
}

/// The work area of each display, by its `CGDirectDisplayID`; empty when AppKit did not answer.
pub(super) fn areas() -> HashMap<u32, Rect> {
    if let Some(mtm) = MainThreadMarker::new() {
        return read(mtm);
    }
    let (send, receive) = mpsc::channel();
    DispatchQueue::main().exec_async(move || {
        // SAFETY: a block the main queue runs is on the main thread.
        let mtm = unsafe { MainThreadMarker::new_unchecked() };
        let _ = send.send(read(mtm));
    });
    receive.recv_timeout(WAIT).unwrap_or_default()
}
