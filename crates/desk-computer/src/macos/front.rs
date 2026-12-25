//! What an app shows in front, over AXUIElement (ADR 0615): its focused window's title
//! (`AXFocusedWindow` · `AXTitle`), the text selected in its focused element (`AXSelectedText`,
//! never from an `AXSecureTextField`), the document the window holds (`AXDocument`) and the page it
//! shows (the `AXURL` of the web area the focus is in, else of the window's first web area). Each
//! element is asked under a short messaging timeout, so a hung app costs a fraction of a second
//! and answers `timeout`.

use std::collections::VecDeque;

use objc2::runtime::AnyObject;
use objc2_application_services::{AXError, AXUIElement};
use objc2_core_foundation::{CFRetained, CFType, Type};
use objc2_foundation::NSURL;

use super::ax::{attribute, ax_error, children, external_application, role};
use super::cf;
use crate::Error;
use crate::front::Front;

/// How long one message to the app in front may take; a person waits for the turn meanwhile.
const TIMEOUT_SECONDS: f32 = 0.5;
/// How far below the window a page is looked for, and how many elements that may visit.
const DEPTH: usize = 12;
const NODES: usize = 200;
/// How far up from the focus a page is looked for.
const CLIMB: usize = 32;

type Handle = CFRetained<AXUIElement>;

pub(super) fn hurried(element: &AXUIElement) {
    // SAFETY: a live element; the timeout applies to messages sent to it only.
    unsafe { element.set_messaging_timeout(TIMEOUT_SECONDS) };
}

/// The element `name` of `of`; `None` when it has none, an error when the app does not answer.
fn element(of: &AXUIElement, name: &str) -> Result<Option<Handle>, Error> {
    match attribute(of, name) {
        Ok(value) => Ok(value.downcast::<AXUIElement>().ok().inspect(|e| hurried(e))),
        Err(AXError::NoValue | AXError::AttributeUnsupported | AXError::Failure) => Ok(None),
        Err(error) => Err(ax_error(error, "reading the app in front")),
    }
}

fn text(of: &AXUIElement, name: &str) -> Option<String> {
    let value = attribute(of, name).ok()?;
    url_text(&value).filter(|t| !t.trim().is_empty())
}

/// A string as it is; a URL (CFURL, toll-free bridged to NSURL) as its absolute string.
fn url_text(value: &CFType) -> Option<String> {
    if let Some(text) = cf::string(value) {
        return Some(text);
    }
    // SAFETY: every Core Foundation object is an Objective-C object; `downcast_ref` asks the
    // object its class before treating it as an NSURL.
    let object = unsafe { &*(value as *const CFType).cast::<AnyObject>() };
    let url = object.downcast_ref::<NSURL>()?;
    url.absoluteString().map(|s| s.to_string())
}

fn secure(of: &AXUIElement) -> bool {
    ["AXRole", "AXSubrole"]
        .iter()
        .filter_map(|name| attribute(of, name).ok())
        .any(|value| cf::string(&value).as_deref() == Some("AXSecureTextField"))
}

/// The web area the focus is in, else the nearest one below the window.
fn web_area(window: Option<&AXUIElement>, focused: Option<&AXUIElement>) -> Option<Handle> {
    if let Some(focused) = focused {
        let mut current: Handle = focused.retain();
        for _ in 0..CLIMB {
            match role(&current).ok()?.as_str() {
                "AXWebArea" => return Some(current),
                "AXWindow" | "AXApplication" => break,
                _ => {}
            }
            let Some(parent) = attribute(&current, "AXParent")
                .ok()
                .and_then(|p| p.downcast::<AXUIElement>().ok())
            else {
                break;
            };
            current = parent;
        }
    }
    let mut queue: VecDeque<(Handle, usize)> = VecDeque::from([(window?.retain(), 0)]);
    let mut visited = 0;
    while let Some((element, depth)) = queue.pop_front() {
        visited += 1;
        if visited > NODES {
            return None;
        }
        if role(&element).is_ok_and(|r| r == "AXWebArea") {
            return Some(element);
        }
        if depth < DEPTH {
            queue.extend(children(&element).into_iter().map(|c| (c, depth + 1)));
        }
    }
    None
}

pub(super) fn front(pid: i32) -> Result<Front, Error> {
    let Some(app) = external_application(pid) else {
        // MacOs::front can still get the title from the window list.
        return Ok(Front::default());
    };
    hurried(&app);
    let window = element(&app, "AXFocusedWindow")?;
    let focused = element(&app, "AXFocusedUIElement")?;
    let secure = focused.as_deref().is_some_and(secure);
    let selection = match &focused {
        Some(focused) if !secure => text(focused, "AXSelectedText"),
        _ => None,
    };
    let page = web_area(window.as_deref(), focused.as_deref());
    Ok(Front {
        title: window.as_deref().and_then(|w| text(w, "AXTitle")),
        selection,
        url: page.as_deref().and_then(|area| text(area, "AXURL")),
        document: window.as_deref().and_then(|w| text(w, "AXDocument")),
        secure,
    })
}
