//! An agent's light (ADR 0925): it stands where the act goes, full while it runs, fainter for 10 s
//! after, and goes at the stop and when the person's hands come, once it was there to be seen
//! (ADR 1006). The system's arrow hides only while an act has it, the light shows and the person's hands
//! are off, is back at the first look after they touch anything, and stays for an act behind their window
//! and for one that leaves it to them (ADR 1015). A window the act moved or opened takes it along or
//! brings it (ADR 0970). Nothing is read unless an act runs, the light shows or a window may bring it.

use std::time::{Duration, Instant};

use desk_overlay::{BRINGS, Doing, Follow, Hand, LOOK, OFF, Read, SEEN, STAYS, Step, name_of};

#[path = "follow/hands.rs"]
mod hands;

const BUTTON: (f64, f64) = (640.0, 380.0);
const HOME: (f64, f64) = (100.0, 200.0);

fn hand(at: (f64, f64), acting: bool) -> Option<Hand> {
    let who = None;
    Some(Hand {
        at,
        who,
        acting,
        ..Hand::default()
    })
}

/// What is read as an act that goes to `place` begins or ends.
fn goes(place: Option<(f64, f64)>) -> Read {
    Read {
        place,
        ..Read::default()
    }
}

/// A look with the person's hands off and their pointer, which the act has, at rest.
fn read() -> Read {
    Read {
        place: Some(BUTTON),
        pointer: Some(HOME),
        put: None,
        took: true,
        person: Some(false),
        step: Step::default(),
    }
}

/// An act of Eris on the button, looked at once.
fn acting(now: Instant) -> Follow {
    let mut follow = Follow::default();
    follow.heard(Doing::Acting, None, &goes(Some(BUTTON)), now);
    follow.looked(&read(), now);
    follow
}

/// The same, over.
fn rested(now: Instant) -> Follow {
    let mut follow = acting(now);
    follow.heard(Doing::Ended, None, &goes(Some(BUTTON)), now);
    follow
}

#[test]
fn it_stands_where_the_act_goes_and_not_on_the_pointer() {
    let (mut follow, now) = (Follow::default(), Instant::now());
    assert_eq!(follow.next(now), None, "nothing is read before an act");
    assert!(follow.heard(Doing::Acting, None, &goes(Some(BUTTON)), now));
    assert_eq!(follow.hand(), hand(BUTTON, true));
    assert!(!follow.hides(), "not before the first look");
    assert_eq!(follow.next(now), Some(now + LOOK));
    assert!(!follow.looked(&read(), now), "the pointer is elsewhere");
    assert!(follow.hides());
}

#[test]
fn it_goes_along_with_a_drag_to_its_end() {
    let now = Instant::now();
    let mut follow = acting(now);
    let on = |at| Read {
        place: Some(at),
        pointer: Some(at),
        put: Some(at),
        ..read()
    };
    assert!(follow.looked(&on((660.0, 380.0)), now + LOOK));
    assert!(follow.looked(&on((700.0, 380.0)), now + 2 * LOOK));
    assert_eq!(follow.hand(), hand((700.0, 380.0), true));
    assert!(follow.hides(), "her own drag is not the person's");
    let end = (715.0, 380.0);
    assert!(follow.heard(Doing::Ended, None, &goes(Some(end)), now + 2 * LOOK));
    assert_eq!(follow.hand(), hand(end, false), "where the drag ended");
}

#[test]
fn it_rests_for_ten_seconds_and_the_arrow_with_it() {
    let now = Instant::now();
    let mut follow = rested(now);
    assert_eq!(follow.hand(), hand(BUTTON, false));
    let almost = now + STAYS - Duration::from_millis(1);
    assert!(!follow.looked(&read(), almost));
    assert!(follow.hides());
    assert!(follow.looked(&read(), now + STAYS));
    assert_eq!(follow.hand(), None);
    assert!(!follow.hides());
    assert_eq!(follow.next(now + STAYS), None, "nothing more is read");
}

#[test]
fn the_next_act_takes_it_on_without_a_blink() {
    let now = Instant::now();
    let mut follow = rested(now);
    let later = now + Duration::from_secs(3);
    assert!(
        follow.heard(Doing::Acting, None, &goes(None), later),
        "a key goes nowhere: full again where it rested"
    );
    assert_eq!(follow.hand(), hand(BUTTON, true));
    assert!(follow.hides(), "the arrow does not blink either");
    let next = Some((90.0, 40.0));
    assert!(follow.heard(Doing::Acting, None, &goes(next), later));
    assert_eq!(follow.hand(), hand((90.0, 40.0), true));
}

#[test]
fn an_act_that_goes_nowhere_shows_none_of_its_own() {
    let (mut follow, now) = (Follow::default(), Instant::now());
    assert!(!follow.heard(Doing::Acting, None, &goes(None), now));
    let nowhere = Read {
        place: None,
        ..read()
    };
    assert!(!follow.looked(&nowhere, now));
    assert_eq!(follow.hand(), None);
    assert!(!follow.hides(), "the arrow stays: nothing stands for it");
    assert!(!follow.heard(Doing::Ended, None, &goes(Some(BUTTON)), now));
    assert_eq!(follow.hand(), None);
}

/// A look at step `nth`, whose place is `place`, with the pointer at rest.
fn step(nth: u32, place: Option<(f64, f64)>) -> Read {
    let step = Step {
        nth,
        ..Step::default()
    };
    Read {
        place,
        step,
        ..read()
    }
}

#[test]
fn a_window_that_opens_after_its_act_brings_the_light_from_the_pointer() {
    let (mut follow, now) = (Follow::default(), Instant::now());
    follow.heard(Doing::Acting, None, &step(4, None), now);
    follow.heard(Doing::Ended, None, &step(4, None), now);
    assert_eq!(
        follow.next(now),
        Some(now + LOOK),
        "a window may still come"
    );
    assert!(!follow.looked(&step(4, None), now + LOOK));
    let shows = now + Duration::from_secs(2);
    assert!(follow.looked(&step(5, Some(BUTTON)), shows));
    let hand = follow.hand().expect("on the window");
    assert_eq!((hand.at, hand.from), (BUTTON, Some(HOME)));
    assert!(!hand.acting && follow.hides());
    // It rests as long as after any act.
    let almost = shows + STAYS - Duration::from_millis(1);
    assert!(!follow.looked(&step(5, Some(BUTTON)), almost));
    assert!(follow.looked(&step(5, Some(BUTTON)), shows + STAYS));
    assert_eq!(follow.hand(), None);
    assert_eq!(follow.next(shows + STAYS), None);
    // The place the last act left is no new one.
    assert!(!follow.looked(&step(5, Some(BUTTON)), shows + STAYS + LOOK));
}

#[test]
fn no_window_in_time_or_the_persons_hands_first_and_none_is_brought() {
    let opened = |now| {
        let mut follow = Follow::default();
        follow.heard(Doing::Acting, None, &step(1, None), now);
        follow.heard(Doing::Ended, None, &step(1, None), now);
        follow
    };
    let now = Instant::now();
    let mut late = opened(now);
    assert!(!late.looked(&step(1, None), now + BRINGS));
    assert_eq!(late.next(now + BRINGS), None, "nothing more is read");
    let mut touched = opened(now);
    let hands = Read {
        person: Some(true),
        ..step(2, Some(BUTTON))
    };
    assert!(!touched.looked(&hands, now + LOOK));
    assert_eq!((touched.hand(), touched.next(now + LOOK)), (None, None));
}

#[test]
fn a_window_that_moves_at_rest_takes_the_light_along_from_where_it_was() {
    let now = Instant::now();
    let mut follow = Follow::default();
    follow.heard(Doing::Acting, None, &step(1, Some(BUTTON)), now);
    follow.heard(Doing::Ended, None, &step(1, Some(BUTTON)), now);
    let mut was = BUTTON;
    for (nth, x) in [(2, 700.0), (3, 760.0)] {
        let at = now + LOOK * nth;
        assert!(follow.looked(&step(nth, Some((x, 380.0))), at));
        let hand = follow.hand().expect("on the window");
        assert_eq!((hand.at, hand.from), ((x, 380.0), Some(was)));
        assert_eq!((hand.step.nth, hand.acting), (nth, false));
        was = hand.at;
    }
    let last = now + LOOK * 3;
    assert!(!follow.looked(&step(3, Some(was)), last + STAYS - LOOK));
    assert!(follow.looked(&step(3, Some(was)), last + STAYS));
}

#[test]
fn a_window_behind_the_persons_takes_the_light_along_and_leaves_their_pointer() {
    let (mut follow, now) = (Follow::default(), Instant::now());
    follow.heard(Doing::Behind, None, &step(1, None), now);
    follow.heard(Doing::Ended, None, &step(1, None), now);
    assert!(follow.looked(&step(2, Some(BUTTON)), now + LOOK));
    let hand = follow.hand().expect("on the window");
    assert_eq!((hand.from, follow.hides()), (None, false));
}

#[test]
fn the_arrow_is_back_while_the_person_works_and_the_act_runs_on() {
    let now = Instant::now();
    let mut follow = acting(now);
    let touched = Read {
        person: Some(true),
        ..read()
    };
    assert!(!follow.looked(&touched, now + LOOK), "the act still runs");
    assert_eq!(follow.hand(), hand(BUTTON, true));
    assert!(!follow.hides());
    follow.looked(&read(), now + 2 * LOOK);
    assert!(follow.hides(), "their hands are off again");
}

#[test]
fn a_pointer_the_person_moves_while_she_types_without_a_pause_brings_the_arrow_back() {
    // The system says only that input came, and all of it seems hers.
    let now = Instant::now();
    let mut follow = acting(now);
    let at = |x: f64| Read {
        pointer: Some((x, HOME.1)),
        ..read()
    };
    // Slowly: a point and a half at a look.
    follow.looked(&at(HOME.0 + 1.5), now + LOOK);
    assert!(follow.hides(), "a point is no move");
    follow.looked(&at(HOME.0 + 3.0), now + 2 * LOOK);
    assert!(!follow.hides());
    let still = now + 2 * LOOK + OFF;
    follow.looked(&at(HOME.0 + 3.0), still - LOOK);
    assert!(!follow.hides(), "for a second after");
    follow.looked(&at(HOME.0 + 3.0), still);
    assert!(follow.hides());
}

#[test]
fn a_pointer_the_desk_takes_and_gives_back_is_not_the_persons_move() {
    let now = Instant::now();
    let mut follow = acting(now);
    let at = |pointer, put| Read {
        pointer: Some(pointer),
        put: Some(put),
        ..read()
    };
    let looks = [
        at(HOME, BUTTON),   // her press went out, and the pointer is not there yet
        at(BUTTON, BUTTON), // there
        at(BUTTON, HOME),   // on its way back
        at(HOME, HOME),     // back
    ];
    follow.heard(Doing::Ended, None, &goes(Some(BUTTON)), now);
    for (n, look) in (1..).zip(looks) {
        assert!(!follow.looked(&look, now + n * LOOK), "look {n}");
        assert!(follow.hides(), "look {n}");
    }
    assert!(!follow.looked(&at((130.0, 200.0), HOME), now + 5 * LOOK));
    assert!(!follow.hides(), "this one is theirs");
    assert!(follow.looked(&at((180.0, 200.0), HOME), now + SEEN));
    assert_eq!(follow.hand(), None);
}

#[test]
fn an_act_behind_the_persons_window_shows_the_light_and_leaves_their_arrow() {
    let (mut follow, now) = (Follow::default(), Instant::now());
    assert!(follow.heard(Doing::Behind, None, &goes(Some(BUTTON)), now));
    assert_eq!(follow.hand(), hand(BUTTON, true));
    follow.looked(&read(), now);
    assert!(!follow.hides(), "she does not take it");
    follow.heard(Doing::Ended, None, &goes(Some(BUTTON)), now);
    follow.looked(&read(), now + LOOK);
    assert!(!follow.hides(), "nor while the light rests");
    follow.heard(Doing::Acting, None, &goes(Some(BUTTON)), now + 2 * LOOK);
    follow.looked(&read(), now + 2 * LOOK);
    assert!(follow.hides(), "an act in front does");
}

#[test]
fn it_goes_while_the_act_waits_for_the_persons_hands_and_comes_back() {
    let now = Instant::now();
    let mut follow = acting(now);
    assert!(follow.heard(Doing::Waiting, None, &goes(Some(BUTTON)), now));
    assert_eq!(follow.hand(), None);
    assert!(!follow.hides());
    assert_eq!(follow.next(now), None, "nothing is read while it waits");
    let later = now + Duration::from_secs(2);
    assert!(follow.heard(Doing::Acting, None, &goes(Some(BUTTON)), later));
    let moved = Read {
        pointer: Some((900.0, 700.0)),
        ..read()
    };
    follow.looked(&moved, later);
    assert!(follow.hides(), "where they left it while it waited");
}

#[test]
fn an_act_that_ends_waiting_shows_nothing_after() {
    let now = Instant::now();
    let mut follow = acting(now);
    follow.heard(Doing::Waiting, None, &goes(Some(BUTTON)), now);
    assert!(!follow.heard(Doing::Ended, None, &goes(Some(BUTTON)), now));
    assert_eq!(follow.hand(), None);
    // Nor at the looks that follow: the place is the one it already waited at.
    follow.looked(&read(), now + LOOK);
    assert_eq!(follow.hand(), None);
}

#[test]
fn the_stop_takes_it_away_and_brings_the_arrow_back() {
    let now = Instant::now();
    let mut follow = acting(now);
    assert!(follow.heard(Doing::Stopped, None, &goes(None), now));
    assert_eq!(follow.hand(), None);
    assert!(!follow.hides());
    assert_eq!(follow.next(now), None);
}

#[test]
fn the_arrow_stays_where_the_system_cannot_tell_the_persons_hands() {
    let (mut follow, now) = (Follow::default(), Instant::now());
    follow.heard(Doing::Acting, None, &goes(Some(BUTTON)), now);
    let place = Some(BUTTON);
    let blind = Read {
        place,
        ..Read::default()
    };
    follow.looked(&blind, now);
    assert_eq!(follow.hand(), hand(BUTTON, true));
    assert!(!follow.hides());
    follow.heard(Doing::Ended, None, &goes(place), now);
    assert!(!follow.looked(&blind, now + LOOK), "it rests all the same");
    assert!(follow.looked(&blind, now + STAYS));
}

#[test]
fn another_agents_act_does_not_take_over_the_place_of_her_light() {
    let now = Instant::now();
    let mut follow = rested(now);
    let mira = name_of("agent:mira");
    assert!(follow.heard(Doing::Acting, mira.clone(), &goes(None), now));
    assert_eq!(follow.hand(), None);
    assert!(follow.heard(Doing::Acting, mira, &goes(Some(HOME)), now));
    assert_eq!(follow.hand().unwrap().who.as_deref(), Some("Mira"));
}

#[test]
fn eris_needs_no_name_and_another_agent_has_its_own() {
    assert_eq!(name_of("eris"), None);
    assert_eq!(name_of("agent:eris"), None);
    assert_eq!(name_of("agent:mira").as_deref(), Some("Mira"));
    assert_eq!(name_of("research.bot").as_deref(), Some("Research.bot"));
    assert_eq!(name_of("미라").as_deref(), Some("미라"));
    assert_eq!(name_of(""), None);
}
