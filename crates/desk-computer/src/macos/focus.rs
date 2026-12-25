//! What has the keys, over AXUIElement: the front app's focused window and element, each with its
//! path in the app, and the button Return presses there (ADR 0896).

use objc2_application_services::AXUIElement;
use objc2_core_foundation::{CFRetained, Type};

use super::ax::{
    CHILDREN, answers, attribute, children, external_application, handles, names, read_bare, role,
};
use super::{apps, cf};
use crate::apps::App;
use crate::ax::{Element, MAX_DEPTH};
use crate::{Error, Focus, not_found};

type Handle = CFRetained<AXUIElement>;

/// The path of `element` below `app`: climb `AXParent` and find each step among its parent's
/// children, which come in the message that asks the parent for its own. `None` when the chain does
/// not reach the application within `MAX_DEPTH` steps.
pub(super) fn path_of(element: &AXUIElement, app: &AXUIElement) -> Option<Vec<u32>> {
    let step = names(["AXRole", "AXParent", CHILDREN]);
    let mut path = Vec::new();
    let mut current: Handle = element.retain();
    let mut told = answers(&current, &names(["AXRole", "AXParent"]))?.into_iter();
    for _ in 0..MAX_DEPTH {
        if *current == *app || cf::string(&*told.next()??)? == "AXApplication" {
            path.reverse();
            return Some(path);
        }
        let parent = told.next()??.downcast::<AXUIElement>().ok()?;
        let up = answers(&parent, &step)?;
        let beside = handles(up.get(2)?.clone()?);
        let index = beside.iter().position(|c| **c == *current)?;
        path.push(u32::try_from(index).ok()?);
        (current, told) = (parent, up.into_iter());
    }
    None
}

/// The element that the attribute `name` of `of` names.
fn linked(of: &AXUIElement, name: &str) -> Option<Handle> {
    attribute(of, name).ok()?.downcast::<AXUIElement>().ok()
}

/// What `element` is, with its path below `app`.
fn placed(element: &AXUIElement, app: &AXUIElement) -> Option<Element> {
    let path = path_of(element, app)?;
    let mut element = read_bare(element);
    element.path = path;
    Some(element)
}

pub(super) fn focused() -> Result<Focus, Error> {
    apps::front()
        .map(focus_of)
        .ok_or_else(|| not_found("no app is frontmost"))
}

fn focus_of(app: App) -> Focus {
    // The frontmost app is known from NSWorkspace even without its AX elements.
    let root = external_application(app.pid);
    let focused = |name| {
        let root = root.as_deref()?;
        placed(&*linked(root, name)?, root)
    };
    Focus {
        window: focused("AXFocusedWindow"),
        element: focused("AXFocusedUIElement"),
        app,
    }
}

/// The button the window with the keys of `pid` has ready for Return. While a sheet hangs from it
/// the keys are the sheet's.
pub(super) fn default_button(pid: i32) -> Option<Element> {
    let app = external_application(pid)?;
    let window = linked(&app, "AXFocusedWindow")?;
    let sheet = children(&window)
        .into_iter()
        .rev()
        .find(|child| role(child).is_ok_and(|role| role == "AXSheet"));
    let button = linked(sheet.as_deref().unwrap_or(&window), "AXDefaultButton")?;
    placed(&button, &app)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_focus_keeps_the_app_without_entering_its_ui() {
        let app = App {
            pid: i32::try_from(std::process::id()).unwrap(),
            name: "Test".into(),
            bundle_id: None,
            path: None,
            active: true,
            hidden: false,
            regular: true,
        };
        let focus = focus_of(app.clone());
        assert_eq!(focus.app, app);
        assert_eq!(focus.window, None);
        assert_eq!(focus.element, None);
        assert_eq!(default_button(app.pid), None);
        assert!(super::super::front::front(app.pid).unwrap().is_empty());
    }
}
