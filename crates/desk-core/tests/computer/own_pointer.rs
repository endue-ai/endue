//! The person's pointer is theirs (ADR 1015), on a computer that hands a mouse act to its window: an
//! agent's click and scroll go there with no card to borrow it, no wait and the pointer where it was,
//! and a click behind comes to the front once their hands rest; what only the pointer does, a drag
//! first of all, asks for it each time nobody lent it, small or not, and gives it back; a click that
//! did nothing goes by the pointer when it is asked for once more; and a move has it with nobody there.

use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

use desk_bridge::ErrorCode;
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::screen::WindowAct;
use desk_computer::{Point, SystemClock};
use desk_core::{Core, Delivery};
use serde_json::{Value, json};

use super::fake::*;
use super::phone::phone;
use super::support::*;

const ERIS: &str = "agent:eris";
const THEIRS: Point = Point { x: 610.0, y: 420.0 };

fn seat(tag: &str) -> (Core, Arc<FakeComputer>, Receiver<Delivery>) {
    seat_on(tag, fake_computer())
}

/// `fake` with its pointer where the person has it, on a computer that sends into windows.
fn seat_on(tag: &str, fake: FakeComputer) -> (Core, Arc<FakeComputer>, Receiver<Delivery>) {
    let fake = fake.with_clock(Arc::new(SystemClock::new()));
    let fake = Arc::new(fake.posting_inside());
    fake.press_at(THEIRS);
    let core = core(&home(tag), &fake);
    for who in [ERIS, MIRA, APP] {
        grant(&core, who, control(None));
        grant(&core, who, see(None));
    }
    let deliveries = core.events().subscribe_addressed();
    (core, fake, deliveries)
}

fn input(core: &Core, who: &str, act: &str, mut params: Value) -> Result<Value, ErrorCode> {
    params["scope"] = control(None);
    call(core, who, &format!("computer.input.{act}"), params).map_err(|e| e.code)
}

fn at(x: f64, y: f64) -> Value {
    json!({ "x": x, "y": y })
}

/// From Safari into TextEdit.
fn across() -> Value {
    json!({ "from": at(100.0, 100.0), "to": at(800.0, 100.0) })
}

fn asked(card: &Seen) -> String {
    card.data()["preview"]["text"].as_str().unwrap().to_owned()
}

const BORROW: &str = "borrow your mouse and keyboard: ";

#[test]
fn a_click_and_a_scroll_leave_the_pointer_and_wait_for_nobody() {
    let (core, fake, deliveries) = seat("own-pointer");
    fake.touch();
    fake.hold_button(true);
    let start = Instant::now();
    input(&core, ERIS, "click", at(100.0, 100.0)).unwrap();
    let wheel = json!({ "at": at(800.0, 100.0), "dy": 5 });
    input(&core, ERIS, "scroll", wheel).unwrap();
    input(&core, ERIS, "move", at(200.0, 300.0)).unwrap();
    let took = start.elapsed();
    assert!(took < Duration::from_millis(900), "no wait: {took:?}");
    assert!(named(&deliveries, "perm.approval").is_empty(), "no card");
    assert!(fake.posted().is_empty(), "nothing through the pointer");
    assert_eq!(fake.pointer(), THEIRS);
    let windows: Vec<u32> = fake.inside().into_iter().map(|(id, _)| id).collect();
    assert_eq!(windows, [7, 7, 7, 9, 9, 7]);
    // Her light goes along, and the arrow it could stand for was never hers.
    let place = core.computer_hand(Duration::from_secs(1)).place;
    assert_eq!(place.hand, Some(Point::new(200.0, 300.0)));
    assert_eq!((place.took, place.put), (None, None));
}

#[test]
fn a_click_in_a_window_behind_waits_for_their_hands_and_comes_to_the_front() {
    let (core, fake, deliveries) = seat("own-pointer-behind");
    fake.touch();
    let start = Instant::now();
    input(&core, ERIS, "click", at(800.0, 100.0)).unwrap();
    let took = start.elapsed();
    assert!(took >= Duration::from_millis(900), "their hands: {took:?}");
    assert!(named(&deliveries, "perm.approval").is_empty(), "no card");
    let raise = |call: &Call| matches!(call, Call::Window(9, WindowAct::Raise));
    assert!(fake.calls().iter().any(raise));
    assert_eq!((fake.inside().len(), fake.posted().len()), (3, 0));
    assert_eq!(fake.pointer(), THEIRS);
    // Another agent borrows their hands for it, as before: what they type next would go there.
    fake.touch();
    let (card, _) = held(&core, &deliveries, "deny", || {
        click(&core, MIRA, 100.0, control(None))
    });
    assert!(asked(&card).starts_with(BORROW), "{}", asked(&card));
}

#[test]
fn another_agents_click_asks_for_the_app_and_borrows_nothing() {
    let (core, fake, deliveries) = seat("own-pointer-mira");
    fake.touch();
    let (card, done) = held(&core, &deliveries, "once", || {
        click(&core, MIRA, 100.0, control(None))
    });
    assert!(!asked(&card).starts_with("borrow"), "{}", asked(&card));
    done.unwrap();
    assert!(fake.posted().is_empty());
    // The keys are still the person's while they type.
    fake.touch();
    let (card, _) = held(&core, &deliveries, "deny", || {
        input(&core, MIRA, "keys", json!({ "keys": ["cmd+t"] }))
    });
    assert!(asked(&card).starts_with(BORROW), "{}", asked(&card));
}

#[test]
fn a_drag_into_another_window_asks_for_the_pointer_and_gives_it_back() {
    let (core, fake, deliveries) = seat("own-pointer-drag");
    fake.touch();
    std::thread::sleep(Duration::from_millis(1_050));
    let (card, no) = held(&core, &deliveries, "deny", || {
        input(&core, ERIS, "drag", across())
    });
    assert!(asked(&card).starts_with(BORROW), "{}", asked(&card));
    assert_eq!(no.unwrap_err(), ErrorCode::PermissionDenied);
    assert!(fake.posted().is_empty() && fake.inside().is_empty());

    let (_, done) = held(&core, &deliveries, "once", || {
        input(&core, ERIS, "drag", across())
    });
    done.unwrap();
    assert!(!fake.posted().is_empty(), "by the pointer");
    assert!(fake.inside().is_empty());
    assert_eq!(fake.pointer(), THEIRS, "and it is back");
    // So does one that stays in its window: what an app drags follows the pointer. It is lent for a
    // while, so this one asks nothing, and what goes inside does not take it.
    let before = fake.posted().len();
    let within = json!({ "from": at(100.0, 200.0), "to": at(300.0, 200.0) });
    input(&core, ERIS, "drag", within).unwrap();
    let sent = fake.posted().len();
    assert!(sent > before);
    input(&core, ERIS, "click", at(100.0, 100.0)).unwrap();
    assert_eq!(fake.posted().len(), sent);
    assert!(named(&deliveries, "perm.approval").is_empty());
    // The person's stop takes it back at once: the next one asks.
    core.stop_computer();
    core.resume_computer();
    let (card, _) = held(&core, &deliveries, "deny", || {
        input(&core, ERIS, "drag", across())
    });
    assert!(asked(&card).starts_with(BORROW), "{}", asked(&card));
    assert_eq!(fake.posted().len(), sent);
}

#[test]
fn with_nobody_there_nobody_is_asked() {
    let (core, fake, deliveries) = seat("own-pointer-away");
    input(&core, ERIS, "drag", across()).unwrap();
    assert!(named(&deliveries, "perm.approval").is_empty());
    assert!(!fake.posted().is_empty());
    assert_eq!(fake.pointer(), Point::new(800.0, 100.0), "it stays there");
    // What appears under the pointer needs the pointer in many an app: nobody misses it now.
    input(&core, ERIS, "move", at(200.0, 300.0)).unwrap();
    assert_eq!(fake.pointer(), Point::new(200.0, 300.0));
    assert!(fake.inside().is_empty());
    // A click and a scroll need no pointer, whoever is there.
    input(&core, ERIS, "click", at(100.0, 100.0)).unwrap();
    assert_eq!(fake.pointer(), Point::new(200.0, 300.0), "still there");
    // Back at the computer, the person has it again.
    fake.touch();
    input(&core, ERIS, "move", at(300.0, 200.0)).unwrap();
    assert_eq!(fake.pointer(), Point::new(200.0, 300.0));
    assert!(named(&deliveries, "perm.approval").is_empty());
}

#[test]
fn a_phones_picture_is_pressed_by_the_pointer_and_asked_for_once() {
    let (core, fake, deliveries) = seat_on("own-pointer-phone", phone());
    fake.touch();
    std::thread::sleep(Duration::from_millis(1_050));
    let press = |y: f64| input(&core, ERIS, "click", at(1060.0, y));
    let (card, done) = held(&core, &deliveries, "once", || press(200.0));
    assert!(asked(&card).starts_with(BORROW), "{}", asked(&card));
    done.unwrap();
    press(300.0).unwrap();
    assert!(named(&deliveries, "perm.approval").is_empty(), "one yes");
    assert!(fake.inside().is_empty());
    assert_eq!(fake.pointer(), THEIRS);
}

#[test]
fn a_click_that_did_nothing_goes_by_the_pointer_when_asked_for_again() {
    let (core, fake, deliveries) = seat("own-pointer-vain");
    fake.touch();
    std::thread::sleep(Duration::from_millis(1_050));
    let press = || input(&core, ERIS, "click", at(100.0, 100.0));
    let first = press().unwrap();
    assert_eq!(first["outcome"], "same", "{first}");
    let note = first["note"].as_str().unwrap();
    assert!(note.contains("pointer"), "it says what comes next: {note}");
    assert!(fake.posted().is_empty());
    // Another place is another act.
    let other = input(&core, ERIS, "click", at(140.0, 100.0)).unwrap();
    assert_eq!(other["outcome"], "same");
    assert!(named(&deliveries, "perm.approval").is_empty());
    let (card, done) = held(&core, &deliveries, "once", || {
        input(&core, ERIS, "click", at(140.0, 100.0))
    });
    assert!(asked(&card).starts_with(BORROW), "{}", asked(&card));
    let done = done.unwrap();
    assert!(!fake.posted().is_empty(), "by the pointer now");
    assert!(done["note"].is_null(), "there is no other way: {done}");
    assert_eq!(fake.pointer(), THEIRS);
}

#[test]
fn a_scroll_that_moved_nothing_never_takes_the_pointer() {
    let (core, fake, deliveries) = seat("own-pointer-end");
    fake.touch();
    let turn = || {
        input(
            &core,
            ERIS,
            "scroll",
            json!({ "at": at(100.0, 100.0), "dy": 5 }),
        )
    };
    for _ in 0..2 {
        assert_eq!(turn().unwrap()["outcome"], "same");
    }
    assert_eq!(turn().unwrap_err(), ErrorCode::Cancelled, "at its end");
    assert!(fake.posted().is_empty());
    assert!(named(&deliveries, "perm.approval").is_empty());
}

#[test]
fn what_is_no_agents_act_takes_the_pointer_where_only_it_does() {
    let (core, fake, deliveries) = seat("own-pointer-app");
    fake.touch();
    std::thread::sleep(Duration::from_millis(1_050));
    click(&core, APP, 100.0, control(None)).unwrap();
    assert_eq!((fake.inside().len(), fake.posted().len()), (3, 0));
    input(&core, APP, "drag", across()).unwrap();
    assert!(!fake.posted().is_empty());
    assert!(named(&deliveries, "perm.approval").is_empty());
}

#[test]
fn a_stop_ends_an_act_inside_a_window_too() {
    let (core, fake, _deliveries) = seat("own-pointer-stop");
    call(
        &core,
        "desk",
        "computer.stop",
        json!({ "scope": control(None) }),
    )
    .unwrap_err();
    call(
        &core,
        APP,
        "computer.stop",
        json!({ "scope": control(None) }),
    )
    .unwrap();
    let refused = input(&core, ERIS, "click", at(100.0, 100.0)).unwrap_err();
    assert_eq!(refused, ErrorCode::Cancelled);
    let sent = |call: &Call| matches!(call, Call::PostInside(..) | Call::Post(_));
    assert!(!fake.calls().iter().any(sent));
}
