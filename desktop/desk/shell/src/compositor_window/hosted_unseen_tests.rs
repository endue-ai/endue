//! What nobody sees, for the live budget (#932, ADR 0453): a window counted by its content, once
//! its surface is pictured and a while on, its surface and its own page painting on.

use super::super::super::steps::window_pages;
use super::super::tests::{MAIL, NOTES, frame, kinds, reported};
use super::super::{Hosted, Outcome};
use super::Unseen;
use desk_wm::{Desk, Size, Step};
use serde_json::json;
use std::time::Instant;

/// Notes at (100, 100), Mail over it at (100, `mail_y`), both 600×400 on the canvas: at 100 Mail
/// covers Notes whole, at 130 Notes' title bar (36 high) is in sight and none of its content.
fn stacked(mail_y: f64) -> Desk {
    let at = |id: &str, y: f64| {
        json!({ "id": id, "app": id, "x": 100.0, "y": y, "w": 600.0, "h": 400.0,
            "pinned": false, "floating": false })
    };
    let surfaces = [at("endue.notes", 100.0), at("endue.mail", mail_y)];
    serde_json::from_value(
        json!({ "desktop": "1", "session": { "1": { "surfaces": surfaces } },
        "adopted": [{ "id": "endue.notes", "title": "Notes", "slot": 0 },
            { "id": "endue.mail", "title": "Mail", "slot": 1 }] }),
    )
    .unwrap()
}

fn on(hosted: &mut Hosted, now: Instant, seq: u64, desk: Desk, live: usize) -> Outcome {
    let both = vec![
        frame("endue.notes", NOTES, "live", 1),
        frame("endue.mail", MAIL, "live", 1),
    ];
    hosted.wm.start(
        desk,
        Size {
            w: 1440.0,
            h: 900.0,
        },
    );
    hosted.apply(reported(seq, both, live), now)
}

/// Notes and Mail have their first pictures; true when one is new.
fn pictured(hosted: &mut Hosted) -> bool {
    hosted.pictured([NOTES, MAIL].map(String::from))
}

/// `secs` seconds after `now`.
fn after(now: Instant, secs: u64) -> Instant {
    now + std::time::Duration::from_secs(secs)
}

/// A hosted desk and the start of its clock. Steps `after` the start land on the desk's whole
/// milliseconds: from an `Instant::now()` read a little later, a step `HIDE_AFTER_MS` on could come
/// out a rounding short of it in the desk's floating-point milliseconds (21 runs in 100 failed so).
fn desk() -> (Hosted, Instant) {
    let hosted = Hosted::new(1.0);
    let origin = hosted.origin;
    (hosted, origin)
}

fn both() -> Vec<String> {
    vec!["endue.mail".into(), "endue.notes".into()]
}

#[test]
fn a_window_whose_title_bar_alone_is_in_sight_counts_out_of_sight_once_pictured_and_a_while_on() {
    let (mut hosted, now) = desk();
    on(&mut hosted, now, 1, stacked(130.0), 0);
    assert!(pictured(&mut hosted));
    // Notes shows its title bar alone: the budget counts it in sight a while (#932) ...
    let out = on(&mut hosted, after(now, 1), 2, stacked(130.0), 0);
    assert_eq!(out.live, None, "both still live");
    // ... then out of sight, and none out of sight may stay live: it goes, its surface painting on.
    let out = on(&mut hosted, after(now, 5), 3, stacked(130.0), 0);
    assert_eq!(out.live, Some(vec!["endue.mail".into()]));
    assert!(
        !kinds(&out).contains(&format!("hide {NOTES}")),
        "{:?}",
        out.steps
    );
    // Mail moved off it: Notes is in sight again, and kept.
    let out = on(&mut hosted, after(now, 6), 4, stacked(600.0), 0);
    assert_eq!(out.live, Some(both()));
}

#[test]
fn a_window_that_never_painted_is_not_counted_out_of_sight() {
    let (mut hosted, now) = desk();
    // Restored under Mail at the start, its surface made shown (`a_window_restored_under_...`).
    on(&mut hosted, now, 1, stacked(130.0), 0);
    // Out of sight long since, with no picture yet: put to sleep, it would show nothing.
    let out = hosted.replan(after(now, 6));
    assert_eq!(out.live, None, "both still live");
    // Its first picture: now the budget counts it out of sight.
    assert!(pictured(&mut hosted));
    let out = hosted.replan(after(now, 6));
    assert_eq!(out.live, Some(vec!["endue.mail".into()]));
    assert!(!pictured(&mut hosted), "nothing new");
}

#[test]
fn a_window_wholly_covered_keeps_its_own_page_shown_so_it_paints_again_when_uncovered() {
    let (mut hosted, now) = desk();
    on(&mut hosted, now, 1, stacked(100.0), 8);
    pictured(&mut hosted);
    on(&mut hosted, after(now, 5), 2, stacked(100.0), 8);
    // Its app's surface is hidden (the plan's seat); its own page never is (`popup_room.rs`).
    assert!(hosted.unseen.apps.contains("endue.notes"));
    let pages = window_pages(hosted.plan().expect("a plan"), 1.0);
    let surfaces: Vec<&str> = pages.iter().map(|p| p.surface.as_str()).collect();
    assert_eq!(surfaces, ["window:endue.notes", "window:endue.mail"]);
    assert!(pages.iter().all(|p| !p.hidden), "{pages:?}");
    // Its title bar in sight: still no app of it in sight.
    on(&mut hosted, after(now, 6), 3, stacked(130.0), 8);
    assert!(hosted.unseen.apps.contains("endue.notes"));
    assert!(!hosted.unseen.apps.contains("endue.mail"));
}

#[test]
fn while_a_gesture_is_under_way_nothing_goes_out_of_sight_and_what_comes_in_does_at_once() {
    let set = |ids: &[&str]| ids.iter().map(|id| (*id).to_owned()).collect();
    let was = Unseen {
        apps: set(&["x", "y"]),
    };
    let now = Unseen {
        apps: set(&["y", "z"]),
    };
    assert_eq!(was.within(&now), Unseen { apps: set(&["y"]) });
}

#[test]
fn a_window_restored_under_another_opens_its_surface_shown_and_kept() {
    let mut hosted = Hosted::new(1.0);
    // At the start Notes lies under Mail, its title bar alone in sight: its app opens the
    // session's files with frames to do it with, and the compositor gets a picture of it.
    let out = on(&mut hosted, Instant::now(), 1, stacked(130.0), 0);
    let notes =
        (out.steps.iter()).find(|s| matches!(s, Step::Create { .. }) && s.surface() == NOTES);
    assert!(
        matches!(notes, Some(Step::Create { hidden: false, .. })),
        "{:?}",
        out.steps
    );
    assert_eq!(
        out.live,
        Some(vec!["endue.mail".into(), "endue.notes".into()])
    );
}

#[test]
fn a_window_whose_title_bar_alone_is_in_sight_keeps_its_surface_painting() {
    let (mut hosted, now) = desk();
    on(&mut hosted, now, 1, stacked(130.0), 8);
    pictured(&mut hosted);
    // Pictured and long out of sight: hidden, it would paint its tiles anew when uncovered, during
    // a sway as well (the motion gate), for little the GPU holds less (ADR 0453).
    for secs in [5, 60] {
        let out = on(&mut hosted, after(now, secs), 2, stacked(130.0), 8);
        assert!(
            !kinds(&out).contains(&format!("hide {NOTES}")),
            "{:?}",
            out.steps
        );
    }
    let out = on(&mut hosted, after(now, 61), 3, stacked(600.0), 8);
    assert!(
        !kinds(&out).contains(&format!("show {NOTES}")),
        "never hidden: {:?}",
        out.steps
    );
}
