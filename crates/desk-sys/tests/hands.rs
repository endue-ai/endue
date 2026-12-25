//! Acceptance tests of #1149 for desk-sys's `hands`: the fake tracker hands its frames over in
//! order and then ends once, follows the OS tracker's grant and camera rules, and holds the frames
//! a second to their range. No camera is opened here.

use std::sync::mpsc;
use std::time::Duration;

use desk_sys::ErrorCode;
use desk_sys::hands::fake::FakeTracker;
use desk_sys::hands::{self, Authorization, End, Frame, Hand, Joint, POINTS, Point, Side, Tracker};

const WAIT: Duration = Duration::from_secs(5);

fn frame(ms: u64, x: f64) -> Frame {
    let point = Point { x, y: 0.5, c: 0.9 };
    let hand = Hand {
        side: Side::Right,
        score: 0.95,
        points: [point; POINTS],
    };
    Frame {
        at: Duration::from_millis(ms),
        aspect: hands::ASPECT,
        hands: vec![hand],
    }
}

#[test]
fn fake_replays_frames_in_order() {
    let script = vec![
        frame(0, 0.1),
        frame(33, 0.2),
        Frame {
            at: Duration::from_millis(66),
            aspect: hands::ASPECT,
            hands: vec![],
        },
    ];
    let tracker = FakeTracker::new().with_frames(script.clone());
    let (frames, seen) = mpsc::channel();
    let (ends, ended) = mpsc::channel();
    let tracking = tracker
        .start(
            30,
            Box::new(move |f| drop(frames.send(f))),
            Box::new(move |e| drop(ends.send(e))),
        )
        .unwrap();
    let got: Vec<Frame> = (0..3).map(|_| seen.recv_timeout(WAIT).unwrap()).collect();
    assert_eq!(got, script);
    assert_eq!(tracker.running(), 1);
    tracking.stop();
    assert_eq!(ended.recv_timeout(WAIT).unwrap(), End::Stopped);
    assert!(
        ended.recv_timeout(Duration::from_millis(100)).is_err(),
        "on_end is called once"
    );
    assert_eq!(tracker.running(), 0);
}

#[test]
fn fake_reports_denied_grant() {
    let tracker = FakeTracker::new()
        .with_authorization(Authorization::NotDetermined)
        .with_answer(Authorization::Denied);
    let started = tracker.start(30, Box::new(|_| {}), Box::new(|_| {}));
    assert_eq!(
        started.err().map(|e| e.code),
        Some(ErrorCode::PermissionDenied)
    );
    assert_eq!(tracker.request_access().unwrap(), Authorization::Denied);
    let again = tracker.start(30, Box::new(|_| {}), Box::new(|_| {}));
    assert_eq!(
        again.err().map(|e| e.code),
        Some(ErrorCode::PermissionDenied)
    );
    assert_eq!(tracker.started(), 0);
}

#[test]
fn a_computer_without_a_camera_is_not_found() {
    assert!(FakeTracker::new().has_camera());
    let tracker = FakeTracker::new().without_camera();
    assert!(!tracker.has_camera());
    let started = tracker.start(30, Box::new(|_| {}), Box::new(|_| {}));
    assert_eq!(started.err().map(|e| e.code), Some(ErrorCode::NotFound));
}

#[test]
fn a_camera_that_vanishes_ends_the_tracking() {
    let gone = End::Device("unplugged".to_owned());
    let tracker = FakeTracker::new()
        .with_frames(vec![frame(0, 0.5)])
        .ending(gone.clone());
    let (ends, ended) = mpsc::channel();
    let _tracking = tracker
        .start(30, Box::new(|_| {}), Box::new(move |e| drop(ends.send(e))))
        .unwrap();
    assert_eq!(ended.recv_timeout(WAIT).unwrap(), gone);
}

#[test]
fn frames_a_second_are_held_to_their_range() {
    assert_eq!(hands::fps(5), 15);
    assert_eq!(hands::fps(30), 30);
    assert_eq!(hands::fps(240), 60);
    assert_eq!(hands::interval(30), Duration::from_millis(33));
    let tracker = FakeTracker::new();
    drop(
        tracker
            .start(120, Box::new(|_| {}), Box::new(|_| {}))
            .unwrap(),
    );
    assert_eq!(tracker.last_fps(), 60);
}

/// How many of `n` frames are kept, coming every `gap` µs, each late by one of `late` µs in turn.
fn kept(n: u64, gap: u64, late: &[u64], fps: u32) -> usize {
    let every = hands::interval(fps);
    let mut last: Option<Duration> = None;
    (0..n)
        .map(|i| Duration::from_micros(i * gap + late[i as usize % late.len()]))
        .filter(|now| {
            let due = last.is_none_or(|last| hands::is_due(*now - last, every));
            if due {
                last = Some(*now);
            }
            due
        })
        .count()
}

#[test]
fn a_camera_whose_frames_come_unevenly_loses_none_at_its_own_rate() {
    let uneven = [0, 1_500, 200, 3_000, 0, 2_200, 900];
    assert_eq!(kept(300, 33_333, &uneven, 30), 300);
    assert_eq!(kept(300, 16_667, &uneven, 60), 300);
    // A camera twice as fast as asked gives every other frame, as before.
    assert_eq!(kept(300, 16_667, &[0], 30), 150);
    assert_eq!(kept(300, 16_667, &uneven, 30), 150);
    assert_eq!(kept(300, 33_333, &[0], 15), 150);
}

#[test]
fn points_are_held_to_the_unit_square() {
    let p = Point::clamped(1.4, -0.2, f64::NAN);
    assert_eq!(
        p,
        Point {
            x: 1.0,
            y: 0.0,
            c: 0.0
        }
    );
    assert_eq!(Joint::ALL.len(), POINTS);
    assert_eq!(Joint::ALL[8], Joint::IndexTip);
    assert_eq!(Joint::ALL[4], Joint::ThumbTip);
}
