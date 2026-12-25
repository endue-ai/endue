//! computer.check (ADR 0900): what computer use needs, tried one after another for the person on the
//! Computer page: the system's permissions, the displays, a picture of each, the windows with their
//! titles, another app's controls, and the pointer, one point away and back. Each says how long it
//! took and, when it failed, what the system said. With it, how long this session's acts took.

use std::time::Instant;

use desk_bridge::{
    BridgeError, ComputerCheckItem, ComputerCheckName, ComputerCheckParams, ComputerCheckResult,
    ErrorCode, Permission,
};
use desk_computer::ax::{Budget, ElementRef};
use desk_computer::input::Mouse;
use desk_computer::picture::Picture;
use desk_computer::screen::{Capture, Target as Shot, WindowScope};
use desk_computer::{Action, Computer, Control, Point};

use super::acting::is_desk;
use super::only::PAGE;
use super::run;
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;

/// A picture for a check is at most this many pixels.
const PICTURE: (u32, u32) = (320, 200);
/// How much of another app is read.
const CONTROLS: Budget = Budget::new(8, 200).bare();
/// How far the pointer goes, and how far from there it may be found.
const STEP: f64 = 1.0;
const SLACK: f64 = 1.0;

/// What a check found: whether it is as it should be, and how many of what it counts.
type Found = Result<(bool, Option<usize>), BridgeError>;

fn tried(check: ComputerCheckName, run: impl FnOnce() -> Found) -> ComputerCheckItem {
    let start = Instant::now();
    let found = run();
    let ms = u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX);
    let (ok, count, error) = match found {
        Ok((ok, count)) => (ok, count, None),
        Err(failed) => (false, None, Some(failed.message)),
    };
    ComputerCheckItem {
        check,
        ok,
        ms,
        count: count.and_then(|count| u64::try_from(count).ok()),
        error,
    }
}

/// A picture of every display, none of them blank: macOS gives a blank one when it does not let the
/// desk record the screen.
fn pictures(computer: &dyn Computer) -> Found {
    let displays = computer.displays().map_err(sys_error)?;
    let mut drawn = 0;
    for display in &displays {
        let capture = Capture::of(Shot::Display(display.id)).fit(PICTURE.0, PICTURE.1);
        let shot = computer.screenshot(&capture).map_err(sys_error)?;
        let picture = Picture::of(&shot).map_err(sys_error)?;
        drawn += usize::from(!picture.is_blank());
    }
    Ok((drawn > 0 && drawn == displays.len(), Some(drawn)))
}

/// The controls of the first other app with a window: the desk's own say nothing of the others.
fn controls(computer: &dyn Computer) -> Found {
    let windows = computer.windows(WindowScope::OnScreen).map_err(sys_error)?;
    let other = windows
        .iter()
        .find(|w| w.layer == 0 && w.alpha > 0.0 && !is_desk(w.pid))
        .ok_or_else(|| {
            let none = "no other app has a window open: open one and check again";
            error(ErrorCode::NotFound, none.to_owned())
        })?;
    let tree = computer.tree(&ElementRef::app(other.pid), CONTROLS);
    let count = tree.map_err(sys_error)?.root.flatten().len();
    // The app itself is one of them.
    Ok((count > 1, Some(count.saturating_sub(1))))
}

/// The pointer, a point to the side and back where it was.
fn pointer(control: &Control) -> Found {
    let at = || control.computer().pointer_position().map_err(sys_error);
    let go = |to: Point| run(control, Action::Mouse(Mouse::Move { to }), &|_| Ok(()));
    let start = at()?;
    // To the left, unless that is off the screen.
    let side = if start.x >= STEP { -STEP } else { STEP };
    let there = Point::new(start.x + side, start.y);
    go(there)?;
    let went = at()?.distance(there) <= SLACK / 2.0;
    go(start)?;
    Ok((went && at()?.distance(start) <= SLACK, None))
}

impl Core {
    pub(crate) fn computer_check(&self, caller: &str, params: ComputerCheckParams) -> Answer {
        use ComputerCheckName as C;
        let control = self.computer.control()?;
        if !self.trusted_builtin(caller, PAGE) {
            let page = "only the Computer page checks computer use";
            return Err(error(ErrorCode::PermissionDenied, page.to_owned()));
        }
        let scope = Permission::ComputerControl(params.scope);
        self.check(caller, &scope, &Target::None)?;
        if params.times_only == Some(true) {
            return json(ComputerCheckResult {
                checks: Vec::new(),
                times: self.computer.times.told(),
                apps: self.computer.tally.told(),
            });
        }
        let computer = control.computer().as_ref();
        let allowed = || computer.permissions().map_err(sys_error);
        let checks = vec![
            tried(C::Accessibility, || Ok((allowed()?.accessibility, None))),
            tried(C::ScreenRecording, || {
                Ok((allowed()?.screen_recording, None))
            }),
            tried(C::Displays, || {
                let count = computer.displays().map_err(sys_error)?.len();
                Ok((count > 0, Some(count)))
            }),
            tried(C::Pictures, || pictures(computer)),
            tried(C::Windows, || {
                let windows = computer.windows(WindowScope::OnScreen).map_err(sys_error)?;
                let titled = windows.iter().any(|w| w.title.is_some());
                Ok((titled, Some(windows.len())))
            }),
            tried(C::Controls, || controls(computer)),
            // The person's own press asks for it (ADR 1015).
            tried(C::Pointer, || pointer(&control.with_pointer())),
        ];
        json(ComputerCheckResult {
            checks,
            times: self.computer.times.told(),
            apps: self.computer.tally.told(),
        })
    }
}
