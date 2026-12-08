//! A profile switch and the app windows in their slots (#158, findings 2 and 6): a tour of the
//! sample profiles ends on the desk it started from, a profile's windows leave with it (from the
//! desktops and from the drawer) instead of waiting in the drawer while their apps' own windows
//! stay hidden, an app's own window moved in the session goes back to its slot, and the next
//! profile's windows open in front of the windows already there, the last one in use. What the
//! session opened and no profile places still waits in the drawer.
//!
//! The profiles are `apps/shell`'s and `apps/pack-github`'s samples as the runtime lays them
//! out for the window manager (`savedOf`): only their windows, by desktop.

mod common;

use std::collections::BTreeMap;

use common::*;
use desk_bridge::BrainDeskWindow;
use desk_wm::{Desk, DesktopLayout, FREE, Placement, Saved, Visible, default_placement};

/// The apps with a window at a fresh start, in mount order (a part of the desk's fourteen).
const APPS: [&str; 7] = [
    "endue.calendar",
    "endue.chat",
    "endue.eris",
    "endue.notes",
    "endue.projects",
    "endue.sidebar",
    "endue.terminal",
];

/// The sample profiles turn the Apps window's app off; Default leaves it on again.
const TURNED_OFF: &str = "endue.sidebar";

/// A profile that lays out `desktops`, each with its windows.
fn profile(desktops: &[(&str, Vec<Placement>)]) -> Saved {
    Saved {
        desktops: desktops
            .iter()
            .map(|(id, surfaces)| ((*id).to_string(), layout(surfaces.clone())))
            .collect::<BTreeMap<_, _>>(),
        ..Saved::default()
    }
}

fn review() -> Saved {
    profile(&[(
        "1",
        vec![
            at("calendar", "endue.calendar", 120.0, 260.0, 520.0, 380.0),
            at("tomorrow", "endue.eris", 980.0, 240.0, 320.0, 360.0),
        ],
    )])
}

fn morning() -> Saved {
    profile(&[
        (
            "2",
            vec![default_placement("calendar"), default_placement("tomorrow")],
        ),
        ("3", vec![default_placement("notes")]),
    ])
}

fn deep_work() -> Saved {
    profile(&[(
        "1",
        vec![at("notes", "endue.notes", 140.0, 220.0, 420.0, 420.0)],
    )])
}

fn studio() -> Saved {
    profile(&[(
        "1",
        vec![at("notes", "endue.notes", 1000.0, 240.0, 340.0, 320.0)],
    )])
}

fn builder_morning() -> Saved {
    profile(&[(
        "1",
        vec![
            at("projects", "endue.projects", 80.0, 120.0, 720.0, 520.0),
            at("github", "desk.universal", 840.0, 120.0, 520.0, 520.0),
        ],
    )])
}

fn night() -> Saved {
    Saved {
        desktop: DesktopLayout {
            rail: Visible { visible: false },
            ..DesktopLayout::default()
        },
        ..Saved::default()
    }
}

/// The desk at a fresh start: Default (the base) in force, the apps' windows in their slots, the
/// last one in use.
fn fresh() -> Desk {
    let mut desk = sample(EPOCH);
    adopt(&mut desk, &APPS);
    desk.focus_tab("endue.terminal", None);
    desk
}

fn title(id: &str) -> String {
    id.to_string()
}

/// Switch as the runtime does: the profile's apps on and off around the window manager's switch.
fn switch(desk: &mut Desk, next: Saved, sample: bool, now: i64) {
    if sample {
        desk.release(TURNED_OFF);
    }
    desk.switch_profile(next, title, now);
    if !sample && !desk.holds(TURNED_OFF) {
        desk.adopt(TURNED_OFF, TURNED_OFF, FREE);
    }
}

/// What `desk.windows.list` says of each window, by id, but its rank: where it is, on which
/// desktop, whether it waits in the drawer, what it shows. The ranks follow the focus and the mount
/// order, which an app turned off and on again changes.
fn listed(desk: &Desk) -> Vec<String> {
    let place = |w: &BrainDeskWindow| {
        let panes: Vec<&str> = w.panes.iter().map(|p| p.view.as_str()).collect();
        format!(
            "{} d={:?} hidden={:?} [{},{} {}x{}] {panes:?}",
            w.id, w.desktop, w.hidden, w.x, w.y, w.w, w.h
        )
    };
    let mut all: Vec<String> = desk
        .snapshot(1280.0, 800.0)
        .windows
        .iter()
        .map(place)
        .collect();
    all.sort();
    all
}

/// The desktop in front's windows, top first.
fn top_first(desk: &Desk) -> Vec<String> {
    let mut front: Vec<BrainDeskWindow> = (desk.snapshot(1280.0, 800.0).windows.into_iter())
        .filter(|w| w.desktop.as_deref() == Some(desk.here().as_str()))
        .collect();
    front.sort_by_key(|w| std::cmp::Reverse(w.z));
    front.into_iter().map(|w| w.id).collect()
}

mod leaving_a_profile {
    use super::*;

    #[test]
    fn a_tour_of_the_sample_profiles_ends_on_the_desk_it_started_from() {
        let mut desk = fresh();
        let start = listed(&desk);
        let tour = [
            night(),
            review(),
            morning(),
            deep_work(),
            studio(),
            builder_morning(),
        ];
        for (i, next) in tour.into_iter().enumerate() {
            switch(&mut desk, next, true, EPOCH + i as i64);
            assert_eq!(drawer_ids(&desk), drawer_ids(&fresh()), "after switch {i}");
        }
        switch(&mut desk, Saved::default(), false, EPOCH + 10);
        assert_eq!(listed(&desk), start);
    }

    #[test]
    fn gives_each_app_its_own_window_back_in_its_slot() {
        let mut desk = fresh();
        let slots: Vec<_> = APPS.iter().map(|id| rect_of(&desk, id)).collect();
        switch(&mut desk, review(), true, EPOCH);
        assert!(desk.window("endue.calendar").is_none());
        switch(&mut desk, Saved::default(), false, EPOCH + 1);
        let back: Vec<_> = APPS.iter().map(|id| rect_of(&desk, id)).collect();
        assert_eq!(back, slots);
        assert!(!drawer_ids(&desk).contains(&"calendar".into()));
    }

    #[test]
    fn takes_its_windows_put_away_with_it_and_lays_them_out_again_when_it_is_back() {
        let mut desk = fresh();
        switch(&mut desk, review(), true, EPOCH);
        desk.put_away("calendar", "Calendar", EPOCH + 1);
        switch(&mut desk, Saved::default(), false, EPOCH + 2);
        assert!(!drawer_ids(&desk).contains(&"calendar".into()));
        assert!(desk.window("endue.calendar").is_some());
        switch(&mut desk, review(), true, EPOCH + 3);
        assert!(desk.window("calendar").is_some());
    }

    #[test]
    fn hands_an_app_window_moved_in_the_session_back_to_its_slot() {
        let mut desk = fresh();
        let slot = rect_of(&desk, "endue.terminal");
        desk.move_surface("endue.terminal", desk_wm::Offset::new(700.0, 400.0));
        switch(&mut desk, review(), true, EPOCH);
        assert!(!drawer_ids(&desk).contains(&"endue.terminal".into()));
        assert_eq!(rect_of(&desk, "endue.terminal"), slot);
    }

    #[test]
    fn still_puts_a_window_only_the_session_opened_in_the_drawer() {
        let mut desk = fresh();
        let mine = desk.new_window();
        switch(&mut desk, review(), true, EPOCH);
        assert_eq!(drawer_ids(&desk)[0], mine);
        switch(&mut desk, Saved::default(), false, EPOCH + 1);
        assert_eq!(drawer_ids(&desk)[0], mine);
        assert!(!drawer_ids(&desk).contains(&"calendar".into()));
    }
}

/// Notes is a tab of another window when a profile places its own (#1049): one window shows it.
mod an_app_that_is_a_tab {
    use super::*;

    /// Deep work with Notes' window under its own name.
    fn by_name() -> Saved {
        profile(&[(
            "1",
            vec![at("endue.notes", "endue.notes", 140.0, 220.0, 420.0, 420.0)],
        )])
    }

    /// Notes' second window, with Notes' first as a tab.
    fn tabbed() -> Desk {
        let mut desk = fresh();
        desk.release("endue.notes");
        desk.adopt("endue.notes@2", "Notes", FREE);
        desk.add_tab("endue.notes@2", "app:endue.notes").unwrap();
        desk.adopt("endue.notes", "Notes", FREE);
        assert_eq!(showing(&desk), ["endue.notes@2"]);
        desk
    }

    /// The windows with Notes' first window, on the desktop in front or in the drawer.
    fn showing(desk: &Desk) -> Vec<String> {
        let away = desk.drawer.iter().filter_map(|d| d.placement.clone());
        (desk.windows().into_iter().chain(away))
            .filter(|p| desk.apps_of(p).contains(&"endue.notes".into()))
            .map(|p| p.id)
            .collect()
    }

    #[test]
    fn is_in_the_window_the_next_profile_places() {
        for (next, window) in [(deep_work(), "notes"), (by_name(), "endue.notes")] {
            let mut desk = tabbed();
            switch(&mut desk, next, true, EPOCH);
            assert_eq!(showing(&desk), [window]);
            // The window that had it waits in the drawer with its other tab.
            let item = desk.drawer[0].clone();
            let tabs = item.placement.unwrap().tabs();
            let views: Vec<&str> = tabs.iter().map(|t| t.view.as_str()).collect();
            assert_eq!(views, ["app:endue.notes@2"]);
            desk.bring_back(&item.id);
            assert_eq!(showing(&desk), [window]);
        }
    }

    #[test]
    fn is_in_the_window_the_profile_placed_once_it_opens() {
        let mut desk = tabbed();
        desk.release("endue.notes");
        switch(&mut desk, deep_work(), true, EPOCH);
        desk.adopt("endue.notes", "Notes", FREE);
        assert_eq!(showing(&desk), ["notes"]);
    }

    #[test]
    fn leaves_no_window_behind_that_showed_nothing_else() {
        let mut desk = tabbed();
        let shown = desk.window("endue.notes@2").unwrap().shown();
        let screen = desk_wm::Size {
            w: 1440.0,
            h: 900.0,
        };
        let detached = serde_json::json!({
            "op": "detach-tab", "window": "endue.notes@2", "tab": shown.id, "at": { "x": 400, "y": 700 }
        });
        let edit = serde_json::from_value(detached).unwrap();
        desk_wm::edits::apply(&mut desk, &mut Default::default(), &edit, screen);
        assert_eq!(showing(&desk), ["window-1"]);
        switch(&mut desk, by_name(), true, EPOCH);
        assert_eq!(showing(&desk), ["endue.notes"]);
        assert!(!drawer_ids(&desk).contains(&"window-1".into()));
    }

    #[test]
    fn is_in_the_window_a_reverted_profile_places() {
        let mut desk = fresh();
        switch(&mut desk, by_name(), true, EPOCH);
        // Its window closes, a tab takes it in another, and that one is put away.
        desk.close_window("endue.notes");
        desk.release("endue.notes");
        desk.adopt("endue.notes@2", "Notes", FREE);
        desk.add_tab("endue.notes@2", "app:endue.notes").unwrap();
        desk.adopt("endue.notes", "Notes", FREE);
        desk.put_away("endue.notes@2", "Notes", EPOCH);
        assert_eq!(showing(&desk), ["endue.notes@2"]);
        desk.revert();
        assert_eq!(showing(&desk), ["endue.notes"]);
    }
}

mod the_next_profiles_windows {
    use super::*;

    #[test]
    fn open_in_front_of_the_windows_already_there_the_last_one_in_use() {
        let mut desk = fresh();
        switch(&mut desk, review(), true, EPOCH);
        assert_eq!(top_first(&desk)[..2], ["tomorrow", "calendar"]);
        assert_eq!(desk.focused_window().as_deref(), Some("tomorrow"));
    }

    #[test]
    fn open_in_front_on_another_desktop_too() {
        let mut desk = fresh();
        switch(&mut desk, morning(), true, EPOCH);
        desk.switch_to("2");
        assert_eq!(top_first(&desk)[..2], ["tomorrow", "calendar"]);
    }

    #[test]
    fn leave_the_window_in_use_alone_when_none_is_on_the_desktop_in_front() {
        let mut desk = fresh();
        switch(&mut desk, night(), true, EPOCH);
        assert_eq!(desk.focused_window().as_deref(), Some("endue.terminal"));
    }
}
