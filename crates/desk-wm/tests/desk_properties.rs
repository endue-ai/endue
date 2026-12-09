//! The desk's invariants as properties (#928, proptest): any run of the runtime's edits, window
//! commands and drags over several windows and desktops loses no window and doubles none, keeps
//! the focus order whole, leaves each window where a person can reach it, and is saved and read
//! back as the same desk. Pure state. The seed is fixed (`PROPTEST_RNG_SEED` picks another;
//! `PROPTEST_CASES` runs more), and failures are not written back into the tree.

mod common;
#[path = "desk_properties/places.rs"]
mod places;
#[path = "desk_properties/run.rs"]
mod run;
#[path = "desk_properties/steps.rs"]
mod steps;

use std::collections::{BTreeMap, BTreeSet};

use desk_wm::*;
use places::{DRAWER, SLOT, apps, drawn, is_away, places, showing, slots};
use proptest::prelude::*;
use proptest::strategy::ValueTree;
use proptest::test_runner::{RngSeed, TestCaseError, TestRunner};
use run::{Did, Run};
use steps::{Step, profile, steps};

const SEED: u64 = 0x0928_c0de_5eed;

fn config() -> ProptestConfig {
    let default = ProptestConfig::default();
    let rng_seed = if std::env::var_os("PROPTEST_RNG_SEED").is_some() {
        default.rng_seed
    } else {
        RngSeed::Fixed(SEED)
    };
    ProptestConfig {
        failure_persistence: None,
        rng_seed,
        ..default
    }
}

/// The name of window `p` in the focus order: the app it shows, else the tab it shows.
fn stop(desk: &Desk, p: &Placement) -> String {
    let shown = desk.shown_apps(p).pop();
    shown.unwrap_or_else(|| format!("{}/{}", p.id, p.shown().id))
}

fn sorted(mut ids: Vec<String>) -> Vec<String> {
    ids.sort();
    ids
}

/// The places each window had, and the sizes Tile gave: what a person may come back to.
struct Known {
    had: Vec<(DesktopId, Rect)>,
    tiled: Vec<Size>,
}

/// A window as it is when it fills nothing: on desktop `desktop`, drawn at `rect`.
struct Lying {
    desktop: DesktopId,
    p: Placement,
    rect: Rect,
}

fn lying(desk: &Desk, screen: Size) -> Vec<Lying> {
    let mut all = Vec::new();
    for d in desk.desktops() {
        let (pan, rail) = (desk.pan_of(&d.id), desk.rail_shown(d.id.as_str()));
        for p in desk.windows_of(d.id.as_str()) {
            let p = unfilled(&p);
            all.push(Lying {
                desktop: d.id.clone(),
                rect: screen_rect(&p, pan, screen.w, screen.h, rail),
                p,
            });
        }
    }
    all
}

impl Known {
    /// The two profiles' places, which a profile switched to and an undo bring back.
    fn new() -> Known {
        let both = (0..2).flat_map(|n| profile(n).desktops);
        let had = both.flat_map(|(d, l)| {
            let rects: Vec<Rect> = l.surfaces.iter().map(Placement::rect).collect();
            rects.into_iter().map(move |r| (d.clone(), r))
        });
        Known {
            had: had.collect(),
            tiled: Vec::new(),
        }
    }

    fn learn(&mut self, desk: &Desk) {
        for d in desk.desktops() {
            let drawn = desk.windows_of(d.id.as_str());
            let placed = desk.layout_of(d.id.as_str()).surfaces;
            let slots = slot_windows(&desk.adopted, |_| false);
            for p in drawn.into_iter().chain(placed).chain(slots) {
                let place = (d.id.clone(), unfilled(&p).rect());
                if !self.had.contains(&place) {
                    self.had.push(place);
                }
            }
        }
    }

    /// Window `w` lies where the desk allows after `step` did `did`, among windows that lay as
    /// `before` says.
    fn allows(
        &self,
        w: &Lying,
        step: Step,
        did: &Did,
        before: &[Lying],
        screen: Size,
    ) -> Result<(), TestCaseError> {
        let Lying {
            desktop,
            p,
            rect: r,
        } = w;
        let said = format!(
            "after {step:?}, {} of desktop {desktop} at {r:?} of {screen:?}",
            p.id
        );
        let small = r.w < MIN.w || r.h < MIN.h;
        prop_assert!(
            !small || self.tiled.contains(&Size { w: r.w, h: r.h }),
            "small: {said}"
        );
        if is_floating(p) {
            prop_assert_eq!(*r, clamp_rect(*r, screen.w, screen.h), "{}", said);
            return Ok(());
        }
        let reach = within_reach(*r, screen, &[]);
        // Where it lay: the pan, another desk and a desk of another size take it out of sight, and
        // the person brings it back.
        let lay = self.had.contains(&(desktop.clone(), p.rect()));
        let drawn_there = before.iter().any(|b| b.rect == *r);
        if reach == *r || lay || drawn_there {
            return Ok(());
        }
        match (step, &did.resized) {
            // A resize keeps the title bar under the bar of the desk; its edges go where they are
            // pulled.
            (_, Some((id, north))) if *id == p.id && (!north || reach.y == r.y) => {}
            // Where it was put away, or aside of a window that is there now.
            (Step::BringBack(_), _) => {
                let aside = |h: &Rect| p.x - h.x == p.y - h.y && (p.x - h.x) % 24.0 == 0.0;
                prop_assert!(
                    self.had.iter().any(|(_, h)| aside(h)),
                    "out of reach: {said}"
                );
            }
            _ => prop_assert!(false, "out of reach: {said}"),
        }
        Ok(())
    }
}

proptest! {
    #![proptest_config(config())]

    /// On one desktop, in the drawer, or in its slot on every desktop: once, until it is closed.
    /// An app that runs has its window, or is a tab of one, and no app is in two (#1049).
    #[test]
    fn no_window_is_lost_or_doubled(steps in steps()) {
        let mut run = Run::new();
        let mut there: BTreeSet<String> = places(run.wm.desk()).into_keys().collect();
        for step in steps {
            let did = run.take(step);
            let desk = run.wm.desk();
            let now = places(desk);
            for (id, at) in &now {
                prop_assert_eq!(at.len(), 1, "after {:?}, {} is at {:?}", step, id, at);
            }
            there.retain(|id| !did.closed.contains(id));
            there.extend(did.opened);
            for id in &there {
                prop_assert!(now.contains_key(id), "after {step:?}, {id} is lost: {now:?}");
            }
            let shown = apps(desk);
            for a in &desk.adopted {
                prop_assert!(shown.contains(&a.id), "after {step:?}, {} is in no window", a.id);
            }
            for (app, windows) in showing(desk) {
                prop_assert!(windows.len() < 2, "after {step:?}, {app} is in {windows:?}");
            }
            for d in desk.desktops() {
                prop_assert_eq!(slots(desk, &d.id), slots(desk, &desk.here()), "after {:?}", step);
            }
            there = now.into_keys().collect();
        }
    }

    /// And a window stays where the person puts it, though a layout names its app for a window of
    /// another name: of those drawn at once, one shows the app (#1049).
    #[test]
    fn a_window_stays_where_it_is_put(steps in steps()) {
        let mut run = Run::new();
        run.adopt("endue.calendar");
        for step in steps {
            let did = run.take(step);
            let desk = run.wm.desk();
            let now = places(desk);
            for id in did.put {
                let placed = now.get(&id).is_some_and(|at| at[0] != SLOT);
                prop_assert!(placed, "after {step:?}, {id} is not there: {now:?}");
            }
            for d in desk.desktops() {
                for (app, windows) in drawn(desk, &d.id) {
                    prop_assert!(windows.len() < 2, "after {step:?}, {app} is in {windows:?}");
                }
            }
        }
    }

    /// And walked from the window in use, each window is in use once.
    #[test]
    fn the_focus_order_names_each_window_once(steps in steps()) {
        let mut run = Run::new();
        for step in steps {
            run.take(step);
            let mut desk = run.wm.desk().clone();
            let windows = desk.windows();
            let stops = windows.iter().map(|p| stop(&desk, p)).collect();
            prop_assert_eq!(sorted(desk.focus_order()), sorted(stops), "after {:?}", step);
            let mut used = Vec::new();
            for _ in &windows {
                desk.focus_next(1);
                used.extend(desk.focused_window());
            }
            let ids = windows.into_iter().map(|p| p.id).collect();
            prop_assert_eq!(sorted(used), sorted(ids), "after {:?}", step);
        }
    }

    /// A window that fills a part of the desk covers that part. Any other, and that one where it
    /// comes back to, is no smaller than the smallest there is and has its title bar in reach,
    /// unless the person left it elsewhere.
    #[test]
    fn every_window_lies_where_the_desk_allows(steps in steps()) {
        let mut run = Run::new();
        let mut known = Known::new();
        known.learn(run.wm.desk());
        for step in steps {
            let before = lying(run.wm.desk(), run.wm.screen());
            let did = run.take(step);
            let (desk, screen) = (run.wm.desk(), run.wm.screen());
            let Size { w: vw, h: vh } = screen;
            let rail = desk.rail_shown(desk.here());
            for p in desk.windows() {
                if let Some(fill) = p.fill {
                    let drawn = screen_rect(&p, desk.pan_of(&desk.here()), vw, vh, rail);
                    let part = snap_rect(fill, vw, vh, rail);
                    prop_assert_eq!(drawn, part, "after {:?}, {}", step, p.id);
                    prop_assert!(p.restore.is_some(), "after {step:?}, {} has no way back", p.id);
                }
            }
            if matches!(step, Step::Arrange(ArrangeKind::Tile)) {
                known.tiled.extend(desk.windows().iter().map(|p| Size { w: p.w, h: p.h }));
            }
            for w in lying(desk, screen) {
                // A slot is in sight where its app opened, whatever the desktops are panned to.
                let slotted = slots(desk, &w.desktop).contains(&w.p.id);
                let opened = matches!(step, Step::Mount(_)) && w.desktop == desk.here()
                    && before.iter().all(|b| b.p.id != w.p.id);
                if !slotted || opened {
                    known.allows(&w, step, &did, &before, screen)?;
                }
            }
            known.learn(desk);
        }
    }

    #[test]
    fn a_saved_session_reads_back_as_the_same_desk(steps in steps()) {
        let mut run = Run::new();
        for step in steps {
            run.take(step);
        }
        let desk = run.wm.desk();
        let text = serde_json::to_string(desk).unwrap();
        prop_assert_eq!(&serde_json::from_str::<Desk>(&text).unwrap(), desk);
        // And what the runtime keeps of it for its next start.
        let back = run.reopened();
        prop_assert_eq!(back.desktops(), desk.desktops());
        prop_assert_eq!(back.here(), desk.here());
        prop_assert_eq!(&back.drawer, &desk.drawer);
        for d in desk.desktops() {
            prop_assert_eq!(back.layout_of(d.id.as_str()), desk.layout_of(d.id.as_str()));
            prop_assert_eq!(back.pan_of(&d.id), desk.pan_of(&d.id));
        }
        // An app's later windows come back when it opens them (ADR 0212).
        let windows = |desk: &Desk| -> BTreeMap<String, Vec<String>> {
            let all = places(desk).into_iter();
            all.filter(|(id, at)| at[0] != SLOT || app_of(id) == id).collect()
        };
        prop_assert_eq!(windows(&back), windows(desk));
        let slots = |desk: &Desk| -> Vec<(String, Option<usize>, Option<Offset>)> {
            let first = |a: &&Adopted| app_of(&a.id) == a.id && !is_away(desk, &a.id);
            let slots = desk.adopted.iter().filter(first);
            slots.map(|a| (a.id.clone(), a.slot, a.at)).collect()
        };
        prop_assert_eq!(slots(&back), slots(desk));
    }
}

/// What a step came by, so that a change to the steps cannot leave the properties idle.
fn came_by(step: Step, did: &Did, was: &Desk, desk: &Desk) -> [(&'static str, bool); 10] {
    let placing = |d: &&Desktop| !desk.desktop_is_empty(d.id.as_str());
    let fills = |desk: &Desk, full: bool| {
        let filling = |p: &&Placement| p.fill.is_some_and(|f| (f == Fill::Full) == full);
        desk.windows().iter().filter(filling).count()
    };
    let away = |desk: &Desk| places(desk).values().filter(|at| at[0] == DRAWER).count();
    let closing = matches!(step, Step::Close(_) | Step::CloseTab(_));
    [
        ("four windows", desk.windows().len() > 3),
        (
            "windows on three desktops",
            desk.desktops().iter().filter(placing).count() > 2,
        ),
        ("a window closed", closing && !did.closed.is_empty()),
        ("a window snapped", fills(desk, false) > fills(was, false)),
        ("a window maximized", fills(desk, true) > fills(was, true)),
        ("a window put away", away(desk) > away(was)),
        ("a window brought back", away(desk) < away(was)),
        (
            "two tabs in a window",
            desk.windows().iter().any(|p| p.tabs().len() > 1),
        ),
        ("a window out of the app", !desk.out_windows().is_empty()),
        (
            "a move taken back",
            matches!(step, Step::Undo) && desk != was,
        ),
    ]
}

#[test]
fn the_runs_come_by_all_a_desk_does() {
    const RUNS: usize = 256;
    let mut runner = TestRunner::new(config());
    let mut seen: BTreeMap<&str, BTreeSet<usize>> = BTreeMap::new();
    for n in 0..RUNS {
        let mut run = Run::new();
        for step in steps().new_tree(&mut runner).unwrap().current() {
            let (was, screen) = (run.wm.desk().clone(), run.wm.screen());
            let did = run.take(step);
            let resized = ("a desk of another size", run.wm.screen() != screen);
            let checks = came_by(step, &did, &was, run.wm.desk());
            for (what, so) in checks.into_iter().chain([resized]) {
                seen.entry(what).or_default().extend(so.then_some(n));
            }
        }
    }
    for (what, runs) in seen {
        assert!(
            runs.len() > RUNS / 10,
            "{what}: in {} runs of {RUNS}",
            runs.len()
        );
    }
}
