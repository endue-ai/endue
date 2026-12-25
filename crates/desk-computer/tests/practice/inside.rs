//! Acts that leave the pointer to the person (ADR 1015): the window gets each as if a hand had made it
//! there, the pointer stays where it is, and the system counts no input. Alone, in half a minute and
//! without the pointer: `cargo test -p desk-computer --test practice -- --ignored inside_`.

use std::time::Duration;

use desk_computer::gesture::Gesture;
use desk_computer::input::{Button, Mouse};
use desk_computer::keys::{Key, Modifiers};
use desk_computer::{Action, Control, Point};

use super::driver::{Check, Practice};
use super::home;
use super::pointer::clicked;
use super::seen::{BUTTON, HEIGHT, LIST, PAD, STILL, Seen, WIDTH, What};
use super::window::Window;

pub const CHECKS: &[Check] = &[
    ("inside_a_click_lands_where_it_is_sent", lands),
    ("inside_each_button_and_every_press_count", buttons),
    ("inside_keys_are_held_that_nobody_presses", held),
    ("inside_the_wheel_turns_by_the_lines_asked", wheel),
    ("inside_the_systems_button_is_pressed", systems),
    ("inside_a_window_behind_scrolls_where_it_stands", behind),
    ("inside_a_press_brings_a_window_behind_forward", forward),
    ("inside_the_system_counts_no_input", uncounted),
];

/// Where a second window goes: its left part is over the first one's right.
const BESIDE: (i16, i16) = (400, 130);

fn click(at: Point, button: Button, count: u8) -> Action {
    Action::Mouse(Mouse::Click { at, button, count })
}

fn wheel_at(at: Point, dx: i32, dy: i32) -> Action {
    let at = Some(at);
    Action::Mouse(Mouse::Scroll { at, dx, dy })
}

fn leaving(p: &Practice) -> Control {
    let control = p.control.clone().leaving_the_pointer();
    assert!(control.leaves_pointer(), "this Mac knows how");
    control
}

/// Do `action` in `window` with the pointer left alone, and answer what the window heard of it.
fn hears(
    p: &Practice,
    window: &Window,
    action: Action,
    enough: impl Fn(&[Seen]) -> bool,
) -> Vec<Seen> {
    let control = leaving(p);
    let what = action.describe();
    let pointer = || control.computer().pointer_position().unwrap();
    if let Err(why) = home::stays(window, control.computer().as_ref(), &action) {
        panic!("not sent: {what}: {why}");
    }
    assert!(!control.takes_pointer(&action), "{what}");
    let before = pointer();
    if let Err(e) = control.act(action) {
        panic!("{what}: {}", e.message);
    }
    let heard = window.heard(enough);
    let after = pointer();
    assert!(after.distance(before) < 1.0, "{what}: {before} to {after}");
    assert!(!control.computer().pressing().unwrap(), "{what}");
    heard
}

fn whole(at: (i16, i16)) -> (f64, f64) {
    (f64::from(at.0), f64::from(at.1))
}

fn lands(p: &Practice) {
    let last = (WIDTH - 1, HEIGHT - 1);
    for spot in [(0, 0), last, PAD.middle(), STILL.at(1, 1)] {
        let click = click(p.window.on_screen(spot), Button::Left, 1);
        let heard = hears(p, &p.window, click, clicked(1));
        let places: Vec<_> = heard
            .iter()
            .map(|s| (s.what, (s.x.round(), s.y.round())))
            .collect();
        let there = [(What::Down, whole(spot)), (What::Up, whole(spot))];
        assert_eq!(places, there, "{heard:?}");
        assert!(heard.iter().all(|s| s.held.is_empty()), "{heard:?}");
    }
}

fn buttons(p: &Practice) {
    for (button, count, x) in [
        (Button::Left, 2, 40),
        (Button::Left, 3, 100),
        (Button::Right, 1, 160),
        (Button::Middle, 1, 220),
    ] {
        let at = p.window.on_screen(STILL.at(x, 60));
        let heard = hears(
            p,
            &p.window,
            click(at, button, count),
            clicked(count.into()),
        );
        assert!(heard.iter().all(|s| s.button == button.name()), "{heard:?}");
        let downs = heard.iter().filter(|s| s.what == What::Down);
        let counted: Vec<u32> = downs.map(|s| s.clicks).collect();
        let every: Vec<u32> = (1..=u32::from(count)).collect();
        assert_eq!(counted, every, "{heard:?}");
    }
}

fn held(p: &Practice) {
    let modifiers = Modifiers::default()
        .with(Key::Command, true)
        .with(Key::Shift, true);
    let press = Gesture {
        modifiers,
        hold: Duration::from_millis(300),
        ..Gesture::new(Mouse::Click {
            at: p.window.on_screen(STILL.at(200, 40)),
            button: Button::Left,
            count: 1,
        })
    };
    let heard = hears(p, &p.window, Action::Gesture(press), clicked(1));
    let down = heard.iter().find(|s| s.what == What::Down).unwrap();
    assert_eq!(down.held, ["cmd", "shift"], "{heard:?}");
    let up = heard.iter().find(|s| s.what == What::Up).unwrap();
    assert!((280..2000).contains(&(up.ms - down.ms)), "{heard:?}");
    assert_eq!(heard.len(), 2, "no key was pressed for it: {heard:?}");
    let plain = click(p.window.on_screen(STILL.middle()), Button::Left, 1);
    let heard = hears(p, &p.window, plain, clicked(1));
    assert!(heard.iter().all(|s| s.held.is_empty()), "{heard:?}");
}

/// How far `heard` turned the wheel, across and down.
fn turned(heard: &[Seen]) -> (i32, i32) {
    let sum = |of: fn(&Seen) -> i32| heard.iter().map(of).sum::<i32>();
    (sum(|s| s.dx), sum(|s| s.dy))
}

fn wheel(p: &Practice) {
    let at = p.window.on_screen(LIST.middle());
    for (dx, dy) in [(0, 3), (0, -2), (2, 0), (-1, 0), (0, 20)] {
        let scroll = wheel_at(at, dx, dy);
        let heard = hears(p, &p.window, scroll, |heard| turned(heard) == (dx, dy));
        assert_eq!(turned(&heard), (dx, dy), "and no more: {heard:?}");
        let there = |s: &Seen| (s.x.round(), s.y.round()) == whole(LIST.middle());
        assert!(heard.iter().all(there), "{heard:?}");
    }
}

fn systems(p: &Practice) {
    let press = click(p.window.on_screen(BUTTON.middle()), Button::Left, 1);
    let pressed = |s: &Seen| s.what == What::Pressed;
    let heard = hears(p, &p.window, press, |heard| heard.iter().any(pressed));
    assert_eq!(heard.len(), 1, "{heard:?}");
}

fn front(p: &Practice) -> Option<i32> {
    let app = p.control.computer().front_app().unwrap();
    app.map(|app| app.pid)
}

fn behind(p: &Practice) {
    let other = Window::open_at(BESIDE);
    assert_eq!(front(p), Some(other.pid));
    let scroll = wheel_at(p.window.on_screen(LIST.middle()), 0, 4);
    let heard = hears(p, &p.window, scroll, |heard| turned(heard) == (0, 4));
    assert_eq!(turned(&heard), (0, 4), "{heard:?}");
    assert_eq!(front(p), Some(other.pid), "it stayed behind");
    assert!(other.quiet().is_empty());
}

fn forward(p: &Practice) {
    let other = Window::open_at(BESIDE);
    assert_eq!(front(p), Some(other.pid));
    let press = || click(p.window.on_screen(PAD.middle()), Button::Left, 1);
    assert!(leaving(p).takes_front(&press()));
    let heard = hears(p, &p.window, press(), clicked(1));
    assert_eq!(heard.len(), 2, "a press and a release, no more: {heard:?}");
    assert_eq!(front(p), Some(p.window.pid));
    assert!(!leaving(p).takes_front(&press()), "it is there now");
    assert!(other.quiet().is_empty());
}

fn uncounted(p: &Practice) {
    let computer = p.control.computer();
    let ages = || (computer.input_age().unwrap(), computer.typed_age().unwrap());
    let before = ages();
    let press = click(p.window.on_screen(PAD.middle()), Button::Left, 1);
    hears(p, &p.window, press, clicked(1));
    let scroll = wheel_at(p.window.on_screen(LIST.middle()), 0, 2);
    hears(p, &p.window, scroll, |heard| turned(heard) == (0, 2));
    let after = ages();
    let grew = after.0 > before.0 && after.1 > before.1;
    assert!(grew, "hands off meanwhile? {before:?}, then {after:?}");
}
