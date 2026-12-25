//! Apps built on Chromium keep their page out of accessibility until something asks for it (ADR
//! 0898): an Electron app (Slack, Notion, VS Code) shows its window and nothing in it, and so may a
//! browser. The first look at one asks, once for each run of the app, and waits a moment for the
//! page to come in. Electron has an attribute for it that changes nothing else; a browser is asked
//! the way VoiceOver asks, and only when its page is missing, since that also turns off some of its
//! animations.

use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

use objc2_app_kit::NSRunningApplication;
use objc2_application_services::{AXError, AXUIElement};
use objc2_core_foundation::{CFBoolean, CFString};

use super::apps::describe;
use super::ax::{children, external_application, role};
use crate::pace::{SystemClock, within};

/// Where an Electron app keeps the framework every one of them has.
const ELECTRON: &str = "Contents/Frameworks/Electron Framework.framework";
/// Browsers built on Chromium, by bundle id, lower case.
const BROWSERS: [&str; 11] = [
    "com.google.chrome",
    "com.google.chrome.beta",
    "com.google.chrome.canary",
    "com.microsoft.edgemac",
    "com.brave.browser",
    "com.vivaldi.vivaldi",
    "com.operasoftware.opera",
    "company.thebrowser.browser",
    "company.thebrowser.dia",
    "com.naver.whale",
    "org.chromium.chromium",
];
/// How long a page may take to come in, looked at this often.
const COMING: Duration = Duration::from_millis(1500);
const AGAIN: Duration = Duration::from_millis(100);
/// How deep and how many elements are looked at for the page.
const DEPTH: u32 = 16;
const NODES: usize = 400;
/// How many apps are remembered as asked.
const KEPT: usize = 64;

/// The apps asked already, by pid and path: a pid may be another app's later.
static ASKED: Mutex<Vec<(i32, String)>> = Mutex::new(Vec::new());

/// Whether `pid` at `path` was not asked before; it counts as asked from now on.
fn first(pid: i32, path: &str) -> bool {
    let mut asked = ASKED.lock().unwrap_or_else(|e| e.into_inner());
    if asked.iter().any(|(p, at)| *p == pid && at == path) {
        return false;
    }
    if asked.len() >= KEPT {
        asked.remove(0);
    }
    asked.push((pid, path.to_owned()));
    true
}

/// Whether the app shows a page with something in it: `None` when it has no page at all.
fn page(app: &AXUIElement) -> Option<bool> {
    let mut left = NODES;
    let mut level: Vec<_> = children(app);
    for _ in 0..DEPTH {
        let mut below = Vec::new();
        for element in &level {
            left = left.checked_sub(1)?;
            if role(element).is_ok_and(|role| role == "AXWebArea") {
                return Some(!children(element).is_empty());
            }
            below.extend(children(element));
        }
        if below.is_empty() {
            return None;
        }
        level = below;
    }
    None
}

/// Ask the app of `pid` for its page, if it is one that waits to be asked and was not yet.
pub(super) fn wake(pid: i32) {
    let Some(app) = NSRunningApplication::runningApplicationWithProcessIdentifier(pid) else {
        return;
    };
    let app = describe(&app);
    let path = app.path.unwrap_or_default();
    let electron = !path.is_empty() && Path::new(&path).join(ELECTRON).is_dir();
    let id = app.bundle_id.unwrap_or_default().to_lowercase();
    if !(electron || BROWSERS.contains(&id.as_str())) || !first(pid, &path) {
        return;
    }
    let Some(element) = external_application(pid) else {
        return;
    };
    if page(&element) == Some(true) {
        return;
    }
    let ask = if electron {
        "AXManualAccessibility"
    } else {
        "AXEnhancedUserInterface"
    };
    // SAFETY: a live application element, an attribute name and a boolean.
    let asked =
        unsafe { element.set_attribute_value(&CFString::from_str(ask), CFBoolean::new(true)) };
    // An Electron app from before the middle of 2023 answers that it has no such attribute, and
    // shows its page all the same (electron/electron#38102): only an app that cannot be asked ends
    // the wait.
    if matches!(
        asked,
        AXError::InvalidUIElement | AXError::CannotComplete | AXError::APIDisabled
    ) {
        return;
    }
    let mut here = || page(&element) == Some(true);
    within(&SystemClock::new(), COMING, AGAIN, &mut here);
}
