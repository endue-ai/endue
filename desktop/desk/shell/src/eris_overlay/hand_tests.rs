//! An agent's light over other apps (ADR 0925): which activity brings it, and the system's arrow,
//! which hides only while the light is on the screen in its place and always comes back.

use std::cell::Cell;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Instant;

use desk_bridge::{
    BridgeEvent, ComputerActivityData, ComputerActivityEvent, ComputerActivityState as S,
};
use desk_computer::fake::{Call, FakeComputer};
use desk_overlay::{LOOK, Read, STAYS};

use super::hand::{Light, Lit};

const BUTTON: (f64, f64) = (640.0, 380.0);

fn act(state: S, agent: Option<&str>, behind: bool) -> BridgeEvent {
    BridgeEvent::ComputerActivity(ComputerActivityEvent {
        event: Default::default(),
        data: ComputerActivityData {
            state,
            caller: "endue.computer".to_owned(),
            agent: agent.map(str::to_owned),
            action: Some("press Save".to_owned()),
            app: Some("Notes".to_owned()),
            run_id: None,
            behind: behind.then_some(true),
        },
    })
}

fn eris(state: S) -> BridgeEvent {
    act(state, Some("eris"), false)
}

/// A light on a fake computer, and what it reads, which a test changes.
struct Seat {
    fake: Arc<FakeComputer>,
    reads: Rc<Cell<Read>>,
    looks: Rc<Cell<u32>>,
    light: Light,
    now: Instant,
}

impl Seat {
    /// The person's hands are off, and an act that has their pointer goes to the button.
    fn new() -> Self {
        let fake = Arc::new(FakeComputer::new());
        let reads = Rc::new(Cell::new(Read {
            place: Some(BUTTON),
            pointer: Some((100.0, 200.0)),
            took: true,
            person: Some(false),
            ..Read::default()
        }));
        let looks = Rc::new(Cell::new(0));
        let (read, count) = (Rc::clone(&reads), Rc::clone(&looks));
        let light = Light::new(Arc::clone(&fake) as _, move || {
            count.set(count.get() + 1);
            read.get()
        });
        Self {
            fake,
            reads,
            looks,
            light,
            now: Instant::now(),
        }
    }

    fn person(&self, touches: bool) {
        let mut read = self.reads.get();
        read.person = Some(touches);
        self.reads.set(read);
    }

    fn after(&mut self, looks: u32) {
        self.now += LOOK * looks;
    }

    /// Whether the person sees the arrow after a look with the light `lit` on the screen.
    fn sees_arrow(&mut self, lit: bool) -> bool {
        self.light.look(self.now, lit);
        self.fake.sees_pointer()
    }
}

#[test]
fn an_agents_act_brings_the_light_and_it_takes_the_arrows_place_once_it_is_on_the_screen() {
    let mut seat = Seat::new();
    assert_eq!(seat.light.next(), None, "nothing is read before an act");
    assert!(seat.light.heard(&eris(S::Acting), seat.now));
    let hand = seat.light.hand().expect("a light");
    assert_eq!((hand.at, hand.who, hand.acting), (BUTTON, None, true));
    assert!(seat.sees_arrow(false), "the light is not drawn yet");
    seat.after(1);
    assert!(!seat.sees_arrow(true));
    seat.after(1);
    assert!(!seat.sees_arrow(true));
    let hides = seat.fake.calls();
    assert_eq!(hides, [Call::ShowPointer(false)], "asked once");
}

#[test]
fn the_persons_own_act_and_what_she_only_watches_bring_nothing() {
    let mut seat = Seat::new();
    assert!(!seat.light.heard(&act(S::Acting, None, false), seat.now));
    for state in [S::Resumed, S::Watching, S::Watched] {
        assert!(!seat.light.heard(&eris(state), seat.now), "{state:?}");
    }
    assert!(seat.light.hand().is_none() && seat.sees_arrow(true));
    assert_eq!((seat.light.next(), seat.looks.get()), (None, 0));
}

#[test]
fn an_act_behind_the_persons_window_leaves_their_arrow() {
    let mut seat = Seat::new();
    assert!(
        seat.light
            .heard(&act(S::Acting, Some("eris"), true), seat.now)
    );
    assert!(seat.sees_arrow(true));
    assert!(seat.fake.calls().is_empty());
}

#[test]
fn an_act_that_leaves_the_pointer_leaves_their_arrow() {
    let mut seat = Seat::new();
    let left = Read {
        took: false,
        ..seat.reads.get()
    };
    seat.reads.set(left);
    seat.light.heard(&eris(S::Acting), seat.now);
    assert!(seat.light.hand().is_some());
    for state in [S::Done, S::Acting] {
        assert!(seat.sees_arrow(true), "{state:?}");
        seat.after(1);
        seat.light.heard(&eris(state), seat.now);
    }
    assert!(seat.fake.calls().is_empty(), "never asked to hide it");
}

#[test]
fn the_arrow_is_back_when_the_person_touches_anything_while_she_acts() {
    let mut seat = Seat::new();
    seat.light.heard(&eris(S::Acting), seat.now);
    assert!(!seat.sees_arrow(true));
    seat.person(true);
    seat.after(1);
    assert!(seat.sees_arrow(true));
    assert!(seat.light.hand().is_some(), "she goes on");
    seat.person(false);
    seat.after(1);
    assert!(!seat.sees_arrow(true));
}

#[test]
fn it_is_back_at_the_stop_while_she_waits_when_the_light_is_veiled_and_when_it_goes() {
    let stops: [&dyn Fn(&mut Seat) -> bool; 4] = [
        &|seat| {
            let stop = act(S::Stopped, None, false);
            seat.light.heard(&stop, seat.now);
            seat.sees_arrow(true)
        },
        &|seat| {
            seat.light.heard(&eris(S::Waiting), seat.now);
            seat.sees_arrow(true)
        },
        &|seat| seat.sees_arrow(false),
        &|seat| {
            seat.light.heard(&eris(S::Done), seat.now);
            assert!(!seat.sees_arrow(true), "it rests with the light");
            seat.now += STAYS;
            seat.sees_arrow(true)
        },
    ];
    for (n, stop) in stops.iter().enumerate() {
        let mut seat = Seat::new();
        seat.light.heard(&eris(S::Acting), seat.now);
        assert!(!seat.sees_arrow(true));
        assert!(stop(&mut seat), "way {n}");
    }
}

#[test]
fn a_show_the_system_refuses_is_asked_again_until_it_goes() {
    let mut seat = Seat::new();
    seat.light.heard(&eris(S::Acting), seat.now);
    assert!(!seat.sees_arrow(true));
    seat.fake.refuses_pointer(true);
    seat.light.heard(&act(S::Stopped, None, false), seat.now);
    assert!(!seat.sees_arrow(true));
    assert_eq!(seat.light.next(), Some(seat.now + LOOK), "again");
    seat.fake.refuses_pointer(false);
    seat.after(1);
    assert!(seat.sees_arrow(true));
    assert_eq!(seat.light.next(), None);
}

#[test]
fn a_system_that_cannot_hide_it_is_asked_once_and_the_light_shows_all_the_same() {
    let mut seat = Seat::new();
    seat.fake.refuses_pointer(true);
    seat.light.heard(&eris(S::Acting), seat.now);
    for _ in 0..5 {
        assert!(seat.sees_arrow(true));
        seat.after(1);
    }
    assert!(seat.light.hand().is_some());
    assert_eq!(seat.fake.calls(), [Call::ShowPointer(false)]);
}

#[test]
fn the_arrow_is_back_when_the_thread_that_keeps_it_ends() {
    let mut seat = Seat::new();
    seat.light.heard(&eris(S::Acting), seat.now);
    assert!(!seat.sees_arrow(true));
    let fake = Arc::clone(&seat.fake);
    drop(seat);
    assert!(fake.sees_pointer());
}

#[test]
fn a_stream_of_events_does_not_put_the_next_look_off() {
    let mut seat = Seat::new();
    seat.light.heard(&eris(S::Acting), seat.now);
    seat.light.look(seat.now, true);
    let first = seat.light.next().expect("a look");
    // Quick acts, each a fifth of a look long.
    for _ in 0..4 {
        seat.now += LOOK / 5;
        seat.light.heard(&eris(S::Done), seat.now);
        seat.light.heard(&eris(S::Acting), seat.now);
        seat.light.look(seat.now, true);
        assert_eq!(seat.light.next(), Some(first));
    }
    seat.person(true);
    seat.now += LOOK / 5;
    assert!(seat.sees_arrow(true), "the look came at its time");
}

#[test]
fn the_light_is_on_the_screen_from_its_drawing_until_its_window_is_drawn_without_it() {
    let lit = Lit::new();
    assert!(!lit.is_on());
    lit.drawn("main", true);
    lit.drawn("side", false);
    assert!(lit.is_on(), "another display has nothing to say of it");
    lit.drawn("side", true);
    lit.drawn("main", false);
    assert!(lit.is_on(), "it went over to the side");
    lit.drawn("side", false);
    assert!(!lit.is_on());
}
