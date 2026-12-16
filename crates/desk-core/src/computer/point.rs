//! computer.point (ADR 0635): Eris shows the person where something is. A caller holding
//! computer:see (any scope: a ring shows nothing of an app) names a frame in global display points,
//! and the runtime is told to ring it over every app for a few seconds with a one-line caption. It
//! reaches nothing of the computer, so it needs no driver and no approval; the shell draws it.
//!
//! With `stay` it is a teaching mark (ADR 0787): it stays until computer.point.clear, which the
//! person asks for in words or on the HUD, or the stop takes it away, and `step` numbers it in the
//! steps the person follows. The shell keeps the marks; the core only tells.

use desk_bridge::{
    BridgeEvent, ComputerPointClearData, ComputerPointClearEvent, ComputerPointClearParams,
    ComputerPointClearResult, ComputerPointData, ComputerPointEvent, ComputerPointParams,
    ComputerPointResult, ComputerRect, Permission,
};

use super::map::invalid;
use crate::handler::{Answer, Core, json};
use crate::perm::Target;

/// How long a ring stays when the caller does not say, and the most it may.
const SECONDS: (u64, u64) = (4, 15);
/// The steps a teaching mark can be numbered.
const STEPS: std::ops::RangeInclusive<u64> = 1..=9;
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
        if params.step.is_some_and(|step| !STEPS.contains(&step)) {
            return Err(invalid("a mark's step is 1 to 9".to_owned()));
        }
        let stay = params.stay == Some(true);
        // A teaching mark stays until it is cleared: its seconds, if any, say nothing.
        let seconds = if stay {
            0
        } else {
            params.seconds.unwrap_or(SECONDS.0)
        };
        if !stay && !(1..=SECONDS.1).contains(&seconds) {
            let why = format!("a ring stays from 1 to {} seconds", SECONDS.1);
            return Err(invalid(why));
        }
        let event = ComputerPointEvent {
            event: Default::default(),
            data: ComputerPointData {
                frame: params.frame,
                caption: one_line(params.caption.as_deref()),
                seconds,
                stay: stay.then_some(true),
                step: params.step,
            },
        };
        self.events()
            .publish_to(vec![RUNTIME.to_owned()], BridgeEvent::ComputerPoint(event));
        json(ComputerPointResult { seconds })
    }

    /// computer.point.clear: every teaching mark that stays goes (ADR 0787).
    pub(crate) fn computer_point_clear(
        &self,
        caller: &str,
        params: ComputerPointClearParams,
    ) -> Answer {
        let see = Permission::ComputerSee(params.scope);
        self.check(caller, &see, &Target::None)?;
        let event = ComputerPointClearEvent {
            event: Default::default(),
            data: ComputerPointClearData {},
        };
        self.events().publish_to(
            vec![RUNTIME.to_owned()],
            BridgeEvent::ComputerPointClear(event),
        );
        json(ComputerPointClearResult {})
    }
}
