//! Recording an act into its replay (ADR 0831): before the act, a picture of the window it reaches
//! (`Core::replay_before`); after it, another, with where the act went and what text to hide, and
//! the step on the replay (`Core::replay_after`), once the act is answered (`after`, ADR 0979). A
//! picture is at most `PICTURE` pixels; where no window is known, it is the main display. Nothing is
//! recorded while the setting is off, without a screenshots folder, or where the OS does not let the
//! desk see the screen.

use std::fs;
use std::path::PathBuf;

use desk_bridge::{
    BridgeError, ComputerPixels, ComputerReplay, ComputerReplayFrame, ComputerReplayMoment,
    ComputerReplayStep, ComputerReplaysGetResult,
};
use desk_computer::screen::{Capture, Screenshot, Target, WindowScope};
use desk_computer::{Computer, Point, Rect};

use super::masks::hidden;
use super::{Kept, millis, safe_id, save};
use crate::computer::act::Reach;
use crate::computer::after::Left;
use crate::computer::runs::Ended;
use crate::computer::scene::on_screen;
use crate::handler::Core;

/// The most pixels of a picture.
const PICTURE: (u32, u32) = (1280, 800);
/// A click's mark: a box this many points wide round its point.
const SPOT: f64 = 24.0;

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

impl Pending {
    /// Whether a window of the app is known, not the whole display alone.
    pub(super) fn of_a_window(&self) -> bool {
        matches!(self.target, Target::Window(_))
    }

    fn capture(&self) -> Capture {
        Capture::of(self.target).fit(PICTURE.0, PICTURE.1)
    }

    /// Its picture before, and how it was taken.
    pub(in crate::computer) fn pictured(&self) -> Option<(Capture, &Screenshot)> {
        Some((self.capture(), self.before.as_ref()?))
    }

    /// Which of the app's words to hide, where they are now; `None` when nothing says where they were.
    fn hidden(&self, computer: &dyn Computer) -> Option<Vec<Rect>> {
        let Some(pid) = self.pid else {
            return Some(Vec::new());
        };
        let picture = match self.target {
            // A window that is gone took its words along.
            Target::Window(id) => {
                let windows = on_screen(computer);
                Some(windows.iter().find(|w| w.id == id)?.bounds)
            }
            _ => None,
        };
        Some(hidden(computer, pid, picture))
    }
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

/// The whole pixel nearest `v`, 0 below 0 or for NaN: read back from its decimal form, so no
/// cast cuts it (cast-lint).
fn pixel(v: f64) -> u64 {
    if v.is_nan() || v <= 0.0 {
        return 0;
    }
    format!("{v:.0}").parse().unwrap_or(u64::MAX)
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
    let px = |v: f64| pixel(v * shot.scale);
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
        let mut pending = self.replay_begins(computer, (id, agent), reach, pid)?;
        self.replay_pictures(computer, &mut pending);
        Some(pending)
    }

    /// The same without its picture before, for a step that changes nothing in the window.
    pub(super) fn replay_begins(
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
        // Agents kept to one window: it is the one that is pictured, whatever the act reaches.
        let only = self.only(computer).ok().flatten();
        let target = only.map_or_else(
            || target_of(computer, reach, pid),
            |only| Target::Window(only.id),
        );
        let point = match reach {
            Reach::Point(p) | Reach::Drag(p, _) => Some(*p),
            _ => None,
        };
        Some(Pending {
            id: id.to_owned(),
            agent: agent.to_owned(),
            dir,
            target,
            pid,
            point,
            at: self.now_text(),
            at_ms: millis(self.clock.now()),
            before: None,
        })
    }

    /// Take `pending`'s picture before.
    pub(super) fn replay_pictures(&self, computer: &dyn Computer, pending: &mut Pending) {
        pending.before = self.recorded(computer, pending.capture());
    }

    /// After the act: its picture after, its mark (`element`, else its point) and the text to hide,
    /// and its step on the replay, `ended` saying whether it worked, what it came to and how long
    /// it took. The act does not wait for it.
    pub(in crate::computer) fn replay_after(
        &self,
        pending: Pending,
        (action, app): (&str, Option<&str>),
        element: Option<Rect>,
        (ended, outcome): (&Ended<'_>, Result<(), &BridgeError>),
    ) {
        let step = ComputerReplayStep {
            // Its place in the replay and its pictures are known once it is kept.
            n: 0,
            frames: Vec::new(),
            at: pending.at.clone(),
            app: app.map(str::to_owned),
            action: action.to_owned(),
            ok: outcome.is_ok(),
            error: outcome.err().map(|e| e.message.clone()),
            outcome: ended.outcome.map(|came_to| came_to.seen),
            ms: ended.ms,
        };
        self.after_act(move |core, left| core.replay_keeps(&pending, step, element, left));
    }

    /// Picture `pending`'s window as its act `left` it and write `done` into the replay.
    fn replay_keeps(
        &self,
        pending: &Pending,
        done: ComputerReplayStep,
        element: Option<Rect>,
        left: &Left<'_>,
    ) {
        let Ok(computer) = self.computer.computer() else {
            return;
        };
        let computer = computer.as_ref();
        // The words are read while they are pictured, so they are where the picture has them.
        let (after, hidden) = std::thread::scope(|scope| {
            let hidden = scope.spawn(|| pending.hidden(computer));
            let after = self.recorded(computer, pending.capture());
            (after, hidden.join().ok().flatten())
        });
        // Another act's input went out meanwhile: what is there now is not what this one left, and
        // the words are no longer where they were.
        let late = left.late();
        let (after, hidden) = (after.filter(|_| !late), hidden.filter(|_| !late));
        let masks = |shot: &Screenshot| match &hidden {
            Some(hidden) => hidden.iter().filter_map(|r| pixels(shot, *r)).collect(),
            // Nothing says what to hide: all of it.
            None => pixels(shot, shot.bounds).into_iter().collect(),
        };
        let spot = pending
            .point
            .map(|p| Rect::new(p.x - SPOT / 2.0, p.y - SPOT / 2.0, SPOT, SPOT));
        let mark = element.or(spot);
        left.in_turn();
        let _held = self.computer.replay_lock.hold();
        let fresh = !pending.dir.join(super::INDEX).exists();
        if fresh {
            self.prune_replays();
        }
        let now = millis(self.clock.now());
        let mut kept = self
            .kept_replay(&pending.id)
            .map(|(_, kept)| kept)
            .unwrap_or_else(|_| empty(pending));
        let count = |n: usize| u64::try_from(n).unwrap_or(u64::MAX);
        let step = count(kept.replay.steps.len()) + 1;
        let mut numbers = Vec::new();
        let after_at = self.now_text();
        let shots = [
            (
                pending.before.as_ref(),
                ComputerReplayMoment::Before,
                &pending.at,
            ),
            (after.as_ref(), ComputerReplayMoment::After, &after_at),
        ];
        for (shot, when, at) in shots {
            let Some(shot) = shot else { continue };
            let n = count(kept.replay.frames.len());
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
                masks: masks(shot),
            });
            numbers.push(n);
        }
        let app = done.app.clone();
        kept.replay.steps.push(ComputerReplayStep {
            n: step,
            frames: numbers,
            ..done
        });
        if let Some(app) = app.filter(|a| !kept.replay.replay.apps.contains(a)) {
            kept.replay.replay.apps.push(app);
        }
        kept.ended_ms = now.max(kept.started_ms);
        let whole = &mut kept.replay.replay;
        whole.ended = self.now_text();
        let took = std::time::Duration::from_millis(kept.ended_ms - kept.started_ms);
        whole.seconds = took.as_secs_f64();
        whole.steps = count(kept.replay.steps.len());
        whole.frames = count(kept.replay.frames.len());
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
