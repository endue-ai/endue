//! An app is shown in one window of those drawn at once (#1049): the desktop in front's and the
//! ones out of the canvas. A layout may place another window of it on a desktop behind, as the
//! sample profile Morning has `notes`, which shows Notes, on desktop 3: Notes' own window stays
//! where the person puts it on desktop 1.

mod common;

use std::collections::BTreeMap;

use common::*;
use desk_wm::edits::{Edit, Kept, apply};
use desk_wm::interact::{Kind, Motion, Op, Wm};
use desk_wm::*;

const SCREEN: Size = Size {
    w: 1440.0,
    h: 900.0,
};
const OS: Rect = Rect::new(1200.0, 400.0, 720.0, 450.0);

/// Morning in force on desktop 1, with Notes and Terminal in their slots.
fn desk() -> Desk {
    let window = |id: &str| layout(vec![default_placement(id)]);
    let mut desk = Desk::new(Saved {
        desktops: BTreeMap::from([
            ("2".into(), window("calendar")),
            ("3".into(), window("notes")),
        ]),
        ..Saved::default()
    });
    desk.adopt("endue.notes", "Notes", FREE);
    desk.adopt("endue.terminal", "Terminal", FREE);
    desk
}

fn wm() -> Wm {
    let mut wm = Wm::new();
    wm.set_motion(Motion::none());
    wm.start(desk(), SCREEN);
    wm
}

/// The windows with Notes on screen while desktop `d` is in front.
fn showing(desk: &Desk, d: &str) -> Vec<String> {
    let out = desk.out_windows().into_iter().map(|(_, p)| p);
    (desk.windows_of(d).into_iter().chain(out))
        .filter(|p| desk.apps_of(p).contains(&"endue.notes".into()))
        .map(|p| p.id)
        .collect()
}

/// Notes' own window is placed on desktop 1 and the profile's on desktop 3, each showing it there.
fn both_stay(desk: &Desk) {
    for (d, window) in [("1", "endue.notes"), ("3", "notes")] {
        let placed = ids(&desk.layout_of(d).surfaces);
        assert!(placed.contains(&window.into()), "{window} on {d}");
        assert_eq!(showing(desk, d), [window]);
    }
}

#[test]
fn a_window_dragged_stays_where_it_is_dropped() {
    let mut wm = wm();
    let r = wm.drawn_rect("endue.notes", 0.0).unwrap();
    let (from, to) = (
        Point::new(r.x + 80.0, r.y + 20.0),
        Point::new(r.x + 380.0, r.y + 120.0),
    );
    let window = "endue.notes".to_string();
    wm.pressed(from);
    wm.grab(Kind::Move { window }, from, 0.0);
    wm.moved(to, 0.0);
    wm.released(to, 0.0);
    let dropped = Rect::new(r.x + 300.0, r.y + 100.0, r.w, r.h);
    assert_eq!(wm.drawn_rect("endue.notes", 0.0), Some(dropped));
    both_stay(wm.desk());
}

#[test]
fn a_window_the_runtime_places_stays_there() {
    let mut desk = desk();
    let placement = Placement {
        tabs: Some(vec![Tab::new("p1", "app:endue.notes")]),
        ..at("endue.notes", "endue.notes", 500.0, 300.0, 400.0, 300.0)
    };
    let desktop = None;
    let edit = Edit::Place { desktop, placement };
    apply(&mut desk, &mut Kept::default(), &edit, SCREEN);
    let there = Rect::new(500.0, 300.0, 400.0, 300.0);
    assert_eq!(rect_of(&desk, "endue.notes"), Some(there));
    both_stay(&desk);
}

#[test]
fn a_window_moved_resized_filled_or_snapped_stays_so() {
    let (dx, dy) = (120.0, 80.0);
    let fill = Fill::Left;
    for op in [
        Op::Move { dx, dy },
        Op::Resize { dw: dx, dh: dy },
        Op::Maximize,
        Op::Snap { fill },
    ] {
        let mut wm = wm();
        let was = wm.drawn_rect("endue.notes", 0.0);
        wm.run(&op, Some("endue.notes"));
        assert_ne!(wm.drawn_rect("endue.notes", 0.0), was, "{op:?}");
        both_stay(wm.desk());
    }
}

#[test]
fn a_window_tiled_pinned_or_floated_stays_so() {
    let id = String::from("endue.notes");
    let kind = ArrangeKind::Tile;
    for edit in [
        Edit::Arrange { kind, now: EPOCH },
        Edit::TogglePin { id: id.clone() },
        Edit::ToggleFloating { id },
    ] {
        let mut desk = desk();
        apply(&mut desk, &mut Kept::default(), &edit, SCREEN);
        both_stay(&desk);
    }
}

#[test]
fn a_window_put_away_waits_in_the_drawer() {
    let mut desk = desk();
    desk.put_away("endue.notes", "Notes", EPOCH);
    assert_eq!(drawer_ids(&desk), ["endue.notes"]);
    assert!(desk.window("endue.notes").is_none());
    // After the app started again too, and the profile is reverted.
    desk.release("endue.notes");
    desk.adopt("endue.notes", "Notes", FREE);
    desk.revert();
    assert_eq!(drawer_ids(&desk), ["endue.notes"]);
    desk.bring_back("surface-endue.notes");
    both_stay(&desk);
}

#[test]
fn a_window_out_of_the_canvas_is_the_only_one_until_it_docks() {
    let mut desk = desk();
    assert!(desk.pop_out("endue.notes", OS));
    for d in ["1", "2", "3"] {
        assert_eq!(showing(&desk, d), ["endue.notes"], "on {d}");
    }
    desk.switch_to("3");
    assert!(desk.dock("endue.notes"));
    both_stay(&desk);
}

#[test]
fn a_profiles_window_out_of_the_canvas_is_the_only_one_too() {
    let mut desk = desk();
    desk.switch_to("3");
    assert!(desk.pop_out("notes", OS));
    for d in ["1", "2", "3"] {
        assert_eq!(showing(&desk, d), ["notes"], "on {d}");
    }
    assert!(desk.dock("notes"));
    assert_eq!(showing(&desk, "1"), ["endue.notes"]);
    assert_eq!(showing(&desk, "3"), ["notes"]);
}

#[test]
fn a_window_that_pops_out_leaves_behind_the_app_another_one_took_out() {
    let mut desk = desk();
    let tab = desk.add_tab("endue.notes", "app:endue.notes@2");
    desk.adopt("endue.notes@2", "Notes", FREE);
    desk.switch_to("3");
    desk.pop_out("notes", OS);
    desk.switch_to("1");
    assert!(desk.pop_out("endue.notes", OS));
    assert_eq!(desk.out_window("endue.notes").unwrap().1.tabs().len(), 1);
    assert_eq!(desk.out_window("endue.notes").unwrap().1.tab, tab);
    for d in ["1", "2", "3"] {
        assert_eq!(showing(&desk, d), ["notes"], "on {d}");
    }
    desk.dock("notes");
    assert_eq!(showing(&desk, "1"), ["window-1"]);
}

#[test]
fn a_window_brought_back_while_it_is_out_takes_nothing_from_it() {
    let mut desk = desk();
    desk.place("endue.notes", Rect::new(500.0, 300.0, 400.0, 300.0));
    desk.switch_to("3");
    desk.put_away("notes", "Notes", EPOCH);
    desk.switch_to("1");
    desk.pop_out("endue.notes", OS);
    desk.bring_back("surface-notes");
    assert_eq!(showing(&desk, "1"), ["endue.notes"]);
    desk.dock("endue.notes");
    assert_eq!(showing(&desk, "1"), ["endue.notes"]);
}

#[test]
fn a_window_moved_to_the_desktop_of_another_is_the_one_there() {
    let mut desk = desk();
    let moved = desk.move_to_desktop("endue.notes", "3", None).unwrap();
    assert_eq!(showing(&desk, "3"), ["endue.notes"]);
    assert_eq!(showing(&desk, "1"), [""; 0]);
    assert!(desk.move_back(&moved));
    assert_eq!(showing(&desk, "1"), ["endue.notes"]);
}

#[test]
fn two_views_of_an_app_both_stay() {
    let mut desk = desk();
    desk.adopt("endue.eris", "Eris", FREE);
    desk.open_view("tomorrow");
    desk.open_view("recent:weather");
    let views = |desk: &Desk| {
        let all = ids(&desk.windows());
        (
            all.contains(&"tomorrow".into()),
            all.contains(&"recent:weather".into()),
        )
    };
    assert_eq!(views(&desk), (true, true));
    desk.pop_out("tomorrow", OS);
    assert_eq!(views(&desk), (false, true));
}

#[test]
fn a_profile_that_places_an_app_twice_on_a_desktop_shows_the_last() {
    let own = at("endue.notes", "endue.notes", 500.0, 300.0, 400.0, 300.0);
    let twice = layout(vec![default_placement("notes"), own]);
    let mut desk = desk();
    let saved = Saved {
        desktops: BTreeMap::from([("1".into(), twice)]),
        ..Saved::default()
    };
    desk.switch_profile(saved, str::to_string, EPOCH);
    assert_eq!(showing(&desk, "1"), ["endue.notes"]);
}
