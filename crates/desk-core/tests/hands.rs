//! Acceptance tests of #1149 for hands.* (ADR 0510) on desk-sys's fake tracker and desk-computer's
//! fake: only the runtime tracks and acts; frames reach the runtime alone and then one hands.ended;
//! a desk without a tracker is unsupported; pointer acts reach the computer as the person's own,
//! with no approval card, and the raised stop refuses them. No camera opens and no input is posted
//! to this computer.

// The fixture the computer.* tests share; this file uses part of it.
#[allow(dead_code)]
#[path = "computer/fake.rs"]
mod fake;
mod support;

use std::sync::Arc;
use std::time::Duration;

use desk_bridge::ErrorCode;
use desk_computer::input::{Button, Event};
use desk_core::Core;
use desk_sys::hands::fake::FakeTracker;
use desk_sys::hands::{Authorization, End, Frame, Hand, POINTS, Point, Side, Tracker};
use fake::*;
use serde_json::{Value, json};
use support::*;

fn frame(ms: u64) -> Frame {
    let point = Point {
        x: 0.25,
        y: 0.5,
        c: 0.8,
    };
    let hand = Hand {
        side: Side::Left,
        score: 0.9,
        points: [point; POINTS],
    };
    Frame {
        at: Duration::from_millis(ms),
        aspect: 16.0 / 9.0,
        hands: vec![hand],
    }
}

fn pointer(core: &Core, act: &str, x: f64, y: f64) -> Result<Value, desk_bridge::BridgeError> {
    call(
        core,
        "desk",
        "hands.pointer",
        json!({ "act": act, "x": x, "y": y }),
    )
}

#[test]
fn only_the_runtime_starts_tracking() {
    let (home, fake) = (home("hands-callers"), fake());
    let tracker = Arc::new(FakeTracker::new());
    let core = core(&home, &fake).with_hands(tracker.clone());
    for caller in [APP, MIRA, "cli", "agent:eris"] {
        for (method, params) in [
            ("hands.start", json!({})),
            ("hands.stop", json!({})),
            (
                "hands.pointer",
                json!({ "act": "move", "x": 0.5, "y": 0.5 }),
            ),
        ] {
            let refused = call(&core, caller, method, params).unwrap_err();
            assert_eq!(refused.code, ErrorCode::Forbidden, "{caller} {method}");
        }
    }
    assert_eq!(tracker.started(), 0);
    assert!(fake.acts().is_empty());
}

#[test]
fn frames_reach_the_runtime_then_ended() {
    let (home, fake) = (home("hands-frames"), fake());
    let tracker = Arc::new(FakeTracker::new().with_frames(vec![frame(0), frame(33)]));
    let core = core(&home, &fake).with_hands(tracker.clone());
    let deliveries = core.events().subscribe_addressed();

    let started = call(&core, "desk", "hands.start", json!({ "fps": 30 })).unwrap();
    assert_eq!(started, json!({ "fps": 30 }));
    // A second start answers the tracking in force; the camera is opened once.
    let again = call(&core, "desk", "hands.start", json!({ "fps": 60 })).unwrap();
    assert_eq!(again, json!({ "fps": 30 }));
    assert_eq!(tracker.started(), 1);

    let first = wait_for(&deliveries, "hands.frame");
    assert_eq!(first.to, strings(&["desk"]));
    let data = &first.event["data"];
    assert_eq!(data["at"], 0);
    assert_eq!(data["aspect"], 16.0 / 9.0);
    assert_eq!(data["hands"][0]["side"], "left");
    assert_eq!(data["hands"][0]["points"].as_array().unwrap().len(), POINTS);
    assert_eq!(wait_for(&deliveries, "hands.frame").event["data"]["at"], 33);

    call(&core, "desk", "hands.stop", json!({})).unwrap();
    let ended = wait_for(&deliveries, "hands.ended");
    assert_eq!(ended.to, strings(&["desk"]));
    assert_eq!(ended.event["data"]["reason"], "stopped");
    assert_eq!(tracker.running(), 0);
    // Stopping again when nothing tracks answers at once.
    call(&core, "desk", "hands.stop", json!({})).unwrap();
}

#[test]
fn a_camera_that_vanishes_ends_with_device_and_a_new_start_opens_it_again() {
    let (home, fake) = (home("hands-device"), fake());
    let gone = End::Device("unplugged".to_owned());
    let tracker = Arc::new(FakeTracker::new().with_frames(vec![frame(0)]).ending(gone));
    let core = core(&home, &fake).with_hands(tracker.clone());
    let deliveries = core.events().subscribe_addressed();
    call(&core, "desk", "hands.start", json!({})).unwrap();
    let ended = wait_for(&deliveries, "hands.ended");
    assert_eq!(
        ended.event["data"],
        json!({ "reason": "device", "message": "unplugged" })
    );
    call(&core, "desk", "hands.start", json!({})).unwrap();
    assert_eq!(tracker.started(), 2);
}

#[test]
fn unsupported_without_a_tracker() {
    let (home, fake) = (home("hands-none"), fake());
    let core = core(&home, &fake);
    let none = call(&core, "desk", "hands.start", json!({})).unwrap_err();
    assert_eq!(none.code, ErrorCode::Unsupported);
}

#[test]
fn without_a_camera_nothing_is_asked_of_the_person() {
    let (home, fake) = (home("hands-no-camera"), fake());
    let tracker = Arc::new(
        FakeTracker::new()
            .without_camera()
            .with_authorization(Authorization::NotDetermined),
    );
    let core = core(&home, &fake).with_hands(tracker.clone());
    let none = call(&core, "desk", "hands.start", json!({})).unwrap_err();
    assert_eq!(none.code, ErrorCode::NotFound);
    assert_eq!(tracker.authorization(), Authorization::NotDetermined);
    assert_eq!(tracker.started(), 0);
}

#[test]
fn a_refused_camera_opens_nothing() {
    let (home, fake) = (home("hands-denied"), fake());
    let tracker = Arc::new(
        FakeTracker::new()
            .with_authorization(Authorization::NotDetermined)
            .with_answer(Authorization::Denied),
    );
    let core = core(&home, &fake).with_hands(tracker.clone());
    let refused = call(&core, "desk", "hands.start", json!({})).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert_eq!(tracker.started(), 0);
}

#[test]
fn pointer_acts_reach_the_computer() {
    let (home, fake) = (home("hands-pointer"), fake());
    let core = core(&home, &fake);
    let approvals = core.events().subscribe_addressed();

    pointer(&core, "move", 0.5, 0.5).unwrap();
    pointer(&core, "click", 0.25, 0.5).unwrap();
    pointer(&core, "secondary", 0.25, 0.5).unwrap();
    let scroll = json!({ "act": "scroll", "x": 0.5, "y": 0.5, "lines": 3 });
    call(&core, "desk", "hands.pointer", scroll).unwrap();
    // A drag: pressed at one point, released at another.
    pointer(&core, "press", 0.1, 0.1).unwrap();
    pointer(&core, "release", 0.6, 0.1).unwrap();

    let posted = fake.posted();
    let (width, height) = (1440.0, 900.0);
    assert!(
        posted.iter().any(
            |e| matches!(e, Event::Move { to } if to.x == width / 2.0 && to.y == height / 2.0)
        )
    );
    let downs: Vec<_> = posted
        .iter()
        .filter_map(|e| match e {
            Event::Down { at, button, .. } => Some((at.x, *button)),
            _ => None,
        })
        .collect();
    assert!(downs.contains(&(width / 4.0, Button::Left)));
    assert!(downs.contains(&(width / 4.0, Button::Right)));
    assert!(
        downs.contains(&(width * 0.1, Button::Left)),
        "the drag presses where the pinch began"
    );
    let ups: Vec<f64> = posted
        .iter()
        .filter_map(|e| match e {
            Event::Up { at, .. } => Some(at.x),
            _ => None,
        })
        .collect();
    assert!(ups.contains(&(width * 0.6)), "and releases where it let go");
    assert!(posted.iter().any(|e| matches!(e, Event::Scroll { .. })));
    assert!(
        named(&approvals, "perm.approval").is_empty(),
        "a gesture asks for no card"
    );
}

/// The left presses posted so far: where, and which click of a double click each is.
fn presses(fake: &desk_computer::fake::FakeComputer) -> Vec<(f64, u8)> {
    let of = |event: &Event| match event {
        Event::Down { at, clicks, .. } => Some((at.x, *clicks)),
        _ => None,
    };
    fake.posted().iter().filter_map(of).collect()
}

#[test]
fn a_double_after_a_click_is_its_second_press_and_alone_is_both() {
    let (home, fake) = (home("hands-double"), fake());
    let core = core(&home, &fake);
    let (here, there) = (1440.0 * 0.25, 1440.0 * 0.5);
    // A pinch clicks, the pointer drifts, and the second pinch makes it a double click there.
    pointer(&core, "click", 0.25, 0.5).unwrap();
    pointer(&core, "move", 0.26, 0.5).unwrap();
    pointer(&core, "double", 0.26, 0.5).unwrap();
    assert_eq!(presses(&fake), [(here, 1), (here, 2)]);
    // The next pair is a double click of its own, and a gesture bound to it alone makes both presses.
    pointer(&core, "double", 0.5, 0.5).unwrap();
    assert_eq!(presses(&fake)[2..], [(there, 1), (there, 2)]);
    // Anything but a move between them parts them.
    pointer(&core, "click", 0.25, 0.5).unwrap();
    pointer(&core, "secondary", 0.25, 0.5).unwrap();
    pointer(&core, "double", 0.5, 0.5).unwrap();
    assert_eq!(
        presses(&fake)[4..],
        [(here, 1), (here, 1), (there, 1), (there, 2)]
    );
}

#[test]
fn pointer_refused_after_the_stop() {
    let (home, fake) = (home("hands-stop"), fake());
    let core = core(&home, &fake);
    grant(&core, "desk", control(None));
    call(
        &core,
        "desk",
        "computer.stop",
        json!({ "scope": control(None) }),
    )
    .unwrap();
    let refused = pointer(&core, "click", 0.5, 0.5).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert!(fake.acts().is_empty());
}

#[test]
fn pointer_needs_accessibility() {
    let home = home("hands-accessibility");
    let fake = Arc::new(desk_computer::fake::FakeComputer::new().with_permissions(false, false));
    let core = core(&home, &fake);
    let refused = pointer(&core, "move", 0.5, 0.5).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert!(
        refused.message.contains("Accessibility"),
        "{}",
        refused.message
    );
}
