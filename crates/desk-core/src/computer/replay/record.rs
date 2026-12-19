//! Recording an act into its replay (ADR 0831): before the act, a picture of the window it reaches
//! (`Core::replay_before`); after it, another, with where the act went and what text to hide, and
//! the step on the replay (`Core::replay_after`). A picture is at most `PICTURE` pixels; where no
//! window is known, it is the main display. Nothing is recorded while the setting is off, without a
//! screenshots folder, or where the OS does not let the desk see the screen.

use std::fs;
use std::path::PathBuf;

use desk_bridge::{
    BridgeError, ComputerPixels, ComputerReplay, ComputerReplayFrame, ComputerReplayMoment,
    ComputerReplayStep, ComputerReplaysGetResult,
};
use desk_computer::ax::{Budget, ElementRef};
use desk_computer::screen::{Capture, Screenshot, Target, WindowScope};
use desk_computer::{Computer, Point, Rect};

use super::masks::sensitive;
use super::{Kept, millis, safe_id, save};
use crate::computer::act::Reach;
use crate::handler::Core;

/// The most pixels of a picture.
const PICTURE: (u32, u32) = (1280, 800);
/// A click's mark: a box this many points wide round its point.
const SPOT: f64 = 24.0;
/// How far the masks' read goes into the app's interface.
const MASKS: Budget = Budget {
    depth: 14,
    nodes: 1200,
};

/// An act on its way: the replay it goes into, its picture before, and what to picture after.
pub(crate) struct Pending {
    id: String,
    agent: String,
    dir: PathBuf,
    target: Target,
    pid: Option<i32>,
    point: Option<Point>,
    at: String,
    at_ms: u64,
    before: Option<Screenshot>,
}

/// The window an act reaches, front to back: under its point, else the app's front window.
fn target_of(computer: &dyn Computer, reach: &Reach, pid: Option<i32>) -> Target {
    let Ok(windows) = computer.windows(WindowScope::OnScreen) else {
        return Target::MainDisplay;
    };
    let normal = |w: &&desk_computer::screen::Window| w.layer == 0 && w.alpha > 0.0;
    let found = match reach {
        Reach::Point(p) | Reach::Drag(p, _) => windows
            .iter()
            .filter(normal)
            .find(|w| w.bounds.contains(*p)),
        _ => pid.and_then(|pid| windows.iter().filter(normal).find(|w| w.pid == pid)),
    };
    found.map_or(Target::MainDisplay, |w| Target::Window(w.id))
}

/// `rect` in global points as pixels of `shot`, cut to it; none when it lies outside.
fn pixels(shot: &Screenshot, rect: Rect) -> Option<ComputerPixels> {
    let b = shot.bounds;
    let left = rect.x.max(b.x);
    let top = rect.y.max(b.y);
    let right = (rect.x + rect.width).min(b.x + b.width);
    let bottom = (rect.y + rect.height).min(b.y + b.height);
    if right <= left || bottom <= top {
        return None;
    }
    let px = |v: f64| (v * shot.scale).round().max(0.0) as u64;
    Some(ComputerPixels {
        x: px(left - b.x),
        y: px(top - b.y),
        width: px(right - left),
        height: px(bottom - top),
    })
}

impl Core {
    /// Before `agent`'s act for replay `id` (its turn, or its run): the picture of the window it
    /// reaches. `None` while nothing is recorded.
    pub(crate) fn replay_before(
        &self,
        computer: &dyn Computer,
        (id, agent): (&str, &str),
        reach: &Reach,
        pid: Option<i32>,
    ) -> Option<Pending> {
        if !self.replays_on() || !safe_id(id) {
            return None;
        }
        let dir = self.replays_dir()?.join(id);
        let target = target_of(computer, reach, pid);
        let point = match reach {
            Reach::Point(p) | Reach::Drag(p, _) => Some(*p),
            _ => None,
        };
        let capture = Capture::of(target.clone()).fit(PICTURE.0, PICTURE.1);
        let before = computer.screenshot(&capture).ok();
        Some(Pending {
            id: id.to_owned(),
            agent: agent.to_owned(),
            dir,
            target,
            pid,
            point,
            at: self.now_text(),
            at_ms: millis(self.clock.now()),
            before,
        })
    }

    /// After the act: its picture after, its mark (`element`, else its point) and the text to hide,
    /// and its step on the replay, `outcome` saying whether it worked.
    pub(crate) fn replay_after(
        &self,
        computer: &dyn Computer,
        pending: Pending,
        (action, app): (&str, Option<&str>),
        element: Option<Rect>,
        outcome: Result<(), &BridgeError>,
    ) {
        let capture = Capture::of(pending.target.clone()).fit(PICTURE.0, PICTURE.1);
        let after = computer.screenshot(&capture).ok();
        let spot = pending.point.map(|p| Rect::new(p.x - SPOT / 2.0, p.y - SPOT / 2.0, SPOT, SPOT));
        let mark = element.or(spot);
        let hidden = pending
            .pid
            .and_then(|pid| computer.tree(&ElementRef::app(pid), MASKS).ok())
            .map(|tree| sensitive(&tree.root))
            .unwrap_or_default();
        let _held = self.computer.replay_lock.hold();
        let fresh = !pending.dir.join(super::INDEX).exists();
        if fresh {
            self.prune_replays();
        }
        let now = millis(self.clock.now());
        let mut kept = self
            .kept_replay(&pending.id)
            .map(|(_, kept)| kept)
            .unwrap_or_else(|_| empty(&pending));
        let step = kept.replay.steps.len() as u64 + 1;
        let mut numbers = Vec::new();
        let after_at = self.now_text();
        let shots = [
            (pending.before.as_ref(), ComputerReplayMoment::Before, &pending.at),
            (after.as_ref(), ComputerReplayMoment::After, &after_at),
        ];
        for (shot, when, at) in shots {
            let Some(shot) = shot else { continue };
            let n = kept.replay.frames.len() as u64;
            if fs::create_dir_all(&pending.dir).is_err()
                || fs::write(pending.dir.join(format!("{n:04}.png")), &shot.png).is_err()
            {
                continue;
            }
            kept.replay.frames.push(ComputerReplayFrame {
                n,
                at: at.clone(),
                step,
                when,
                width: u64::from(shot.width),
                height: u64::from(shot.height),
                mark: mark.and_then(|m| pixels(shot, m)),
                masks: hidden.iter().filter_map(|r| pixels(shot, *r)).collect(),
            });
            numbers.push(n);
        }
        kept.replay.steps.push(ComputerReplayStep {
            n: step,
            at: pending.at.clone(),
            app: app.map(str::to_owned),
            action: action.to_owned(),
            ok: outcome.is_ok(),
            error: outcome.err().map(|e| e.message.clone()),
            frames: numbers,
        });
        if let Some(app) = app.filter(|a| !kept.replay.replay.apps.iter().any(|k| k == a)) {
            kept.replay.replay.apps.push(app.to_owned());
        }
        kept.ended_ms = now.max(kept.started_ms);
        let whole = &mut kept.replay.replay;
        whole.ended = self.now_text();
        whole.seconds = (kept.ended_ms - kept.started_ms) as f64 / 1000.0;
        whole.steps = kept.replay.steps.len() as u64;
        whole.frames = kept.replay.frames.len() as u64;
        let _ = save(&pending.dir, &kept);
    }
}

/// A replay with no step yet, started by `pending`.
fn empty(pending: &Pending) -> Kept {
    Kept {
        started_ms: pending.at_ms,
        ended_ms: pending.at_ms,
        replay: ComputerReplaysGetResult {
            replay: ComputerReplay {
                id: pending.id.clone(),
                agent: pending.agent.clone(),
                started: pending.at.clone(),
                ended: pending.at.clone(),
                seconds: 0.0,
                steps: 0,
                frames: 0,
                apps: Vec::new(),
            },
            steps: Vec::new(),
            frames: Vec::new(),
        },
    }
}
