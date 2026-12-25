//! Clicks and drags with more to them (ADR 0899) through `Control`: a button held for a while, keys
//! held down, points on the way, the stop in the middle of one, and the person's own drag.

use std::sync::Arc;
use std::time::Duration;

use desk_computer::fake::{FakeClock, FakeComputer};
use desk_computer::gesture::Gesture;
use desk_computer::input::{Button, Event, Mouse};
use desk_computer::keys::{Key, Modifiers};
use desk_computer::{Action, Clock, Control, ErrorCode, Hands, HandsState, Point, StopFlag};

mod support;
use support::allow;

const AT: Point = Point { x: 120.0, y: 340.0 };

fn click() -> Mouse {
    Mouse::Click {
        at: AT,
        button: Button::Left,
        count: 1,
    }
}

fn rig() -> (Arc<FakeComputer>, Arc<FakeClock>, Control) {
    let clock = Arc::new(FakeClock::new());
    let fake = Arc::new(FakeComputer::new().with_clock(clock.clone()));
    let control = Control::new(fake.clone(), allow).with_clock(clock.clone());
    (fake, clock, control)
}

#[test]
fn a_held_click_keeps_the_button_down_for_its_time() {
    let (fake, clock, control) = rig();
    let held = Gesture {
        hold: Duration::from_millis(800),
        ..Gesture::new(click())
    };
    let done = control.act(Action::Gesture(held)).unwrap();
    assert_eq!(done.events, 3, "a wait is no event");
    assert!(done.summary.contains("held for 0.8 s"), "{}", done.summary);
    let times: Vec<Duration> = fake.timeline().into_iter().map(|(at, _)| at).collect();
    assert_eq!(times.last().copied(), Some(Duration::from_millis(800)));
    assert_eq!(clock.now(), Duration::from_millis(800));
}

/// A clock whose sleeps raise the stop.
struct Stops(FakeClock, StopFlag);

impl Clock for Stops {
    fn now(&self) -> Duration {
        self.0.now()
    }

    fn sleep(&self, duration: Duration) {
        self.0.sleep(duration);
        self.1.raise();
    }
}

#[test]
fn the_stop_in_the_middle_lets_go_of_the_button_and_the_keys() {
    let stop = StopFlag::new();
    let fake = Arc::new(FakeComputer::new());
    let control = Control::new(fake.clone(), allow)
        .with_stop(stop.clone())
        .with_clock(Arc::new(Stops(FakeClock::new(), stop)));
    let gesture = Gesture {
        modifiers: Modifiers::default().with(Key::Command, true),
        hold: Duration::from_secs(5),
        ..Gesture::new(click())
    };
    let error = control.act(Action::Gesture(gesture)).unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
    let posted = fake.posted();
    let last: Vec<&Event> = posted.iter().rev().take(2).collect();
    assert!(
        matches!(
            last[..],
            [
                Event::KeyUp {
                    key: Key::Command,
                    ..
                },
                Event::Up { .. }
            ]
        ),
        "{posted:?}"
    );
}

#[test]
fn a_drag_past_points_with_a_key_held_is_said_in_words() {
    let (fake, _, control) = rig();
    let gesture = Gesture {
        modifiers: Modifiers::default().with(Key::Option, true),
        through: vec![Point::new(200.0, 340.0)],
        ..Gesture::new(Mouse::Drag {
            from: AT,
            to: Point::new(200.0, 400.0),
        })
    };
    let action = Action::Gesture(gesture);
    assert_eq!(
        action.describe(),
        "drag from (120, 340) to (200, 400) past 1 point with option"
    );
    assert!(matches!(action.mouse(), Some(Mouse::Drag { .. })));
    control.act(action).unwrap();
    assert_eq!(fake.pointer(), Point::new(200.0, 400.0));
}

#[test]
fn an_act_does_not_begin_in_the_middle_of_the_persons_drag() {
    let clock = Arc::new(FakeClock::new());
    let fake = Arc::new(FakeComputer::new().with_clock(clock.clone()));
    let control = Control::new(fake.clone(), allow)
        .with_clock(clock.clone())
        .with_hands(Hands::default());
    // They hold the button still: nothing moved for an hour, and it is their drag all the same.
    fake.hold_button(true);
    let let_go = fake.clone();
    let done = control.act_watching(Action::Mouse(click()), &move |state| {
        if state == HandsState::Waiting {
            assert!(let_go.posted().is_empty());
            let_go.hold_button(false);
        }
        Ok(())
    });
    assert_eq!(done.unwrap().events, 3);
    fake.hold_button(true);
    clock.advance(Duration::from_secs(1));
    let error = control.act(Action::Mouse(click())).unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled, "they never let go");
    assert_eq!(fake.posted().len(), 3);
}

#[test]
fn the_pointer_goes_back_to_the_hand_only_from_where_the_act_left_it() {
    let (fake, _, control) = rig();
    let home = Point::new(700.0, 500.0);
    control
        .act(Action::Mouse(Mouse::Move { to: home }))
        .unwrap();
    control.act(Action::Mouse(click())).unwrap();
    assert!(control.give_back(AT, home));
    assert_eq!(fake.pointer(), home);
    let posted = fake.posted().len();
    // The person moved it meanwhile: it is theirs.
    assert!(!control.give_back(AT, Point::new(1.0, 1.0)));
    control.act(Action::Mouse(click())).unwrap();
    control.stop_flag().raise();
    assert!(
        !control.give_back(AT, home),
        "nothing goes out after a stop"
    );
    assert_eq!(fake.posted().len(), posted + 3);
}
