//! `Control` over `FakeComputer`: the OS permissions it keeps, a stop that lands part-way through an
//! action, and a press on what offers none.

use std::sync::Arc;
use std::sync::atomic::AtomicBool;

use desk_computer::ax::{AxAction, Element, ElementRef, Node, Setting};
use desk_computer::fake::{Call, FakeClock, FakeComputer};
use desk_computer::input::{Button, Event, Mouse};
use desk_computer::keys::{Chord, Key, Modifiers};
use desk_computer::permissions::Permission;
use desk_computer::screen::{Capture, Target};
use desk_computer::{Action, Computer, Control, ErrorCode, Point, RateLimit, StopFlag};

mod support;
use support::{PID, StopOnSleep, allow, fake, notes};

#[test]
fn the_os_permissions_hold_in_the_fake() {
    let fake = Arc::new(
        FakeComputer::new()
            .with_tree(PID, notes())
            .with_permissions(false, false),
    );
    let control = Control::new(fake.clone(), allow);
    let error = control.text("hi").unwrap_err();
    assert_eq!(error.code, ErrorCode::PermissionDenied);
    assert!(
        error.message.contains("Privacy_Accessibility"),
        "{}",
        error.message
    );
    let error = fake
        .screenshot(&Capture::of(Target::MainDisplay))
        .unwrap_err();
    assert!(
        error.message.contains("Privacy_ScreenCapture"),
        "{}",
        error.message
    );
    assert!(fake.request(Permission::Accessibility).unwrap());
    assert!(fake.permissions().unwrap().accessibility);
    assert!(!fake.permissions().unwrap().screen_recording);
}

#[test]
fn the_stop_flag_aborts_an_action_and_releases_what_it_held() {
    let fake = fake();
    let stop = StopFlag::new();
    let clock = Arc::new(StopOnSleep {
        clock: FakeClock::new(),
        stop: stop.clone(),
        armed: AtomicBool::new(true),
    });
    let control = Control::new(fake.clone(), allow)
        .with_stop(stop.clone())
        .with_clock(clock)
        .with_rate(RateLimit::new(10, 2));

    // cmd+shift+t is six events; two go out at once, the third waits and is stopped.
    let error = control
        .key(Chord::parse("cmd+shift+t").unwrap())
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
    assert!(
        error.message.contains("stopped after 2 of 6 events"),
        "{}",
        error.message
    );
    let none = Modifiers::default();
    let cmd = Modifiers {
        command: true,
        ..none
    };
    let cmd_shift = Modifiers { shift: true, ..cmd };
    assert_eq!(
        fake.posted(),
        vec![
            Event::KeyDown {
                key: Key::Shift,
                modifiers: Modifiers {
                    shift: true,
                    ..none
                }
            },
            Event::KeyDown {
                key: Key::Command,
                modifiers: cmd_shift
            },
            // Released again, newest first, so no modifier stays held.
            Event::KeyUp {
                key: Key::Command,
                modifiers: none
            },
            Event::KeyUp {
                key: Key::Shift,
                modifiers: none
            },
        ]
    );

    // While it is raised nothing new runs; cleared, input goes out again.
    let error = control.text("later").unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
    assert_eq!(fake.posted().len(), 4);
    stop.clear();
    control.text("later").unwrap();
    assert_eq!(fake.typed(), "later");
}

#[test]
fn a_press_where_the_app_offers_none_is_what_a_person_means_by_one() {
    let of = |role: &str, actions: &[&str]| Node::new(Element::new(role).actions(actions));
    let root = Node::new(Element::new("AXApplication")).with(vec![
        of("AXTextField", &["AXConfirm", "AXShowMenu"]),
        of("AXRow", &["AXPick"]),
        of("AXMenuButton", &["AXShowMenu"]),
        of("AXGroup", &["AXShowMenu", "AXScrollToVisible"]),
        of("AXTextArea", &["AXPress", "AXShowMenu"]),
    ]);
    let fake = Arc::new(FakeComputer::new().with_tree(PID, root));
    let control = Control::new(fake.clone(), allow);
    let did = |at: u32, action: AxAction| {
        let before = fake.acts().len();
        let element = ElementRef::new(PID, vec![at]);
        let done = control.act(Action::Perform { element, action });
        let acts = fake.acts().split_off(before);
        (done.map(|done| done.events).map_err(|e| e.code), acts)
    };
    let reference = |at: u32| ElementRef::new(PID, vec![at]);
    let performed = |at: u32, action| Call::Perform(reference(at), action);
    let focused = Call::Set(reference(0), Setting::Focused(true));
    let press = AxAction::Press;
    assert_eq!(did(0, press), (Ok(1), vec![performed(0, press), focused]));
    let picked = vec![performed(1, press), performed(1, AxAction::Pick)];
    assert_eq!(did(1, press), (Ok(1), picked));
    let opened = vec![performed(2, press), performed(2, AxAction::ShowMenu)];
    assert_eq!(did(2, press), (Ok(1), opened));
    // One that offers a press is only pressed, and nothing stands in for another action.
    assert_eq!(did(4, press), (Ok(1), vec![performed(4, press)]));
    let raised = performed(0, AxAction::Increment);
    let refused = Err(ErrorCode::InvalidParams);
    assert_eq!(did(0, AxAction::Increment), (refused, vec![raised]));
    // A text that only has a menu is not pressed, and its menu stays shut.
    assert_eq!(did(3, press), (refused, vec![performed(3, press)]));
}

#[test]
fn a_click_and_its_second_press_are_one_double_click() {
    let (at, button) = (Point::new(40.0, 60.0), Button::Left);
    let clicks = |fake: &FakeComputer| {
        let count = |event: &Event| match event {
            Event::Down { clicks, .. } => Some(("down", *clicks)),
            Event::Up { clicks, .. } => Some(("up", *clicks)),
            _ => None,
        };
        fake.posted().iter().filter_map(count).collect::<Vec<_>>()
    };
    let click = |count| Action::Mouse(Mouse::Click { at, button, count });

    let whole = fake();
    let control = Control::new(whole.clone(), allow);
    control.act(click(2)).unwrap();
    let double = [("down", 1), ("up", 1), ("down", 2), ("up", 2)];
    assert_eq!(clicks(&whole), double);

    let halves = fake();
    let stop = StopFlag::new();
    let control = Control::new(halves.clone(), allow).with_stop(stop.clone());
    control.act(click(1)).unwrap();
    control.second_click(at).unwrap();
    assert_eq!(clicks(&halves), double);

    // It is a press like any other: none while the computer is stopped.
    stop.raise();
    let error = control.second_click(at).unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
    assert_eq!(clicks(&halves), double);
}
