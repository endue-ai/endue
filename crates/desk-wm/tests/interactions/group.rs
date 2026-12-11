//! A group's move (ADR 0565): the page grabs `group` for a selected window's title bar, or for a
//! profile picked with windows, naming the other selected windows; they move with it by the same
//! distance on screen, land together and go back together.

use desk_wm::interact::{Kind, Out};
use desk_wm::{Fill, Rect};

use super::support::*;

/// Three windows laid out apart, the first one's title bar grabbed.
fn three() -> desk_wm::interact::Wm {
    let mut desk = windows(3);
    desk.place("window-1", Rect::new(100.0, 100.0, 300.0, 200.0));
    desk.place("window-2", Rect::new(500.0, 150.0, 300.0, 200.0));
    desk.place("window-3", Rect::new(200.0, 450.0, 300.0, 200.0));
    wm_of(&desk)
}

fn group(window: &str, with: &[&str]) -> Kind {
    Kind::Group {
        window: window.into(),
        with: with.iter().map(|w| (*w).into()).collect(),
    }
}

fn moved(r: Rect, dx: f64, dy: f64) -> Rect {
    Rect::new(r.x + dx, r.y + dy, r.w, r.h)
}

#[test]
fn a_group_moves_with_its_title_bar_and_lands_together() {
    let mut wm = three();
    let before: Vec<Rect> = (1..=3)
        .map(|i| rect_of(&wm, &format!("window-{i}")))
        .collect();
    let from = title_of(before[0]);
    let to = pt(from.x + 120.0, from.y + 60.0);
    let group = group("window-1", &["window-2", "window-3"]);
    hold(&mut wm, group, from, to, 8);
    let told = published(&wm.released(to, 0.0));
    assert_eq!(told.len(), 1, "the drop publishes the desk once");
    for (i, was) in before.iter().enumerate() {
        let id = format!("window-{}", i + 1);
        assert_eq!(
            placed(&told[0], &id).rect(),
            moved(*was, 120.0, 60.0),
            "{id}"
        );
        assert_eq!(
            rect_of(&wm, &id),
            moved(*was, 120.0, 60.0),
            "{id} drawn there"
        );
    }
}

#[test]
fn the_others_are_drawn_with_it_while_it_moves() {
    let mut wm = three();
    let (one, two) = (rect_of(&wm, "window-1"), rect_of(&wm, "window-2"));
    let from = title_of(one);
    wm.pressed(from);
    wm.grab(group("window-1", &["window-2"]), from, 0.0);
    let mut out = Vec::new();
    for i in 1..=6 {
        let k = f64::from(i) / 6.0;
        out.extend(wm.moved(pt(from.x - 40.0 * k, from.y + 90.0 * k), 0.0));
    }
    assert_eq!(
        wm.held(),
        Some("window-1"),
        "only the grabbed window is held"
    );
    let held = last_held(&out)
        .flatten()
        .expect("the page lays it out where it is");
    assert_eq!(held, ("window-1".to_string(), moved(one, -40.0, 90.0)));
    assert_eq!(rect_of(&wm, "window-2"), moved(two, -40.0, 90.0));
    let frame = wm.frame(0.0);
    assert_eq!(frame.drawn.get("window-2"), Some(&moved(two, -40.0, 90.0)));
    assert!(
        !out.iter().any(|o| matches!(o, Out::Publish(_))),
        "nothing published mid-drag"
    );
}

#[test]
fn escape_puts_the_whole_group_back() {
    let mut wm = three();
    let before: Vec<Rect> = (1..=3)
        .map(|i| rect_of(&wm, &format!("window-{i}")))
        .collect();
    let from = title_of(before[0]);
    hold(
        &mut wm,
        group("window-1", &["window-2", "window-3"]),
        from,
        pt(from.x + 200.0, from.y + 100.0),
        6,
    );
    let (dragging, out) = wm.escape();
    assert!(dragging);
    assert!(!out.iter().any(|o| matches!(o, Out::Publish(_))));
    let out = wm.released(pt(from.x + 200.0, from.y + 100.0), 0.0);
    assert!(published(&out).is_empty());
    for (i, was) in before.iter().enumerate() {
        let id = format!("window-{}", i + 1);
        assert_eq!(rect_of(&wm, &id), *was, "{id} where it started");
        assert_eq!(wm.desk().window(&id).unwrap().rect(), *was);
    }
}

#[test]
fn a_group_never_snaps_and_pinned_or_filled_windows_stay() {
    let mut desk = windows(4);
    desk.place("window-1", Rect::new(300.0, 300.0, 300.0, 200.0));
    desk.place("window-2", Rect::new(700.0, 300.0, 300.0, 200.0));
    desk.place("window-3", Rect::new(300.0, 600.0, 300.0, 200.0));
    desk.update("window-2", |p| p.pinned = true);
    desk.snap_to("window-3", Fill::Right);
    let mut wm = wm_of(&desk);
    let (pinned, filled) = (rect_of(&wm, "window-2"), rect_of(&wm, "window-3"));
    let from = title_of(rect_of(&wm, "window-1"));
    // Let go at the app's left edge, where a move aims at its left half.
    let out = drag(
        &mut wm,
        group("window-1", &["window-2", "window-3", "window-4"]),
        from,
        aim(Fill::Left),
    );
    let told = published(&out);
    let p = placed(&told[0], "window-1");
    assert_eq!((p.fill, p.floating), (None, None), "placed, not filled");
    assert_eq!(rect_of(&wm, "window-2"), pinned);
    assert_eq!(rect_of(&wm, "window-3"), filled);
    assert_eq!(placed(&told[0], "window-3").fill, Some(Fill::Right));
}

#[test]
fn a_group_on_a_zoomed_canvas_moves_by_what_the_screen_shows() {
    let mut desk = windows(2);
    desk.place("window-1", Rect::new(100.0, 200.0, 400.0, 300.0));
    desk.place("window-2", Rect::new(700.0, 100.0, 300.0, 200.0));
    desk.update("window-2", |p| p.floating = Some(true));
    let mut wm = wm_of(&desk);
    wm.edit(
        1,
        &[desk_wm::edits::Edit::Zoom {
            desktop: None,
            to: 0.5,
        }],
    );
    let floating = rect_of(&wm, "window-2");
    let laid = title_of(Rect::new(100.0, 200.0, 400.0, 300.0));
    let seen = pt(laid.x * 0.5, laid.y * 0.5);
    wm.pressed_at(seen, laid);
    wm.grab(group("window-1", &["window-2"]), laid, 0.0);
    for i in 1..=8 {
        let k = f64::from(i) / 8.0;
        wm.moved(pt(seen.x + 100.0 * k, seen.y + 50.0 * k), 0.0);
    }
    let out = wm.released(pt(seen.x + 100.0, seen.y + 50.0), 0.0);
    let told = published(&out);
    assert_eq!(
        placed(&told[0], "window-1").rect(),
        Rect::new(300.0, 300.0, 400.0, 300.0),
        "200 and 100 on the canvas"
    );
    assert_eq!(
        rect_of(&wm, "window-2"),
        moved(floating, 100.0, 50.0),
        "a floating one by the screen's 100 and 50"
    );
}
