//! Documents opened in an app through Launch Services (ADR 0477): the default app for a file's
//! type, or the app named by bundle id, then `openURLs:withApplicationAtURL:`. The file was
//! checked to be a document before this is reached, and the app is refused when its role is running
//! what it opens, a terminal or a script runner (ADR 0694).

use std::path::Path;
use std::sync::mpsc;
use std::time::Duration;

use block2::RcBlock;
use objc2::rc::{Retained, autoreleasepool};
use objc2_app_kit::{NSRunningApplication, NSWorkspace, NSWorkspaceOpenConfiguration};
use objc2_foundation::{NSArray, NSBundle, NSError, NSString, NSURL};

use super::apps::describe;
use crate::apps::{App, check_app_folder};
use crate::open::{Open, Opener, check_opener};
use crate::{Error, ErrorCode, not_found};

/// How long an app may take to open a document.
const OPEN_WAIT: Duration = Duration::from_secs(30);

fn file_url(file: &Path) -> Retained<NSURL> {
    NSURL::fileURLWithPath(&NSString::from_str(&file.to_string_lossy()))
}

/// The app at `url`, as an opener.
fn opener_at(url: &NSURL, wanted: Option<&str>) -> Opener {
    let bundle = NSBundle::bundleWithURL(url).and_then(|b| b.bundleIdentifier());
    let name = url
        .URLByDeletingPathExtension()
        .and_then(|u| u.lastPathComponent())
        .map(|n| n.to_string())
        .unwrap_or_default();
    Opener {
        bundle_id: bundle
            .map(|id| id.to_string())
            .or_else(|| wanted.map(str::to_owned))
            .unwrap_or_default(),
        name,
        path: url.path().map(|p| p.to_string()),
    }
}

pub(super) fn opener(file: &Path, app: Option<&str>) -> Result<Opener, Error> {
    autoreleasepool(|_| {
        let workspace = NSWorkspace::sharedWorkspace();
        let url = match app {
            Some(id) => workspace
                .URLForApplicationWithBundleIdentifier(&NSString::from_str(id))
                .ok_or_else(|| not_found(format!("no app {id} is installed")))?,
            None => workspace
                .URLForApplicationToOpenURL(&file_url(file))
                .ok_or_else(|| not_found(format!("no app opens {}", file.display())))?,
        };
        let found = opener_at(&url, app);
        if found.bundle_id.is_empty() {
            return Err(not_found(format!(
                "the app for {} has no bundle id",
                file.display()
            )));
        }
        check_opener(&found)?;
        Ok(found)
    })
}

/// An NSRunningApplication handed from the completion handler's queue to the waiting thread.
struct Handed(Result<App, Error>);

pub(super) fn open(open: &Open) -> Result<App, Error> {
    check_opener(&open.app)?;
    let workspace = NSWorkspace::sharedWorkspace();
    let id = NSString::from_str(&open.app.bundle_id);
    let app_url = workspace
        .URLForApplicationWithBundleIdentifier(&id)
        .ok_or_else(|| not_found(format!("no app {} is installed", open.app.bundle_id)))?;
    // The app that opens it is one the person installed, as a launch's is.
    let real = app_url
        .path()
        .and_then(|p| std::fs::canonicalize(p.to_string()).ok())
        .ok_or_else(|| not_found(format!("no app {} is installed", open.app.bundle_id)))?;
    check_app_folder(&real)?;
    let urls = NSArray::from_retained_slice(&[file_url(&open.file)]);
    let (sender, receiver) = mpsc::channel::<Handed>();
    let what = open.to_string();
    let reason = what.clone();
    let done = RcBlock::new(move |app: *mut NSRunningApplication, error: *mut NSError| {
        // SAFETY: NSWorkspace passes a live running app or nil, and nil or a live error.
        let (app, error) = unsafe { (app.as_ref(), error.as_ref()) };
        let answer = match (app, error) {
            (Some(app), _) => Ok(describe(app)),
            (None, error) => Err(Error::new(
                ErrorCode::IoError,
                format!(
                    "macOS did not {reason}: {}",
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
    workspace.openURLs_withApplicationAtURL_configuration_completionHandler(
        &urls,
        &app_url,
        &configuration,
        Some(&*done),
    );
    match receiver.recv_timeout(OPEN_WAIT) {
        Ok(Handed(answer)) => answer,
        Err(_) => Err(Error::new(
            ErrorCode::Timeout,
            format!("{what} did not finish in {OPEN_WAIT:?}"),
        )),
    }
}
