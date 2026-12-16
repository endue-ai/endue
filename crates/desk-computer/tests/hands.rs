//! The person's hands win (ADR 0784): a `Control` with `Hands` holds its next input event while
//! the person uses the keyboard or pointer, over `FakeComputer` on a `FakeClock`.

use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use desk_computer::ax::{AxAction, ElementRef};
use desk_computer::fake::{Call, FakeClock, FakeComputer};
use desk_computer::input::{Button, Event, Mouse};
use desk_computer::{
    Action, Control, Error, ErrorCode, Hands, HandsState, Point, RateLimit, StopFlag,
};

mod support;
use support::{PID, StopOnSleep, allow, notes};

fn ms(n: u64) -> Duration {
    Duration::from_millis(n)
}

fn click() -> Action {
    Action::Mouse(Mouse::Click {
        at: Point::new(120.0, 340.0),
        button: Button::Left,
        count: 1,
    })
}

/// A fake and a control on one fake clock, the control with the default hands.
fn on_clock(touches: Vec<Duration>) -> (Arc<FakeComputer>, Arc<FakeClock>, Control) {
    let clock = Arc::new(FakeClock::new());
    let fake = Arc::new(
        FakeComputer::new()
            .with_clock(clock.clone())
            .with_touches(touches),
    );
    let control = Control::new(fake.clone(), allow)
        .with_clock(clock.clone())
        .with_hands(Hands::default());
    (fake, clock, control)
}

/// What a watcher was told, in order.
type Told = Arc<Mutex<Vec<HandsState>>>;

/// A watcher that writes down what it is told.
fn heard() -> (Told, impl Fn(HandsState) -> Result<(), Error>) {
    let told = Told::default();
    let into = told.clone();
    (told, move |state| {
        into.lock().unwrap().push(state);
        Ok(())
    })
}

/// When each posted event went out.
fn posted_at(fake: &FakeComputer) -> Vec<Duration> {
    let posts = fake.timeline().into_iter();
    posts
        .filter(|(_, call)| matches!(call, Call::Post(_)))
        .map(|(at, _)| at)
        .collect()
}

#[test]
fn with_no_input_an_act_goes_straight_through() {
    let (fake, clock, control) = on_clock(vec![]);
    let (told, watch) = heard();
    control.act_watching(click(), &watch).unwrap();
    assert_eq!(posted_at(&fake), vec![ms(0); 3]);
    assert!(told.lock().unwrap().is_empty());
    assert!(clock.sleeps().is_empty());
}

#[test]
fn the_persons_input_holds_the_next_event_until_they_let_go_for_a_second() {
    // They move the mouse at 0, 200 and 400 ms: the click waits until 1.4 s.
    let (fake, _, control) = on_clock(vec![ms(0), ms(200), ms(400)]);
    let (told, watch) = heard();
    control.act_watching(click(), &watch).unwrap();
    assert_eq!(posted_at(&fake), vec![ms(1400); 3]);
    assert_eq!(
        *told.lock().unwrap(),
        vec![HandsState::Waiting, HandsState::Back]
    );
}

#[test]
fn the_desks_own_input_never_makes_it_wait() {
    // The OS counts the desk's own events as input; ten 100 ms apart are still the desk's.
    let clock = Arc::new(FakeClock::new());
    let fake = Arc::new(
        FakeComputer::new()
            .with_clock(clock.clone())
            .counting_own_input(),
    );
    let control = Control::new(fake.clone(), allow)
        .with_clock(clock.clone())
        .with_rate(RateLimit::new(10, 1))
        .with_hands(Hands::default());
    let (told, watch) = heard();
    control
        .act_watching(Action::Text("hello".into()), &watch)
        .unwrap();
    assert_eq!(fake.typed(), "hello");
    assert!(told.lock().unwrap().is_empty());
    assert!(clock.sleeps().iter().all(|slept| *slept == ms(100)));
}

#[test]
fn input_older_than_a_second_never_makes_it_wait() {
    // The person typed the request, then let go a second ago.
    let (fake, clock, control) = on_clock(vec![ms(0)]);
    clock.advance(ms(1000));
    let (told, watch) = heard();
    control.act_watching(click(), &watch).unwrap();
    assert_eq!(posted_at(&fake), vec![ms(1000); 3]);
    assert!(told.lock().unwrap().is_empty());
}

#[test]
fn input_while_it_holds_a_button_stops_the_act_and_lets_go() {
    // A drag 100 ms an event; the person moves the mouse at 260 ms, with the button down.
    let (fake, _, control) = on_clock(vec![ms(260)]);
    let control = control.with_rate(RateLimit::new(10, 1));
    let drag = Action::Mouse(Mouse::Drag {
        from: Point::new(0.0, 0.0),
        to: Point::new(100.0, 0.0),
    });
    let error = control.act(drag).unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
    assert!(
        error.message.contains("held a key or button down"),
        "{}",
        error.message
    );
    let posted = fake.posted();
    assert_eq!(posted.len(), 4, "{posted:?}");
    assert!(matches!(posted[1], Event::Down { .. }));
    assert!(matches!(posted[2], Event::Drag { .. }));
    assert!(
        matches!(posted[3], Event::Up { .. }),
        "the button is let go"
    );
}

#[test]
fn input_between_events_counts_while_the_rate_limit_waits() {
    // A scroll's move goes out at 0 and its scroll waits for 100 ms; the person touches the
    // trackpad at 60 ms, more than the margin after the desk's move.
    let (fake, _, control) = on_clock(vec![ms(60)]);
    let control = control.with_rate(RateLimit::new(10, 1));
    let (told, watch) = heard();
    let scroll = Action::Mouse(Mouse::Scroll {
        at: Some(Point::new(10.0, 10.0)),
        dx: 0,
        dy: 3,
    });
    control.act_watching(scroll, &watch).unwrap();
    let at = posted_at(&fake);
    assert_eq!(at.len(), 2);
    assert_eq!(at[0], ms(0));
    assert!(at[1] >= ms(1060), "{at:?}");
    assert_eq!(
        *told.lock().unwrap(),
        vec![HandsState::Waiting, HandsState::Back]
    );
}

#[test]
fn input_within_the_margin_of_the_desks_own_event_is_taken_for_it() {
    // The OS may stamp the desk's own event up to 50 ms late.
    let (fake, _, control) = on_clock(vec![ms(50)]);
    let control = control.with_rate(RateLimit::new(10, 1));
    let (told, watch) = heard();
    let scroll = Action::Mouse(Mouse::Scroll {
        at: Some(Point::new(10.0, 10.0)),
        dx: 0,
        dy: 3,
    });
    control.act_watching(scroll, &watch).unwrap();
    assert_eq!(posted_at(&fake), vec![ms(0), ms(100)]);
    assert!(told.lock().unwrap().is_empty());
}

#[test]
fn a_wait_longer_than_thirty_seconds_gives_up() {
    let touches = (0..400).map(|n| ms(n * 100)).collect();
    let (fake, _, control) = on_clock(touches);
    let (told, watch) = heard();
    let error = control.act_watching(click(), &watch).unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
    assert!(error.message.contains("for 30 s"), "{}", error.message);
    assert!(fake.posted().is_empty());
    assert_eq!(*told.lock().unwrap(), vec![HandsState::Waiting]);
}

#[test]
fn the_stop_flag_ends_a_wait() {
    let stop = StopFlag::new();
    let clock = Arc::new(StopOnSleep {
        clock: FakeClock::new(),
        stop: stop.clone(),
        armed: AtomicBool::new(true),
    });
    let fake = Arc::new(
        FakeComputer::new()
            .with_clock(clock.clone())
            .with_touches(vec![ms(0)]),
    );
    let control = Control::new(fake.clone(), allow)
        .with_clock(clock)
        .with_stop(stop)
        .with_hands(Hands::default());
    let error = control.act(click()).unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
    assert!(error.message.contains("stopped"), "{}", error.message);
    assert!(fake.posted().is_empty());
}

#[test]
fn an_error_from_the_watcher_ends_the_act() {
    let (fake, _, control) = on_clock(vec![ms(0)]);
    let watch = |state: HandsState| match state {
        HandsState::Waiting => Ok(()),
        HandsState::Back => Err(Error::new(ErrorCode::Cancelled, "the run was stopped")),
    };
    let error = control.act_watching(click(), &watch).unwrap_err();
    assert_eq!(error.message, "the run was stopped");
    assert!(fake.posted().is_empty());
}

#[test]
fn a_computer_that_cannot_tell_never_waits() {
    // The fake without a clock answers `unsupported`, as Wayland does.
    let fake = Arc::new(FakeComputer::new().with_touches(vec![ms(0)]));
    let clock = Arc::new(FakeClock::new());
    let control = Control::new(fake.clone(), allow)
        .with_clock(clock.clone())
        .with_hands(Hands::default());
    control.act(click()).unwrap();
    assert_eq!(fake.posted().len(), 3);
    assert!(clock.sleeps().is_empty());
}

#[test]
fn a_control_without_hands_never_asks() {
    let clock = Arc::new(FakeClock::new());
    let fake = Arc::new(
        FakeComputer::new()
            .with_clock(clock.clone())
            .with_touches(vec![ms(0)]),
    );
    let control = Control::new(fake.clone(), allow).with_clock(clock.clone());
    control.act(click()).unwrap();
    assert_eq!(fake.posted().len(), 3);
    assert!(clock.sleeps().is_empty());
}

#[test]
fn an_accessibility_action_does_not_wait() {
    // Pressing a button through accessibility moves neither the pointer nor a key.
    let clock = Arc::new(FakeClock::new());
    let fake = Arc::new(
        FakeComputer::new()
            .with_tree(PID, notes())
            .with_clock(clock.clone())
            .with_touches(vec![ms(0)]),
    );
    let control = Control::new(fake.clone(), allow)
        .with_clock(clock.clone())
        .with_hands(Hands::default());
    let save = ElementRef::new(PID, vec![0, 1]).expecting("AXButton");
    control
        .act(Action::Perform {
            element: save.clone(),
            action: AxAction::Press,
        })
        .unwrap();
    assert_eq!(fake.acts(), vec![Call::Perform(save, AxAction::Press)]);
    assert!(clock.sleeps().is_empty());
}
