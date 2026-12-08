//! A tab can leave the strip through a compositor drag or a browser edit.

mod common;

use common::{EPOCH, adopt, sample};
use desk_wm::edits::{Edit, Kept, apply};
use desk_wm::interact::{Kind, Wm};
use desk_wm::{Desk, FREE, Placement, Point, Size, screen_rect};
use serde_json::{Value, json};

const SCREEN: Size = Size {
    w: 1440.0,
    h: 900.0,
};

/// A desk with Terminal and Notes in their slots, and Terminal's second window handed over.
fn desk() -> Desk {
    let mut desk = sample(EPOCH);
    adopt(&mut desk, &["endue.terminal", "endue.notes"]);
    desk.adopt("endue.terminal@2", "Terminal", FREE);
    desk
}

fn window(desk: &Desk, id: &str) -> Placement {
    desk.window(id).expect("the window")
}

fn views(p: &Placement) -> Vec<String> {
    p.tabs().into_iter().map(|t| t.view).collect()
}

fn edit(desk: &mut Desk, value: Value) -> Value {
    let edit: Edit = serde_json::from_value(value).expect("an edit");
    apply(desk, &mut Kept::default(), &edit, SCREEN)
}

#[test]
fn detaching_the_first_tab_keeps_both_instances_and_uses_a_distinct_window_id() {
    let mut desk = desk();
    let source = "endue.terminal";
    desk.add_tab(source, "app:endue.terminal@2");
    let taken = desk.new_window();
    let answer = edit(
        &mut desk,
        json!({ "op": "detach-tab", "window": source, "tab": "p1", "at": { "x": 720, "y": 400 } }),
    );
    let detached = answer.as_str().expect("new window id");
    assert_ne!(detached, source);
    assert_ne!(detached, taken);
    assert_eq!(views(&window(&desk, source)), ["app:endue.terminal@2"]);
    assert_eq!(views(&window(&desk, detached)), ["app:endue.terminal"]);
    assert!(desk.holds("endue.terminal"));
    assert_eq!(desk.focused.as_deref(), Some(detached));
    assert_eq!(desk.focused_app().as_deref(), Some("endue.terminal"));
    desk.show_app("endue.terminal@2");
    assert_eq!(desk.focused.as_deref(), Some(source));
}

#[test]
fn an_app_handed_over_again_stays_in_the_window_its_tab_went_to() {
    let mut desk = desk();
    let source = "endue.terminal";
    desk.add_tab(source, "app:endue.terminal@2");
    let answer = edit(
        &mut desk,
        json!({ "op": "detach-tab", "window": source, "tab": "p1", "at": { "x": 720, "y": 400 } }),
    );
    let detached = answer.as_str().expect("new window id");
    desk.adopt("endue.terminal", "Terminal", FREE);
    assert_eq!(views(&window(&desk, source)), ["app:endue.terminal@2"]);
    assert_eq!(views(&window(&desk, detached)), ["app:endue.terminal"]);
}

#[test]
fn an_app_handed_over_again_joins_its_window_in_the_drawer() {
    let mut desk = desk();
    let source = "endue.terminal";
    desk.add_tab(source, "app:endue.terminal@2");
    desk.close_tab(Some(source), Some("p1"));
    desk.put_away(source, "Terminal", EPOCH);
    desk.adopt("endue.terminal", "Terminal", FREE);
    let away = desk.drawer.iter().find_map(|d| d.placement.as_ref());
    let tabs = ["app:endue.terminal@2", "app:endue.terminal"];
    assert_eq!(views(away.expect("put away")), tabs);
    desk.show_app("endue.terminal");
    assert_eq!(desk.focused_app().as_deref(), Some("endue.terminal"));
}

#[test]
fn the_compositors_pointer_previews_and_detaches_only_on_an_uncancelled_drop() {
    let mut desk = desk();
    let source = "endue.terminal";
    desk.add_tab(source, "app:endue.terminal@2");
    let p = window(&desk, source);
    let here = desk.here();
    let rail = desk.rail_shown(here.as_str());
    let r = screen_rect(&p, desk.pan_of(&here), SCREEN.w, SCREEN.h, rail);
    let press = Point::new(r.x + 64.0, r.y + 52.0);
    let inside = Point::new(press.x + 24.0, press.y);
    let outside = Point::new(press.x + 100.0, press.y + 90.0);
    let mut wm = Wm::new();
    wm.start(desk, SCREEN);
    let grab = |wm: &mut Wm| {
        wm.pressed(press);
        wm.grab(
            Kind::Tab {
                window: source.into(),
                tab: "p2".into(),
            },
            press,
            0.0,
        );
    };

    grab(&mut wm);
    wm.moved(outside, 10.0);
    assert!(wm.frame(10.0).preview.is_some());
    assert!(wm.escape().0);
    assert!(wm.frame(11.0).preview.is_none());
    wm.released(outside, 12.0);
    assert_eq!(window(wm.desk(), source).tabs().len(), 2);

    grab(&mut wm);
    wm.moved(inside, 20.0);
    assert!(wm.frame(20.0).preview.is_none());
    wm.released(inside, 21.0);
    assert_eq!(window(wm.desk(), source).tabs().len(), 2);

    grab(&mut wm);
    wm.moved(outside, 30.0);
    let (preview, _) = wm.frame(30.0).preview.expect("drop preview");
    wm.released(outside, 31.0);
    let desk = wm.desk();
    assert_eq!(views(&window(desk, source)), ["app:endue.terminal"]);
    let detached = window(desk, desk.focused.as_deref().unwrap());
    assert_eq!(views(&detached), ["app:endue.terminal@2"]);
    assert_eq!(
        screen_rect(
            &detached,
            desk.pan_of(&desk.here()),
            SCREEN.w,
            SCREEN.h,
            rail
        ),
        preview,
    );
    assert!(wm.frame(31.0).preview.is_none());
}
