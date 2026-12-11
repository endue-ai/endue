//! The canvas's zoom and the middle button's pan (ADR 0550): Command + wheel zooms the canvas of
//! the desktop in front about the pointer, a press of the middle button anywhere pans it, and on
//! a zoomed canvas the pointer meets each window where it is drawn.

use desk_wm::edits::Edit;
use desk_wm::interact::Wm;
use desk_wm::{
    Offset, Placement, Rect, TopChrome, Unseen, ZOOM_LEAST, ZOOM_MOST, bounded_zoom,
    covered_apps_zoomed, unzoomed, wheel_factor, zoom_stepped, zoomed,
};

#[path = "interactions/support.rs"]
mod support;
use support::*;

/// One window at `r` on the canvas, in use.
fn one_at(r: Rect) -> Wm {
    let mut desk = windows(1);
    desk.place("window-1", r);
    wm_of(&desk)
}

/// The desk as the window manager holds it now, zoomed to `to` by the runtime's edit.
fn zoom_to(wm: &mut Wm, to: f64) {
    wm.edit(1, &[Edit::Zoom { desktop: None, to }]);
}

fn pan(wm: &Wm) -> Offset {
    wm.desk().pan_of(&wm.desk().here())
}

/// The canvas point under screen point `at`: on screen a canvas point `c` is at `zoom × (c + pan)`.
fn under(wm: &Wm, at: desk_wm::Point) -> (f64, f64) {
    let (p, z) = (pan(wm), wm.zoom());
    (at.x / z - p.x, at.y / z - p.y)
}

fn near(a: (f64, f64), b: (f64, f64)) -> bool {
    (a.0 - b.0).abs() < 1e-6 && (a.1 - b.1).abs() < 1e-6
}

#[test]
fn a_zoom_keeps_the_point_under_the_pointer() {
    let mut wm = one_at(Rect::new(100.0, 200.0, 400.0, 300.0));
    let at = pt(530.0, 410.0);
    let before = under(&wm, at);
    // A wheel turned away from the person zooms in, towards them out.
    let out = wm.zoom_by(wheel_factor(-120.0), at);
    assert!(wm.zoom() > 1.0);
    assert!(
        near(under(&wm, at), before),
        "the point stays under the pointer"
    );
    let told = published(&out);
    assert_eq!(told.len(), 1, "the runtime hears the zoom");
    assert_eq!(told[0].desk.zoom_of("1"), wm.zoom());
    wm.zoom_by(wheel_factor(400.0), at);
    assert_eq!(wm.zoom(), 1.0, "on the way out it stops at 100%");
    wm.zoom_by(wheel_factor(400.0), at);
    assert!(wm.zoom() < 1.0, "then goes on out");
    assert!(near(under(&wm, at), before));
}

#[test]
fn the_zoom_stays_between_its_ends_and_stops_at_100() {
    assert_eq!((ZOOM_LEAST, ZOOM_MOST), (0.25, 2.0));
    assert_eq!(zoom_stepped(1.0, 100.0), ZOOM_MOST);
    assert_eq!(zoom_stepped(1.0, 0.001), ZOOM_LEAST);
    assert_eq!(
        zoom_stepped(0.9, 1.5),
        1.0,
        "a step across 100% lands on it"
    );
    assert_eq!(zoom_stepped(1.2, 0.5), 1.0);
    assert_eq!(zoom_stepped(1.0, 1.5), 1.5, "from 100% it goes on");
    assert_eq!(bounded_zoom(f64::NAN), 1.0);
    let mut wm = one_at(Rect::new(100.0, 200.0, 400.0, 300.0));
    zoom_to(&mut wm, 9.0);
    assert_eq!(wm.zoom(), ZOOM_MOST);
    assert!(
        wm.zoom_by(1.5, pt(10.0, 10.0)).is_empty(),
        "at an end nothing changes"
    );
    zoom_to(&mut wm, 1.0);
    assert!(wm.desk().zoom.is_empty(), "100% keeps nothing");
}

#[test]
fn a_middle_drag_pans_from_anywhere_and_escape_puts_it_back() {
    let mut desk = windows(2);
    desk.place("window-1", Rect::new(100.0, 200.0, 400.0, 300.0));
    desk.place("window-2", Rect::new(700.0, 200.0, 400.0, 300.0));
    let mut wm = wm_of(&desk);
    // Over window-1's content, which is not in use.
    let from = pt(300.0, 350.0);
    let out = wm.pan_pressed(from);
    assert!(published(&out).is_empty());
    let out = wm.moved(pt(400.0, 400.0), 0.0);
    assert_eq!(pan_of(&published(&out)[0]), Offset::new(100.0, 50.0));
    assert_eq!(
        wm.in_use().0,
        Some("window-2"),
        "the pan puts no window in use"
    );
    let (took, out) = wm.escape();
    assert!(took, "Escape is the pan's");
    assert_eq!(pan_of(&published(&out)[0]), Offset::new(0.0, 0.0));
    let (clicked, _) = wm.pan_released(pt(400.0, 400.0), 0.0);
    assert!(!clicked, "a pan put back is no click either");
}

#[test]
fn a_middle_drag_follows_the_pointer_on_a_zoomed_canvas() {
    let mut wm = one_at(Rect::new(100.0, 200.0, 400.0, 300.0));
    zoom_to(&mut wm, 0.5);
    let from = pt(300.0, 350.0);
    let canvas = under(&wm, from);
    wm.pan_pressed(from);
    wm.moved(pt(350.0, 375.0), 0.0);
    let (clicked, out) = wm.pan_released(pt(400.0, 400.0), 0.0);
    assert!(!clicked);
    assert_eq!(pan_of(&published(&out)[0]), Offset::new(200.0, 100.0));
    assert!(
        near(under(&wm, pt(400.0, 400.0)), canvas),
        "the canvas follows the pointer"
    );
    // A click that never moved is not the pan's.
    wm.pan_pressed(from);
    let (clicked, out) = wm.pan_released(pt(302.0, 351.0), 0.0);
    assert!(clicked);
    assert!(published(&out).is_empty());
}

#[test]
fn a_wheel_step_pans_by_what_the_screen_shows() {
    let mut wm = one_at(Rect::new(100.0, 200.0, 400.0, 300.0));
    zoom_to(&mut wm, 0.5);
    let by = Offset::new(30.0, -10.0);
    wm.edit(2, &[Edit::PanBy { by }]);
    assert_eq!(pan(&wm), Offset::new(60.0, -20.0));
}

#[test]
fn a_window_moved_on_a_zoomed_canvas_follows_the_pointer() {
    let r = Rect::new(100.0, 200.0, 400.0, 300.0);
    let mut wm = one_at(r);
    zoom_to(&mut wm, 0.5);
    // The press where the window is drawn; its page hears it where it lays the window out.
    let laid = title_of(r);
    let seen = pt(laid.x * 0.5, laid.y * 0.5);
    wm.pressed_at(seen, laid);
    wm.grab(moving("window-1"), laid, 0.0);
    for i in 1..=8 {
        let k = f64::from(i) / 8.0;
        wm.moved(pt(seen.x + 100.0 * k, seen.y + 50.0 * k), 0.0);
    }
    let out = wm.released(pt(seen.x + 100.0, seen.y + 50.0), 0.0);
    let p = placed(&published(&out)[0], "window-1");
    assert_eq!(
        p.rect(),
        Rect::new(300.0, 300.0, 400.0, 300.0),
        "200 and 100 on the canvas"
    );
}

#[test]
fn a_press_finds_the_window_where_the_zoom_draws_it() {
    let mut desk = windows(2);
    desk.place("window-1", Rect::new(100.0, 200.0, 400.0, 300.0));
    desk.place("window-2", Rect::new(700.0, 200.0, 400.0, 300.0));
    let mut wm = wm_of(&desk);
    assert_eq!(wm.window_at(pt(450.0, 450.0)).as_deref(), Some("window-1"));
    zoom_to(&mut wm, 0.5);
    // Drawn at (50, 100) 200 × 150 now: where it lay is the empty desk.
    assert_eq!(wm.window_at(pt(450.0, 450.0)), None);
    assert_eq!(wm.window_at(pt(60.0, 110.0)).as_deref(), Some("window-1"));
    // Its corner's grip and its title bar where it is drawn, too.
    assert_eq!(wm.cursor_at(pt(249.0, 249.0), 0.0), Some("nwse-resize"));
    let bar = title_of(Rect::new(100.0, 200.0, 400.0, 300.0));
    assert_eq!(
        wm.cursor_at(pt(bar.x * 0.5, bar.y * 0.5), 0.0),
        Some("grab")
    );
    assert_eq!(wm.cursor_at(pt(450.0, 450.0), 0.0), None);
    wm.pressed(pt(60.0, 110.0));
    assert_eq!(wm.in_use().0, Some("window-1"));
}

#[test]
fn windows_in_sight_when_zoomed_out_keep_their_apps_live() {
    let far = Placement::new("far", "endue.notes", Rect::new(2000.0, 100.0, 400.0, 300.0));
    let apps = |p: &Placement| vec![p.id.clone()];
    let origin = Offset::new(0.0, 0.0);
    let windows = std::slice::from_ref(&far);
    let at = |zoom| covered_apps_zoomed(windows, &[1], apps, (origin, zoom), W, H, true);
    assert!(at(1.0).contains("far"), "off a 1440 px screen at 100%");
    assert!(at(0.5).is_empty(), "drawn at 1000 px at 50%: in sight");
}

#[test]
fn the_plan_puts_normal_windows_on_screen_zoomed() {
    let mut desk = windows(2);
    desk.place("window-1", Rect::new(100.0, 200.0, 400.0, 300.0));
    desk.toggle_floating("window-2", W, H);
    desk.set_zoom("1".into(), 0.5);
    let plan = desk.host_plan(W, H, TopChrome::default(), &Unseen);
    assert_eq!(plan.zoom, 0.5);
    let normal = plan.window("window-1").unwrap();
    assert_eq!(
        normal.rect,
        Rect::new(100.0, 200.0, 400.0, 300.0),
        "laid out as at 100%"
    );
    assert_eq!(normal.seen(), Rect::new(50.0, 100.0, 200.0, 150.0));
    // The page's layer above the windows leaves out the title's text where it is drawn, and what
    // the page draws of the window where it lays it out: drawn there, it would show unzoomed.
    let clear = |r: Rect| (plan.page.iter()).all(|p| desk_wm::host::intersect(*p, r).is_none());
    assert!(clear(normal.on_screen(normal.title_text())));
    assert!(!normal.page_parts.is_empty());
    assert!(normal.page_parts.iter().all(|(part, _)| clear(*part)));
    let floating = plan.window("window-2").unwrap();
    assert_eq!(floating.seen(), floating.rect);
}

#[test]
fn a_reveal_brings_a_window_into_the_part_in_sight() {
    let mut wm = one_at(Rect::new(800.0, 200.0, 400.0, 300.0));
    zoom_to(&mut wm, 2.0);
    wm.reveal("window-1");
    let p = wm.desk().window("window-1").unwrap();
    let pan = pan(&wm);
    let laid = Rect::new(p.x + pan.x, p.y + pan.y, p.w, p.h);
    let seen = zoomed(laid, 2.0);
    assert!(seen.x >= 0.0 && seen.right() <= W, "{seen:?}");
    assert!(seen.y >= 0.0 && seen.bottom() <= H, "{seen:?}");
    assert_eq!(unzoomed(pt(seen.x, seen.y), 2.0), pt(laid.x, laid.y));
}

#[test]
fn the_origin_takes_the_zoom_back_to_100() {
    let mut wm = one_at(Rect::new(100.0, 200.0, 400.0, 300.0));
    wm.zoom_by(0.5, pt(700.0, 450.0));
    assert!(pan(&wm) != Offset::new(0.0, 0.0));
    let to = Offset::new(0.0, 0.0);
    let out = wm.edit(
        2,
        &[
            Edit::Pan { desktop: None, to },
            Edit::Zoom {
                desktop: None,
                to: 1.0,
            },
        ],
    );
    assert_eq!((pan(&wm), wm.zoom()), (to, 1.0));
    let json = serde_json::to_value(&published(&out)[0].desk).unwrap();
    assert!(
        json.get("zoom").is_none(),
        "a desk at 100% says nothing of a zoom"
    );
}
