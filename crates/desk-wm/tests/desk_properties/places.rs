//! Where each window of a desk is, and which apps its windows show.

use std::collections::{BTreeMap, BTreeSet};

use desk_wm::*;

use crate::steps::APPS;

pub const DRAWER: &str = "the drawer";
pub const SLOT: &str = "its slot";

/// The apps' windows in their slots on desktop `d`.
pub fn slots(desk: &Desk, d: &str) -> Vec<String> {
    desk.auto_placements(d).into_iter().map(|p| p.id).collect()
}

/// The windows the desktops and the drawer place, drawn or not.
fn placed(desk: &Desk) -> Vec<(String, Placement)> {
    let mut all = Vec::new();
    for d in desk.desktops() {
        let at = format!("desktop {}", d.id);
        let surfaces = desk.layout_of(d.id.as_str()).surfaces;
        all.extend(surfaces.into_iter().map(|p| (at.clone(), p)));
    }
    let away = desk.drawer.iter().filter_map(|d| d.placement.clone());
    all.extend(away.map(|p| (DRAWER.into(), p)));
    all
}

/// Where each window is: the desktops that place it, the drawer, or its slot, which every desktop
/// shows until one places it (ADR 0117).
pub fn places(desk: &Desk) -> BTreeMap<String, Vec<String>> {
    let mut places: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for (at, p) in placed(desk) {
        places.entry(p.id).or_default().push(at);
    }
    for id in slots(desk, &desk.here()) {
        places.entry(id).or_default().push(SLOT.into());
    }
    places
}

/// The apps that a window somewhere shows.
pub fn apps(desk: &Desk) -> BTreeSet<String> {
    let mut all: Vec<Placement> = placed(desk).into_iter().map(|(_, p)| p).collect();
    all.extend(desk.auto_placements(desk.here()));
    all.iter().flat_map(|p| desk.apps_of(p)).collect()
}

/// Whether profile `saved` places the window of an app that is a tab of another window.
pub fn parted(desk: &Desk, saved: &Saved) -> bool {
    let tabs = |p: Placement| p.tabs().into_iter().map(move |t| (p.id.clone(), t.view));
    let mut tabs = placed(desk).into_iter().flat_map(|(_, p)| tabs(p));
    tabs.any(|(window, view)| {
        let app = view.strip_prefix(APP_VIEW).filter(|app| *app != window);
        app.is_some_and(|app| saved.placed().any(|id| id == app))
    })
}

/// The windows named after an app that is not running. They are not drawn, and nobody misses one
/// that goes before its app is back.
pub fn unmounted(desk: &Desk) -> Vec<String> {
    let app = |id: &String| APPS.contains(&app_of(id)) && !desk.holds(id);
    desk.window_ids().into_iter().filter(app).collect()
}

/// Whether app `id`'s window is in the drawer.
pub fn is_away(desk: &Desk, id: &str) -> bool {
    let mut windows = desk.drawer.iter().filter_map(|d| d.placement.as_ref());
    windows.any(|p| p.app == id)
}
