//! Her hand on the pointer (ADR 0785): which `computer.activity` moves it, and where the pointer is.
//! An agent's act moves it; the stop takes it away; the person's own acts, with no agent, never
//! show it.

use std::time::Instant;

use desk_bridge::{BridgeEvent, ComputerActivityState as S};
use desk_computer::Computer;
use desk_overlay::{Doing, Follow, name_of};

/// What `event` does to the hand; true when it changed.
pub(super) fn heard(follow: &mut Follow, event: &BridgeEvent, now: Instant) -> bool {
    let BridgeEvent::ComputerActivity(activity) = event else {
        return false;
    };
    let data = &activity.data;
    let doing = match data.state {
        S::Stopped => return follow.heard(Doing::Stopped, "", now),
        S::Acting => Doing::Acting,
        S::Waiting => Doing::Waiting,
        S::Done | S::Failed => Doing::Ended,
        // Watching the person (ADR 0833) is no act of hers: her hand stays off the pointer.
        S::Resumed | S::Watching | S::Watched => return false,
    };
    match data.agent.as_deref() {
        Some(agent) => follow.heard(doing, &name_of(agent), now),
        None => false,
    }
}

/// Where the pointer's tip is, in global display points; `None` where it cannot be read.
pub(super) fn pointer(computer: &dyn Computer) -> Option<(f64, f64)> {
    computer.pointer_position().ok().map(|at| (at.x, at.y))
}
