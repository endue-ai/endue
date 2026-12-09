use super::super::steps::window_pages;
use super::unseen::Unseen;
use super::{Hosted, Outcome, look};
use crate::compositor_window::report::DeskReport;
use desk_bridge::ThemeContrast;
use desk_compositor::ChromeTheme;
use desk_core::TokenTable;
use desk_wm::{Desk, Size, Step};
use serde_json::{Value, json};
use std::time::Instant;

const NOTES: &str = "main.endue-notes";
const MAIL: &str = "main.endue-mail";

fn frame(app: &str, host: &str, state: &str, loads: u64) -> Value {
    json!({ "app": app, "host": host, "src": format!("desk-app-surface://{host}/index.html"),
        "loads": loads, "state": state })
}

/// The desk of the two app windows, Mail filling the app when `filled`.
fn desk(filled: bool) -> Desk {
    let mail = json!({ "id": "endue.mail", "app": "endue.mail", "x": 0, "y": 0, "w": 400,
        "h": 300, "pinned": false, "floating": true, "fill": "full",
        "restore": { "x": 0, "y": 0, "w": 400, "h": 300 } });
    let session = if filled {
        json!({ "1": { "surfaces": [mail] } })
    } else {
        json!({})
    };
    serde_json::from_value(json!({ "desktop": "1", "session": session,
        "adopted": [{ "id": "endue.notes", "title": "Notes", "slot": 0 },
            { "id": "endue.mail", "title": "Mail", "slot": 1 }] }))
    .unwrap()
}

/// The page's report of the frames, `live` kept out of sight.
fn reported(seq: u64, frames: Vec<Value>, live: usize) -> DeskReport {
    serde_json::from_value(json!({
        "seq": seq, "width": 1440, "height": 900,
        "frames": frames,
        "budget": { "live": live }
    }))
    .unwrap()
}

/// The window manager holds `desk(filled)` (the runtime's edits made it so), then the page reports.
fn report(
    hosted: &mut Hosted,
    now: Instant,
    seq: u64,
    filled: bool,
    frames: Vec<Value>,
    live: usize,
) -> Outcome {
    let screen = Size {
        w: 1440.0,
        h: 900.0,
    };
    hosted.wm.start(desk(filled), screen);
    hosted.apply(reported(seq, frames, live), now)
}

fn kinds(outcome: &Outcome) -> Vec<String> {
    (outcome.steps.iter())
        .map(|s| {
            let kind = match s {
                Step::Load { .. } => "load",
                Step::Create { .. } => "create",
                Step::Resize { .. } => "resize",
                Step::Show { .. } => "show",
                Step::Hide { .. } => "hide",
                Step::Sleep { .. } => "sleep",
                Step::Wake { .. } => "wake",
                Step::Destroy { .. } => "destroy",
            };
            format!("{kind} {}", s.surface())
        })
        .collect()
}

#[test]
fn the_first_report_makes_each_surface_at_its_panes_size_and_keeps_both() {
    let mut hosted = Hosted::new(2.0);
    let now = Instant::now();
    let both = vec![
        frame("endue.notes", NOTES, "live", 1),
        frame("endue.mail", MAIL, "live", 1),
    ];
    let out = report(&mut hosted, now, 1, false, both.clone(), 8);
    assert_eq!(
        kinds(&out),
        [
            format!("load {NOTES}"),
            format!("create {NOTES}"),
            format!("load {MAIL}"),
            format!("create {MAIL}")
        ]
    );
    let Step::Create { size, scale, .. } = &out.steps[1] else {
        panic!("{:?}", out.steps[1]);
    };
    let pane = hosted.plan().unwrap().seat("endue.notes").size.unwrap();
    assert_eq!(*size, (pane.0 as u32, pane.1 as u32));
    assert_eq!(*scale, 2.0);
    assert_eq!(
        out.live,
        Some(vec!["endue.mail".into(), "endue.notes".into()])
    );
    // An older report arriving late changes nothing; the same one again sends no set.
    let late = report(&mut hosted, now, 0, true, both.clone(), 8);
    assert_eq!(late, Outcome::default());
    assert_eq!(
        report(&mut hosted, now, 2, false, both, 8),
        Outcome::default()
    );
}

#[test]
fn a_window_out_of_sight_past_the_budget_sleeps_once_the_runtime_took_it_away_and_wakes_back() {
    let mut hosted = Hosted::new(1.0);
    let now = Instant::now();
    let live = |n| {
        vec![
            frame("endue.notes", NOTES, "live", n),
            frame("endue.mail", MAIL, "live", 1),
        ]
    };
    report(&mut hosted, now, 1, false, live(1), 0);
    // Mail fills the app: Notes is out of sight, and none may stay live out of sight.
    let out = report(&mut hosted, now, 2, true, live(1), 0);
    assert_eq!(out.live, Some(vec!["endue.mail".into()]));
    assert!(kinds(&out).contains(&format!("hide {NOTES}")));
    let asleep = vec![
        frame("endue.notes", NOTES, "asleep", 1),
        frame("endue.mail", MAIL, "live", 1),
    ];
    let out = report(&mut hosted, now, 3, true, asleep, 0);
    assert_eq!(kinds(&out), [format!("sleep {NOTES}")]);
    // Mail back to its slot: Notes is in sight again, kept, and wakes once its frame is back on
    // its second page.
    let out = report(&mut hosted, now, 4, false, live(2), 0);
    assert_eq!(
        out.live,
        Some(vec!["endue.mail".into(), "endue.notes".into()])
    );
    assert_eq!(kinds(&out)[0], format!("wake {NOTES}"));
    // Its frame moved in the page (a split, the drawer): the runtime counts no page, nothing loads.
    let out = report(&mut hosted, now, 5, false, live(2), 0);
    assert_eq!(out, Outcome::default());
    // Taken away and back between two reports: the third page loads in place of the second (W1).
    let out = report(&mut hosted, now, 6, false, live(3), 0);
    assert_eq!(kinds(&out), [format!("load {NOTES}")]);
}

#[test]
fn a_window_whose_frame_the_page_never_showed_is_kept_in_sight_so_its_frame_comes() {
    let mut hosted = Hosted::new(1.0);
    let now = Instant::now();
    // At start the page may report the windows before any frame: none is made, both are kept.
    let out = report(&mut hosted, now, 1, false, vec![], 0);
    assert!(out.steps.is_empty());
    assert_eq!(
        out.live,
        Some(vec!["endue.mail".into(), "endue.notes".into()])
    );
    // A stopped one is not counted (the person reloads it), and has no surface.
    let stopped = vec![frame("endue.notes", NOTES, "stopped", 1)];
    let out = report(&mut hosted, now, 2, false, stopped, 0);
    assert_eq!(out.live, Some(vec!["endue.mail".into()]));
    assert!(out.steps.is_empty());
}

#[test]
fn a_desk_out_of_sight_keeps_only_the_live_budget_and_wakes_what_shows_again() {
    let mut hosted = Hosted::new(1.0);
    let now = Instant::now();
    let both = |state: &str| {
        vec![
            frame("endue.notes", NOTES, state, 1),
            frame("endue.mail", MAIL, "live", 1),
        ]
    };
    // Both windows in sight, one may stay live out of sight, and one out of sight for a minute goes.
    let budget = |hosted: &mut Hosted, seq, frames| {
        let report = serde_json::from_value(json!({
            "seq": seq, "width": 1440, "height": 900, "frames": frames,
            "budget": { "live": 1, "afterMs": 60_000.0 }
        }))
        .unwrap();
        hosted.wm.start(
            desk(false),
            Size {
                w: 1440.0,
                h: 900.0,
            },
        );
        hosted.apply(report, now)
    };
    let out = budget(&mut hosted, 1, both("live"));
    assert_eq!(
        out.live,
        Some(vec!["endue.mail".into(), "endue.notes".into()])
    );
    // The window closed (ADR 0225): nobody sees either window, so the budget keeps the most recent.
    let out = hosted.occluded(true, now);
    assert_eq!(out.live, Some(vec!["endue.mail".into()]));
    let out = budget(&mut hosted, 2, both("asleep"));
    assert!(kinds(&out).contains(&format!("sleep {NOTES}")));
    // Past desk.display.unload-after the one kept goes too.
    assert!(
        hosted
            .due()
            .is_some_and(|due| due <= now + std::time::Duration::from_secs(60))
    );
    let out = hosted.tick(now + std::time::Duration::from_secs(61));
    assert_eq!(out.live, Some(vec![]));
    // The window back: both windows are in sight again and kept, and Notes wakes once the runtime
    // put its frame back on its second page.
    let out = hosted.occluded(false, now + std::time::Duration::from_secs(62));
    assert_eq!(
        out.live,
        Some(vec!["endue.mail".into(), "endue.notes".into()])
    );
    let back = vec![
        frame("endue.notes", NOTES, "live", 2),
        frame("endue.mail", MAIL, "live", 1),
    ];
    let out = budget(&mut hosted, 3, back);
    assert!(kinds(&out).contains(&format!("wake {NOTES}")));
}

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

fn both() -> Vec<String> {
    vec!["endue.mail".into(), "endue.notes".into()]
}

#[test]
fn a_window_whose_title_bar_alone_is_in_sight_paints_nothing_and_counts_out_of_sight() {
    let mut hosted = Hosted::new(1.0);
    let now = Instant::now();
    let hide = format!("hide {NOTES}");
    on(&mut hosted, now, 1, stacked(130.0), 0);
    assert!(pictured(&mut hosted));
    // Notes shows its title bar alone: it paints on a while (#932) ...
    let out = on(&mut hosted, after(now, 1), 2, stacked(130.0), 0);
    assert!(!kinds(&out).contains(&hide), "{:?}", out.steps);
    // ... then stops, and none out of sight may stay live: it goes.
    let out = on(&mut hosted, after(now, 5), 3, stacked(130.0), 0);
    assert_eq!(out.live, Some(vec!["endue.mail".into()]));
    assert!(kinds(&out).contains(&hide), "{:?}", out.steps);
    // Mail moved off it: Notes is in sight again, kept and shown.
    let out = on(&mut hosted, after(now, 6), 4, stacked(600.0), 0);
    assert_eq!(out.live, Some(both()));
    assert!(kinds(&out).contains(&format!("show {NOTES}")));
}

#[test]
fn a_surface_out_of_sight_paints_on_until_the_compositor_has_a_picture_of_it() {
    let mut hosted = Hosted::new(1.0);
    let now = Instant::now();
    let hide = format!("hide {NOTES}");
    // Restored under Mail at the start, its surface made shown (`a_window_restored_under_...`).
    on(&mut hosted, now, 1, stacked(130.0), 0);
    // Out of sight long since, with no picture yet: uncovered, it would show nothing.
    let out = hosted.replan(after(now, 6));
    assert!(!kinds(&out).contains(&hide), "{:?}", out.steps);
    // Its first picture: now it stops painting.
    assert!(pictured(&mut hosted));
    let out = hosted.replan(after(now, 6));
    assert!(kinds(&out).contains(&hide), "{:?}", out.steps);
    assert_eq!(out.live, Some(vec!["endue.mail".into()]));
    assert!(!pictured(&mut hosted), "nothing new");
}

#[test]
fn a_window_wholly_covered_keeps_its_own_page_shown_so_it_paints_again_when_uncovered() {
    let mut hosted = Hosted::new(1.0);
    let now = Instant::now();
    on(&mut hosted, now, 1, stacked(100.0), 8);
    pictured(&mut hosted);
    on(&mut hosted, after(now, 5), 2, stacked(100.0), 8);
    // Its app's surface paints nothing; its own page is never hidden for it (`popup_room.rs`).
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
    let mut hosted = Hosted::new(1.0);
    let now = Instant::now();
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

#[test]
fn more_contrast_takes_the_blur_away() {
    let tokens = [("blur", "20px"), ("card", "rgba(20, 24, 40, 0.5)")];
    let table = |contrast: ThemeContrast, reduced_motion: bool| TokenTable {
        contrast,
        reduced_motion,
        tokens: tokens.map(|(k, v)| (k.into(), v.into())).into(),
        ..TokenTable::default()
    };
    let blurred = look(&table(ThemeContrast::Normal, false));
    assert_eq!(blurred.blur, 20.0);
    for fill in [blurred.map.fill, blurred.spread.scrim] {
        assert_eq!(blurred.backdrop(fill), 20.0, "{fill:?}");
    }
    // A blur moves nothing by itself.
    assert_eq!(look(&table(ThemeContrast::Normal, true)), blurred);
    for reduced_motion in [false, true] {
        let plain = look(&table(ThemeContrast::High, reduced_motion));
        for fill in [plain.map.fill, plain.spread.scrim] {
            assert_eq!(plain.backdrop(fill), 0.0, "{fill:?}");
        }
        // Nothing else of the look changes: each part has its fill.
        let blur = blurred.blur;
        assert_eq!(ChromeTheme { blur, ..plain }, blurred);
    }
}
