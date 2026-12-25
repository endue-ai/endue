//! What computer:see reads (ADR 0123): the OS permissions, screenshots, displays and windows, the
//! running apps and the accessibility tree. A scope's apps leave the other apps out of listings and
//! refuse their windows and trees; a display or a region needs a scope without apps. The apps the
//! person keeps to themselves are painted over in a picture (`pictures`), listed without their
//! windows' titles and refused as a tree (ADR 0896); while agents are kept to one window
//! (`only`, ADR 0900), nothing else is pictured or walked.

use std::sync::Arc;

use base64::Engine as _;
use desk_bridge::{
    BridgeError, ComputerAppsListResult, ComputerAxFindParams, ComputerAxFindResult,
    ComputerAxTreeParams, ComputerAxTreeResult, ComputerPermissionParams,
    ComputerPermissionsOpenResult, ComputerPermissionsRequestResult,
    ComputerPermissionsStatusResult, ComputerScreenshotParams, ComputerScreenshotResult,
    ComputerSeeParams, ComputerSeePermission, ComputerStatusParams, ComputerTarget,
    ComputerWindowsParams, ComputerWindowsResult, ErrorCode, Permission,
};
use desk_computer::ax::{Budget, ElementRef, Query};
use desk_computer::picture::Picture;
use desk_computer::screen::{Capture, Screenshot, Target as Shot, Window, WindowScope};
use desk_computer::{Computer, Focus, Rect};

use super::looks::Saw;
use super::only::outside;
use super::pictures::{Mark, owner};
use super::{app_of, map};
use crate::agents::agent_of;
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;

/// Whether a see scope holds the app with `bundle`: every app without a list.
pub(super) fn holds(scope: &ComputerSeePermission, bundle: Option<&str>) -> bool {
    scope
        .apps
        .as_ref()
        .is_none_or(|apps| bundle.is_some_and(|b| apps.iter().any(|a| a == b)))
}

impl Core {
    /// The driver for a read `caller` makes under `scope`, for the app with `bundle` (or for
    /// listings, which the scope narrows, with `Target::None`).
    pub(super) fn seeing(
        &self,
        caller: &str,
        scope: &ComputerSeePermission,
        target: Target<'_>,
    ) -> Result<Arc<dyn Computer>, BridgeError> {
        let computer = self.computer.computer()?;
        self.check(caller, &Permission::ComputerSee(scope.clone()), &target)?;
        Ok(computer)
    }

    pub(crate) fn computer_status(&self, caller: &str, params: ComputerStatusParams) -> Answer {
        let computer = self.seeing(caller, &params.scope, Target::None)?;
        let now = computer.permissions().map_err(sys_error)?;
        let agent = match params.invocation_id {
            Some(id) if self.trusted_builtin(caller, "endue.computer") => self
                .cmd_agent(caller, &id, Some("endue.computer.status"))?
                .map(|agent| agent.caller),
            Some(_) => {
                return Err(error(
                    ErrorCode::InvalidParams,
                    "only the Computer status tool can name an invocation".to_owned(),
                ));
            }
            None if agent_of(caller).is_some() => Some(caller.to_owned()),
            None => None,
        };
        let allowed_apps = agent.map(|agent| {
            let mut apps = self.approvals().apps.apps(&agent);
            apps.retain(|app| holds(&params.scope, Some(app)));
            apps
        });
        json(ComputerPermissionsStatusResult {
            accessibility: now.accessibility,
            screen_recording: now.screen_recording,
            bundle_id: now.bundle_id,
            stopped: self.computer.stop_flag().is_raised(),
            only: self.only_told(computer.as_ref()).map(map::window),
            allowed_apps,
        })
    }

    pub(crate) fn computer_request(
        &self,
        caller: &str,
        params: ComputerPermissionParams,
    ) -> Answer {
        let computer = self.seeing(caller, &params.scope, Target::None)?;
        let permission = map::os_permission(params.permission);
        let granted = computer.request(permission).map_err(sys_error)?;
        json(ComputerPermissionsRequestResult { granted })
    }

    pub(crate) fn computer_open(&self, caller: &str, params: ComputerPermissionParams) -> Answer {
        let computer = self.seeing(caller, &params.scope, Target::None)?;
        let permission = map::os_permission(params.permission);
        computer.open_settings(permission).map_err(sys_error)?;
        json(ComputerPermissionsOpenResult::new())
    }

    /// The driver and what to capture for a picture `caller` asks of `target` under `scope`: a
    /// window is its app's, and a display or a region shows every app on it. While agents are kept
    /// to one window, that window alone.
    pub(super) fn capture(
        &self,
        caller: &str,
        scope: &ComputerSeePermission,
        target: Option<&ComputerTarget>,
    ) -> Result<(Arc<dyn Computer>, Capture), BridgeError> {
        let target = map::target(target)?;
        let computer = self.computer.computer()?;
        let bundle = match target {
            Shot::Window(id) => {
                let windows = computer.windows(WindowScope::All).map_err(sys_error)?;
                let window = windows.into_iter().find(|w| w.id == id).ok_or_else(|| {
                    error(ErrorCode::NotFound, format!("there is no window {id}"))
                })?;
                window.bundle_id
            }
            _ => None,
        };
        self.seeing(caller, scope, Target::App(bundle.as_deref()))?;
        if !self.shows_the_person(caller)
            && let Some(only) = self.only(computer.as_ref())?
            && target != Shot::Window(only.id)
        {
            return Err(outside(&only));
        }
        Ok((computer, Capture::of(target)))
    }

    pub(crate) fn computer_screenshot(
        &self,
        caller: &str,
        params: ComputerScreenshotParams,
    ) -> Answer {
        let (computer, mut capture) =
            self.capture(caller, &params.scope, params.target.as_ref())?;
        let asker = self.looker(caller, params.invocation_id.as_deref())?;
        let most = (params.max_width, params.max_height);
        let most = (most.0.map(clamp), most.1.map(clamp));
        let close = params.crop.as_ref().map(map::from_rect);
        match (close, capture.target) {
            // A close-up is cut from the screen's own pixels: a window's from its whole picture.
            (Some(_), Shot::Window(_)) => {}
            (Some(part), _) => capture.target = Shot::Region(part),
            (None, _) => (capture.max_width, capture.max_height) = most,
        }
        let marks: Vec<Mark> = params
            .marks
            .iter()
            .flatten()
            .map(|mark| (clamp(mark.n), map::from_rect(&mark.frame)))
            .collect();
        let shown = self.picture(caller, computer.as_ref(), &capture, &marks)?;
        // A close-up of a window is cut from more than was shown: the look before it still holds.
        let whole = close.is_none() || matches!(capture.target, Shot::Region(_));
        let plain = || (capture, shown.plain.as_ref().unwrap_or(&shown.shot).clone());
        let saw = Saw {
            picture: (asker.is_some() && whole).then(plain),
            ..Saw::default()
        };
        self.looked(asker.as_ref(), computer.as_ref(), saw);
        let shot = match close {
            Some(part) => close_up(&shown.shot, part, most)?,
            None => shown.shot,
        };
        json(ComputerScreenshotResult {
            image: base64::engine::general_purpose::STANDARD.encode(&shot.png),
            media_type: Default::default(),
            width: u64::from(shot.width),
            height: u64::from(shot.height),
            scale: shot.scale,
            bounds: map::rect(shot.bounds),
            hidden: (!shown.hidden.is_empty()).then_some(shown.hidden),
        })
    }

    pub(crate) fn computer_windows(&self, caller: &str, params: ComputerWindowsParams) -> Answer {
        let computer = self.seeing(caller, &params.scope, Target::None)?;
        let asker = self.looker(caller, params.invocation_id.as_deref())?;
        let scope = if params.all == Some(true) {
            WindowScope::All
        } else {
            WindowScope::OnScreen
        };
        let mut windows = computer.windows(scope).map_err(sys_error)?;
        let displays = computer.displays().map_err(sys_error)?;
        // The Computer page lists every window for the person to choose from.
        if agent_of(caller).is_some()
            && let Some(only) = self.only(computer.as_ref())?
        {
            windows.retain(|w| w.id == only.id);
        }
        let told = |window: Window| {
            let title = window.title.clone();
            let title = title.filter(|_| !self.keeps_out(caller, &owner(&window)));
            map::window(Window { title, ..window })
        };
        self.looked(asker.as_ref(), computer.as_ref(), Saw::default());
        json(ComputerWindowsResult {
            displays: displays.into_iter().map(map::display).collect(),
            windows: windows
                .into_iter()
                .filter(|w| holds(&params.scope, w.bundle_id.as_deref()))
                .map(told)
                .collect(),
        })
    }

    pub(crate) fn computer_apps(&self, caller: &str, params: ComputerSeeParams) -> Answer {
        let computer = self.seeing(caller, &params.scope, Target::None)?;
        let apps = computer.apps().map_err(sys_error)?;
        json(ComputerAppsListResult {
            apps: apps
                .into_iter()
                .filter(|a| holds(&params.scope, a.bundle_id.as_deref()))
                .map(map::app)
                .collect(),
        })
    }

    pub(crate) fn computer_tree(&self, caller: &str, params: ComputerAxTreeParams) -> Answer {
        let (computer, root) = self.root(caller, &params.scope, params.root.as_ref())?;
        let asker = self.looker(caller, params.invocation_id.as_deref())?;
        let budget = Budget::new(
            params.depth.map_or(10, clamp),
            params.nodes.map_or(500, clamp),
        );
        let tree = computer.tree(&root, budget.clamped()).map_err(sys_error)?;
        let app = app_of(computer.as_ref(), tree.pid)?;
        let elements = tree.root.flatten().into_iter().map(|node| &node.element);
        let saw = Saw {
            tree: Some((tree.pid, elements.collect())),
            ..Saw::default()
        };
        self.looked(asker.as_ref(), computer.as_ref(), saw);
        json(ComputerAxTreeResult {
            pid: i64::from(tree.pid),
            app: app.map(map::app),
            nodes: map::tree(&tree),
            truncated: tree.truncated,
        })
    }

    pub(crate) fn computer_find(&self, caller: &str, params: ComputerAxFindParams) -> Answer {
        let (computer, root) = self.root(caller, &params.scope, params.root.as_ref())?;
        let asker = self.looker(caller, params.invocation_id.as_deref())?;
        let query = Query {
            role: params.role,
            title: params.title,
            exact: params.exact == Some(true),
            limit: params.limit.map_or(20, clamp),
        };
        let budget = Budget::new(
            params.depth.map_or(10, clamp),
            params.nodes.map_or(500, clamp),
        );
        let found = computer
            .find(&root, &query, budget.clamped())
            .map_err(sys_error)?;
        let saw = Saw {
            tree: Some((root.pid, found.iter().collect())),
            ..Saw::default()
        };
        self.looked(asker.as_ref(), computer.as_ref(), saw);
        json(ComputerAxFindResult {
            pid: i64::from(root.pid),
            elements: found.into_iter().map(|e| map::element(e, None)).collect(),
        })
    }

    /// The root a tree or a find starts at, checked against the scope's apps: the one given, else
    /// the frontmost app's focused window, else that app.
    pub(super) fn root(
        &self,
        caller: &str,
        scope: &ComputerSeePermission,
        given: Option<&desk_bridge::ComputerElementRef>,
    ) -> Result<(Arc<dyn Computer>, ElementRef), BridgeError> {
        let computer = self.computer.computer()?;
        let root = match given {
            Some(given) => map::element_ref(given)?,
            None => {
                let Focus { app, window, .. } = computer.focused().map_err(sys_error)?;
                window.map_or_else(|| ElementRef::app(app.pid), |w| w.reference(app.pid))
            }
        };
        let app = app_of(computer.as_ref(), root.pid)?;
        let bundle = app.as_ref().and_then(|a| a.bundle_id.as_deref());
        let computer = self.seeing(caller, scope, Target::App(bundle))?;
        self.may_look_into(caller, app.as_ref())?;
        let root = if self.shows_the_person(caller) {
            root
        } else {
            self.only_root(computer.as_ref(), root)?
        };
        Ok((computer, root))
    }
}

/// Only `part` of `shot`, as large as `most` lets it be; `invalid_params` when it shows none of it.
fn close_up(
    shot: &Screenshot,
    part: Rect,
    most: (Option<u32>, Option<u32>),
) -> Result<Screenshot, BridgeError> {
    let picture = Picture::of(shot).map_err(sys_error)?;
    let most = (most.0.unwrap_or(u32::MAX), most.1.unwrap_or(u32::MAX));
    let close = picture.close_up(part, most).ok_or_else(|| {
        let nothing = format!("{part} is outside what the picture shows");
        error(ErrorCode::InvalidParams, nothing)
    })?;
    close.shot().map_err(sys_error)
}

/// A bridge count as the driver's, already bounded by the schema.
fn clamp(n: u64) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}
