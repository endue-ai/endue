//! Moving a tab into a window of its own keeps the tab's existing view and app instance.

use crate::coordinates::screen_rect;
use crate::fill::unfilled;
use crate::geometry::clamp_rect;
use crate::host::{TITLE, TITLE_START, body_of, strip_of};
use crate::placed::APP_VIEW;
use crate::tabs;
use crate::types::{Placement, Point, Rect, Size, Tab};

use super::Desk;

impl Desk {
    /// Where a detached tab would land. While the pointer is in its source strip, there is no drop.
    pub(crate) fn tab_drop(
        &self,
        window: &str,
        tab: &str,
        at: Point,
        screen: Size,
    ) -> Option<Rect> {
        if !at.x.is_finite() || !at.y.is_finite() {
            return None;
        }
        let p = self.window(window)?;
        let all = p.tabs();
        tabs::find(&all, tab)?;
        let here = self.here();
        let (pan, rail) = (self.pan_of(&here), self.rail_shown(here.as_str()));
        let source = screen_rect(&p, pan, screen.w, screen.h, rail);
        let (strip, _) = strip_of(body_of(source), all.len() > 1);
        let strip = strip?;
        if at.x >= strip.x && at.x < strip.right() && at.y >= strip.y && at.y < strip.bottom() {
            return None;
        }
        let own = screen_rect(&unfilled(&p), pan, screen.w, screen.h, rail);
        let drop = Rect::new(at.x - TITLE_START, at.y - TITLE / 2.0, own.w, own.h);
        Some(clamp_rect(drop, screen.w, screen.h))
    }

    /// Transfer a tab to a focused, independent window on the current desktop.
    pub(crate) fn detach_tab(
        &mut self,
        window: &str,
        tab: &str,
        at: Point,
        screen: Size,
        bars: &[Rect],
    ) -> Option<String> {
        let rect =
            crate::reach::within_reach(self.tab_drop(window, tab, at, screen)?, screen, bars);
        let p = self.window(window)?;
        let all = p.tabs();
        let view = self.resolve(&p, &tabs::find(&all, tab)?.view);
        let (_, beside) = tabs::close(&all, tab)?;
        let shown = p.shown().id;
        let show = if shown == tab { beside } else { shown };

        let id = self.next_window_id();
        let app = view.strip_prefix(APP_VIEW).unwrap_or("endue.window");
        let mut detached = Placement::new(&id, app, rect);
        detached.tabs = Some(vec![Tab::new(tab, view)]);
        let detached = self.in_view(detached);
        self.update(window, |q| {
            let mut tabs = q.tabs();
            tabs.retain(|t| t.id != tab);
            q.tabs = Some(tabs);
            q.tab = Some(show);
        });
        self.open_surface(&id, Some(detached));
        self.focus_tab(&id, Some(tab));
        Some(id)
    }
}
