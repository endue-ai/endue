//! Every agent kept to one window (ADR 0900): while the person works on something with others on the
//! screen, or only wants help with one thing, they choose a window on the Computer page, and from then
//! on a picture, a tree, a find and an act go to that window or nowhere. The menu bar of its app and
//! what the window opens (a menu, a sheet) are part of it. Once it closes nothing is reached until the
//! person chooses again: a mode that ends by itself must not open everything. Only that page sets it.

use std::sync::Mutex;

use desk_bridge::{BridgeError, ComputerOnlyParams, ComputerOnlyResult, ErrorCode, Permission};
use desk_computer::apps::AppOp;
use desk_computer::ax::{Budget, Element, ElementRef, Query, normalize_role};
use desk_computer::screen::{Window, WindowScope};
use desk_computer::{Action, Computer, Point, Rect};

use super::act::{Act, Reach};
use super::acting::{OWN, is_desk};
use super::map;
use super::pictures::owner;
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;

/// The page that sets it.
pub(super) const PAGE: &str = "endue.computer";
/// How far a window's frame may stand from its element's and be the same window.
const SLACK: f64 = 2.0;
/// The most windows of one app looked through.
const WINDOWS: Budget = Budget::new(1, 64).bare();

/// The window every agent is kept to, as it was when the person chose it, if they chose one.
#[derive(Default)]
pub(crate) struct Only(Mutex<Option<Window>>);

impl Only {
    fn chosen(&self) -> Option<Window> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    fn choose(&self, chosen: Option<Window>) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = chosen;
    }
}

fn named(window: &Window) -> String {
    let title = window.title.as_deref().filter(|t| !t.trim().is_empty());
    title.map_or_else(
        || window.app.clone(),
        |title| format!("{title:?} of {}", window.app),
    )
}

fn denied(why: String) -> BridgeError {
    error(ErrorCode::PermissionDenied, why)
}

/// Why something outside `window` is refused.
pub(super) fn outside(window: &Window) -> BridgeError {
    denied(format!(
        "the person keeps you to one window, {} (window {}): look at it and act in it, and ask them \
         on the Computer page if the task needs another",
        named(window),
        window.id
    ))
}

/// Whether `other` is `window` or something it opened: a menu, a panel, a sheet inside it.
fn holds(window: &Window, other: &Window) -> bool {
    let (outer, inner) = (window.bounds, other.bounds);
    let within = inner.x >= outer.x - SLACK
        && inner.y >= outer.y - SLACK
        && inner.x + inner.width <= outer.x + outer.width + SLACK
        && inner.y + inner.height <= outer.y + outer.height + SLACK;
    other.id == window.id || (other.pid == window.pid && (other.layer > 0 || within))
}

fn near(a: Rect, b: Rect) -> bool {
    let sides = [
        (a.x, b.x),
        (a.y, b.y),
        (a.width, b.width),
        (a.height, b.height),
    ];
    sides.into_iter().all(|(a, b)| (a - b).abs() <= SLACK)
}

/// The element of `window` in its app; an error when none is, or several look just like it.
fn element_of(computer: &dyn Computer, window: &Window) -> Result<Element, BridgeError> {
    let root = ElementRef::app(window.pid);
    let found = computer
        .find(&root, &Query::any().role("window").limit(64), WINDOWS)
        .map_err(sys_error)?;
    let mut same = found.into_iter().filter(|e| {
        let title = e.title.as_deref().filter(|t| !t.trim().is_empty());
        let titled = window.title.as_deref().filter(|t| !t.trim().is_empty());
        e.frame.is_some_and(|frame| near(frame, window.bounds))
            && (title.is_none() || titled.is_none() || title == titled)
    });
    match (same.next(), same.next()) {
        (Some(one), None) => Ok(one),
        _ => Err(denied(format!(
            "the desk cannot tell the controls of {} from another window's: use its picture",
            named(window)
        ))),
    }
}

/// The windows of `scope`, front to back.
fn windows(computer: &dyn Computer, scope: WindowScope) -> Result<Vec<Window>, BridgeError> {
    computer.windows(scope).map_err(sys_error)
}

/// The window of the app in front that has the keys.
fn front(computer: &dyn Computer) -> Result<Option<Window>, BridgeError> {
    let Some(app) = computer.front_app().map_err(sys_error)? else {
        return Ok(None);
    };
    let all = windows(computer, WindowScope::OnScreen)?;
    Ok(all
        .into_iter()
        .find(|w| w.pid == app.pid && w.layer == 0 && w.alpha > 0.0))
}

impl Core {
    /// The window every agent is kept to: `None` when none is chosen, `permission_denied` once the
    /// chosen one is closed.
    pub(super) fn only(&self, computer: &dyn Computer) -> Result<Option<Window>, BridgeError> {
        let Some(chosen) = self.computer.only.chosen() else {
            return Ok(None);
        };
        let all = windows(computer, WindowScope::All)?;
        let there = |w: &Window| w.id == chosen.id && w.pid == chosen.pid;
        match all.into_iter().find(there) {
            Some(window) => Ok(Some(window)),
            None => Err(denied(format!(
                "the one window the person kept you to, {}, is closed: nothing else is reached until \
                 they choose another or lift it on the Computer page",
                named(&chosen)
            ))),
        }
    }

    /// `permission_denied` for an agent kept to one window that asks for what is of a whole app: its
    /// tabs, its other windows.
    pub(crate) fn only_whole(&self, caller: &str) -> Result<(), BridgeError> {
        match self.computer.only.chosen() {
            Some(window) if !self.shows_the_person(caller) => Err(outside(&window)),
            _ => Ok(()),
        }
    }

    /// The window chosen as it is now; as it was, no longer on the screen, once it is closed.
    pub(super) fn only_told(&self, computer: &dyn Computer) -> Option<Window> {
        let chosen = self.computer.only.chosen()?;
        let now = self.only(computer).ok().flatten();
        Some(now.unwrap_or(Window {
            on_screen: false,
            ..chosen
        }))
    }

    /// computer.only: keep every agent to a window, or to none in particular again.
    pub(crate) fn computer_only(&self, caller: &str, params: ComputerOnlyParams) -> Answer {
        let computer = self.computer.computer()?;
        if !self.trusted_builtin(caller, PAGE) {
            let page = "only the person says which window agents are kept to, on the Computer page";
            return Err(denied(page.to_owned()));
        }
        let scope = Permission::ComputerControl(params.scope);
        self.check(caller, &scope, &Target::None)?;
        let Some(id) = params.window else {
            self.computer.only.choose(None);
            return json(ComputerOnlyResult { window: None });
        };
        let all = windows(computer.as_ref(), WindowScope::All)?;
        let window = all
            .into_iter()
            .find(|w| u64::from(w.id) == id)
            .ok_or_else(|| error(ErrorCode::NotFound, format!("there is no window {id}")))?;
        // Kept to a window no agent may look into, they would be left with nothing.
        self.may_look_into(caller, Some(&owner(&window)))?;
        if is_desk(window.pid) {
            return Err(denied(OWN.to_owned()));
        }
        self.computer.only.choose(Some(window.clone()));
        // What was allowed before was allowed for the whole computer.
        self.clear_computer_approvals();
        json(ComputerOnlyResult {
            window: Some(map::window(window)),
        })
    }

    /// Where a tree or a find starts while agents are kept to one window: `root` when it is inside
    /// that window or its app's menu bar, the window itself for its app's whole tree.
    pub(super) fn only_root(
        &self,
        computer: &dyn Computer,
        root: ElementRef,
    ) -> Result<ElementRef, BridgeError> {
        let Some(window) = self.only(computer)? else {
            return Ok(root);
        };
        if root.pid != window.pid {
            return Err(outside(&window));
        }
        let Some(first) = root.path.first().copied() else {
            return Ok(element_of(computer, &window)?.reference(window.pid));
        };
        let branch = ElementRef::new(root.pid, vec![first]);
        let read = computer.tree(&branch, Budget::new(0, 1).bare());
        let menus = read.is_ok_and(|t| normalize_role(&t.root.element.role) == "menubar");
        if menus || element_of(computer, &window)?.path == [first] {
            return Ok(root);
        }
        Err(outside(&window))
    }

    /// `permission_denied` for an agent's `act` that leaves the one window it is kept to.
    pub(super) fn only_act(&self, computer: &dyn Computer, act: &Act) -> Result<(), BridgeError> {
        let Some(window) = self.only(computer)? else {
            return Ok(());
        };
        let at = |point: Point| {
            let top = computer.window_at(point).map_err(sys_error)?;
            Ok::<_, BridgeError>(top.is_some_and(|top| holds(&window, &top)))
        };
        let inside = match &act.reach {
            Reach::Point(point) => at(*point)?,
            Reach::Drag(from, to) => at(*from)? && at(*to)?,
            Reach::Pointer => at(computer.pointer_position().map_err(sys_error)?)?,
            Reach::Frontmost => front(computer)?.is_some_and(|front| holds(&window, &front)),
            Reach::Pid(pid) if *pid == window.pid => {
                for action in &act.actions {
                    self.only_action(computer, &window, action)?;
                }
                true
            }
            Reach::Pid(_) | Reach::Bundle(_) | Reach::Named(..) | Reach::Unknown => false,
        };
        if inside {
            Ok(())
        } else {
            Err(outside(&window))
        }
    }

    /// Whether an act on the window's own app stays in the window.
    fn only_action(
        &self,
        computer: &dyn Computer,
        window: &Window,
        action: &Action,
    ) -> Result<(), BridgeError> {
        let inside = match action {
            Action::Perform { element, .. } | Action::Set { element, .. } => {
                return self.only_root(computer, element.clone()).map(drop);
            }
            Action::Window { id, .. } => *id == window.id,
            Action::App { op, .. } => *op == AppOp::Activate,
            _ => false,
        };
        if inside { Ok(()) } else { Err(outside(window)) }
    }

    /// Whether a brain may be told of `window`, which nobody asked for: with one chosen, of that
    /// window and what it opened alone.
    pub(crate) fn only_lets(&self, computer: &dyn Computer, window: &Window) -> bool {
        match self.only(computer) {
            Ok(None) => true,
            Ok(Some(only)) => holds(&only, window),
            Err(_) => false,
        }
    }

    /// `permission_denied` unless the app `pid` has the one window agents are kept to in front:
    /// what a verb of the app does, it does there, and what a line tells of the app is of it.
    pub(crate) fn only_app(&self, computer: &dyn Computer, pid: i32) -> Result<(), BridgeError> {
        let Some(window) = self.only(computer)? else {
            return Ok(());
        };
        let all = windows(computer, WindowScope::OnScreen)?;
        let first = all
            .iter()
            .find(|w| w.pid == pid && w.layer == 0 && w.alpha > 0.0);
        if first.is_some_and(|first| holds(&window, first)) {
            return Ok(());
        }
        Err(outside(&window))
    }
}
