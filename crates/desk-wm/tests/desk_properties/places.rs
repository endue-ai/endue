//! Where each window of a desk is, and which apps its windows show.

use std::collections::{BTreeMap, BTreeSet};

use desk_wm::*;

use crate::run::pick;
use crate::steps::{APPS, Step};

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

/// The apps `p`'s tabs name, running or not.
fn named(p: &Placement) -> Vec<String> {
    let app = |tab: Tab| match tab.view.strip_prefix(APP_VIEW) {
        Some(app) => Some(app.to_string()),
        None => (tab.view == p.id).then(|| p.app.clone()),
    };
    p.tabs().into_iter().filter_map(app).collect()
}

/// The windows with a tab of each app, drawn or not.
pub fn showing(desk: &Desk) -> BTreeMap<String, Vec<String>> {
    let mut all: Vec<Placement> = placed(desk).into_iter().map(|(_, p)| p).collect();
    all.extend(desk.auto_placements(desk.here()));
    let mut showing: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for p in all {
        let apps = named(&p).into_iter();
        for app in apps.filter(|app| APPS.contains(&app_of(app))) {
            showing.entry(app).or_default().push(p.id.clone());
        }
    }
    showing
}

/// The windows that show each app while desktop `d` is in front: its own, and those out of the
/// canvas.
pub fn drawn(desk: &Desk, d: &str) -> BTreeMap<String, Vec<String>> {
    let out = desk.out_windows().into_iter().map(|(_, p)| p);
    let mut drawn: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for p in desk.windows_of(d).into_iter().chain(out) {
        for app in desk.apps_of(&p) {
            drawn.entry(app).or_default().push(p.id.clone());
        }
    }
    drawn
}

/// The windows with nothing but tabs of apps whose own windows profile `saved` places: these apps
/// are shown there.
pub fn emptied(desk: &Desk, saved: &Saved) -> Vec<String> {
    let own = |app: &String| saved.placed().any(|id| id == app);
    let windows = placed(desk).into_iter().map(|(_, p)| p);
    let emptied = windows.filter(|p| named(p).iter().all(own) && named(p).len() == p.tabs().len());
    emptied.map(|p| p.id).collect()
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

/// The windows in sight that the person puts somewhere with `step`, but by the pointer.
pub fn put(desk: &Desk, step: Step) -> Vec<String> {
    let front = desk.windows();
    let out = desk.out_windows();
    let window = |n| pick(&front, n).map(|p| p.id);
    let one = match step {
        Step::PutAway(n) | Step::Pin(n) | Step::Float(n) => window(n),
        Step::Maximize(n) | Step::Snap(n, _) | Step::Move(n, ..) | Step::Resize(n, ..) => window(n),
        Step::PopOut(n) | Step::MoveToNew(n) => window(n),
        Step::Dock(n) => pick(&out, n).map(|(_, p)| p.id),
        Step::Arrange(_) => {
            let moved = |p: &&Placement| p.floating != Some(true) && !p.pinned;
            return front.iter().filter(moved).map(|p| p.id.clone()).collect();
        }
        Step::BringBack(n) => {
            // Not one whose app is out of the canvas: it is shown there.
            let apps: Vec<String> = out.iter().flat_map(|(_, p)| desk.apps_of(p)).collect();
            let here = |p: &Placement| desk.apps_of(p).iter().all(|a| !apps.contains(a));
            let item = pick(&desk.drawer, n).and_then(|d| d.placement);
            item.filter(here).map(|p| p.id)
        }
        Step::MoveTo(w, d) => {
            let ids: Vec<String> = desk.window_ids().into_iter().collect();
            let (id, to) = (pick(&ids, w), pick(desk.desktops(), d));
            id.zip(to).and_then(|(id, to)| {
                let from = desk.holder_of(&id).filter(|from| *from != to.id)?;
                let shown = desk.windows_of(from).iter().any(|p| p.id == id);
                shown.then_some(id)
            })
        }
        _ => None,
    };
    one.into_iter().collect()
}
