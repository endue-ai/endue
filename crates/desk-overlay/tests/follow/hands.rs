//! What the person's hands do to an agent's light between its acts (ADR 1006): their arrow is back at once,
//! and the light stays until it was there to be seen. Someone who reads along moves their pointer, and most
//! acts take a tenth of a second.

use std::time::{Duration, Instant};

use desk_overlay::{Doing, Follow, LOOK, Read, SEEN};

use super::{BUTTON, HOME, goes, hand, read, rested, step};

/// The same look while the person's hands are on the pointer.
fn touched() -> Read {
    Read {
        person: Some(true),
        ..read()
    }
}

#[test]
fn between_acts_it_goes_with_the_persons_hands_once_it_was_there_to_be_seen() {
    let now = Instant::now();
    let mut follow = rested(now);
    let almost = now + SEEN - Duration::from_millis(1);
    for at in [now + LOOK, almost] {
        assert!(!follow.looked(&touched(), at));
        assert_eq!(follow.hand(), hand(BUTTON, false));
        assert!(!follow.hides(), "their arrow is back at once");
    }
    assert!(follow.looked(&touched(), now + SEEN));
    assert_eq!((follow.hand(), follow.hides()), (None, false));
    assert_eq!(follow.next(now + SEEN), None, "nothing more is read");
}

#[test]
fn it_goes_as_soon_as_they_touch_anything_after_that() {
    let now = Instant::now();
    let mut follow = rested(now);
    let later = now + Duration::from_secs(4);
    assert!(!follow.looked(&read(), later));
    assert!(follow.looked(&touched(), later + LOOK));
    assert_eq!(follow.hand(), None);
}

#[test]
fn acts_in_a_row_keep_it_while_the_person_moves_their_pointer_all_along() {
    let now = Instant::now();
    let mut follow = Follow::default();
    let places = [(200.0, 90.0), (640.0, 380.0), (90.0, 700.0)];
    let mut was = Some(HOME);
    for (n, place) in (0u32..).zip(places) {
        // An act takes a tenth of a second, and her next one comes a second later.
        let begins = now + Duration::from_millis(1100) * n;
        let moves = |by: f64| Read {
            pointer: Some((HOME.0 + f64::from(n) * 50.0 + by, HOME.1)),
            person: Some(true),
            ..step(n + 1, Some(place))
        };
        let began = Read {
            pointer: Some(HOME),
            ..moves(0.0)
        };
        assert!(follow.heard(Doing::Acting, None, &began, begins));
        let set_off = follow.hand().expect("on its way").from;
        assert_eq!(set_off, was, "act {n} takes it on from where it was");
        let ends = begins + Duration::from_millis(100);
        follow.heard(Doing::Ended, None, &moves(5.0), ends);
        for look in 1..20 {
            follow.looked(&moves(5.0 * f64::from(look)), ends + LOOK * look);
            assert_eq!(follow.hand().map(|hand| hand.at), Some(place));
            assert!(!follow.hides());
        }
        was = Some(place);
    }
}

#[test]
fn a_stop_and_an_act_that_waits_take_it_away_before_it_was_seen() {
    let now = Instant::now();
    for doing in [Doing::Stopped, Doing::Waiting] {
        let mut follow = rested(now);
        assert!(follow.heard(doing, None, &goes(Some(BUTTON)), now + LOOK));
        assert!(!follow.looked(&touched(), now + 2 * LOOK));
        assert_eq!(follow.hand(), None, "{doing:?}");
    }
}

#[test]
fn an_act_that_leaves_the_pointer_shows_the_light_beside_their_arrow() {
    let (mut follow, now) = (Follow::default(), Instant::now());
    let left = |nth| Read {
        took: false,
        ..step(nth, Some(BUTTON))
    };
    follow.heard(Doing::Acting, None, &left(1), now);
    follow.looked(&left(1), now);
    let light = follow.hand().expect("the light");
    assert_eq!(
        (light.at, light.from),
        (BUTTON, Some(HOME)),
        "from the arrow"
    );
    assert!(!follow.hides(), "which stays where it is");
    // Their hand on it is no reason for hers to go before it was seen.
    let pointer = Some((HOME.0 + 40.0, HOME.1));
    let moves = Read {
        pointer,
        person: Some(true),
        ..left(1)
    };
    follow.heard(Doing::Ended, None, &moves, now + LOOK);
    follow.looked(&moves, now + 2 * LOOK);
    assert!(follow.hand().is_some() && !follow.hides());
    // The next act takes it, and gives it back: the arrow is there again at once.
    let takes = |took| Read {
        pointer,
        took,
        ..step(2, Some(BUTTON))
    };
    let later = now + Duration::from_secs(2);
    follow.heard(Doing::Acting, None, &takes(true), later);
    follow.looked(&takes(true), later);
    assert!(follow.hides());
    follow.heard(Doing::Ended, None, &takes(false), later + LOOK);
    follow.looked(&takes(false), later + LOOK);
    assert!(follow.hand().is_some() && !follow.hides());
}
