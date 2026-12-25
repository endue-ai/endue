//! An agent's light on another app's window (ADR 0970). What is done to a window shows as a hand
//! would do it: on the button of its title bar that closes it, minimises it or gives it its own
//! space, else on the title bar itself. A window an act moved, raised or opened then takes the light
//! along: it goes to that window's title bar as soon as the window shows, and with it while it still
//! moves, until it stood still for `STILL` or another act begins. Nothing waits for that. Keys that
//! go to an app which tells no field show on its window.
//!
//! Only where the window itself can be seen: a title bar with something over it is looked for further
//! along, and one wholly covered has no light.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use desk_computer::apps::AppOp;
use desk_computer::screen::{Window, WindowAct};
use desk_computer::{Action, Computer, Control, Done, Point};

use super::behind::own;
use super::scene::on_screen;

/// How long after an act the window it opened may take to show, or the one it moved to arrive. The
/// shell looks for one as long (`BRINGS` in `desk-overlay`'s `follow.rs`).
const COMES: Duration = Duration::from_secs(3);
/// A window that stood still this long is where the act put it.
const STILL: Duration = Duration::from_millis(600);
/// How far below a window's top edge its title bar is taken, and how far from its left edge at
/// least, past a Mac's three buttons.
const BAR: (f64, f64) = (14.0, 84.0);
/// Where along the title bar, the first that can be seen. Not its middle first: her island hangs
/// from the middle of the screen, over the top of a window as wide.
const ALONG_BAR: [f64; 3] = [0.25, 0.5, 0.75];
/// A light this near stands there already.
const NEAR: f64 = 2.0;

/// The window her light goes along with, while there is one.
#[derive(Default)]
pub(crate) struct Travel {
    held: Mutex<Option<Held>>,
}

/// The window that takes the light along.
struct Held {
    /// It by its id, or the one in front of the app `pid`.
    window: Option<u32>,
    pid: i32,
    until: Instant,
    /// The light's step that goes along with it; another act's lets go of it.
    nth: u32,
    /// Where the light was put, and since when; none before the window showed.
    at: Option<(Point, Instant)>,
    /// Whether the light went to it yet.
    went: bool,
}

/// Whether `window` is what the person sees at `at`.
fn seen(computer: &dyn Computer, window: &Window, at: Point) -> bool {
    let over = computer.window_at(at).ok().flatten();
    over.is_some_and(|over| over.id == window.id)
}

/// Where a hand takes `window`: its title bar, where nothing lies over it.
fn grip(computer: &dyn Computer, window: &Window) -> Option<Point> {
    let bounds = window.bounds;
    if !window.on_screen || !bounds.is_usable() {
        return None;
    }
    let down = BAR.0.min(bounds.height / 2.0);
    let least = BAR.1.min(bounds.width / 2.0);
    ALONG_BAR
        .map(|part| Point::new(bounds.x + (bounds.width * part).max(least), bounds.y + down))
        .into_iter()
        .find(|at| seen(computer, window, *at))
}

/// Where `act` on `window` shows: the button that does it, else the title bar.
pub(super) fn place(computer: &dyn Computer, window: &Window, act: &WindowAct) -> Option<Point> {
    let button = computer.window_button(window.id, act).ok().flatten();
    let middle = button.filter(|b| b.is_usable()).map(|b| b.center());
    middle
        .filter(|at| seen(computer, window, *at))
        .or_else(|| grip(computer, window))
}

/// Where keys for `window` show when its app tells no field: where the light `was` if that is on the
/// window, so it does not leave what was just pressed there, else the title bar.
pub(super) fn keys(computer: &dyn Computer, window: &Window, was: Option<Point>) -> Option<Point> {
    was.filter(|at| window.bounds.contains(*at) && seen(computer, window, *at))
        .or_else(|| grip(computer, window))
}

impl Travel {
    /// The act that ended with `action` is `done`: the window it moved, raised or opened takes the
    /// light along from now on.
    pub(super) fn holds(&self, control: &Control, action: Option<&Action>, done: Option<&Done>) {
        let window = || done.and_then(|done| done.window.as_ref());
        let app = || done.and_then(|done| done.app.as_ref());
        let held = match action {
            Some(Action::Window {
                act: WindowAct::Frame(_) | WindowAct::Raise | WindowAct::Restore,
                ..
            }) => window().map(|window| (Some(window.id), window.pid)),
            Some(
                Action::Launch(_)
                | Action::Open(_)
                | Action::Visit(_)
                | Action::App {
                    op: AppOp::Activate,
                    ..
                },
            ) => app().map(|app| (None, app.pid)),
            _ => None,
        };
        if let Some((window, pid)) = held.filter(|(_, pid)| *pid > 0) {
            self.follows(control, window, pid);
        }
    }

    /// The `window`, or the one in front of the app `pid`, takes the light of the step that runs, or
    /// ran last, along.
    pub(super) fn follows(&self, control: &Control, window: Option<u32>, pid: i32) {
        *self.held.lock().unwrap_or_else(|e| e.into_inner()) = Some(Held {
            window,
            pid,
            until: Instant::now() + COMES,
            nth: control.place().stride.nth,
            at: None,
            went: false,
        });
    }

    /// Take the light to where the held window is now.
    pub(super) fn along(&self, control: &Control) {
        let mut held = self.held.lock().unwrap_or_else(|e| e.into_inner());
        if held.as_mut().is_some_and(|held| !held.keeps_up(control)) {
            *held = None;
        }
    }
}

impl Held {
    /// Take the light to where the window is now; false once there is nothing more to go along with.
    fn keeps_up(&mut self, control: &Control) -> bool {
        let now = Instant::now();
        let still = self.at.is_some_and(|(_, since)| now >= since + STILL);
        let place = control.place();
        if still || now >= self.until || place.stride.nth != self.nth {
            return false;
        }
        let computer = control.computer().as_ref();
        let windows = on_screen(computer);
        let window = windows.iter().find(|w| match self.window {
            Some(id) => w.id == id,
            None => own(w, self.pid),
        });
        let Some(at) = window.and_then(|window| grip(computer, window)) else {
            return true;
        };
        let stands = self.at.map(|(at, _)| at).or(place.hand);
        if stands.is_some_and(|was| was.distance(at) <= NEAR) {
            self.at.get_or_insert((at, now));
            return true;
        }
        // It comes to the window once, and from then on is on it.
        let Some(nth) = control.goes_on(self.nth, at, self.went) else {
            return false;
        };
        (self.nth, self.at, self.went) = (nth, Some((at, now)), true);
        true
    }
}
