//! Whether the person is working now (ADR 0830): their own keyboard or pointer input within a
//! span, the desk's own posted events left out as the hands rule leaves them out (ADR 0784), over
//! `FakeComputer` on a `FakeClock`.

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
