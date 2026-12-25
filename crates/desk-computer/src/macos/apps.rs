//! Apps through NSWorkspace and NSRunningApplication. None of this needs a TCC permission.

use std::sync::mpsc;
use std::time::Duration;

use block2::RcBlock;
use objc2::rc::{Retained, autoreleasepool};
use objc2_app_kit::{
    NSApplicationActivationPolicy, NSRunningApplication, NSWorkspace, NSWorkspaceOpenConfiguration,
};
use objc2_foundation::{NSError, NSString, NSURL};

use super::{forward, screen};
use crate::apps::{App, AppOp, Launch, check_app_folder};
use crate::screen::WindowScope;
use crate::unseen::unseen;
use crate::{Error, ErrorCode, not_found};

/// How long an app may take to launch.
const LAUNCH_WAIT: Duration = Duration::from_secs(30);

pub(super) fn describe(app: &NSRunningApplication) -> App {
    App {
        pid: app.processIdentifier(),
        name: app
            .localizedName()
            .map(|n| n.to_string())
            .unwrap_or_default(),
        bundle_id: app.bundleIdentifier().map(|id| id.to_string()),
        path: app
            .bundleURL()
            .and_then(|url| url.path())
            .map(|p| p.to_string()),
        active: app.isActive(),
        hidden: app.isHidden(),
        regular: ordinary(app),
    }
}

fn runs(app: &NSRunningApplication) -> bool {
    !app.isTerminated() && app.processIdentifier() > 0
}

fn ordinary(app: &NSRunningApplication) -> bool {
    app.activationPolicy() == NSApplicationActivationPolicy::Regular
}

pub(super) fn running() -> Vec<App> {
    let front = passed_on().map(|app| app.pid);
    autoreleasepool(|_| {
        NSWorkspace::sharedWorkspace()
            .runningApplications()
            .iter()
            .filter(|app| runs(app))
            .map(|app| describe(&app))
            .map(|app| App {
                active: front.map_or(app.active, |front| front == app.pid),
                ..app
            })
            .collect()
    })
}

/// The app that has the keys, whatever it shows: what the system calls the frontmost one.
fn keyed() -> Option<Retained<NSRunningApplication>> {
    let front = NSWorkspace::sharedWorkspace().frontmostApplication();
    front.filter(|app| runs(app))
}

/// Its pid.
pub(super) fn keyed_pid() -> Option<i32> {
    autoreleasepool(|_| keyed().map(|app| app.processIdentifier()))
}

/// The app the person has in front where the one that has the keys shows them nothing: the one whose menu
/// bar is there (`crate::unseen`).
pub(super) fn passed_on() -> Option<App> {
    autoreleasepool(|_| {
        // Nearly always an ordinary app has them, and nothing more is asked.
        let keyed = keyed().filter(|app| !ordinary(app))?;
        let on_screen = || screen::windows(WindowScope::OnScreen, false);
        if !unseen(&describe(&keyed), on_screen) {
            return None;
        }
        let shown = NSWorkspace::sharedWorkspace().menuBarOwningApplication();
        let shown = shown.filter(|app| runs(app) && ordinary(app))?;
        Some(App {
            active: true,
            ..describe(&shown)
        })
    })
}

/// The app in front of the person, as `running` would describe it, with no other app read.
pub(super) fn front() -> Option<App> {
    let keyed = || autoreleasepool(|_| keyed().map(|app| describe(&app)));
    passed_on().or_else(keyed)
}

/// The app that runs with `pid`.
pub(super) fn of(pid: i32) -> Result<Retained<NSRunningApplication>, Error> {
    NSRunningApplication::runningApplicationWithProcessIdentifier(pid)
        .filter(|app| !app.isTerminated())
        .ok_or_else(|| not_found(format!("no app runs with pid {pid}")))
}

/// The app's bundle URL, or `not_found`. Whether named by path or resolved from its bundle id, the
/// bundle must lie in the system's application folders once its links are followed (ADR 0694): a
/// link in `/Applications` to a bundle elsewhere, or a bundle id Launch Services found in a
/// download, is refused.
fn url(launch: &Launch) -> Result<Retained<NSURL>, Error> {
    let path = match launch {
        Launch::BundleId(id) => NSWorkspace::sharedWorkspace()
            .URLForApplicationWithBundleIdentifier(&NSString::from_str(id))
            .and_then(|url| url.path())
            .map(|p| p.to_string())
            .ok_or_else(|| not_found(format!("no app {id} is installed")))?,
        Launch::Path(path) => path.clone(),
    };
    let real = std::fs::canonicalize(&path)
        .ok()
        .filter(|real| real.is_dir())
        .ok_or_else(|| not_found(format!("there is no app at {path}")))?;
    check_app_folder(&real)?;
    Ok(NSURL::fileURLWithPath(&NSString::from_str(
        &real.to_string_lossy(),
    )))
}

/// An NSRunningApplication handed from the completion handler's queue to the waiting thread.
struct Handed(Result<App, Error>);

pub(super) fn launch(launch: &Launch) -> Result<App, Error> {
    forward::opened(|| start(launch, LAUNCH_WAIT))
}

/// Have Launch Services open the app, which starts it or brings it forward when it runs, and wait
/// for that at most `wait`.
pub(super) fn start(launch: &Launch, wait: Duration) -> Result<App, Error> {
    let url = url(launch)?;
    let (sender, receiver) = mpsc::channel::<Handed>();
    let target = launch.to_string();
    let done = RcBlock::new(move |app: *mut NSRunningApplication, error: *mut NSError| {
        // SAFETY: NSWorkspace passes a live running app or nil, and nil or a live error.
        let (app, error) = unsafe { (app.as_ref(), error.as_ref()) };
        let answer = match (app, error) {
            (Some(app), _) => Ok(describe(app)),
            (None, error) => Err(Error::new(
                ErrorCode::IoError,
                format!(
                    "macOS did not launch {target}: {}",
                    error.map_or_else(
                        || "no reason given".to_owned(),
                        |e| e.localizedDescription().to_string()
                    )
                ),
            )),
        };
        let _ = sender.send(Handed(answer));
    });
    let configuration = NSWorkspaceOpenConfiguration::configuration();
    configuration.setActivates(true);
    NSWorkspace::sharedWorkspace().openApplicationAtURL_configuration_completionHandler(
        &url,
        &configuration,
        Some(&*done),
    );
    match receiver.recv_timeout(wait) {
        Ok(Handed(answer)) => answer,
        Err(_) => Err(Error::new(
            ErrorCode::Timeout,
            format!("{launch} did not finish launching in {wait:?}"),
        )),
    }
}

pub(super) fn act(pid: i32, op: AppOp) -> Result<App, Error> {
    let app = of(pid)?;
    let sent = match op {
        AppOp::Activate => return forward::to_front(pid, true),
        AppOp::Hide => app.hide(),
        AppOp::Quit => app.terminate(),
        AppOp::ForceQuit => app.forceTerminate(),
    };
    if !sent {
        return Err(Error::new(
            ErrorCode::IoError,
            format!("macOS refused to {} the app of pid {pid}", op.verb()),
        ));
    }
    Ok(describe(&app))
}
