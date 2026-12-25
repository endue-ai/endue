//! What an agent's request saw last (ADR 0897, ADR 0899): where the displays were, the pictures it
//! was shown with the windows on them, which window each tree it read was of, and what had the keys.
//! A look keeps them, and the end of an act of its own keeps what has the keys then, for the agent
//! was told what the act came to. `as_seen` holds the next act to them.

use std::collections::{BTreeMap, VecDeque};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use desk_computer::apps::{App, AppOp};
use desk_computer::ax::Element;
use desk_computer::picture::Picture;
use desk_computer::screen::{Capture, Screenshot, Target, Window};
use desk_computer::{Action, Computer, Control, Rect};

use super::acting::Acting;
use super::asker::{Asker, PerAsker, latest};
use super::scene::{Arrangement, Keys, arrangement, on_screen, roots, window_at};
use crate::handler::Core;

/// The requests whose looks are kept.
const REQUESTS: usize = 8;
/// The pictures kept of one: a look and the close-ups after it.
const PICTURES: usize = 4;
/// The person may turn the window to something else before the next act: they used the computer
/// within this.
const THERE: Duration = Duration::from_secs(120);
/// The most pixels of the picture that tells whether a window still looks the same.
const FACE: (u32, u32) = (640, 400);
/// How often a place that looks otherwise is looked at again, and how many times: it may be moving.
const AGAIN: Duration = Duration::from_millis(150);
const TIMES: usize = 6;

/// A picture as the system gave it, with how it was taken and the windows on the screen then. It is
/// kept in memory to be compared with the screen, and goes nowhere.
#[derive(Debug)]
pub(super) struct Seen {
    pub(super) capture: Capture,
    pub(super) shot: Screenshot,
    pub(super) windows: Vec<Window>,
}

impl Seen {
    /// Where window `id` was on it, if it showed it.
    fn shows(&self, id: u32) -> Option<Rect> {
        if self.capture.target == Target::Window(id) {
            return Some(self.shot.bounds);
        }
        let whole = !matches!(self.capture.target, Target::Window(_));
        let window = self.windows.iter().find(|w| w.id == id && whole)?;
        let on_it = self.shot.bounds.contains(window.bounds.center());
        on_it.then_some(window.bounds)
    }

    /// Whether any of `parts` looks otherwise now. One that still changes is looked at until it has
    /// settled; one that never does, as a video, tells nothing.
    pub(super) fn otherwise(&self, computer: &dyn Computer, parts: &[Rect]) -> bool {
        let take = || Picture::of(&computer.screenshot(&self.capture).ok()?).ok();
        let (Ok(then), Some(mut now)) = (Picture::of(&self.shot), take()) else {
            return false;
        };
        let alike = |a: &Picture, b: &Picture| parts.iter().all(|part| a.alike(b, *part));
        for _ in 0..TIMES {
            if alike(&then, &now) {
                return false;
            }
            std::thread::sleep(AGAIN);
            let Some(later) = take() else { return false };
            if alike(&now, &later) {
                return !alike(&then, &later);
            }
            now = later;
        }
        false
    }
}

/// What one request saw.
#[derive(Debug, Clone, Default)]
pub(super) struct Look {
    pub(super) displays: Arrangement,
    /// The pictures it was shown, the newest last.
    pub(super) pictures: VecDeque<Arc<Seen>>,
    /// The window each tree it read was of, by the app's pid and the child of the app it began at.
    pub(super) roots: BTreeMap<(i32, u32), u32>,
    pub(super) keys: Keys,
    /// What the window with the keys looked like, and since when that and `keys` are so.
    pub(super) face: Option<Arc<Seen>>,
    pub(super) at: Option<SystemTime>,
}

impl Look {
    /// What a new request of the same agent starts with: the pictures and the trees it may still
    /// speak of. What has the keys by then is what its person speaks of.
    fn carried(self) -> Self {
        Self {
            keys: Keys::default(),
            face: None,
            at: None,
            ..self
        }
    }

    /// Where the window with the keys was on `face`.
    pub(super) fn faced(&self) -> Option<(&Seen, Rect)> {
        let face = self.face.as_deref()?;
        Some((face, face.shows(self.keys.window?)?))
    }
}

/// What each request saw last.
#[derive(Default)]
pub(crate) struct Looks(PerAsker<Look, REQUESTS>);

impl Looks {
    /// What `asker` saw last.
    pub(super) fn of(&self, asker: &Asker) -> Look {
        match self.0.of(asker) {
            Some((look, true)) => look,
            Some((look, false)) => look.carried(),
            None => Look::default(),
        }
    }

    fn change(&self, asker: &Asker, change: impl FnOnce(&mut Look)) {
        let new = |all: &VecDeque<(Asker, Look)>| {
            latest(all, &asker.agent).map_or_else(Look::default, Look::carried)
        };
        self.0.with(asker, new, change);
    }
}

/// What a look read, beside what is there anyway.
#[derive(Default)]
pub(super) struct Saw<'a> {
    pub(super) picture: Option<(Capture, Screenshot)>,
    /// The app of a tree and the elements told of it.
    pub(super) tree: Option<(i32, Vec<&'a Element>)>,
}

/// What the window with the keys looks like now, while the person is at the computer.
fn face(control: &Control, window: Option<u32>, windows: &[Window]) -> Option<Arc<Seen>> {
    let id = window.filter(|_| control.busy(THERE) == Some(true))?;
    let capture = Capture::of(Target::Window(id)).fit(FACE.0, FACE.1);
    Some(Arc::new(Seen {
        capture,
        shot: control.computer().screenshot(&capture).ok()?,
        windows: windows.to_vec(),
    }))
}

impl Core {
    /// `asker` looked at the screen and `saw` this: its next acts are held to it, and one that acted
    /// in vain has something new to go by (ADR 0899).
    pub(super) fn looked(&self, asker: Option<&Asker>, computer: &dyn Computer, saw: Saw<'_>) {
        let Some(asker) = asker else { return };
        let windows = on_screen(computer);
        let keys = Keys::now(computer, &windows);
        let displays = arrangement(computer);
        let trees: Vec<_> = (saw.tree.iter())
            .flat_map(|(pid, elements)| {
                let roots = roots(elements.iter().copied()).into_iter();
                roots.map(|root| ((*pid, root), window_at(computer, &windows, *pid, root)))
            })
            .collect();
        let seen = |(capture, shot): (Capture, Screenshot)| {
            let windows = windows.clone();
            Arc::new(Seen {
                capture,
                shot,
                windows,
            })
        };
        let picture = saw.picture.map(seen);
        let shown = |picture: &Arc<Seen>| {
            let window = keys.window;
            window.is_some_and(|id| picture.shows(id).is_some())
        };
        let face = match picture.clone().filter(shown) {
            Some(picture) => Some(picture),
            None => (self.computer.control().ok())
                .and_then(|control| face(&control, keys.window, &windows)),
        };
        let now = self.clock.now();
        self.computer.looks.change(asker, |look| {
            look.displays = displays;
            for (root, window) in trees {
                match window {
                    Some(window) => look.roots.insert(root, window),
                    None => look.roots.remove(&root),
                };
            }
            look.face = face;
            look.keys = keys;
            look.at = Some(now);
            look.pictures.extend(picture);
            while look.pictures.len() > PICTURES {
                look.pictures.pop_front();
            }
        });
        self.computer.tries.looked(asker);
    }

    /// `acting`'s `actions` in `app` ended: what has the keys now is what its next ones are for. An
    /// app it opened or brought forward has them, whichever window that shows once it is up.
    pub(super) fn acted(
        &self,
        acting: &Acting,
        control: &Control,
        actions: &[Action],
        app: Option<&App>,
    ) {
        let computer = control.computer().as_ref();
        let opens = |action: &Action| {
            matches!(
                action,
                Action::Launch(_)
                    | Action::Open(_)
                    | Action::Visit(_)
                    | Action::App {
                        op: AppOp::Activate,
                        ..
                    }
            )
        };
        let windows = on_screen(computer);
        let keys = if actions.iter().any(opens) {
            Keys {
                pid: app.map(|app| app.pid).filter(|pid| *pid > 0),
                ..Keys::default()
            }
        } else {
            Keys::now(computer, &windows)
        };
        let window = keys.window;
        let (asker, now) = (Asker::of(acting), self.clock.now());
        self.computer.looks.change(&asker, |look| {
            look.keys = keys;
            look.face = None;
            look.at = Some(now);
        });
        if window.is_none() || control.busy(THERE) != Some(true) {
            return;
        }
        // What its window looks like comes after (ADR 0979), unless the request looked by then.
        self.after_act(move |core, left| {
            let control = core.computer.control().ok();
            let face = control.and_then(|control| face(&control, window, &windows));
            core.computer.looks.change(&asker, |look| {
                if look.at == Some(now) && !left.late() {
                    look.face = face;
                }
            });
        });
    }
}
