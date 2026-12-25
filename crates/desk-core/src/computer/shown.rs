//! What an app shows, as far as an act may change it (ADR 0897): its windows, the control the act is
//! aimed at, the controls of its window in front, and a small picture of that window for what no
//! control tells. A press in a window behind brings the app to the front whatever it was on, so what
//! stands in front and has the keys is kept apart from what the app shows.

use std::cell::OnceCell;
use std::collections::BTreeMap;
use std::hash::{DefaultHasher, Hash, Hasher};

use desk_computer::ax::{Budget, Element, ElementRef, Query};
use desk_computer::picture::Picture;
use desk_computer::screen::{Capture, Screenshot, Target, Window};
use desk_computer::{Computer, Rect};

use super::acting::is_desk;
use super::scene::{front_of, on_screen};

/// How much of the app's window is read: its controls, not every row of a long list.
const TREE: Budget = Budget::new(14, 300).bare();
/// The most pixels of the picture that tells whether the window looks the same.
const PICTURE: (u32, u32) = (640, 400);
/// The system's own that come and go by themselves, by id, lower case: a notification, the Dock,
/// the bubble at a text cursor that says which language is typed.
const BY_ITSELF: [&str; 7] = [
    "com.apple.controlcenter",
    "com.apple.dock",
    "com.apple.notificationcenterui",
    "com.apple.screencaptureui",
    "com.apple.systemuiserver",
    "com.apple.textinputui.xpc.cursoruiviewservice",
    "com.apple.windowmanager",
];

/// What an act may change.
#[derive(Debug, Clone, Default, PartialEq)]
pub(super) struct Shown {
    stands: Stands,
    /// The app's windows, and the ids of the others: a dialog may be another process's.
    windows: BTreeMap<u32, Option<(Option<String>, Rect)>>,
    /// The control the act is aimed at, or the field the keys go to.
    pub(super) element: Option<Element>,
    /// The app's window in front, its controls and where they are; `None` when it cannot be read.
    pub(super) window: Option<u64>,
}

/// What stands in front and has the keys.
#[derive(Debug, Clone, Default, PartialEq)]
struct Stands {
    /// The app in front.
    front: Option<i32>,
    /// The windows, front to back.
    order: Vec<u32>,
    /// The control of the window that has the keys, and whether it is the one the act is aimed at.
    focus: Option<Vec<u32>>,
    aimed: bool,
}

/// Whether `window` may say something of an act in the app `pid`: not the desk's own, whose ring
/// comes with the act, nor another's that the system puts up by itself.
fn tells(window: &Window, pid: Option<i32>) -> bool {
    let id = window.bundle_id.as_deref().unwrap_or_default();
    let by_itself = || BY_ITSELF.contains(&id.to_lowercase().as_str());
    window.alpha > 0.0 && !is_desk(window.pid) && (Some(window.pid) == pid || !by_itself())
}

impl Shown {
    /// What the app `pid` shows now, and the control `at` in it.
    pub(super) fn now(computer: &dyn Computer, pid: Option<i32>, at: Option<&ElementRef>) -> Self {
        let mut windows = on_screen(computer);
        windows.retain(|window| tells(window, pid));
        let mut element = at
            .and_then(|at| computer.tree(at, Budget::new(0, 1).bare()).ok())
            .map(|tree| tree.root.element);
        let aimed = (element.as_mut()).is_some_and(|e| std::mem::take(&mut e.focused));
        let (window, focus) = pid.and_then(|pid| window(computer, pid)).unzip();
        Self {
            stands: Stands {
                front: computer.front_app().ok().flatten().map(|app| app.pid),
                order: windows.iter().map(|w| w.id).collect(),
                focus: focus.flatten(),
                aimed,
            },
            windows: windows
                .into_iter()
                .map(|w| (w.id, (Some(w.pid) == pid).then_some((w.title, w.bounds))))
                .collect(),
            element,
            window,
        }
    }

    /// Whether the control the act is aimed at has the keys.
    pub(super) fn has_keys(&self) -> bool {
        self.stands.aimed
    }

    /// Whether the app `pid` came to the front since `before`, and that is all there is to see: the
    /// control the act is aimed at does not have the keys for it.
    pub(super) fn only_came_forward(&self, before: &Self, pid: Option<i32>) -> bool {
        let came = before.stands.front != pid && self.stands.front == pid && pid.is_some();
        let there = Self {
            stands: Stands {
                aimed: self.stands.aimed,
                ..before.stands.clone()
            },
            ..self.clone()
        };
        came && there == *before
    }
}

/// The window of an app and what it looked like, where the screen can be seen. It is only compared
/// with a later one: it goes nowhere.
pub(super) struct Face {
    /// How it is pictured each time: pictures of another size are not compared.
    capture: Capture,
    before: Screenshot,
    /// The pixels of `before`, taken out of it once something is compared with them: most acts show
    /// in the controls, and none waits for this (ADR 0980).
    pixels: OnceCell<Option<Picture>>,
    /// The one before the last.
    last: Option<Picture>,
}

impl Face {
    /// What the front window of app `pid` looks like: on `taken`, when that is a picture of it.
    pub(super) fn of(
        computer: &dyn Computer,
        pid: i32,
        taken: Option<(Capture, &Screenshot)>,
    ) -> Option<Self> {
        let window = Target::Window(front_of(&on_screen(computer), pid)?.id);
        let (capture, before) = match taken.filter(|(capture, _)| capture.target == window) {
            Some((capture, shot)) => (capture, shot.clone()),
            None => {
                let small = Capture::of(window).fit(PICTURE.0, PICTURE.1);
                (small, computer.screenshot(&small).ok()?)
            }
        };
        Some(Self {
            capture,
            before,
            pixels: OnceCell::new(),
            last: None,
        })
    }

    fn before(&self) -> Option<&Picture> {
        let pixels = || Picture::of(&self.before).ok();
        self.pixels.get_or_init(pixels).as_ref()
    }

    /// Whether the window was drawn anew since and has settled: it looks otherwise than before, and
    /// as it did the last time this was asked.
    pub(super) fn drawn(&mut self, computer: &dyn Computer) -> bool {
        let Some(now) = picture(computer, &self.capture) else {
            return false;
        };
        let same = |then: &Picture| now.same_but_for_a_cursor(then);
        let settled = self.last.as_ref().is_some_and(same)
            && self.before().is_some_and(|before| !same(before));
        self.last = Some(now);
        settled
    }

    /// Whether the window looks otherwise than before; `None` when no picture tells.
    pub(super) fn repainted(&self, computer: &dyn Computer) -> Option<bool> {
        let now = picture(computer, &self.capture)?;
        Some(!now.same_but_for_a_cursor(self.before()?))
    }
}

fn picture(computer: &dyn Computer, capture: &Capture) -> Option<Picture> {
    Picture::of(&computer.screenshot(capture).ok()?).ok()
}

/// The app's window in front as one number, every control's role, words, state and place, and the
/// control that has the keys.
fn window(computer: &dyn Computer, pid: i32) -> Option<(u64, Option<Vec<u32>>)> {
    let focus = computer.focused().ok().filter(|focus| focus.app.pid == pid);
    let root = match focus.and_then(|focus| focus.window) {
        Some(window) => ElementRef::new(pid, window.path),
        None => {
            let windows = Query::any().role("window").limit(1);
            let found = computer.find(&ElementRef::app(pid), &windows, Budget::new(1, 64).bare());
            ElementRef::new(pid, found.ok()?.into_iter().next()?.path)
        }
    };
    let tree = computer.tree(&root, TREE).ok()?;
    let mut hash = DefaultHasher::new();
    let mut focus = None;
    for node in tree.root.flatten() {
        let e = &node.element;
        (&e.role, &e.title, &e.value, &e.description).hash(&mut hash);
        (e.enabled, e.selected, e.expanded, node.child_count).hash(&mut hash);
        if let Some(frame) = e.frame {
            [frame.x, frame.y, frame.width, frame.height]
                .map(|side| format!("{side:.0}"))
                .hash(&mut hash);
        }
        if e.focused {
            focus = Some(e.path.clone());
        }
    }
    Some((hash.finish(), focus))
}

#[cfg(test)]
#[path = "shown_tests.rs"]
mod tests;
