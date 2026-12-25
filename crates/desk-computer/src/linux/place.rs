//! Frames onto the screen on X11 (`frames`): which top-level windows of an app its toolkit
//! placed at the origin, and where the window manager really put them.

use std::collections::HashMap;

use super::session::Session;
use super::{Linux, frames};
use crate::Point;
use crate::ax::{Element, ElementRef};

impl Linux {
    /// On X11, where each top-level window of `pid` (by its index) really is, for those whose
    /// toolkit gave frames relative to the window (`frames`).
    pub(super) fn offsets(&self, pid: i32, windows: &[u32]) -> HashMap<u32, Point> {
        let mut offsets = HashMap::new();
        if self.session != Session::X11 || windows.is_empty() {
            return offsets;
        }
        let (Ok(x11), Ok(a11y)) = (self.x11(), self.a11y()) else {
            return offsets;
        };
        let placed = x11.bounds_of(pid);
        for &index in windows {
            let frame = a11y
                .element(&ElementRef::new(pid, vec![index]))
                .ok()
                .and_then(|window| window.frame);
            if let Some(by) = frame.and_then(|frame| frames::window_offset(frame, &placed)) {
                offsets.insert(index, by);
            }
        }
        offsets
    }

    /// Move the frames of `elements` of `pid` onto the screen (X11 only).
    pub(super) fn place<'a>(&self, pid: i32, elements: impl IntoIterator<Item = &'a mut Element>) {
        let mut elements: Vec<&mut Element> = elements.into_iter().collect();
        let mut windows: Vec<u32> = elements
            .iter()
            .filter_map(|e| e.path.first().copied())
            .collect();
        windows.sort_unstable();
        windows.dedup();
        let offsets = self.offsets(pid, &windows);
        for element in &mut elements {
            if let Some(by) = element.path.first().and_then(|i| offsets.get(i)) {
                frames::shift(element, *by);
            }
        }
    }
}
