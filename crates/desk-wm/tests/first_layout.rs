//! The first layout fits the app (#158, #159, #160, #162): the app windows a fresh desk opens in
//! their slots, tile, cascade and the spread stay inside the app, clear of the side bars and above
//! the dock, and each app window is large enough to work in. At 1280×800 the slots of the 1440×900
//! reference frame put a third column past the right edge and the second row under the dock, and
//! tile and the spread laid their last row under it.

use std::collections::BTreeSet;
use std::path::Path;

use desk_wm::edits::{Edit, Kept, apply};
use desk_wm::geometry::between_bars;
use desk_wm::{
    ArrangeKind, BELOW_ERIS, Desk, MIN, Rect, SAFE, Size, View, WindowHints, flat_slots,
    spread_slots, spread_stage,
};
use serde_json::Value;

/// The dock's band, up from the app's bottom: the bottom edge's 72 px (`apps/display`) over the
/// status line's 28 px track (`packages/runtime/src/desk.css`).
const DOCK: f64 = 100.0;
/// The default profile's fourteen app windows, in the order they mount.
const APPS: [&str; 14] = [
    "endue.calendar",
    "endue.chat",
    "endue.database",
    "endue.docker",
    "endue.eris",
    "endue.explorer",
    "endue.git",
    "endue.mail",
    "endue.notes",
    "endue.permissions",
    "endue.projects",
    "endue.sidebar",
    "endue.terminal",
    "endue.toolbar",
];

const fn size(w: f64, h: f64) -> Size {
    Size { w, h }
}
/// The app's first size and the others a person's display gives it.
const SCREEN_SIZES: [Size; 6] = [
    size(1280.0, 800.0),
    size(1440.0, 900.0),
    size(1024.0, 768.0),
    size(1600.0, 1000.0),
    size(1728.0, 1000.0),
    size(2560.0, 1440.0),
];

/// A fresh desk on a `screen`-sized app with `ids` handed over in order, as the runtime mounts them.
fn opened(screen: Size, ids: &[&str]) -> (Desk, Kept) {
    let (mut desk, mut kept) = (Desk::default(), Kept::default());
    for id in ids {
        let edit = Edit::Adopt {
            id: (*id).into(),
            title: (*id).into(),
            window: None,
        };
        apply(&mut desk, &mut kept, &edit, screen);
    }
    (desk, kept)
}

/// Every built-in app whose first surface is a centre window, with what its manifest asks of it.
fn built_in() -> Vec<(String, WindowHints)> {
    let apps = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps");
    let size = |v: &Value| {
        Some(Size {
            w: v.get("width")?.as_f64()?,
            h: v.get("height")?.as_f64()?,
        })
    };
    let mut all = Vec::new();
    for entry in std::fs::read_dir(apps).expect("the apps folder") {
        let path = entry.expect("an entry").path().join("app.json");
        let Ok(text) = std::fs::read_to_string(path) else {
            continue;
        };
        let manifest: Value = serde_json::from_str(&text).expect("a manifest");
        let surface = &manifest["surfaces"][0];
        if surface["placement"] == "center" {
            let hints = WindowHints {
                size: size(&surface["window"]["size"]),
                min: size(&surface["window"]["minSize"]),
                fixed: surface["window"]["resizable"] == false,
            };
            all.push((manifest["id"].as_str().expect("its id").to_string(), hints));
        }
    }
    all.sort_by(|a, b| a.0.cmp(&b.0));
    assert!(all.len() > 30, "{} built-in apps with a window", all.len());
    all
}

/// Hand `app` over to `desk`, as the runtime mounts it.
fn open(desk: &mut Desk, kept: &mut Kept, (id, hints): &(String, WindowHints), screen: Size) {
    let edit = Edit::Adopt {
        id: id.clone(),
        title: id.clone(),
        window: Some(*hints),
    };
    apply(desk, kept, &edit, screen);
}

/// Where each window of the desktop in front is drawn, by id.
fn drawn(desk: &Desk, kept: &Kept, screen: Size) -> Vec<(String, Rect)> {
    let view = View::of(desk, &kept.arranger, screen);
    view.front.into_iter().map(|s| (s.id, s.rect)).collect()
}

/// `r` lies inside the free area (`SAFE` from each side), under the top bars and above the dock of
/// a `screen`-sized app.
fn assert_clear(id: &str, r: Rect, screen: Size) {
    let what = format!("{id} at {r:?} on {}×{}", screen.w, screen.h);
    assert!(r.x >= SAFE.left, "{what}: under the agent bar");
    assert!(r.right() <= screen.w - SAFE.right, "{what}: past the rail");
    assert!(r.y >= SAFE.top, "{what}: under the top bars");
    assert!(r.bottom() <= screen.h - DOCK, "{what}: under the dock");
}

/// `r` lies between the side bars with 8 px clear of each (ADR 0447), under Eris and above the
/// dock: where tile and cascade lay windows out.
fn assert_arranged(id: &str, r: Rect, screen: Size) {
    let what = format!("{id} at {r:?} on {}×{}", screen.w, screen.h);
    let across = between_bars(screen.w, screen.h, true);
    assert!(r.x >= across.x, "{what}: under the agent bar");
    assert!(r.right() <= across.right(), "{what}: past the rail");
    assert!(r.y >= BELOW_ERIS, "{what}: under Eris");
    assert!(r.bottom() <= screen.h - DOCK, "{what}: under the dock");
}

mod windows_in_their_slots {
    use super::*;

    #[test]
    fn the_default_fourteen_lie_inside_the_app_above_the_dock_on_every_first_size() {
        for screen in SCREEN_SIZES {
            let (desk, kept) = opened(screen, &APPS);
            let windows = drawn(&desk, &kept, screen);
            assert_eq!(windows.len(), APPS.len());
            for (id, r) in &windows {
                assert_clear(id, *r, screen);
            }
        }
    }

    #[test]
    fn no_two_of_them_have_their_title_bar_at_the_same_place() {
        for screen in SCREEN_SIZES {
            let (desk, kept) = opened(screen, &APPS);
            let windows = drawn(&desk, &kept, screen);
            for (i, (a, ra)) in windows.iter().enumerate() {
                for (b, rb) in &windows[i + 1..] {
                    assert!((ra.x, ra.y) != (rb.x, rb.y), "{a} and {b} at {ra:?}");
                }
            }
        }
    }

    #[test]
    fn every_built_in_app_opens_large_enough_to_work_in() {
        for (screen, least) in [
            (size(1280.0, 800.0), size(900.0, 540.0)),
            (size(1600.0, 1000.0), size(900.0, 670.0)),
            // The app's smallest.
            (size(1024.0, 500.0), size(700.0, 270.0)),
        ] {
            for app in built_in() {
                let (mut desk, mut kept) = (Desk::default(), Kept::default());
                open(&mut desk, &mut kept, &app, screen);
                let (id, r) = &drawn(&desk, &kept, screen)[0];
                assert_clear(id, *r, screen);
                assert!(r.w >= least.w && r.h >= least.h, "{id} at {r:?}");
            }
        }
    }

    #[test]
    fn built_in_apps_opened_one_after_another_have_their_title_bars_at_different_places() {
        for screen in [
            size(1280.0, 800.0),
            size(1600.0, 1000.0),
            size(1024.0, 500.0),
        ] {
            for apps in built_in().chunks(18) {
                let (mut desk, mut kept) = (Desk::default(), Kept::default());
                for app in apps {
                    open(&mut desk, &mut kept, app, screen);
                }
                let windows = drawn(&desk, &kept, screen);
                let corners: BTreeSet<(i64, i64)> = (windows.iter())
                    .map(|(_, r)| (r.x as i64, r.y as i64))
                    .collect();
                assert_eq!(corners.len(), apps.len(), "{windows:?}");
            }
        }
    }

    #[test]
    fn a_place_a_person_gave_a_window_stays_when_others_open_and_when_its_app_comes_back() {
        let screen = size(1280.0, 800.0);
        let (mut desk, mut kept) = opened(screen, &APPS[..1]);
        let given = Rect::new(420.0, 260.0, 500.0, 300.0);
        desk.place(APPS[0], given);
        let place = |desk: &Desk, kept: &Kept| {
            (drawn(desk, kept, screen).into_iter())
                .find(|(id, _)| id == APPS[0])
                .map(|(_, r)| r)
        };
        for app in built_in().iter().take(3) {
            open(&mut desk, &mut kept, app, screen);
        }
        assert_eq!(place(&desk, &kept), Some(given));
        let gone = Edit::Release { id: APPS[0].into() };
        apply(&mut desk, &mut kept, &gone, screen);
        assert_eq!(place(&desk, &kept), None);
        let back = (APPS[0].to_string(), WindowHints::default());
        open(&mut desk, &mut kept, &back, screen);
        assert_eq!(place(&desk, &kept), Some(given));
    }

    #[test]
    fn a_window_keeps_its_place_when_the_app_resizes_and_the_next_one_opens_in_the_new_size() {
        let small = size(1280.0, 800.0);
        let (mut desk, mut kept) = opened(small, &APPS[..3]);
        let before = drawn(&desk, &kept, small);
        // The app grows: the canvas keeps its windows where they were.
        let large = size(1728.0, 1000.0);
        let after = drawn(&desk, &kept, large);
        assert_eq!(before, after);
        // A window handed over now opens in a slot of the app as it is.
        let edit = Edit::Adopt {
            id: "endue.notes".into(),
            title: "Notes".into(),
            window: None,
        };
        apply(&mut desk, &mut kept, &edit, large);
        let now = drawn(&desk, &kept, large);
        let (_, notes) = now.iter().find(|(id, _)| id == "endue.notes").unwrap();
        let (_, first) = &before[0];
        assert!(notes.w > first.w, "{notes:?} is laid in the larger app");
        assert_clear("endue.notes", *notes, large);
    }

    #[test]
    fn handed_over_again_a_window_keeps_its_slot_and_its_place() {
        let first = size(1280.0, 800.0);
        let (mut desk, mut kept) = opened(first, &APPS[..2]);
        let before = drawn(&desk, &kept, first);
        let again = Edit::Adopt {
            id: APPS[0].into(),
            title: "Calendar".into(),
            window: None,
        };
        apply(&mut desk, &mut kept, &again, size(1728.0, 1000.0));
        let after = drawn(&desk, &kept, first);
        let place = |list: &[(String, Rect)], id: &str| list.iter().find(|(w, _)| w == id).cloned();
        assert_eq!(place(&after, APPS[0]), place(&before, APPS[0]));
    }

    #[test]
    fn in_the_smallest_app_they_keep_the_minimum_size_and_stay_inside_it() {
        for screen in [size(1024.0, 500.0), size(1100.0, 600.0)] {
            let (desk, kept) = opened(screen, &APPS);
            for (id, r) in drawn(&desk, &kept, screen) {
                assert!(r.w >= MIN.w && r.h >= MIN.h, "{id} at {r:?}");
                assert!(r.x >= 0.0 && r.right() <= screen.w, "{id} at {r:?}");
                assert!(r.y >= 0.0 && r.bottom() <= screen.h, "{id} at {r:?}");
            }
        }
    }
}

mod arranged {
    use super::*;

    #[test]
    fn tile_and_cascade_keep_every_window_above_the_dock() {
        for screen in SCREEN_SIZES {
            for kind in [ArrangeKind::Tile, ArrangeKind::Cascade] {
                let (mut desk, mut kept) = opened(screen, &APPS);
                let edit = Edit::Arrange { kind, now: 1 };
                apply(&mut desk, &mut kept, &edit, screen);
                for (id, r) in drawn(&desk, &kept, screen) {
                    assert_arranged(&id, r, screen);
                }
            }
        }
    }

    #[test]
    fn the_spread_lays_every_card_above_the_dock_curved_or_flat() {
        for screen in SCREEN_SIZES {
            let stage = spread_stage(screen.w, screen.h);
            let above = screen.h - DOCK;
            for n in 1..=24 {
                for slot in spread_slots(n, stage, false)
                    .iter()
                    .chain(&flat_slots(n, stage))
                {
                    let box_ = slot.rect();
                    assert!(box_.bottom() <= above, "{n} cards: {box_:?} under the dock");
                    assert!(box_.w > 0.0 && box_.h > 0.0);
                }
            }
        }
    }
}
