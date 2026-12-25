//! Every picture of the screen the desk takes for someone (ADR 0896, ADR 0898). The windows of the
//! apps the person keeps to themselves (password managers, banks, their own lists) are painted over
//! before the picture goes anywhere, as far as they show; a picture of such a window is refused. The
//! list of windows is read before the picture and after it, so one that opened meanwhile is covered
//! too. Numbers asked for are drawn last. The Mac's windows page, which shows the person their own
//! windows and hands them to nobody, is the one caller this does not hold.

use std::collections::BTreeSet;

use desk_bridge::{BridgeError, ErrorCode};
use desk_computer::apps::App;
use desk_computer::picture::{Picture, uncovered};
use desk_computer::screen::{Capture, Screenshot, Target, Window, WindowScope};
use desk_computer::{Computer, Rect};

use crate::core_seen::SKIP as SEEN_SKIP;
use crate::eris_front::SKIP as CONTEXT_SKIP;
use crate::handler::{Core, error, sys_error};
use crate::seen::kept_out::private;

/// The built-in page that shows the person their own windows.
const WINDOWS_PAGE: &str = "endue.mac-windows";
/// Who the settings that keep apps out belong to.
const DESK: &str = "desk";

/// A number to draw at a control: which, and where the control is in screen points.
pub(super) type Mark = (u32, Rect);

/// A picture with nothing in it the person keeps out.
pub(super) struct Shown {
    pub(super) shot: Screenshot,
    /// The picture as the system gave it, when it was painted on: only to be compared in memory.
    pub(super) plain: Option<Screenshot>,
    /// The apps whose windows were painted over, by name.
    pub(super) hidden: Vec<String>,
}

/// Why nothing of `app` is read.
fn own(app: &str) -> BridgeError {
    let why = format!(
        "{app} is kept to the person (a password manager, a bank, or on their list): the desk does \
         not look into it"
    );
    error(ErrorCode::PermissionDenied, why)
}

/// The app a window is of, as far as the window says.
pub(super) fn owner(window: &Window) -> App {
    App {
        pid: window.pid,
        name: window.app.clone(),
        bundle_id: window.bundle_id.clone(),
        path: None,
        active: false,
        hidden: false,
        regular: true,
    }
}

/// The windows on the screen, or none where the system cannot list them.
fn on_screen(computer: &dyn Computer) -> Result<Vec<Window>, BridgeError> {
    match computer.windows(WindowScope::OnScreen) {
        Err(e) if e.code == ErrorCode::Unsupported => Ok(Vec::new()),
        listed => listed.map_err(sys_error),
    }
}

/// What to paint of `windows` (front to back): each part of a window `out` that shows, and its app.
fn showing(windows: &[Window], out: &dyn Fn(&Window) -> bool) -> Vec<(Rect, String)> {
    let mut parts = Vec::new();
    let mut fronts: Vec<Rect> = Vec::new();
    for window in windows.iter().filter(|w| w.alpha > 0.0) {
        if out(window) {
            let shown = uncovered(window.bounds, &fronts);
            parts.extend(shown.into_iter().map(|part| (part, window.app.clone())));
        }
        // A panel or a menu may be see-through; an ordinary window is not.
        if window.layer == 0 && window.alpha >= 1.0 {
            fronts.push(window.bounds);
        }
    }
    parts
}

impl Core {
    /// Whether what `caller` reads is for the person's own eyes on the desk.
    pub(super) fn shows_the_person(&self, caller: &str) -> bool {
        self.trusted_builtin(caller, WINDOWS_PAGE)
    }

    /// Whether `app` is one the person keeps to themselves, for `caller`.
    pub(super) fn keeps_out(&self, caller: &str, app: &App) -> bool {
        if self.shows_the_person(caller) {
            return false;
        }
        let lists = [SEEN_SKIP, CONTEXT_SKIP].map(|key| self.setting_in_force(DESK, key));
        private(app, &lists.each_ref().map(Option::as_ref))
    }

    /// `permission_denied` when `app` is one the person keeps to themselves.
    pub(crate) fn may_look_into(&self, caller: &str, app: Option<&App>) -> Result<(), BridgeError> {
        match app {
            Some(app) if self.keeps_out(caller, app) => Err(own(&app.name)),
            _ => Ok(()),
        }
    }

    /// A picture for the desk's own records: a run's step, an errand's replay, the banner. Nothing the
    /// person keeps out is in it, and while agents are kept to one window (`only`) it is of that
    /// window; none when it cannot be taken.
    pub(super) fn recorded(&self, computer: &dyn Computer, capture: Capture) -> Option<Screenshot> {
        let target = match self.only(computer).ok()? {
            Some(only) => Target::Window(only.id),
            None => capture.target,
        };
        let capture = Capture { target, ..capture };
        let shown = self.picture(DESK, computer, &capture, &[]).ok()?;
        Some(shown.shot)
    }

    /// What `capture` shows, for `caller`: what the person keeps out painted over, `marks` drawn.
    pub(super) fn picture(
        &self,
        caller: &str,
        computer: &dyn Computer,
        capture: &Capture,
        marks: &[Mark],
    ) -> Result<Shown, BridgeError> {
        let out = |window: &Window| self.keeps_out(caller, &owner(window));
        let whole = !matches!(capture.target, Target::Window(_));
        if let Target::Window(id) = capture.target {
            let windows = computer.windows(WindowScope::All).map_err(sys_error)?;
            if let Some(kept) = windows.iter().find(|w| w.id == id && out(w)) {
                return Err(own(&kept.app));
            }
        }
        let list = || {
            if !whole {
                return Ok(Vec::new());
            }
            on_screen(computer).map(|windows| showing(&windows, &out))
        };
        let mut parts = list()?;
        let shot = computer.screenshot(capture).map_err(sys_error)?;
        parts.extend(list()?);
        if parts.is_empty() && marks.is_empty() {
            return Ok(Shown {
                shot,
                plain: None,
                hidden: Vec::new(),
            });
        }
        let mut picture = Picture::of(&shot).map_err(sys_error)?;
        let mut hidden = BTreeSet::new();
        for (part, app) in parts {
            if picture.cover(part) {
                hidden.insert(app);
            }
        }
        for (n, frame) in marks {
            picture.mark(*n, *frame);
        }
        Ok(Shown {
            shot: picture.shot().map_err(sys_error)?,
            plain: Some(shot),
            hidden: hidden.into_iter().collect(),
        })
    }
}
