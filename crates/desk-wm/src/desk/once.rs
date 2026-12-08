//! An app's window is shown in one window of the desk (#1049). A tab can hold it (ADR 0270) while a
//! layout places it under its own name again: a profile switched to, or reverted. It is in the
//! window named after it then, and the tab goes, with its window when it was the last one. A window
//! in the drawer gives way to one on a desktop.

use std::collections::BTreeSet;

use crate::layout::DesktopLayout;
use crate::placed::APP_VIEW;
use crate::types::{Placement, Tab};

use super::Desk;

/// `p` with the tabs to `keep`; `None` with none.
fn only(mut p: Placement, keep: impl FnMut(&Tab) -> bool) -> Option<Placement> {
    let all = p.tabs();
    let count = all.len();
    let kept: Vec<Tab> = all.into_iter().filter(keep).collect();
    if kept.is_empty() {
        return None;
    }
    if kept.len() < count {
        p.tabs = Some(kept);
    }
    Some(p)
}

impl Desk {
    /// The app window `p` shows under its own name.
    fn own_app<'a>(&self, p: &'a Placement) -> Option<&'a str> {
        let own = p.tabs().iter().any(|tab| tab.view == p.id);
        (own && (p.id == p.app || self.holds(&p.app))).then_some(p.app.as_str())
    }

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

    /// Each app's window in one window.
    pub(super) fn keep_once(&mut self) {
        let layouts: Vec<(String, DesktopLayout)> = (self.desktops().iter())
            .map(|d| (d.id.clone(), self.layout_of(d.id.as_str())))
            .collect();
        let mut seen: BTreeSet<String> = (layouts.iter())
            .flat_map(|(_, l)| l.surfaces.iter().filter_map(|p| self.own_app(p)))
            .map(String::from)
            .collect();
        let mut first = |app: Option<&str>| app.is_none_or(|app| seen.insert(app.to_string()));
        for (id, layout) in layouts {
            let windows = layout.surfaces.iter().cloned();
            let surfaces: Vec<Placement> = windows
                .filter_map(|p| only(p, |tab| first(tab.view.strip_prefix(APP_VIEW))))
                .collect();
            if surfaces != layout.surfaces {
                self.session
                    .insert(id, DesktopLayout { surfaces, ..layout });
            }
        }
        self.drawer.retain_mut(|d| {
            let Some(p) = d.placement.take() else {
                return true;
            };
            let own = (p.id == p.app).then(|| p.id.clone());
            d.placement = only(p, |tab| {
                let app = tab.view.strip_prefix(APP_VIEW);
                first(app.or(own.as_deref().filter(|own| tab.view == *own)))
            });
            d.placement.is_some()
        });
    }
}
