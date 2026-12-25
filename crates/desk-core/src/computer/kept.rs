//! A quit of an app a Mac keeps running (ADR 0885): the Finder, the Dock and the system's own
//! interface have no Quit, and asked to quit they refuse or come straight back. Their quit asks no
//! card that could not work: an agent's quit offers the person closing the app's open windows
//! instead, on one plan card (`plan.rs`), and closes them under it; anyone else's, or one with no
//! window open, answers unsupported, saying so.
//!
//! A forced quit (ADR 0931) ends an app at once with what it has not saved. It is for the apps the
//! Force Quit window lists, never the desk itself or an app a Mac keeps running. An agent's is an act
//! that deletes, so its card is asked every time; no other caller forces one but the computer app,
//! for a pending `endue.computer.force-quit` of an agent's or the person's own.

use desk_bridge::{
    BridgeError, ComputerAppParams, ComputerAppsQuitParams, ComputerDone, ComputerWindowAct,
    ComputerWindowsActParams, ErrorCode, Permission,
};
use desk_computer::Action;
use desk_computer::apps::{App, AppOp};
use desk_computer::screen::{WindowAct, WindowScope};

use super::acting::is_desk;
use super::plan::Ask;
use super::plan_words::{self, Step};
use super::{app_of, map};
use crate::agents::agent_of;
use crate::handler::{Answer, Core, denied, error, json, sys_error};
use crate::perm::Denied;

/// The built-in app whose command forces a quit, and that command.
const COMPUTER_APP: &str = "endue.computer";
const FORCE_QUIT: &str = "endue.computer.force-quit";

/// The apps a Mac keeps running, by bundle id.
const KEPT: &[&str] = &[
    "com.apple.finder",
    "com.apple.dock",
    "com.apple.systemuiserver",
    "com.apple.controlcenter",
    "com.apple.notificationcenterui",
    "com.apple.loginwindow",
    "com.apple.WindowManager",
    "com.apple.Spotlight",
];

/// Whether a Mac keeps `app` running: asking it to quit cannot work.
pub(crate) fn kept(app: &App) -> bool {
    app.bundle_id
        .as_deref()
        .is_some_and(|id| KEPT.iter().any(|kept| kept.eq_ignore_ascii_case(id)))
}

impl Core {
    /// computer.apps.quit: ask the app to quit, or end it at once with `force`.
    pub(crate) fn computer_quit(&self, caller: &str, params: ComputerAppsQuitParams) -> Answer {
        let ComputerAppsQuitParams {
            pid,
            force,
            invocation_id,
            scope,
        } = params;
        let params = ComputerAppParams {
            pid,
            invocation_id,
            scope,
        };
        if force == Some(true) {
            self.may_force(caller, &params)?;
            return self.app_act(caller, params, AppOp::ForceQuit);
        }
        let kept = self.quit_kept(caller, &params);
        kept.unwrap_or_else(|| self.app_act(caller, params, AppOp::Quit))
    }

    /// Whether `caller` may force the quit of `params`' app at all, before anyone is asked.
    fn may_force(&self, caller: &str, params: &ComputerAppParams) -> Result<(), BridgeError> {
        let refused = |reason: &str| {
            Err(denied(Denied {
                permission: Permission::ComputerControl(params.scope.clone()),
                reason: reason.to_owned(),
            }))
        };
        let pending = |id: &String| self.agents_or_persons(caller, id, FORCE_QUIT);
        let its_own = self.trusted_builtin(caller, COMPUTER_APP)
            && params.invocation_id.as_ref().is_some_and(pending);
        if agent_of(caller).is_none() && !its_own {
            return refused("an app is force quit only through endue.computer.force-quit");
        }
        let pid = map::pid(params.pid)?;
        if is_desk(pid) {
            return refused("the desk does not force quit itself");
        }
        let computer = self.computer.computer()?;
        let app = app_of(computer.as_ref(), pid)?;
        if let Some(app) = &app {
            // Outside the scope that is the answer, whatever the app is.
            let scope = Permission::ComputerControl(params.scope.clone());
            self.may_act(caller, &scope, app.bundle_id.as_deref())?;
        }
        match app {
            Some(app) if kept(&app) || !app.regular => {
                let why = format!(
                    "{} can't be force quit: only an app with a Dock icon that a Mac does not keep \
                     running can",
                    app.name
                );
                Err(error(ErrorCode::Unsupported, why))
            }
            Some(_) => Ok(()),
            None => {
                let gone = format!("no app runs with pid {pid}");
                Err(error(ErrorCode::NotFound, gone))
            }
        }
    }

    /// The quit of `params`' app when a Mac keeps it running; `None` for any other app, which
    /// quits as before.
    fn quit_kept(&self, caller: &str, params: &ComputerAppParams) -> Option<Answer> {
        let computer = match self.computer.computer() {
            Ok(computer) => computer,
            Err(failed) => return Some(Err(failed)),
        };
        let pid = i32::try_from(params.pid).ok()?;
        let app = app_of(computer.as_ref(), pid).ok().flatten()?;
        if !kept(&app) {
            return None;
        }
        Some(self.close_instead(caller, params, app))
    }

    fn close_instead(&self, caller: &str, params: &ComputerAppParams, app: App) -> Answer {
        let scope = Permission::ComputerControl(params.scope.clone());
        self.may_act(caller, &scope, app.bundle_id.as_deref())?;
        let computer = self.computer.computer()?;
        let all = computer.windows(WindowScope::All).map_err(sys_error)?;
        // Its windows of the normal layer: the desktop the Finder draws is not one to close.
        let windows: Vec<_> = all
            .into_iter()
            .filter(|w| w.pid == app.pid && w.layer == 0)
            .collect();
        let name = &app.name;
        let cannot = format!("{name} can't be quit: a Mac keeps it running");
        if windows.is_empty() {
            let none = format!("{cannot}, and none of its windows is open to close");
            return Err(error(ErrorCode::Unsupported, none));
        }
        if agent_of(caller).is_none() && params.invocation_id.is_none() {
            let offer = format!("{cannot}. Close its windows instead");
            return Err(error(ErrorCode::Unsupported, offer));
        }
        let titles: Vec<String> = windows
            .iter()
            .map(|w| w.title.clone().filter(|t| !t.trim().is_empty()))
            .map(|t| t.unwrap_or_else(|| name.clone()))
            .collect();
        let said = plan_words::instead(self.eris_language(), name, &titles);
        let steps = windows
            .iter()
            .zip(&titles)
            .map(|(w, title)| {
                let close = Action::Window {
                    id: w.id,
                    act: WindowAct::Close,
                };
                (vec![close], Step::Window(WindowAct::Close, title.clone()))
            })
            .collect();
        let ask = Ask {
            app: app.clone(),
            steps,
            scope: params.scope.clone(),
            invocation: params.invocation_id.clone(),
            said: Some(said),
        };
        let (_, _, run_id) = self.plan_through(caller, ask)?;
        let mut closed = 0u32;
        for window in &windows {
            let close = ComputerWindowsActParams {
                window: u64::from(window.id),
                act: ComputerWindowAct::Close,
                frame: None,
                place: None,
                display: None,
                invocation_id: params.invocation_id.clone(),
                scope: params.scope.clone(),
            };
            match self.computer_window_act(caller, close) {
                Ok(_) => closed += 1,
                // The person closed it while the card waited: nothing left to do for it.
                Err(gone) if gone.code == ErrorCode::NotFound => {}
                Err(failed) => return Err(failed),
            }
        }
        json(ComputerDone {
            summary: format!("{cannot}: closed {closed} of its windows instead"),
            events: u64::from(closed),
            app: Some(map::app(app)),
            element: None,
            run_id,
            outcome: None,
            note: None,
        })
    }
}
