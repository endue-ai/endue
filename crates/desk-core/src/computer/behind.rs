//! Working behind the person (ADR 0830). While the person works (their own keyboard or pointer
//! input within `WORKING`, the desk's own events left out as ADR 0784 leaves them out), an agent's
//! act that would take the pointer or the keys asks first, on a card that borrows them, whatever
//! the task allows; a yes lends them to that agent until `LEND` passes without one of its posted
//! acts. An act whose app is not the one in front is `behind`; after an agent's act behind, the
//! runtime alone hears `computer.behind`, with a picture of the act's window while less than
//! `COVERED` of it shows, at most once a `PICTURE_EVERY`.

use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use base64::Engine as _;
use desk_bridge::{BridgeEvent, ComputerBehindData, ComputerBehindEvent};
use desk_computer::apps::App;
use desk_computer::screen::{Capture, Target, Window, WindowScope};
use desk_computer::{Action, Computer, Control, Rect};

use super::act::Reach;
use crate::handler::Core;

/// The person works while their own input is younger than this.
const WORKING: Duration = Duration::from_secs(5);
/// A yes lends the hands this long after the agent's last posted act.
const LEND: Duration = Duration::from_secs(20);
/// The runtime gets a new picture at most this often.
const PICTURE_EVERY: Duration = Duration::from_secs(1);
/// A window that shows less than this share of itself is covered.
const COVERED: f64 = 0.5;
/// The most pixels of a picture.
const PICTURE: (u32, u32) = (720, 450);
/// The smallest window taken for the app's own (in points), as the threads find them (ADR 0790).
const SMALLEST: (f64, f64) = (80.0, 60.0);
/// The runtime's caller id.
const RUNTIME: &str = "desk";
/// What a card that borrows the person's hands says before the act.
pub(super) const BORROW: &str = "borrow your mouse and keyboard";

/// Whose the person's hands are, lent, and when the runtime last had a picture.
#[derive(Default)]
pub(crate) struct Lend {
    lent: Mutex<Option<(String, SystemTime)>>,
    pictured: Mutex<Option<SystemTime>>,
}

/// Whether `actions` take the pointer or the keys: any posted input.
pub(super) fn posts(actions: &[Action]) -> bool {
    (actions.iter()).any(|a| matches!(a, Action::Mouse(_) | Action::Key(_) | Action::Text(_)))
}

/// Whether an act that reaches `app` by `reach` goes to an app that is not in front. An act at the
/// focus is in front by its nature; an app the OS does not list as running is not behind.
pub(super) fn is_behind(computer: &dyn Computer, reach: &Reach, app: Option<&App>) -> bool {
    if matches!(reach, Reach::Frontmost | Reach::Unknown) {
        return false;
    }
    let Some(app) = app.filter(|app| app.pid > 0) else {
        return false;
    };
    match computer.front_app() {
        Ok(Some(front)) => front.pid != app.pid,
        _ => false,
    }
}

impl Core {
    /// Whether an agent's posted act must borrow the person's hands now: they work, and they have
    /// not lent them to this agent lately.
    pub(super) fn borrows(&self, control: &Control, agent: &str) -> bool {
        control.busy(WORKING) == Some(true) && !self.lent(agent)
    }

    /// The person lent their hands to `agent` now, or its posted act ran while they were lent.
    pub(super) fn lend_to(&self, agent: &str) {
        let lend = &self.computer.lend;
        *lend.lent.lock().unwrap_or_else(|e| e.into_inner()) =
            Some((agent.to_owned(), self.clock.now()));
    }

    pub(super) fn lent(&self, agent: &str) -> bool {
        let lent = self
            .computer
            .lend
            .lent
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        lent.as_ref().is_some_and(|(to, at)| {
            to == agent && self.clock.now().duration_since(*at).unwrap_or_default() < LEND
        })
    }

    /// After `agent`'s act in `app` behind the person's: `computer.behind` to the runtime, with a
    /// picture of the app's window while it is covered.
    pub(super) fn tell_behind(&self, computer: &dyn Computer, agent: &str, app: &App) {
        let windows = computer.windows(WindowScope::OnScreen).unwrap_or_default();
        let at = windows.iter().position(|w| own(w, app.pid));
        let (window, covered) = match at {
            Some(at) => {
                let front = windows[..at]
                    .iter()
                    .filter(|w| w.layer == 0 && w.alpha > 0.0);
                let fronts: Vec<Rect> = front.map(|w| w.bounds).collect();
                (
                    Some(&windows[at]),
                    shown(&windows[at].bounds, &fronts) < COVERED,
                )
            }
            None => (None, false),
        };
        let shot = window
            .filter(|_| covered && self.picture_due())
            .and_then(|w| {
                let capture = Capture::of(Target::Window(w.id)).fit(PICTURE.0, PICTURE.1);
                computer.screenshot(&capture).ok()
            });
        let data = ComputerBehindData {
            agent: agent.to_owned(),
            app: app.name.clone(),
            window: window.map(|w| u64::from(w.id)),
            covered,
            picture: (shot.as_ref())
                .map(|s| base64::engine::general_purpose::STANDARD.encode(&s.png)),
            width: shot.as_ref().map(|s| u64::from(s.width)),
            height: shot.as_ref().map(|s| u64::from(s.height)),
        };
        let event = ComputerBehindEvent {
            event: Default::default(),
            data,
        };
        let to = vec![RUNTIME.to_owned()];
        self.events()
            .publish_to(to, BridgeEvent::ComputerBehind(event));
    }

    /// Whether a picture may go now, and if so, that it went.
    fn picture_due(&self) -> bool {
        let now = self.clock.now();
        let mut last = (self.computer.lend.pictured.lock()).unwrap_or_else(|e| e.into_inner());
        let due = last.is_none_or(|at| now.duration_since(at).unwrap_or_default() >= PICTURE_EVERY);
        if due {
            *last = Some(now);
        }
        due
    }
}

/// A window of `pid` taken for its own: a normal window, large enough to hold work.
fn own(window: &Window, pid: i32) -> bool {
    window.pid == pid
        && window.layer == 0
        && window.alpha > 0.0
        && window.bounds.width >= SMALLEST.0
        && window.bounds.height >= SMALLEST.1
}

/// The share of `frame` that no frame of `fronts` covers, from a grid of points across it.
fn shown(frame: &Rect, fronts: &[Rect]) -> f64 {
    const ACROSS: u32 = 24;
    const DOWN: u32 = 16;
    let mut open = 0u32;
    for row in 0..DOWN {
        for column in 0..ACROSS {
            let x = frame.x + frame.width * (f64::from(column) + 0.5) / f64::from(ACROSS);
            let y = frame.y + frame.height * (f64::from(row) + 0.5) / f64::from(DOWN);
            let point = desk_computer::Point::new(x, y);
            if !fronts.iter().any(|front| front.contains(point)) {
                open += 1;
            }
        }
    }
    f64::from(open) / f64::from(ACROSS * DOWN)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_under_another_shows_nothing_and_beside_it_shows_whole() {
        let window = Rect::new(0.0, 0.0, 700.0, 800.0);
        assert_eq!(shown(&window, &[Rect::new(0.0, 0.0, 700.0, 800.0)]), 0.0);
        assert_eq!(shown(&window, &[Rect::new(720.0, 0.0, 700.0, 800.0)]), 1.0);
        let half = shown(&window, &[Rect::new(0.0, 0.0, 350.0, 800.0)]);
        assert!((half - 0.5).abs() < 0.01, "{half}");
    }
}
