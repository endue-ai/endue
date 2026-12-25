//! A `FakeComputer`'s apps: which one is in front, and how one starts and comes forward.

use super::{FakeComputer, State};
use crate::apps::{App, AppOp, Launch};
use crate::open::Opener;
use crate::{Error, ErrorCode, not_found};

impl FakeComputer {
    /// The apps that open web pages, by bundle id, the computer's default one first; they must run or
    /// be installed to open one. Without this the fake answers `unsupported`, as Linux does.
    pub fn with_browsers(self, bundle_ids: &[&str]) -> Self {
        self.state().browsers = bundle_ids.iter().map(|id| (*id).to_owned()).collect();
        self
    }
}

pub(super) fn frontmost(state: &State) -> Option<&App> {
    state
        .apps
        .iter()
        .find(|app| app.active)
        .or(state.apps.first())
}

pub(super) fn bring_forward(apps: &mut [App], pid: i32) -> Option<App> {
    for app in apps.iter_mut() {
        app.active = app.pid == pid;
        if app.active {
            app.hidden = false;
        }
    }
    apps.iter().find(|app| app.pid == pid).cloned()
}

/// Do `op` to the running app `pid`; answers it as it was asked.
pub(super) fn act(state: &mut State, pid: i32, op: AppOp) -> Result<App, Error> {
    let missing = || not_found(format!("no app runs with pid {pid}"));
    let at = state.apps.iter().position(|app| app.pid == pid);
    let index = at.ok_or_else(missing)?;
    match op {
        AppOp::Activate => bring_forward(&mut state.apps, pid).ok_or_else(missing),
        AppOp::Hide => {
            let app = &mut state.apps[index];
            app.hidden = true;
            app.active = false;
            Ok(app.clone())
        }
        AppOp::Quit | AppOp::ForceQuit => Ok(state.apps.remove(index)),
    }
}

/// The app `bundle`, running or installed, as what opens something.
pub(super) fn known(state: &State, bundle: &str) -> Result<Opener, Error> {
    let mut known = state.apps.iter().chain(state.installed.iter());
    known
        .find(|app| app.bundle_id.as_deref() == Some(bundle))
        .map(|app| Opener {
            name: app.name.clone(),
            bundle_id: bundle.to_owned(),
            path: app.path.clone(),
        })
        .ok_or_else(|| not_found(format!("no app {bundle} is installed")))
}

/// The browser that would open a page: the one asked for, or the default one.
pub(super) fn browser(state: &State, app: Option<&str>) -> Result<Opener, Error> {
    let Some(default) = state.browsers.first() else {
        return Err(Error::new(
            ErrorCode::Unsupported,
            "this computer hands no page to a browser",
        ));
    };
    let found = known(state, app.unwrap_or(default))?;
    match state.browsers.contains(&found.bundle_id) {
        true => Ok(found),
        false => Err(not_found(format!("{found} opens no web pages"))),
    }
}

/// Bring the app `launch` names forward, starting it from the installed ones when it is not running.
pub(super) fn start(state: &mut State, launch: &Launch) -> Result<App, Error> {
    let names = |app: &App| match launch {
        Launch::BundleId(id) => app.bundle_id.as_deref() == Some(id),
        Launch::Path(path) => app.path.as_deref() == Some(path),
    };
    if let Some(pid) = state.apps.iter().find(|app| names(app)).map(|app| app.pid) {
        return bring_forward(&mut state.apps, pid).ok_or_else(|| not_found("gone"));
    }
    let mut app = state
        .installed
        .iter()
        .find(|app| names(app))
        .cloned()
        .ok_or_else(|| not_found(format!("no app {launch} is installed")))?;
    app.pid = state.next_pid;
    state.next_pid += 1;
    state.apps.push(app.clone());
    bring_forward(&mut state.apps, app.pid).ok_or_else(|| not_found("gone"))
}
