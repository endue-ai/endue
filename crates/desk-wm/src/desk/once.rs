//! An app's window is shown in one window of those drawn at once (#1049): the desktop in front's
//! and those out of the canvas. Windows of different desktops may both name it, as a profile's
//! window does while the app's own is on another desktop: one of them is drawn. Two of one desktop
//! are two, and the one placed last keeps it: the person just put it there.
//!
//! A tab names an app outright (`app:endue.eris`, `endue.eris`), or it is a view named after its
//! window that shows that window's app (`tomorrow`, `recent:…`). Two such views of one app both
//! stay.

use std::collections::{BTreeMap, BTreeSet};

use crate::layout::DesktopLayout;
use crate::placed::APP_VIEW;
use crate::types::{Placement, Tab};

use super::Desk;

/// The apps windows show, and whether a tab names each outright.
pub(super) type Seen = BTreeMap<String, bool>;

/// `p` with the tabs to `keep`; `None` with none.
fn only(p: &Placement, keep: impl FnMut(&Tab) -> bool) -> Option<Placement> {
    let all = p.tabs();
    let count = all.len();
    let kept: Vec<Tab> = all.into_iter().filter(keep).collect();
    if kept.is_empty() {
        return None;
    }
    let mut p = p.clone();
    if kept.len() < count {
        p.tabs = Some(kept);
    }
    Some(p)
}

/// The app a tab of `p` names, running or not.
fn named<'a>(p: &'a Placement, tab: &'a Tab) -> Option<&'a str> {
    let own = || (tab.view == p.id).then_some(p.app.as_str());
    tab.view.strip_prefix(APP_VIEW).or_else(own)
}

impl Desk {
    /// Whether a window other than `window`, on a desktop or in the drawer, has a tab of `view`,
    /// drawn or not.
    pub(super) fn held_elsewhere(&self, window: &str, view: &str) -> bool {
        let app = view.strip_prefix(APP_VIEW);
        (self.desktops().iter())
            .flat_map(|d| self.layout_of(d.id.as_str()).surfaces)
            .chain(self.drawer.iter().filter_map(|d| d.placement.clone()))
            .filter(|p| p.id != window)
            .any(|p| {
                let holds = |tab: &Tab| tab.view == p.id && app == Some(p.app.as_str());
                p.tabs().iter().any(|tab| tab.view == view || holds(tab))
            })
    }

    /// The running app tab `tab` of `p` shows, and whether it names it outright.
    fn shows(&self, p: &Placement, tab: &Tab) -> Option<(String, bool)> {
        let view = self.resolve(p, &tab.view);
        let app = view.strip_prefix(APP_VIEW).filter(|app| self.holds(app))?;
        Some((app.to_string(), tab.view == view || tab.view == app))
    }

    /// The running apps `p`'s tabs show.
    pub(super) fn seen_in(&self, p: &Placement) -> Seen {
        let tabs = p.tabs();
        tabs.iter().filter_map(|tab| self.shows(p, tab)).collect()
    }

    /// `p` without the tabs of apps that are in sight already; `None` with no other.
    pub(super) fn beside(&self, seen: &Seen, p: &Placement) -> Option<Placement> {
        only(p, |tab| {
            let Some((app, named)) = self.shows(p, tab) else {
                return true;
            };
            seen.get(&app).is_none_or(|other| !named && !other)
        })
    }

    /// Each app's window in one window of a desktop: the one out of the canvas, else the one placed
    /// last. Another's tab of it goes, and the window with it when it was the last one.
    pub(super) fn keep_once(&mut self) {
        for d in self.desktops().to_vec() {
            let layout = self.layout_of(d.id.as_str());
            let is_out = |p: &&Placement| p.out.is_some();
            let out = layout.surfaces.iter().filter(is_out);
            let mut seen: Seen = out.flat_map(|p| self.seen_in(p)).collect();
            let mut surfaces: Vec<Placement> = Vec::new();
            for p in layout.surfaces.iter().rev() {
                let kept = if is_out(&p) {
                    Some(p.clone())
                } else {
                    self.beside(&seen, p)
                };
                if let Some(p) = kept {
                    seen.extend(self.seen_in(&p));
                    surfaces.push(p);
                }
            }
            surfaces.reverse();
            if surfaces != layout.surfaces {
                let layout = DesktopLayout { surfaces, ..layout };
                self.session.insert(d.id, layout);
            }
        }
    }

    /// A profile laid its windows out: the apps they name are there, and no longer tabs in the
    /// drawer. A window goes with its last tab, but an app's own waits where the person put it.
    pub(super) fn give_way(&mut self) {
        let windows = (self.desktops().iter()).flat_map(|d| self.layout_of(d.id.as_str()).surfaces);
        let placed: BTreeSet<String> = windows
            .flat_map(|p| {
                let tabs = p.tabs();
                let apps = tabs.iter().filter_map(|tab| named(&p, tab));
                apps.map(String::from).collect::<Vec<_>>()
            })
            .collect();
        self.drawer.retain_mut(|d| {
            let Some(p) = &d.placement else {
                return true;
            };
            d.placement = only(p, |tab| {
                let app = tab.view.strip_prefix(APP_VIEW);
                app.is_none_or(|app| app == p.id || !placed.contains(app))
            });
            d.placement.is_some()
        });
    }
}
