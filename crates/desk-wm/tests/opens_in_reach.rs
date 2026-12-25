//! A window opens with its title bar within reach (#1048), on the smallest app too (1024×500): a
//! place of the 1440×900 reference frame may lie past a smaller app's right edge or under its dock.

mod common;

use common::*;
use desk_wm::edits::Edit;
use desk_wm::interact::Wm;
use desk_wm::{Desk, DrawerItem, DrawerKind, GRAB, Offset, Rect, Size, within_reach};

const SMALLEST: Size = Size {
    w: 1024.0,
    h: 500.0,
};
/// The dock there.
const DOCK: Rect = Rect::new(13.0, 401.0, 998.0, 58.0);
/// A view of each default place.
const VIEWS: [&str; 10] = [
    "calendar",
    "tomorrow",
    "notes",
    "agent:ana",
    "local:ana",
    "endue-agent:ana",
    "endue-space:home",
    "keys",
    "recent:weather",
    "file:brief.pdf",
];

fn wm(desk: Desk, screen: Size) -> Wm {
    let mut wm = Wm::new();
    wm.start(desk, screen);
    wm.set_edge_bars(vec![DOCK]);
    wm
}

fn open(view: &str) -> Edit {
    Edit::OpenView { view: view.into() }
}

/// Window `id` where it is drawn.
fn drawn(wm: &Wm, id: &str) -> Rect {
    wm.drawn_rect(id, 0.0).expect("the window is on the desk")
}

#[track_caller]
fn assert_in_reach(wm: &Wm, id: &str) {
    let r = drawn(wm, id);
    assert_eq!(r, within_reach(r, SMALLEST, &[DOCK]), "{id}");
}

#[test]
fn every_view_opens_in_reach_on_the_smallest_app() {
    for view in VIEWS {
        let mut wm = wm(Desk::default(), SMALLEST);
        wm.edit(1, &[open(view)]);
        assert_in_reach(&wm, view);
    }
    let mut wm = wm(Desk::default(), SMALLEST);
    wm.edit(1, &[open("tomorrow")]);
    let tomorrow = Rect::new(SMALLEST.w - GRAB, 220.0, 320.0, 360.0);
    assert_eq!(drawn(&wm, "tomorrow"), tomorrow, "moved no further");
}

#[test]
fn a_window_opens_in_reach_where_the_canvas_is_panned_to() {
    let mut desk = Desk::default();
    desk.set_pan("1".into(), Offset::new(-640.0, 320.0));
    let mut wm = wm(desk, SMALLEST);
    wm.edit(1, &[open("tomorrow")]);
    assert_in_reach(&wm, "tomorrow");
}

#[test]
fn windows_opened_one_after_another_are_in_reach_each_at_a_spot_of_its_own() {
    let mut wm = wm(Desk::default(), SMALLEST);
    let item = |n: usize| DrawerItem {
        id: format!("weather-{n}"),
        kind: DrawerKind::Recent,
        name: "Weather".into(),
        at: EPOCH,
        placement: None,
    };
    let items = (1..=3).map(item).collect();
    wm.edit(1, &[Edit::Drawer { items }]);
    for n in 1..=3 {
        let item = format!("weather-{n}");
        wm.edit(2, &[Edit::BringBack { item }, Edit::NewWindow]);
    }
    let windows = wm.desk().windows();
    assert_eq!(windows.len(), 6);
    for p in &windows {
        assert_in_reach(&wm, &p.id);
        let there = windows.iter().filter(|o| o.x == p.x && o.y == p.y);
        assert_eq!(there.count(), 1, "{} is alone at its spot", p.id);
    }
}

#[test]
fn a_view_put_away_opens_again_in_reach_and_comes_back_where_it_was() {
    let put_away = || {
        let mut desk = Desk::default();
        desk.open_surface("tomorrow", None);
        desk.put_away("tomorrow", "Tomorrow", EPOCH);
        wm(desk, SMALLEST)
    };
    let mut opened = put_away();
    opened.edit(1, &[open("tomorrow")]);
    assert_in_reach(&opened, "tomorrow");

    let mut back = put_away();
    let item = "surface-tomorrow".into();
    back.edit(1, &[Edit::BringBack { item }]);
    assert_eq!(drawn(&back, "tomorrow").x, 1000.0);
}

#[test]
fn a_window_opens_where_it_is_told_and_at_its_default_place_on_an_app_with_room() {
    let mut small = wm(Desk::default(), SMALLEST);
    let told = at("notes", "endue.notes", 2000.0, 260.0, 380.0, 300.0);
    let (id, placement) = ("notes".into(), Some(told.clone()));
    small.edit(1, &[Edit::Open { id, placement }]);
    assert_eq!(drawn(&small, "notes"), told.rect());

    let reference = Size {
        w: 1440.0,
        h: 900.0,
    };
    let mut large = wm(Desk::default(), reference);
    large.set_edge_bars(Vec::new());
    large.edit(1, &[open("tomorrow")]);
    let tomorrow = Rect::new(1000.0, 220.0, 320.0, 360.0);
    assert_eq!(drawn(&large, "tomorrow"), tomorrow);
}
