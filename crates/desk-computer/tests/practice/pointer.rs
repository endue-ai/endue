//! The pointer: a press lands where it was sent, with the keys and for the time it was sent with.

use std::time::Duration;

use desk_computer::gesture::Gesture;
use desk_computer::input::{Button, DRAG_STEP, Mouse};
use desk_computer::keys::{Key, Modifiers};
use desk_computer::{Action, Control, ErrorCode, RateLimit, Verdict};

use super::driver::{Check, Practice};
use super::seen::{HEIGHT, LIST, PAD, STILL, Seen, TRACK, WIDTH, What};

pub const CHECKS: &[Check] = &[
    ("a_click_lands_where_it_is_sent", lands),
    ("each_button_is_its_own", buttons),
    ("a_double_and_a_triple_click_count", counts),
    ("keys_held_through_a_click_are_let_go_after_it", held),
    ("a_press_is_held_as_long_as_asked", long_press),
    ("a_drag_goes_from_its_start_to_its_end", drags),
    ("a_drag_passes_every_point_on_its_way", through),
    ("the_wheel_turns_by_the_lines_asked", wheel),
    ("a_stop_half_way_lets_go_of_the_button", stopped),
    ("the_pointer_is_read_where_it_was_put", moved),
    ("an_act_waits_while_the_person_holds_a_button", waits),
];

fn click(at: desk_computer::Point, button: Button, count: u8) -> Action {
    Action::Mouse(Mouse::Click { at, button, count })
}

/// `count` presses and as many releases.
pub fn clicked(count: usize) -> impl Fn(&[Seen]) -> bool {
    move |heard| heard.iter().filter(|s| s.what == What::Up).count() >= count
}

/// Where the lines are, in whole points of the window.
fn places(heard: &[Seen], what: What) -> Vec<(f64, f64)> {
    let of = heard.iter().filter(|s| s.what == what);
    of.map(|s| (s.x.round(), s.y.round())).collect()
}

fn lands(p: &Practice) {
    // The window's first and last points too: one point off would miss it.
    let spots = [
        (0, 0),
        (WIDTH - 1, HEIGHT - 1),
        PAD.middle(),
        PAD.at(0, 0),
        STILL.at(STILL.width - 1, STILL.height - 1),
    ];
    for spot in spots {
        let click = click(p.window.on_screen(spot), Button::Left, 1);
        let heard = p.hears(click, clicked(1));
        let at = (f64::from(spot.0), f64::from(spot.1));
        assert_eq!(places(&heard, What::Down), [at], "{heard:?}");
        assert_eq!(places(&heard, What::Up), [at], "{heard:?}");
        assert_eq!(heard.len(), 2, "a press and a release, no more: {heard:?}");
        assert!(
            heard
                .iter()
                .all(|s| s.button == "left" && s.held.is_empty())
        );
    }
}

fn buttons(p: &Practice) {
    for button in [Button::Right, Button::Middle, Button::Left] {
        let at = p.window.on_screen(STILL.middle());
        let heard = p.hears(click(at, button, 1), clicked(1));
        let pressed: Vec<&str> = heard.iter().map(|s| s.button.as_str()).collect();
        assert_eq!(pressed, [button.name(); 2], "{heard:?}");
    }
}

fn counts(p: &Practice) {
    for (count, place) in [(2, 40), (3, 90)] {
        let at = p.window.on_screen(STILL.at(place, place));
        let heard = p.hears(click(at, Button::Left, count), clicked(count.into()));
        let counted: Vec<u32> = heard
            .iter()
            .filter(|s| s.what == What::Down)
            .map(|s| s.clicks)
            .collect();
        let every: Vec<u32> = (1..=u32::from(count)).collect();
        assert_eq!(counted, every, "{heard:?}");
    }
}

fn held(p: &Practice) {
    let keys = |held: &[Key]| {
        held.iter()
            .fold(Modifiers::default(), |all, key| all.with(*key, true))
    };
    let at = p.window.on_screen(STILL.at(200, 40));
    for (held, named) in [
        (keys(&[Key::Shift]), vec!["shift"]),
        (keys(&[Key::Command, Key::Option]), vec!["cmd", "option"]),
    ] {
        let click = Gesture {
            modifiers: held,
            ..Gesture::new(Mouse::Click {
                at,
                button: Button::Left,
                count: 1,
            })
        };
        let heard = p.hears(Action::Gesture(click), clicked(1));
        let down = heard.iter().find(|s| s.what == What::Down).unwrap();
        assert_eq!(down.held, named, "{heard:?}");
    }
    let plain = p.hears(click(at, Button::Left, 1), clicked(1));
    assert!(plain.iter().all(|s| s.held.is_empty()), "{plain:?}");
}

fn long_press(p: &Practice) {
    let hold = Duration::from_millis(600);
    let press = Gesture {
        hold,
        ..Gesture::new(Mouse::Click {
            at: p.window.on_screen(STILL.middle()),
            button: Button::Left,
            count: 1,
        })
    };
    let heard = p.hears(Action::Gesture(press), clicked(1));
    let when = |what| heard.iter().find(|s| s.what == what).unwrap().ms;
    let took = when(What::Up) - when(What::Down);
    assert!((580..3000).contains(&took), "{took} ms: {heard:?}");
}

fn drags(p: &Practice) {
    let (from, to) = (TRACK.at(30, 30), TRACK.at(270, 130));
    let drag = Mouse::Drag {
        from: p.window.on_screen(from),
        to: p.window.on_screen(to),
    };
    let heard = p.hears(Action::Mouse(drag), clicked(1));
    let whole = |at: (i16, i16)| (f64::from(at.0), f64::from(at.1));
    assert_eq!(places(&heard, What::Down), [whole(from)]);
    assert_eq!(places(&heard, What::Up), [whole(to)]);
    let path = places(&heard, What::Drag);
    assert!(path.len() >= 10, "a path, not a jump: {path:?}");
    assert!(
        path.windows(2)
            .all(|w| w[0].0 <= w[1].0 && w[0].1 <= w[1].1),
        "it never turns back: {path:?}"
    );
    assert_eq!(path.last(), Some(&whole(to)));
}

fn through(p: &Practice) {
    let stops = [TRACK.at(250, 30), TRACK.at(250, 130), TRACK.at(40, 130)];
    let drag = Gesture {
        through: stops[..2].iter().map(|s| p.window.on_screen(*s)).collect(),
        ..Gesture::new(Mouse::Drag {
            from: p.window.on_screen(TRACK.at(40, 30)),
            to: p.window.on_screen(stops[2]),
        })
    };
    let heard = p.hears(Action::Gesture(drag), clicked(1));
    let path = places(&heard, What::Drag);
    let mut from = 0;
    for stop in stops {
        let at = (f64::from(stop.0), f64::from(stop.1));
        let found = path[from..].iter().position(|point| *point == at);
        from += found.unwrap_or_else(|| panic!("{at:?} is not on the way in order: {path:?}"));
    }
    let longest = path
        .windows(2)
        .map(|w| (w[1].0 - w[0].0).hypot(w[1].1 - w[0].1))
        .fold(0.0, f64::max);
    assert!(longest <= DRAG_STEP + 1.5, "a jump of {longest}: {path:?}");
}

fn wheel(p: &Practice) {
    let at = Some(p.window.on_screen(LIST.middle()));
    for (dx, dy) in [(0, 3), (0, -2), (2, 0), (-1, 0), (0, 20)] {
        let turned = |heard: &[Seen]| {
            let sum = |of: fn(&Seen) -> i32| heard.iter().map(of).sum::<i32>();
            (sum(|s| s.dx), sum(|s| s.dy))
        };
        let scroll = Action::Mouse(Mouse::Scroll { at, dx, dy });
        let heard = p.hears(scroll, |heard| turned(heard) == (dx, dy));
        assert_eq!(turned(&heard), (dx, dy), "and no more: {heard:?}");
        assert!(heard.iter().all(|s| s.what == What::Scroll));
        let (x, y) = LIST.middle();
        assert!(
            heard
                .iter()
                .all(|s| (s.x, s.y) == (f64::from(x), f64::from(y)))
        );
    }
}

fn stopped(p: &Practice) {
    let slow = Control::new(desk_computer::os(), |_: &Action| Verdict::Allow)
        .with_rate(RateLimit::new(20, 1));
    let stop = slow.stop_flag();
    let drag = Mouse::Drag {
        from: p.window.on_screen(TRACK.at(30, 30)),
        to: p.window.on_screen(TRACK.at(270, 130)),
    };
    p.stays_home(&Action::Mouse(drag));
    let error = std::thread::scope(|scope| {
        let dragging = scope.spawn(|| slow.mouse(drag));
        std::thread::sleep(Duration::from_millis(400));
        stop.raise();
        dragging.join().unwrap().unwrap_err()
    });
    assert_eq!(error.code, ErrorCode::Cancelled, "{}", error.message);
    let heard = p.window.heard(clicked(1));
    assert_eq!(places(&heard, What::Down).len(), 1);
    let moves = places(&heard, What::Drag).len();
    assert!((1..15).contains(&moves), "it ended on the way: {heard:?}");
    let pressing = p.control.computer().pressing().unwrap();
    assert!(!pressing, "no button is left down");
}

/// A press that the desk's own control did not send is the person's: theirs ends first, however
/// still they hold it.
fn waits(p: &Practice) {
    let person = Control::new(desk_computer::os(), |_: &Action| Verdict::Allow);
    let press = Gesture {
        hold: Duration::from_millis(1500),
        ..Gesture::new(Mouse::Click {
            at: p.window.on_screen(STILL.middle()),
            button: Button::Left,
            count: 1,
        })
    };
    p.stays_home(&Action::Gesture(press.clone()));
    std::thread::scope(|scope| {
        scope.spawn(|| person.act(Action::Gesture(press)).unwrap());
        p.window.begins(|heard| !heard.is_empty());
        let heard = p.hears(
            click(p.window.on_screen(PAD.middle()), Button::Left, 1),
            clicked(2),
        );
        let whole = |at: (i16, i16)| (f64::from(at.0), f64::from(at.1));
        let ups = places(&heard, What::Up);
        assert_eq!(ups, [whole(STILL.middle()), whole(PAD.middle())]);
        assert_eq!(places(&heard, What::Down), [whole(PAD.middle())]);
    });
}

fn moved(p: &Practice) {
    let to = p.window.on_screen(PAD.at(33, 44));
    p.act(Action::Mouse(Mouse::Move { to }));
    let at = p.control.computer().pointer_position().unwrap();
    assert!(at.distance(to) < 1.0, "{at} is not {to}");
    assert!(p.window.quiet().is_empty(), "a move alone presses nothing");
}
