//! Windows out of the canvas (#235, ADR 0205): any window can pop out into an OS window of its own
//! and dock back. It keeps its id, its desktop and its place on that desktop's canvas, and holds
//! its OS frame (`Placement::out`) while it is out. An out window is on no canvas
//! (`windows_of`): the compositor draws nothing for it, and tile, cascade, the spread and the
//! canvas map leave it out; it stays in the order of use, the window list, the live budget, and it
//! closes as any window does. Docking puts it back where it was on its desktop's canvas, brings
//! that desktop to the front and gives it the focus.

use crate::desktops::DesktopId;
use crate::tabs;
use crate::types::{Placement, Rect, Tab};

use super::Desk;
use super::once::Seen;

impl Desk {
    /// Every window out of the canvas, with the desktop it docks back to, in desk order.
    pub fn out_windows(&self) -> Vec<(DesktopId, Placement)> {
        (self.desktops().iter())
            .flat_map(|d| {
                (self.layout_of(d.id.as_str()).surfaces.into_iter())
                    .filter(|p| p.out.is_some() && self.shows_something(p))
                    .map(|p| (d.id.clone(), self.with_live_tabs(p)))
            })
            .collect()
    }

    /// The apps the windows out of the canvas show.
    pub(super) fn seen_out(&self) -> Seen {
        let out = self.out_windows().into_iter();
        out.flat_map(|(_, p)| self.seen_in(&p)).collect()
    }

    /// Window `id`, out of the canvas, with its desktop.
    pub fn out_window(&self, id: &str) -> Option<(DesktopId, Placement)> {
        self.out_windows().into_iter().find(|(_, p)| p.id == id)
    }

    /// Window `id` of the desktop in front leaves the canvas for an OS window at `frame`; an app
    /// window in its slot is placed on that desktop first. A window of tabs (ADR 0270) leaves with
    /// the tab it shows: an OS window shows one page (`leave_tabs`). Whether it did.
    pub fn pop_out(&mut self, id: &str, frame: Rect) -> bool {
        let Some(p) = self.window(id) else {
            return false;
        };
        self.leave_tabs(id, &p.shown());
        self.update(id, |p| p.out = Some(frame));
        true
    }

    /// Window `id` keeps only the tab it shows, `shown`; its other tabs, one whose app another
    /// window has out too (#1049), stay on the canvas where it is, in a window of their own
    /// (`window-<n>`, as ⌘N names one) at its place and size, showing the tab beside the one that
    /// left. Each tab names its view outright (`app:<key>`), as a tab named after its window shows
    /// that window's app only in it.
    fn leave_tabs(&mut self, id: &str, shown: &Tab) {
        self.ensure_placed(id);
        let Some(p) = self.layout().surfaces.into_iter().find(|p| p.id == id) else {
            return;
        };
        if self.with_live_tabs(p.clone()).tabs().len() < 2 {
            return;
        }
        let named = |tab: &Tab| Tab::new(tab.id.clone(), self.resolve(&p, &tab.view));
        let Some((rest, beside)) = tabs::close(&p.tabs(), &shown.id) else {
            return;
        };
        let rest: Vec<Tab> = rest.iter().map(named).collect();
        let kept = named(shown);
        let taken = self.window_ids();
        let Some(stays) = (1..)
            .map(|n: u64| format!("window-{n}"))
            .find(|id| !taken.contains(id))
        else {
            return;
        };
        let left = Placement {
            id: stays.clone(),
            tabs: Some(rest),
            tab: Some(beside),
            out: None,
            ..p.clone()
        };
        self.edit(|l| {
            if let Some(q) = l.surfaces.iter_mut().find(|q| q.id == id) {
                q.tabs = Some(vec![kept.clone()]);
                q.tab = Some(kept.id.clone());
            }
            l.surfaces.push(left);
        });
        // Under the window that leaves in the order of use, where the window stood.
        self.used.touch(&stays);
        self.used.touch(id);
    }

    /// Out window `id`'s OS window is at `frame` now. Whether it is out.
    pub fn set_out_frame(&mut self, id: &str, frame: Rect) -> bool {
        self.change_out(id, |p| p.out = Some(frame))
    }

    /// Out window `id` docks back where it was on its desktop's canvas; that desktop comes to the
    /// front with it in use. Whether it was out.
    pub fn dock(&mut self, id: &str) -> bool {
        let Some((desktop, _)) = self.out_window(id) else {
            return false;
        };
        self.change_out(id, |p| p.out = None);
        if desktop != self.here() {
            self.set_desktop(desktop.as_str());
        }
        self.focus_tab(id, None);
        true
    }

    /// Close out window `id`: the apps it showed, to unmount.
    pub(super) fn close_out(&mut self, id: &str) -> Vec<String> {
        let Some((desktop, p)) = self.out_window(id) else {
            return Vec::new();
        };
        let apps = self.apps_of(&p);
        self.edit_at(desktop.as_str(), |l| l.surfaces.retain(|p| p.id != id));
        if self.focused.as_deref() == Some(id) {
            self.focused = None;
            self.tab = None;
        }
        apps
    }

    pub(super) fn change_out(&mut self, id: &str, change: impl FnOnce(&mut Placement)) -> bool {
        let Some((desktop, _)) = self.out_window(id) else {
            return false;
        };
        self.edit_at(desktop.as_str(), |l| {
            if let Some(p) = l.surfaces.iter_mut().find(|p| p.id == id) {
                change(p);
            }
        });
        true
    }
}
