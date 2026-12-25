//! Which windows let a press through, on X11 (ADR 0897): a window's input region, of the Shape
//! extension, is the part of it that takes presses. An overlay's is empty: what is pressed there is
//! the window behind it.

use x11rb::protocol::shape::{ConnectionExt as _, SK};
use x11rb::protocol::xproto::{Rectangle, Window as XWindow};

use super::x11::X11;
use crate::screen::{Window, WindowScope};
use crate::{Error, Point, Rect};

/// Above the normal windows, as an overlay stands on the other systems.
const OVERLAY: i32 = 1;

impl X11 {
    /// The parts of `window` that take presses, from its own corner; `None` when nothing says.
    fn takes(&self, window: XWindow) -> Option<Vec<Rectangle>> {
        let asked = self.conn.shape_get_rectangles(window, SK::INPUT).ok()?;
        Some(asked.reply().ok()?.rectangles)
    }

    /// 0 for a window that takes presses somewhere, `OVERLAY` for one that never does.
    pub(super) fn layer(&self, window: XWindow) -> i32 {
        let nowhere = self.takes(window).is_some_and(|parts| parts.is_empty());
        if nowhere { OVERLAY } else { 0 }
    }

    /// The window a press at `at` reaches.
    pub(crate) fn window_at(&self, at: Point) -> Result<Option<Window>, Error> {
        let takes = |window: &Window| {
            let inside = Point::new(at.x - window.bounds.x, at.y - window.bounds.y);
            let holds = |part: &Rectangle| {
                let (x, y) = (f64::from(part.x), f64::from(part.y));
                Rect::new(x, y, part.width.into(), part.height.into()).contains(inside)
            };
            (self.takes(window.id)).is_none_or(|parts| parts.iter().any(holds))
        };
        let windows = self.windows(WindowScope::OnScreen)?;
        let mut there = windows.into_iter().filter(|window| window.shows(at));
        Ok(there.find(takes))
    }
}
