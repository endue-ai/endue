//! What the overlay's thread keeps from the core's events: a ring for its seconds, teaching marks
//! that stay until `computer.point.clear` or the stop (ADR 0787).

use std::time::{Duration, Instant};

use desk_bridge::{
    BridgeEvent, ComputerActivityData, ComputerActivityEvent, ComputerActivityState,
    ComputerPointClearData, ComputerPointClearEvent, ComputerPointData, ComputerPointEvent,
    ComputerRect,
};
use desk_overlay::Marks;

use super::{expired, heard};

fn point(stay: bool, step: Option<u64>) -> BridgeEvent {
    BridgeEvent::ComputerPoint(ComputerPointEvent {
        event: Default::default(),
        data: ComputerPointData {
            frame: ComputerRect {
                x: 10.0,
                y: 20.0,
                width: 40.0,
                height: 30.0,
            },
            caption: Some("here".to_owned()),
            seconds: if stay { 0 } else { 4 },
            stay: stay.then_some(true),
            step,
        },
    })
}

fn clear() -> BridgeEvent {
    BridgeEvent::ComputerPointClear(ComputerPointClearEvent {
        event: Default::default(),
        data: ComputerPointClearData {},
    })
}

fn stopped() -> BridgeEvent {
    BridgeEvent::ComputerActivity(ComputerActivityEvent {
        event: Default::default(),
        data: ComputerActivityData {
            state: ComputerActivityState::Stopped,
            caller: "desk".to_owned(),
            agent: None,
            action: None,
            app: None,
            run_id: None,
            behind: None,
        },
    })
}

#[test]
fn a_teaching_mark_stays_past_the_rings_seconds_until_it_is_cleared() {
    let (mut marks, mut until, now) = (Marks::default(), None, Instant::now());
    assert!(heard(&mut marks, &mut until, point(true, Some(1)), now));
    assert!(heard(&mut marks, &mut until, point(true, Some(2)), now));
    assert!(heard(&mut marks, &mut until, point(true, Some(1)), now));
    assert_eq!(marks.kept.len(), 2, "one mark per step");
    assert_eq!(marks.kept[1].step, Some(1), "the newer step 1 last");
    assert!(until.is_none() && marks.ring.is_none(), "no passing ring");
    assert!(heard(&mut marks, &mut until, point(false, None), now));
    let later = now + Duration::from_secs(5);
    assert!(expired(&mut marks, &mut until, later), "the ring went");
    assert_eq!(marks.kept.len(), 2, "the marks stay");
    assert!(heard(&mut marks, &mut until, clear(), later));
    assert!(marks.kept.is_empty());
    assert!(
        !heard(&mut marks, &mut until, clear(), later),
        "nothing left to clear"
    );
}

#[test]
fn the_stop_takes_the_marks_that_stay_away_too() {
    let (mut marks, mut until, now) = (Marks::default(), None, Instant::now());
    heard(&mut marks, &mut until, point(true, Some(3)), now);
    assert!(heard(&mut marks, &mut until, stopped(), now));
    assert!(marks.is_empty());
}
