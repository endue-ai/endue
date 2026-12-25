//! What an app's manifest asks of its window (`SurfaceWindow` in `specs/app/v0`, ADR 0226): the
//! size it first opens with, the smallest the person can make it, and whether the person can
//! resize it at all. The runtime hands them over with the app's surface (`Edit::Adopt`), so a
//! window of one app has them on the canvas; the shell reads the same manifest for the window
//! out of it. They are sizes of the app's page: on the canvas the window is its title bar and
//! border larger. Hints only: a place a profile or a session saved, a fill, a snap and tile size the
//! window as they always did, and a window follows the hints of the app the tab it shows shows.

use serde::{Deserialize, Serialize};

use crate::desk::Desk;
use crate::host::{BORDER, TITLE};
use crate::tiling::{PAGE, slot_place, slot_size};
use crate::types::{Placement, Rect, Size};

/// An app's window hints, as sizes of its page.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct WindowHints {
    /// The page the first time the window opens; `None`: the desk's (`tiling::PAGE`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<Size>,
    /// The smallest page; `None`: the desk's minimum.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<Size>,
    /// The person cannot resize the window by its edges.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub fixed: bool,
}

/// The window round a page `page` large: its border and its title bar added.
fn framed(page: Size) -> Size {
    Size {
        w: page.w + 2.0 * BORDER,
        h: page.h + 2.0 * BORDER + TITLE,
    }
}

impl WindowHints {
    /// The smallest the window gets: `least`, or the hinted page's window when that is larger.
    pub fn least(&self, least: Size) -> Size {
        let asked = self.min.map_or(least, framed);
        Size {
            w: least.w.max(asked.w),
            h: least.h.max(asked.h),
        }
    }

    /// The rect the window first opens at: at slot `n`, as large as asked where `area` has the room
    /// (`slot_size`). A fixed size or an explicit minimum still takes precedence.
    pub fn first(&self, n: usize, area: Rect, least: Size) -> Rect {
        let size = framed(self.size.unwrap_or(PAGE));
        let least = self.least(least);
        let most = if self.fixed && self.size.is_some() {
            size
        } else {
            slot_size(area)
        };
        let size = Size {
            w: size.w.min(most.w).max(least.w),
            h: size.h.min(most.h).max(least.h),
        };
        slot_place(n, area, size)
    }
}

impl Desk {
    /// The runtime handed app `id`'s surface over with these hints (after `adopt`).
    pub fn hint(&mut self, id: &str, hints: Option<WindowHints>) {
        if let Some(a) = self.adopted.iter_mut().find(|a| a.id == id) {
            a.hints = hints;
        }
    }

    /// The hints window `p` has: its app's, while it shows that app's surface and nothing
    /// else.
    pub fn hints_of(&self, p: &Placement) -> Option<WindowHints> {
        let shown = self.resolve(p, &p.shown().view);
        let app = shown.strip_prefix(crate::placed::APP_VIEW)?;
        self.adopted.iter().find(|a| a.id == app)?.hints
    }

    /// The smallest window `p` gets: any window's (`MIN`), or its app's hint when that is
    /// larger.
    pub fn least_of(&self, p: &Placement) -> Size {
        let least = crate::geometry::MIN;
        self.hints_of(p).map_or(least, |h| h.least(least))
    }

    /// Whether the person can resize window `p` by its edges.
    pub fn resizable(&self, p: &Placement) -> bool {
        !self.hints_of(p).is_some_and(|h| h.fixed)
    }
}
