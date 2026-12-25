//! Where the desk's hand is (ADR 0925): the place an act said it goes to, then wherever its own mouse
//! events go or a window takes it along, never where the person's pointer is; and the system's pointer
//! hidden and shown.

use std::sync::Arc;

use desk_computer::fake::{Call, FakeComputer};
use desk_computer::input::{Button, Mouse};
use desk_computer::keys::Chord;
use desk_computer::screen::{Window, WindowAct};
use desk_computer::{Computer, Control, ErrorCode, Hands, Place, Point, Rect};

mod support;
use support::allow;

fn control() -> (Arc<FakeComputer>, Control) {
    let fake = Arc::new(FakeComputer::new());
    let control = Control::new(fake.clone(), allow).with_hands(Hands::default());
    (fake, control)
}

fn click(at: Point) -> Mouse {
    Mouse::Click {
        at,
        button: Button::Left,
        count: 1,
    }
}

#[test]
fn it_is_where_the_act_said_until_a_mouse_event_takes_it_along() {
    let (_, control) = control();
    assert_eq!(control.place(), Place::default(), "nothing acted yet");
    let (said, pressed) = (Point::new(40.0, 50.0), Point::new(300.0, 200.0));
    control.begins_at(Some(said), false);
    control.key(Chord::parse("cmd+s").unwrap()).unwrap();
    assert_eq!(control.place().hand, Some(said), "a key takes it nowhere");
    assert_eq!(control.place().put, None, "the pointer was not touched");
    control.mouse(click(pressed)).unwrap();
    assert_eq!(control.place().hand, Some(pressed));
    let to = Point::new(420.0, 260.0);
    let drag = Mouse::Drag { from: pressed, to };
    control.mouse(drag).unwrap();
    assert_eq!(control.place().hand, Some(to), "the end of the drag");
    control.begins_at(None, false);
    assert_eq!(control.place().hand, None, "an act that goes nowhere");
    assert_eq!(control.place().put, Some(to), "the pointer is where it was");
}

#[test]
fn the_pointer_given_back_is_the_persons_and_leaves_the_hand_where_it_pressed() {
    let (fake, control) = control();
    let (theirs, pressed) = (Point::new(10.0, 20.0), Point::new(300.0, 200.0));
    control.mouse(click(pressed)).unwrap();
    assert!(control.give_back(pressed, theirs));
    assert_eq!(fake.pointer(), theirs);
    let place = control.place();
    assert_eq!((place.hand, place.put), (Some(pressed), Some(theirs)));
}

#[test]
fn a_control_behind_another_guard_is_the_same_hand() {
    let (_, control) = control();
    let pressed = Point::new(300.0, 200.0);
    control.guarded(allow).mouse(click(pressed)).unwrap();
    assert_eq!(control.place().hand, Some(pressed));
}

#[test]
fn each_step_is_counted_and_a_control_that_moves_is_the_same_step() {
    let (_, control) = control();
    let (a, b) = (Point::new(40.0, 50.0), Point::new(300.0, 200.0));
    control.begins_at(Some(a), true);
    let first = control.place().stride;
    assert_eq!((first.nth, first.presses, first.along), (1, true, false));
    control.goes_to(Some(b));
    assert_eq!(control.place().hand, Some(b));
    control.mouse(click(b)).unwrap();
    assert_eq!(control.place().stride, first, "the same step");
    // The same place again is a step of its own.
    control.begins_at(Some(b), false);
    let next = control.place().stride;
    assert_eq!((next.nth, next.presses), (2, false));
}

#[test]
fn the_hand_goes_on_after_its_own_step_and_never_after_anothers() {
    let (_, control) = control();
    let (a, b) = (Point::new(40.0, 50.0), Point::new(300.0, 200.0));
    control.begins_at(Some(a), true);
    assert_eq!(control.goes_on(1, b, false), Some(2));
    let place = control.place();
    assert_eq!((place.hand, place.put), (Some(b), None), "nothing was sent");
    assert_eq!((place.stride.presses, place.stride.along), (false, false));
    assert_eq!(control.goes_on(1, a, true), None, "another went on by then");
    assert_eq!(control.goes_on(2, a, true), Some(3));
    assert!(control.place().stride.along);
    control.begins_at(Some(a), true);
    assert_eq!(control.goes_on(3, b, true), None, "another act began");
    assert_eq!(control.place().hand, Some(a));
}

#[test]
fn a_windows_buttons_are_on_its_title_bar_while_it_is_seen() {
    let window = |on_screen| Window {
        id: 7,
        pid: 412,
        app: "Safari".to_owned(),
        bundle_id: None,
        title: None,
        bounds: Rect::new(100.0, 40.0, 700.0, 500.0),
        layer: 0,
        on_screen,
        alpha: 1.0,
    };
    let fake = FakeComputer::new().with_windows(vec![window(true)]);
    let at = |act: &WindowAct| fake.window_button(7, act).unwrap().map(|b| b.center());
    assert_eq!(at(&WindowAct::Close), Some(Point::new(120.0, 54.0)));
    assert_eq!(at(&WindowAct::Minimize), Some(Point::new(140.0, 54.0)));
    let full = at(&WindowAct::FullScreen(true));
    assert_eq!(full, Some(Point::new(160.0, 54.0)));
    for act in [
        WindowAct::Raise,
        WindowAct::Restore,
        WindowAct::FullScreen(false),
        WindowAct::Frame(Rect::new(0.0, 0.0, 300.0, 200.0)),
    ] {
        assert_eq!(at(&act), None, "{act:?} has no button");
    }
    fake.set_windows(vec![window(false)]);
    assert_eq!(fake.window_button(7, &WindowAct::Close).unwrap(), None);
    assert!(fake.acts().is_empty(), "asking acts on nothing");
}

#[test]
fn the_pointer_hides_and_shows_where_the_system_can() {
    let fake = FakeComputer::new();
    assert!(fake.sees_pointer());
    fake.show_pointer(false).unwrap();
    assert!(!fake.sees_pointer());
    fake.show_pointer(true).unwrap();
    assert!(fake.sees_pointer());
    let asked = [Call::ShowPointer(false), Call::ShowPointer(true)];
    assert_eq!(fake.calls(), asked);
    assert!(fake.acts().is_empty(), "it acts on no app");
    fake.refuses_pointer(true);
    let refused = fake.show_pointer(false).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Unsupported);
    assert!(fake.sees_pointer());
}
