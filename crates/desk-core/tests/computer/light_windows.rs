//! An agent's light on another app's window (ADR 0970): on the button that does the act, else on its
//! title bar where nothing lies over it; along with a window that was moved, raised or opened until it
//! stands still or another act begins, and nothing waits for that; and for keys that go to an app
//! which tells no field.

use std::sync::Arc;
use std::time::Duration;

use desk_computer::fake::FakeComputer;
use desk_computer::screen::Window;
use desk_computer::{Computer, Place, Point};
use desk_core::Core;
use serde_json::{Value, json};

use super::fake::*;
use super::light::{SECOND, mira, page, seat};
use super::support::*;

/// The title bars of Safari's window and TextEdit's, where nothing lies over them.
const SAFARIS: Point = Point { x: 175.0, y: 14.0 };
const TEXTEDITS: Point = Point { x: 895.0, y: 14.0 };

fn safari(x: f64, y: f64) -> Window {
    let mut window = window(7, 412, "Safari", SAFARI, x);
    window.bounds.y = y;
    window
}

fn textedit(x: f64) -> Window {
    window(9, 530, "TextEdit", TEXTEDIT, x)
}

fn act(core: &Core, params: Value) -> Vec<(String, Option<Point>)> {
    mira(core, "computer.windows.act", params)
}

/// Where the light is as the shell looks now.
fn looks(core: &Core) -> Place {
    core.computer_hand(SECOND).place
}

#[test]
fn a_window_is_taken_by_its_title_bar_and_takes_the_light_along() {
    let half = json!({ "window": 7, "act": "frame", "place": "right-half" });
    // One that keeps its size shows where she took it: the light went nowhere from there.
    let (core, _) = seat("computer-light-window-kept", page().with_fixed(vec![7]));
    let mut params = half.clone();
    params["scope"] = control(None);
    let deliveries = core.events().subscribe_addressed();
    let (_, done) = held(&core, &deliveries, "once", || {
        call(&core, MIRA, "computer.windows.act", params)
    });
    assert!(done.is_err(), "it was not moved: {done:?}");
    let place = looks(&core);
    assert_eq!((place.hand, place.stride.nth), (Some(SAFARIS), 1));

    let (core, fake) = seat("computer-light-window-moved", page());
    act(&core, half);
    let bounds = fake
        .windows(desk_computer::screen::WindowScope::All)
        .unwrap()[0]
        .bounds;
    let there = Point::new(bounds.x + bounds.width / 4.0, bounds.y + 14.0);
    let place = looks(&core);
    assert_eq!(place.hand, Some(there), "where it went");
    assert_eq!((place.stride.nth, place.stride.presses), (2, false));
    assert!(!place.stride.along, "it goes there by itself");
    assert!(fake.posted().is_empty(), "no pointer was taken");
}

#[test]
fn a_window_on_its_way_is_kept_up_with_until_it_stands_still() {
    let (core, fake) = seat("computer-light-window-way", page());
    act(&core, json!({ "window": 7, "act": "raise" }));
    // It still glides, as a window that leaves the Dock does.
    for (x, along) in [(40.0, false), (80.0, true), (120.0, true)] {
        fake.set_windows(vec![safari(x, 60.0)]);
        let place = looks(&core);
        assert_eq!(place.hand, Some(Point::new(x + 175.0, 74.0)));
        assert_eq!(place.stride.along, along, "on it once it came to it");
    }
    let last = looks(&core);
    std::thread::sleep(Duration::from_millis(700));
    assert_eq!(looks(&core), last, "it stands still");
    // The person moves it a while later.
    fake.set_windows(vec![safari(500.0, 300.0)]);
    assert_eq!(looks(&core), last, "that is theirs");
}

#[test]
fn a_window_is_closed_minimised_and_made_full_screen_on_its_buttons() {
    for (name, act_name, x) in [
        ("close", "close", 20.0),
        ("minimise", "minimize", 40.0),
        ("full", "full-screen", 60.0),
    ] {
        let (core, _) = seat(&format!("computer-light-window-{name}"), page());
        let told = act(&core, json!({ "window": 7, "act": act_name }));
        let button = Some(Point::new(x, 14.0));
        assert!(told.iter().all(|(_, at)| *at == button), "{name}: {told:?}");
        let place = looks(&core);
        assert!(place.stride.presses, "{name}");
        assert_eq!(place.hand, button, "{name}: it stays where it pressed");
    }
}

#[test]
fn a_title_bar_with_something_over_it_is_taken_further_along_and_a_covered_one_not_at_all() {
    let frame = json!({ "window": 7, "act": "minimize" });
    let (core, fake) = seat("computer-light-window-partly", page());
    fake.set_windows(vec![textedit(-500.0), safari(0.0, 0.0)]);
    let told = act(&core, frame.clone());
    assert_eq!(told[0].1, Some(Point::new(350.0, 14.0)), "{told:?}");
    let (core, fake) = seat("computer-light-window-covered", page());
    fake.set_windows(vec![textedit(0.0), safari(0.0, 0.0)]);
    let told = act(&core, frame);
    assert!(told.iter().all(|(_, at)| at.is_none()), "{told:?}");
}

#[test]
fn a_small_window_and_one_partly_off_the_screen_have_it_on_them() {
    let mut small = safari(300.0, 200.0);
    small.bounds.width = 120.0;
    small.bounds.height = 20.0;
    let (core, fake) = seat("computer-light-window-small", page());
    fake.set_windows(vec![small]);
    let told = act(&core, json!({ "window": 7, "act": "raise" }));
    assert_eq!(told[0].1, Some(Point::new(360.0, 210.0)), "{told:?}");
}

#[test]
fn a_window_from_the_dock_and_an_app_opened_bring_the_light() {
    let (core, fake) = seat("computer-light-window-dock", page());
    let mut hidden = textedit(720.0);
    hidden.on_screen = false;
    fake.set_windows(vec![safari(0.0, 0.0), hidden]);
    act(&core, json!({ "window": 9, "act": "raise" }));
    assert_eq!(looks(&core).hand, Some(TEXTEDITS));

    let (core, fake) = seat("computer-light-window-app", page());
    fake.set_windows(vec![safari(0.0, 0.0)]);
    let told = mira(
        &core,
        "computer.apps.launch",
        json!({ "bundleId": TEXTEDIT }),
    );
    assert!(told.iter().all(|(_, at)| at.is_none()), "{told:?}");
    assert_eq!(looks(&core).hand, None, "its window is not there yet");
    fake.set_windows(vec![textedit(720.0), safari(0.0, 0.0)]);
    let place = looks(&core);
    assert_eq!((place.hand, place.stride.presses), (Some(TEXTEDITS), false));
}

#[test]
fn another_act_lets_go_of_the_window() {
    let (core, fake) = seat("computer-light-window-next", page());
    fake.set_windows(vec![safari(0.0, 0.0)]);
    mira(
        &core,
        "computer.apps.launch",
        json!({ "bundleId": TEXTEDIT }),
    );
    let click = json!({ "x": 90.0, "y": 80.0 });
    mira(&core, "computer.input.click", click);
    fake.set_windows(vec![textedit(720.0), safari(0.0, 0.0)]);
    assert_eq!(looks(&core).hand, Some(Point::new(90.0, 80.0)));
}

#[test]
fn a_window_the_person_moved_themselves_through_an_app_takes_nothing_along() {
    let (core, fake) = seat("computer-light-window-own", page());
    let raise = json!({ "window": 9, "act": "raise", "scope": control(None) });
    call(&core, APP, "computer.windows.act", raise).unwrap();
    fake.set_windows(vec![textedit(100.0)]);
    assert_eq!(looks(&core), Place::default());
}

#[test]
fn keys_to_an_app_that_tells_no_field_show_on_its_window() {
    let (core, _) = seat("computer-light-window-keys", page());
    let key = json!({ "keys": ["cmd+l"] });
    let told = mira(&core, "computer.input.keys", key.clone());
    assert_eq!(told[0].1, Some(SAFARIS), "{told:?}");
    assert!(!looks(&core).stride.presses, "keys press no place");
    // What she just clicked there has the keys: the light does not leave it.
    let click = json!({ "x": 90.0, "y": 380.0 });
    mira(&core, "computer.input.click", click);
    let told = mira(&core, "computer.input.keys", key);
    let clicked = Some(Point::new(90.0, 380.0));
    assert!(told.iter().all(|(_, at)| *at == clicked), "{told:?}");
}

#[test]
fn a_verb_shows_on_the_window_of_its_app() {
    let (core, _): (Core, Arc<FakeComputer>) = seat("computer-light-window-verb", page());
    let verb = json!({ "app": TEXTEDIT, "verb": "find", "about": "mina" });
    mira(&core, "computer.do", verb);
    assert_eq!(looks(&core).hand, Some(TEXTEDITS));
}
