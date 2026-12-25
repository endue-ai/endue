//! Whether the person is working now (ADR 0830): their own keyboard or pointer input within a
//! span, the desk's own posted events left out as the hands rule leaves them out (ADR 0784); and
//! whether they are there at all, whatever the desk sent since (ADR 1015). Over `FakeComputer` on a
//! `FakeClock`.

use std::sync::Arc;
use std::time::Duration;

use desk_computer::fake::{FakeClock, FakeComputer};
use desk_computer::input::{Button, Mouse};
use desk_computer::{Control, Hands, Point};

mod support;
use support::allow;

const WORKING: Duration = Duration::from_secs(5);

fn s(n: u64) -> Duration {
    Duration::from_secs(n)
}

fn on_clock(touches: Vec<Duration>) -> (Arc<FakeComputer>, Arc<FakeClock>, Control) {
    let clock = Arc::new(FakeClock::new());
    // The OS counts the desk's own posted input as input, as macOS does.
    let fake = Arc::new(
        FakeComputer::new()
            .with_clock(clock.clone())
            .with_touches(touches)
            .counting_own_input(),
    );
    let control = Control::new(fake.clone(), allow)
        .with_clock(clock.clone())
        .with_hands(Hands::default());
    (fake, clock, control)
}

#[test]
fn busy_is_the_persons_own_recent_input() {
    // They typed at 10 s; it is 12 s now.
    let (_, clock, control) = on_clock(vec![s(10)]);
    clock.advance(s(12));
    assert_eq!(control.busy(WORKING), Some(true));
    // Six seconds after their last key they are not working any more.
    clock.advance(s(4));
    assert_eq!(control.busy(WORKING), Some(false));
}

#[test]
fn the_desks_own_input_is_not_the_persons() {
    let (fake, clock, control) = on_clock(vec![]);
    clock.advance(s(30));
    let click = Mouse::Click {
        at: Point::new(100.0, 100.0),
        button: Button::Left,
        count: 1,
    };
    control.mouse(click).unwrap();
    assert!(!fake.posted().is_empty());
    assert_eq!(control.busy(WORKING), Some(false), "her own click");
    // A second after her click, the person presses a key; half a second later they are working.
    clock.advance(s(1));
    fake.touch();
    clock.advance(Duration::from_millis(500));
    assert_eq!(control.busy(WORKING), Some(true), "their key after it");
}

#[test]
fn a_computer_that_cannot_tell_says_so() {
    let control = Control::new(Arc::new(FakeComputer::new()), allow);
    assert_eq!(control.busy(WORKING), None);
}

#[test]
fn the_keys_the_person_asked_with_are_not_their_work() {
    // They typed a line until 10 s and pressed Return; the key came up a moment later.
    let (_, clock, control) = on_clock(vec![s(9), s(10), Duration::from_millis(10_120)]);
    clock.advance(s(10));
    control.asked();
    clock.advance(Duration::from_millis(200));
    assert_eq!(
        control.busy(WORKING),
        Some(false),
        "the line was the asking"
    );
    // A press of their own right after it is work again.
    let (_, clock, control) = on_clock(vec![s(10), Duration::from_millis(10_900)]);
    clock.advance(s(10));
    control.asked();
    clock.advance(s(2));
    assert_eq!(control.busy(WORKING), Some(true));
    // Nobody asked: it counts as ever.
    let (_, clock, control) = on_clock(vec![s(10)]);
    clock.advance(s(11));
    assert_eq!(control.busy(WORKING), Some(true));
}

/// Two minutes, within which the person is taken to be at the computer.
const THERE: Duration = Duration::from_secs(120);

fn press(control: &Control) {
    let click = Mouse::Click {
        at: Point::new(100.0, 100.0),
        button: Button::Left,
        count: 1,
    };
    control.mouse(click).unwrap();
}

#[test]
fn the_person_is_there_whatever_the_desk_sent_since() {
    let (fake, clock, control) = on_clock(vec![s(10)]);
    clock.advance(s(20));
    press(&control);
    // The system knows only its last input, and that is the desk's by now.
    assert_eq!(control.busy(THERE), Some(false));
    assert_eq!(control.there(THERE), Some(true));
    // Its own events do not keep them there.
    clock.advance(s(100));
    press(&control);
    assert_eq!(control.there(THERE), Some(true), "110 s after their input");
    clock.advance(s(10));
    assert_eq!(control.there(THERE), Some(false), "120 s after it");
    press(&control);
    assert_eq!(control.there(THERE), Some(false));
    // Until they come back.
    clock.advance(s(1));
    fake.touch();
    assert_eq!(control.there(THERE), Some(true));
}

#[test]
fn a_pointer_given_back_is_no_input_of_theirs() {
    let (fake, clock, control) = on_clock(vec![s(10)]);
    fake.press_at(Point::new(500.0, 500.0));
    clock.advance(s(100));
    press(&control);
    let place = control.place();
    assert!(control.give_back(place.put.unwrap(), place.took.unwrap()));
    assert_eq!(control.there(THERE), Some(true));
    clock.advance(s(31));
    assert_eq!(control.there(THERE), Some(false));
}

#[test]
fn who_asked_is_there_and_not_at_work() {
    let (_, clock, control) = on_clock(vec![s(10)]);
    clock.advance(s(10));
    control.asked();
    clock.advance(s(1));
    assert_eq!(control.busy(WORKING), Some(false));
    assert_eq!(control.there(THERE), Some(true));
    press(&control);
    assert_eq!(control.there(THERE), Some(true));
}

#[test]
fn nobody_is_there_where_no_input_came() {
    let (_, clock, control) = on_clock(vec![]);
    clock.advance(s(30));
    assert_eq!(control.there(THERE), Some(false));
    press(&control);
    assert_eq!(control.there(THERE), Some(false));
    let blind = Control::new(Arc::new(FakeComputer::new()), allow).with_hands(Hands::default());
    press(&blind);
    assert_eq!(blind.there(THERE), None, "a computer that cannot tell");
}

#[test]
fn input_from_before_the_desk_began_counts_from_when_it_came() {
    // The computer has been on for longer than the desk, whose own clock starts at nought.
    let on = Arc::new(FakeClock::new());
    on.advance(s(100));
    let fake = FakeComputer::new()
        .with_clock(on.clone())
        .with_touches(vec![s(10)])
        .counting_own_input();
    let clock = Arc::new(FakeClock::new());
    let control = Control::new(Arc::new(fake), allow)
        .with_clock(clock.clone())
        .with_hands(Hands::default());
    let pass = |time| {
        on.advance(time);
        clock.advance(time);
    };
    press(&control);
    pass(s(20));
    assert_eq!(control.there(THERE), Some(true), "110 s ago");
    pass(s(20));
    assert_eq!(control.there(THERE), Some(false), "130 s ago");
}
