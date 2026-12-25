//! seen.show (ADR 0852): "take me there". The person asked, so the desk acts for them, through
//! the core's one `Control` like every act on the computer (its stop flag holds it too): the
//! window the moment was in, brought forward while it still shows that title; else its page,
//! opened again in the browser it was seen in (http and https only, `desk_sys::shell::link`); else a
//! window of its app with that title, or the window it was in; else its app, brought forward or
//! started from its bundle id. `not_found` when the moment is gone or nothing of it is left.

use std::sync::Arc;

use desk_bridge::{ErrorCode, SeenShowParams, SeenShowResult, SeenShown};
use desk_computer::apps::{AppOp, Launch};
use desk_computer::screen::{Window, WindowAct, WindowScope};
use desk_computer::{Action, HandsState};
use desk_memory::seen::Moment;

use crate::core_seen::{desk_only, memory_error, web};
use crate::handler::{Answer, Core, error, json, sys_error};

impl Core {
    pub(crate) fn seen_show(&self, caller: &str, params: SeenShowParams) -> Answer {
        desk_only(caller)?;
        let store = self.seen_store()?;
        let moment = store.get(params.id, self.clock.now());
        let moment = moment.map_err(memory_error)?.ok_or_else(|| {
            let gone = format!("nothing seen is kept as {}", params.id);
            error(ErrorCode::NotFound, gone)
        })?;
        let control = self.computer.control()?;
        let computer = Arc::clone(control.computer());
        let windows = computer.windows(WindowScope::All).unwrap_or_default();
        // Nothing it does is input, so it never waits for the person's hands (ADR 0784).
        let still = |_: HandsState| -> Result<(), desk_computer::Error> { Ok(()) };
        let act = |action: Action| crate::computer::run(&control, action, &still);
        let shown = |shown: SeenShown, window: Option<&Window>| {
            json(SeenShowResult {
                shown,
                app: moment.app.clone(),
                window: window.and_then(|w| w.title.clone()),
            })
        };
        if let Some(window) = same_window(&windows, &moment, true) {
            act(raise(window))?;
            return shown(SeenShown::Window, Some(window));
        }
        if let Some(url) = moment.url.as_deref().filter(|url| web(url)) {
            let link = desk_sys::shell::link(url).map_err(sys_error)?;
            // In the browser it was seen in, where it is signed in; else the default one.
            let opened = match moment.bundle.as_deref() {
                Some(browser) => self.opener.open_url_in(&link.url, browser),
                None => self.opener.open_url(&link.url),
            };
            opened.map_err(sys_error)?;
            return shown(SeenShown::Page, None);
        }
        let titled = (windows.iter()).find(|w| {
            ours(w, &moment) && w.layer == 0 && moment.title.is_some() && w.title == moment.title
        });
        if let Some(window) = titled.or_else(|| same_window(&windows, &moment, false)) {
            act(raise(window))?;
            return shown(SeenShown::Window, Some(window));
        }
        let apps = computer.apps().unwrap_or_default();
        let running = (apps.iter()).find(|app| {
            app.pid == moment.pid || (moment.bundle.is_some() && app.bundle_id == moment.bundle)
        });
        let action = match (running, moment.bundle.clone()) {
            (Some(app), _) => Action::App {
                pid: app.pid,
                op: AppOp::Activate,
            },
            (None, Some(bundle)) => Action::Launch(Launch::BundleId(bundle)),
            (None, None) => {
                let gone = format!("{} is no longer open", moment.app);
                return Err(error(ErrorCode::NotFound, gone));
            }
        };
        act(action)?;
        shown(SeenShown::App, None)
    }
}

/// The window the moment was in, when it is still there: with the title it had, when `titled`.
fn same_window<'a>(windows: &'a [Window], moment: &Moment, titled: bool) -> Option<&'a Window> {
    windows.iter().find(|w| {
        Some(w.id) == moment.window
            && w.pid == moment.pid
            && (!titled || moment.title.is_none() || w.title == moment.title)
    })
}

/// A window of the moment's app: its process, or its bundle id once the app started again.
fn ours(window: &Window, moment: &Moment) -> bool {
    window.pid == moment.pid || (moment.bundle.is_some() && window.bundle_id == moment.bundle)
}

fn raise(window: &Window) -> Action {
    Action::Window {
        id: window.id,
        act: WindowAct::Raise,
    }
}
