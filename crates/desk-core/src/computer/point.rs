//! computer.point (ADR 0635): Eris shows the person where something is. A caller holding
//! computer:see (any scope: a ring shows nothing of an app) names a frame in global display points,
//! and the runtime is told to ring it over every app for a few seconds with a one-line caption. It
//! reaches nothing of the computer, so it needs no driver and no approval; the shell draws it.

use desk_bridge::{
    BridgeEvent, ComputerPointData, ComputerPointEvent, ComputerPointParams, ComputerPointResult,
    ComputerRect, Permission,
};

use super::map::invalid;
use crate::handler::{Answer, Core, json};
use crate::perm::Target;

/// How long a ring stays when the caller does not say, and the most it may.
const SECONDS: (u64, u64) = (4, 15);
/// The longest caption, in characters.
const CAPTION: usize = 80;
/// The largest frame and the farthest corner a display arrangement plausibly has, in points.
const SIDE: f64 = 100_000.0;
const REACH: f64 = 1_000_000.0;
/// The runtime, which alone hears the event.
const RUNTIME: &str = "desk";

/// The caption on one line: its first line with words, trimmed and cut to `CAPTION` characters.
fn one_line(caption: Option<&str>) -> Option<String> {
    let line = caption?.lines().map(str::trim).find(|l| !l.is_empty())?;
    Some(
        line.chars()
            .take(CAPTION)
            .collect::<String>()
            .trim_end()
            .to_owned(),
    )
}

fn drawable(frame: &ComputerRect) -> bool {
    let corner = |v: f64| v.is_finite() && v.abs() <= REACH;
    let side = |v: f64| v.is_finite() && v > 0.0 && v <= SIDE;
    corner(frame.x) && corner(frame.y) && side(frame.width) && side(frame.height)
}

impl Core {
    pub(crate) fn computer_point(&self, caller: &str, params: ComputerPointParams) -> Answer {
        let see = Permission::ComputerSee(params.scope.clone());
        self.check(caller, &see, &Target::None)?;
        if !drawable(&params.frame) {
            let why = "computer.point rings a frame with an area, on the displays";
            return Err(invalid(why.to_owned()));
        }
        let seconds = params.seconds.unwrap_or(SECONDS.0);
        if !(1..=SECONDS.1).contains(&seconds) {
            let why = format!("a ring stays from 1 to {} seconds", SECONDS.1);
            return Err(invalid(why));
        }
        let event = ComputerPointEvent {
            event: Default::default(),
            data: ComputerPointData {
                frame: params.frame,
                caption: one_line(params.caption.as_deref()),
                seconds,
            },
        };
        self.events()
            .publish_to(vec![RUNTIME.to_owned()], BridgeEvent::ComputerPoint(event));
        json(ComputerPointResult { seconds })
    }
}
