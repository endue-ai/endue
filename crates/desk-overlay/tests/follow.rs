//! Her hand on the pointer (ADR 0785): it follows while an agent's act runs, stays 10 s after it
//! ends, and goes when the person's hands come, when they move the pointer away from it, and at the
//! stop. The pointer is read only while the hand is shown or an act runs.

use std::time::{Duration, Instant};

use desk_overlay::{Doing, Follow, Hand, LOOK, STAYS, name_of};

fn hand(x: f64, y: f64) -> Option<Hand> {
    Some(Hand {
        at: (x, y),
        who: "Eris".to_owned(),
    })
}

#[test]
fn it_follows_the_pointer_while_an_act_runs() {
    let (mut follow, now) = (Follow::default(), Instant::now());
    assert_eq!(follow.next(now), None, "nothing is read before an act");
    assert!(
        !follow.heard(Doing::Acting, "Eris", now),
        "no hand until the pointer is read"
    );
    assert_eq!(follow.next(now), Some(now + LOOK));
    assert!(follow.looked(Some((100.0, 200.0)), now));
    assert_eq!(follow.hand(), hand(100.0, 200.0));
    assert!(follow.looked(Some((640.0, 380.0)), now + LOOK));
    assert_eq!(follow.hand(), hand(640.0, 380.0));
    assert!(
        !follow.looked(Some((640.0, 380.0)), now + 2 * LOOK),
        "unmoved: nothing to draw"
    );
}

#[test]
fn it_stays_where_the_act_ended_for_ten_seconds() {
    let (mut follow, now) = (Follow::default(), Instant::now());
    follow.heard(Doing::Acting, "Eris", now);
    follow.looked(Some((640.0, 380.0)), now);
    assert!(
        !follow.heard(Doing::Ended, "Eris", now),
        "the hand stays as it is"
    );
    let almost = now + STAYS - Duration::from_millis(1);
    assert!(
        !follow.looked(Some((641.0, 381.0)), almost),
        "a point or two is no move"
    );
    assert_eq!(follow.hand(), hand(640.0, 380.0));
    assert!(follow.looked(Some((640.0, 380.0)), now + STAYS));
    assert_eq!(follow.hand(), None);
    assert_eq!(follow.next(now + STAYS), None, "nothing more is read");
}

#[test]
fn the_next_act_takes_it_on_without_a_blink() {
    let (mut follow, now) = (Follow::default(), Instant::now());
    follow.heard(Doing::Acting, "Eris", now);
    follow.looked(Some((640.0, 380.0)), now);
    follow.heard(Doing::Ended, "Eris", now);
    assert!(!follow.heard(Doing::Acting, "Eris", now + Duration::from_secs(3)));
    assert!(follow.looked(Some((90.0, 40.0)), now + Duration::from_secs(3)));
    assert_eq!(follow.hand(), hand(90.0, 40.0));
}

#[test]
fn it_goes_when_the_person_moves_the_pointer_between_acts() {
    let (mut follow, now) = (Follow::default(), Instant::now());
    follow.heard(Doing::Acting, "Eris", now);
    follow.looked(Some((640.0, 380.0)), now);
    follow.heard(Doing::Ended, "Eris", now);
    assert!(follow.looked(Some((700.0, 380.0)), now + LOOK));
    assert_eq!(follow.hand(), None);
}

#[test]
fn it_goes_while_the_act_waits_for_the_persons_hands_and_comes_back() {
    let (mut follow, now) = (Follow::default(), Instant::now());
    follow.heard(Doing::Acting, "Eris", now);
    follow.looked(Some((640.0, 380.0)), now);
    assert!(follow.heard(Doing::Waiting, "Eris", now));
    assert_eq!(follow.hand(), None);
    assert_eq!(follow.next(now), None, "their pointer is not followed");
    assert!(!follow.looked(Some((10.0, 10.0)), now + LOOK));
    follow.heard(Doing::Acting, "Eris", now + Duration::from_secs(2));
    assert!(follow.looked(Some((10.0, 10.0)), now + Duration::from_secs(2)));
    assert_eq!(follow.hand(), hand(10.0, 10.0));
}

#[test]
fn the_stop_takes_it_away() {
    let (mut follow, now) = (Follow::default(), Instant::now());
    follow.heard(Doing::Acting, "Eris", now);
    follow.looked(Some((640.0, 380.0)), now);
    assert!(follow.heard(Doing::Stopped, "", now));
    assert_eq!(follow.hand(), None);
    assert_eq!(follow.next(now), None);
}

#[test]
fn a_pointer_that_cannot_be_read_shows_no_hand() {
    let (mut follow, now) = (Follow::default(), Instant::now());
    follow.heard(Doing::Acting, "Eris", now);
    assert!(!follow.looked(None, now));
    assert_eq!(follow.hand(), None);
}

#[test]
fn the_hand_carries_the_agents_name_as_the_banner_says_it() {
    assert_eq!(name_of("eris"), "Eris");
    assert_eq!(name_of("agent:mira"), "Mira");
    assert_eq!(name_of("research.bot"), "Research.bot");
    assert_eq!(name_of(""), "");
}
