//! How an app is asked to the front on macOS, and whether it came (`crate::forward`). What
//! NSWorkspace says is in front is as of the last turn of this process's main run loop, which the
//! desk's always takes; a program that has none is told by the app itself.

use std::time::Duration;

use objc2::rc::Retained;
use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication};
use objc2_application_services::AXUIElement;
use objc2_core_foundation::{CFBoolean, CFRetained};

use super::front::hurried;
use super::{apps, ax, tcc, windows};
use crate::apps::{App, Launch};
use crate::forward::{Called, Way, bring, settle};
use crate::pace::SystemClock;
use crate::{Error, ErrorCode};

/// True for the app in front; setting it brings the app there, from behind as well.
const FRONTMOST: &str = "AXFrontmost";
/// How long Launch Services may take to bring forward an app that runs.
const OPEN_WAIT: Duration = Duration::from_secs(5);

struct Running {
    app: Retained<NSRunningApplication>,
    pid: i32,
    /// All its windows are to come, not the one ahead of its others alone.
    all: bool,
    /// The app to Accessibility, with the grant.
    element: Option<CFRetained<AXUIElement>>,
}

impl Running {
    fn of(pid: i32, all: bool) -> Result<Self, Error> {
        let element = tcc::accessibility(false)
            .then(|| ax::external_application(pid))
            .flatten()
            .inspect(|element| hurried(element));
        Ok(Self {
            app: apps::of(pid)?,
            pid,
            all,
            element,
        })
    }
}

impl Called for Running {
    fn ask(&self, way: Way) -> bool {
        match way {
            Way::Activate => {
                #[allow(deprecated)]
                let mut options = NSApplicationActivationOptions::ActivateIgnoringOtherApps;
                if self.all {
                    options |= NSApplicationActivationOptions::ActivateAllWindows;
                }
                self.app.activateWithOptions(options)
            }
            Way::Frontmost => self.element.as_ref().is_some_and(|app| {
                match windows::set(app, FRONTMOST, CFBoolean::new(true)) {
                    Ok(()) => true,
                    // An app too busy to answer in time still has the ask before it.
                    Err(e) => e.code == ErrorCode::Timeout,
                }
            }),
            // Never an app that has ended meanwhile: that would start it again.
            Way::Open => apps::describe(&self.app)
                .path
                .filter(|_| !self.app.isTerminated())
                .is_some_and(|path| apps::start(&Launch::Path(path), OPEN_WAIT).is_ok()),
        }
    }

    fn in_front(&self) -> bool {
        apps::keyed_pid() == Some(self.pid)
    }

    fn says_so(&self) -> bool {
        let app = self.element.as_ref();
        app.is_some_and(|app| windows::flag(app, FRONTMOST))
    }
}

/// Bring the app of `pid` to the front, with `all` its windows or with the one ahead of its others
/// alone where the way that brings it can do that.
pub(super) fn to_front(pid: i32, all: bool) -> Result<App, Error> {
    let running = Running::of(pid, all)?;
    running.app.unhide();
    let here = NSRunningApplication::currentApplication().isActive();
    let heeded = here || !objc2::available!(macos = 14.0);
    if !bring(&running, heeded, &SystemClock::new()) {
        return Err(Error::new(
            ErrorCode::IoError,
            format!("macOS did not bring the app of pid {pid} to the front"),
        ));
    }
    Ok(App {
        active: true,
        hidden: false,
        ..apps::describe(&running.app)
    })
}

/// Have the keys with the app the person has in front. One that shows nothing may hold them, and Universal
/// Control hands what is typed to another device.
pub(super) fn keys_to_front() -> Result<(), Error> {
    match apps::passed_on() {
        Some(app) => to_front(app.pid, false).map(drop),
        None => Ok(()),
    }
}

/// The app that `open` opened, and in front: one opened from behind may stay there. It is not
/// brought before an app the person went to meanwhile.
pub(super) fn opened(open: impl FnOnce() -> Result<App, Error>) -> Result<App, Error> {
    let before = apps::keyed_pid();
    let app = open()?;
    if !app.regular {
        // An app of the menu bar alone has nothing to show in front.
        return Ok(app);
    }
    let Ok(running) = Running::of(app.pid, true) else {
        return Ok(app);
    };
    let moved_on = || apps::keyed_pid() != before;
    let active = settle(&running, &moved_on, &SystemClock::new());
    Ok(App { active, ..app })
}
