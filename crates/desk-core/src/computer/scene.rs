//! The screen as an act finds it: which window is under a point, which window of an app is in front,
//! which one a tree is of, where the displays are and what has the keys (ADR 0897, ADR 0899). What
//! the system cannot say is empty here, and nothing is held to it.

use std::collections::BTreeSet;

use desk_computer::ax::{Budget, Element, ElementRef};
use desk_computer::screen::{Window, WindowScope};
use desk_computer::{Computer, Point, Rect};

use super::acting::is_desk;

/// How far a window's frame in its app's tree may be from the one the screen's list has.
const SLACK: f64 = 2.0;

/// The displays as they are: each one's id, place and scale.
pub(super) type Arrangement = Vec<(u32, Rect, f64)>;

/// Where the displays are now; empty when nothing says.
pub(super) fn arrangement(computer: &dyn Computer) -> Arrangement {
    let displays = computer.displays().unwrap_or_default();
    let mut placed: Arrangement = displays.iter().map(|d| (d.id, d.bounds, d.scale)).collect();
    placed.sort_by_key(|(id, ..)| *id);
    placed
}

/// The windows on the screen, front to back.
pub(super) fn on_screen(computer: &dyn Computer) -> Vec<Window> {
    computer.windows(WindowScope::OnScreen).unwrap_or_default()
}

/// The window at `at` among `windows`: the first that can be seen there. The desk's own (its ring,
/// its banner) comes and goes over the others and is never what an agent acts on.
pub(super) fn under(windows: &[Window], at: Point) -> Option<&Window> {
    windows.iter().find(|w| w.shows(at) && !is_desk(w.pid))
}

/// The window a press at `at` reaches now, which the list alone does not tell: another app's overlay
/// may let presses through. `None` for the desk's own.
pub(super) fn reached(computer: &dyn Computer, at: Point) -> Option<Window> {
    let window = computer.window_at(at).ok().flatten();
    window.filter(|window| !is_desk(window.pid))
}

/// The window of app `pid` nearest the front.
pub(super) fn front_of(windows: &[Window], pid: i32) -> Option<&Window> {
    windows
        .iter()
        .find(|w| w.pid == pid && w.layer == 0 && w.alpha > 0.0)
}

/// The window of app `pid` whose tree begins at child `root` of the app; `None` for a menu bar.
pub(super) fn window_at(
    computer: &dyn Computer,
    windows: &[Window],
    pid: i32,
    root: u32,
) -> Option<u32> {
    let read = computer.tree(&ElementRef::new(pid, vec![root]), Budget::new(0, 1).bare());
    let frame = read.ok()?.root.element.frame?;
    let same = |b: Rect| {
        [b.x - frame.x, b.y - frame.y]
            .into_iter()
            .chain([b.width - frame.width, b.height - frame.height])
            .all(|by| by.abs() <= SLACK)
    };
    let found = windows.iter().find(|w| w.pid == pid && same(w.bounds));
    found.map(|w| w.id)
}

/// The windows of `elements`, each a child of the app that the elements' paths begin with.
pub(super) fn roots<'a>(elements: impl IntoIterator<Item = &'a Element>) -> BTreeSet<u32> {
    let first = |element: &'a Element| element.path.first().copied();
    elements.into_iter().filter_map(first).collect()
}

/// What a typed key goes to: the app in front, its window and the field in it.
#[derive(Debug, Clone, Default, PartialEq)]
pub(super) struct Keys {
    pub(super) pid: Option<i32>,
    pub(super) window: Option<u32>,
    pub(super) field: Option<Element>,
}

impl Keys {
    /// What they go to now; nothing while the desk itself is in front, with a card for the person.
    pub(super) fn now(computer: &dyn Computer, windows: &[Window]) -> Self {
        let focus = computer.focused().ok();
        let front = || computer.front_app().ok().flatten().map(|app| app.pid);
        let pid = focus.as_ref().map(|focus| focus.app.pid).or_else(front);
        let Some(pid) = pid.filter(|pid| !is_desk(*pid)) else {
            return Self::default();
        };
        Self {
            pid: Some(pid),
            window: front_of(windows, pid).map(|window| window.id),
            field: focus.and_then(|focus| focus.element),
        }
    }
}
