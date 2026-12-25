//! A mouse act goes into its window and leaves the pointer to the person (ADR 1015), a press in one
//! behind brings it forward, and a drag needs the pointer: over `FakeComputer`, on a `FakeClock` where
//! the time matters.

use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::time::Duration;

use desk_computer::fake::{Call, FakeClock, FakeComputer};
use desk_computer::gesture::Gesture;
use desk_computer::input::{Button, Event, Mouse};
use desk_computer::keys::{Key, Modifiers};
use desk_computer::screen::{Window, WindowAct};
use desk_computer::{
    Action, Control, Error, ErrorCode, Hands, HandsState, Point, RateLimit, Rect, StopFlag,
};

#[path = "inside/behind.rs"]
mod behind;
mod support;
use support::{StopOnSleep, allow, app};

const CHROME: i32 = 501;
const NOTES: i32 = 502;
const DOCK: i32 = 503;
/// Where the person has the pointer.
const THEIRS: Point = Point { x: 30.0, y: 700.0 };

fn window(id: u32, pid: i32, bundle: &str, bounds: Rect) -> Window {
    Window {
        id,
        pid,
        app: bundle.rsplit('.').next().unwrap_or(bundle).to_owned(),
        bundle_id: Some(bundle.to_owned()),
        title: None,
        bounds,
        layer: 0,
        on_screen: true,
        alpha: 1.0,
    }
}

/// Chrome on the left half, notes, which is in front, on a display left of the main one, the Dock under
/// both.
fn screen() -> FakeComputer {
    let at = Rect::new;
    let front = |pid, bundle, active| {
        let mut app = app(pid, bundle);
        app.active = active;
        app
    };
    let fake = FakeComputer::new()
        .with_windows(vec![
            window(1, CHROME, "com.google.Chrome", at(0.0, 25.0, 700.0, 600.0)),
            window(2, NOTES, "com.apple.Notes", at(-900.0, 25.0, 800.0, 600.0)),
            window(3, DOCK, "com.apple.dock", at(200.0, 820.0, 900.0, 80.0)),
        ])
        .with_apps(vec![
            front(CHROME, "com.google.Chrome", false),
            front(NOTES, "com.apple.Notes", true),
        ])
        .posting_inside();
    fake.press_at(THEIRS);
    fake
}

fn on(fake: FakeComputer) -> (Arc<FakeComputer>, Control) {
    let fake = Arc::new(fake);
    let control = Control::new(fake.clone(), allow).leaving_the_pointer();
    (fake, control)
}

/// A screen and a control on one fake clock, the control with the default hands.
fn on_clock() -> (Arc<FakeComputer>, Arc<FakeClock>, Control) {
    let clock = Arc::new(FakeClock::new());
    let (fake, control) = on(screen().with_clock(clock.clone()));
    let control = control
        .with_clock(clock.clone())
        .with_hands(Hands::default());
    (fake, clock, control)
}

fn ms(n: u64) -> Duration {
    Duration::from_millis(n)
}

fn click(at: Point) -> Mouse {
    Mouse::Click {
        at,
        button: Button::Left,
        count: 1,
    }
}

fn never(_: HandsState) -> Result<(), Error> {
    panic!("it waits for nobody")
}

/// In Chrome, which is behind, and in notes, which is in front.
const BEHIND: Point = Point { x: 100.0, y: 200.0 };
const FRONT: Point = Point {
    x: -500.0,
    y: 200.0,
};

fn wheel(at: Point) -> Mouse {
    Mouse::Scroll {
        at: Some(at),
        dx: 0,
        dy: 3,
    }
}

/// The windows an act brought to the front, and when.
fn raised(fake: &FakeComputer) -> Vec<(Duration, u32)> {
    let of = |(at, call)| match call {
        Call::Window(id, WindowAct::Raise) => Some((at, id)),
        _ => None,
    };
    fake.timeline().into_iter().filter_map(of).collect()
}

/// When the first event went into a window.
fn sent_at(fake: &FakeComputer) -> Duration {
    let mut calls = fake.timeline().into_iter();
    let sent = calls.find(|(_, call)| matches!(call, Call::PostInside(..)));
    sent.unwrap().0
}

#[test]
fn a_mouse_act_goes_into_the_window_under_it_and_the_pointer_stays() {
    let at = BEHIND;
    let press = |button, count| Mouse::Click { at, button, count };
    for (mouse, events) in [
        (press(Button::Left, 1), 3),
        (press(Button::Left, 2), 5),
        (press(Button::Right, 1), 3),
        (press(Button::Middle, 1), 3),
        (Mouse::Move { to: at }, 1),
        (wheel(at), 2),
    ] {
        let (fake, control) = on(screen());
        assert!(!control.takes_pointer(&Action::Mouse(mouse)), "{mouse:?}");
        let done = control.mouse(mouse).unwrap();
        assert_eq!(done.events, events, "{mouse:?}");
        let inside = fake.inside();
        assert_eq!(inside.len(), usize::try_from(events).unwrap(), "{mouse:?}");
        assert!(inside.iter().all(|(window, _)| *window == 1), "{mouse:?}");
        assert!(fake.posted().is_empty(), "{mouse:?}");
        assert_eq!(fake.pointer(), THEIRS, "{mouse:?}");
        let place = control.place();
        assert_eq!(place.hand, Some(at), "the light goes along: {mouse:?}");
        assert_eq!((place.put, place.took), (None, None), "{mouse:?}");
        assert_eq!(control.sent_so_far(), u64::from(events), "{mouse:?}");
        // A press brings its window along; a wheel turns where it is, as under a hand.
        let presses = matches!(mouse, Mouse::Click { .. });
        assert_eq!(raised(&fake).len(), usize::from(presses), "{mouse:?}");
    }
}

#[test]
fn a_turn_of_the_wheel_with_no_place_is_where_the_pointer_is() {
    let (fake, control) = on(screen());
    let over = Point::new(-500.0, 300.0);
    fake.press_at(over);
    let wheel = Mouse::Scroll {
        at: None,
        dx: 0,
        dy: 5,
    };
    control.mouse(wheel).unwrap();
    let sent = fake.whole_inside();
    let [(inside, event)] = sent.as_slice() else {
        panic!("one turn: {sent:?}");
    };
    assert_eq!((inside.window.id, inside.at), (2, over));
    // On a display left of the main one the window's own corner still counts from nought.
    assert_eq!(inside.local(), Point::new(400.0, 275.0));
    assert_eq!(*event, Event::Scroll { dx: 0, dy: 5 });
    assert_eq!(fake.pointer(), over);
}

#[test]
fn keys_held_through_an_act_are_said_by_its_events_and_never_pressed() {
    let (fake, control) = on(screen());
    let held = Modifiers::default()
        .with(Key::Command, true)
        .with(Key::Shift, true);
    let gesture = Gesture {
        modifiers: held,
        hold: ms(20),
        ..Gesture::new(click(Point::new(100.0, 200.0)))
    };
    let done = control.act(Action::Gesture(gesture)).unwrap();
    assert_eq!(done.events, 3, "a move, a press and a release");
    let sent = fake.whole_inside();
    assert_eq!(sent.len(), 3);
    assert!(sent.iter().all(|(inside, _)| inside.held == held));
    assert!(fake.posted().is_empty(), "no key for the app in front");
}

#[test]
fn in_the_window_in_front_it_waits_for_no_hand_on_the_pointer() {
    let (fake, clock, control) = on_clock();
    clock.advance(ms(5000));
    fake.touch();
    fake.hold_button(true);
    for mouse in [click(FRONT), wheel(FRONT), wheel(BEHIND)] {
        let act = Action::Mouse(mouse);
        assert!(!control.takes_front(&act), "{mouse:?}");
        control.act_watching(act, &never).unwrap();
    }
    assert_eq!(fake.inside().len(), 7);
    assert!(clock.sleeps().is_empty());
    assert!(raised(&fake).is_empty());
    // What it sent is no input: the person is as busy as before.
    assert_eq!(control.busy(ms(1000)), Some(true));
}

#[test]
fn a_press_waits_while_the_person_types() {
    let (fake, clock, control) = on_clock();
    clock.advance(ms(5000));
    fake.press_key();
    // The wheel takes no keys to another field.
    control
        .act_watching(Action::Mouse(wheel(FRONT)), &never)
        .unwrap();
    assert_eq!(fake.inside().len(), 2);
    let told = std::sync::Mutex::new(Vec::new());
    let watch = |state| {
        told.lock().unwrap().push(state);
        Ok(())
    };
    let press = Action::Mouse(click(FRONT));
    control.act_watching(press, &watch).unwrap();
    let told = told.into_inner().unwrap();
    assert_eq!(told, [HandsState::Waiting, HandsState::Back]);
    let pressed = fake.timeline().into_iter().find(|(_, call)| {
        matches!(call, Call::PostInside(inside, Event::Down { .. }) if inside.window.id == 2)
    });
    assert_eq!(pressed.unwrap().0, ms(6000), "a second after the key");
}

#[test]
fn what_only_a_hand_does_is_sent_with_a_lent_pointer_alone() {
    let from = Point::new(100.0, 200.0);
    for (what, mouse) in [
        ("the desktop", click(Point::new(1200.0, 300.0))),
        ("the Dock", click(Point::new(300.0, 850.0))),
        (
            "a drag, which the pointer alone has something on",
            Mouse::Drag {
                from,
                to: Point::new(400.0, 200.0),
            },
        ),
        (
            "a drag into another window",
            Mouse::Drag { from, to: FRONT },
        ),
    ] {
        let (fake, control) = on(screen());
        assert!(control.takes_pointer(&Action::Mouse(mouse)), "{what}");
        let refused = control.mouse(mouse).unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{what}");
        assert!(refused.message.contains("pointer"), "{}", refused.message);
        assert!(fake.acts().is_empty(), "{what}: nothing was sent");
        assert_eq!(fake.pointer(), THEIRS, "{what}");

        let lent = control.with_pointer();
        assert!(!lent.leaves_pointer() && control.leaves_pointer());
        lent.mouse(mouse).unwrap();
        assert!(fake.inside().is_empty(), "{what}");
        assert!(!fake.posted().is_empty(), "{what}");
        assert_eq!(control.place().took, Some(THEIRS), "{what}");
    }
}

#[test]
fn a_computer_that_knows_no_other_way_sends_through_the_pointer() {
    let fake = Arc::new(FakeComputer::new());
    let control = Control::new(fake.clone(), allow).leaving_the_pointer();
    let press = click(Point::new(100.0, 200.0));
    assert!(!control.leaves_pointer());
    assert!(control.takes_pointer(&Action::Mouse(press)));
    assert!(!control.takes_pointer(&Action::Text("안녕".to_owned())));
    control.mouse(press).unwrap();
    assert_eq!(fake.posted().len(), 3);
    // And a control that never said so takes it, whatever the computer knows: a hand before the
    // camera moves the pointer on purpose.
    let (fake, _) = on(screen());
    let hand = Control::new(fake.clone(), allow);
    hand.mouse(press).unwrap();
    assert_eq!((fake.posted().len(), fake.inside().len()), (3, 0));
}

#[test]
fn a_window_that_lets_presses_through_is_not_gone_into() {
    let over = window(9, 77, "ai.endue.ring", Rect::new(0.0, 0.0, 1440.0, 900.0));
    let mut windows = vec![over];
    windows.extend(screen_windows());
    let fake = screen().with_windows(windows);
    fake.lets_through(vec![9]);
    let (fake, control) = on(fake);
    control.mouse(click(Point::new(100.0, 200.0))).unwrap();
    assert!(fake.inside().iter().all(|(window, _)| *window == 1));
}

fn screen_windows() -> Vec<Window> {
    use desk_computer::Computer as _;
    screen()
        .windows(desk_computer::screen::WindowScope::OnScreen)
        .unwrap()
}

#[test]
fn a_stop_half_way_lets_go_inside_the_window() {
    let stop = StopFlag::new();
    let clock = Arc::new(StopOnSleep {
        clock: FakeClock::new(),
        stop: stop.clone(),
        armed: AtomicBool::new(true),
    });
    let (fake, control) = on(screen());
    let control = control
        .with_clock(clock)
        .with_rate(RateLimit::new(10, 2))
        .with_stop(stop);
    // The third event waits for the rate, and the stop comes then: the button is down.
    let stopped = control.mouse(click(BEHIND)).unwrap_err();
    assert_eq!(stopped.code, ErrorCode::Cancelled);
    let events: Vec<Event> = fake.inside().into_iter().map(|(_, event)| event).collect();
    assert!(
        matches!(
            events.as_slice(),
            [Event::Move { .. }, Event::Down { .. }, Event::Up { .. }]
        ),
        "{events:?}"
    );
    assert!(fake.posted().is_empty());
}

#[test]
fn a_lent_pointer_is_taken_from_where_the_person_left_it() {
    let (fake, clock, control) = on_clock();
    let control = control.with_pointer();
    clock.advance(ms(5000));
    fake.touch();
    // They move on while her act waits for them.
    let watch = |state| {
        if state == HandsState::Waiting {
            fake.press_at(Point::new(610.0, 90.0));
        }
        Ok(())
    };
    let act = Action::Mouse(click(Point::new(300.0, 850.0)));
    control.act_watching(act, &watch).unwrap();
    let place = control.place();
    assert_eq!(place.took, Some(Point::new(610.0, 90.0)));
    assert_eq!(place.put, Some(Point::new(300.0, 850.0)));
    // The next act is another matter.
    control.key("a".parse_chord()).unwrap();
    assert_eq!(control.place().took, None);
}

trait Said {
    fn parse_chord(&self) -> desk_computer::keys::Chord;
}

impl Said for str {
    fn parse_chord(&self) -> desk_computer::keys::Chord {
        desk_computer::keys::Chord::parse(self).unwrap()
    }
}
