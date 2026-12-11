//! Acting on UI Automation elements (patterns for the AX actions, the value and the focus), and
//! where the focus is, with the path to it.
#![allow(unsafe_code)]

use ::windows::Win32::UI::Accessibility::{
    IUIAutomationElement, IUIAutomationExpandCollapsePattern, IUIAutomationInvokePattern,
    IUIAutomationLegacyIAccessiblePattern, IUIAutomationRangeValuePattern,
    IUIAutomationSelectionItemPattern, IUIAutomationTogglePattern, IUIAutomationValuePattern,
    UIA_ExpandCollapsePatternId, UIA_InvokePatternId, UIA_LegacyIAccessiblePatternId,
    UIA_RangeValuePatternId, UIA_SelectionItemPatternId, UIA_TogglePatternId, UIA_ValuePatternId,
};
use ::windows::Win32::UI::WindowsAndMessaging::{GA_ROOT, GetAncestor, GetForegroundWindow};
use ::windows::core::BSTR;

use super::uia::{Handle, Live, failure, has_value, read, resolve};
use super::{apps, process};
use crate::ax::{AxAction, Element, ElementRef, MAX_DEPTH, Setting, Source};
use crate::{Error, Focus, invalid, not_found};

/// The UI Automation element `target` names; the app itself is not one.
fn element(target: &ElementRef, what: &str) -> Result<(Live, IUIAutomationElement), Error> {
    match resolve(target, what)? {
        (live, Handle::Element(element)) => Ok((live, element)),
        (_, Handle::App(_)) => Err(invalid(format!(
            "{what}: {} is the app, which UI Automation cannot act on; act on one of its windows",
            target.describe()
        ))),
    }
}

/// Re-read `element` at `path`, or keep `before` when it went away (a closed menu item).
fn after(live: &Live, element: &IUIAutomationElement, path: &[u32], before: &Element) -> Element {
    live.refreshed(element)
        .map(|fresh| {
            let mut fresh = read(&fresh);
            fresh.path = path.to_vec();
            fresh
        })
        .unwrap_or_else(|| before.clone())
}

pub(super) fn perform(target: &ElementRef, action: AxAction) -> Result<Element, Error> {
    let what = format!("{} on {}", action.name(), target.describe());
    let (_live, element) = element(target, &what)?;
    let mut before = read(&element);
    before.path = target.path.clone();
    if !before
        .actions
        .iter()
        .any(|offered| offered == action.name())
    {
        return Err(invalid(format!(
            "{what}: it offers {}",
            if before.actions.is_empty() {
                "no action".to_owned()
            } else {
                before.actions.join(", ")
            }
        )));
    }
    let fail = |e| failure(e, &what);
    // SAFETY: each pattern is asked of a live element that listed it, then called once.
    unsafe {
        match action {
            AxAction::Press => {
                if let Ok(invoke) =
                    element.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId)
                {
                    invoke.Invoke().map_err(fail)?;
                } else if let Ok(toggle) =
                    element.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId)
                {
                    toggle.Toggle().map_err(fail)?;
                } else {
                    element
                        .GetCurrentPatternAs::<IUIAutomationLegacyIAccessiblePattern>(
                            UIA_LegacyIAccessiblePatternId,
                        )
                        .and_then(|legacy| legacy.DoDefaultAction())
                        .map_err(fail)?;
                }
            }
            AxAction::Pick => element
                .GetCurrentPatternAs::<IUIAutomationSelectionItemPattern>(
                    UIA_SelectionItemPatternId,
                )
                .and_then(|item| item.Select())
                .map_err(fail)?,
            AxAction::ShowMenu => element
                .GetCurrentPatternAs::<IUIAutomationExpandCollapsePattern>(
                    UIA_ExpandCollapsePatternId,
                )
                .and_then(|menu| menu.Expand())
                .map_err(fail)?,
            AxAction::Increment | AxAction::Decrement => {
                let range = element
                    .GetCurrentPatternAs::<IUIAutomationRangeValuePattern>(UIA_RangeValuePatternId)
                    .map_err(fail)?;
                let (value, min, max) = (
                    range.CurrentValue().map_err(fail)?,
                    range.CurrentMinimum().map_err(fail)?,
                    range.CurrentMaximum().map_err(fail)?,
                );
                let mut step = range.CurrentSmallChange().unwrap_or(0.0);
                if step.is_nan() || step <= 0.0 {
                    step = ((max - min) / 100.0).max(1.0);
                }
                let sign = if action == AxAction::Increment {
                    1.0
                } else {
                    -1.0
                };
                range
                    .SetValue((value + sign * step).clamp(min, max))
                    .map_err(fail)?;
            }
            AxAction::Raise => {
                element.SetFocus().map_err(fail)?;
                if let Ok(hwnd) = element.CurrentNativeWindowHandle()
                    && !hwnd.is_invalid()
                {
                    apps::bring_forward(hwnd)?;
                }
            }
            // Never offered on Windows, so the check above already answered.
            AxAction::Confirm | AxAction::Cancel => {
                return Err(invalid(format!("{what}: press return or escape instead")));
            }
        }
    }
    Ok(before)
}

pub(super) fn set(target: &ElementRef, setting: &Setting) -> Result<Element, Error> {
    let what = format!("setting {} of {}", setting.attribute(), target.describe());
    let (live, element) = element(target, &what)?;
    let mut before = read(&element);
    before.path = target.path.clone();
    let fail = |e| failure(e, &what);
    // SAFETY: the value pattern of a live element that lists it, and its focus.
    unsafe {
        match setting {
            Setting::Value(text) => {
                if !has_value(&element) {
                    return Err(invalid(format!("{what}: it holds no value to set")));
                }
                let value = element
                    .GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId)
                    .map_err(fail)?;
                if value.CurrentIsReadOnly().map_err(fail)?.as_bool() {
                    return Err(invalid(format!("{what}: the app does not let it be set")));
                }
                value.SetValue(&BSTR::from(text.as_str())).map_err(fail)?;
            }
            Setting::Focused(true) => element.SetFocus().map_err(fail)?,
            Setting::Focused(false) => {
                return Err(invalid(format!(
                    "{what}: Windows cannot take the focus off an element; focus another"
                )));
            }
        }
    }
    Ok(after(&live, &element, &target.path, &before))
}

/// The path of `element` below its app: climb to the desktop, then find each step among its
/// parent's children (the top-level window among the app's windows).
fn path_of(live: &mut Live, element: &IUIAutomationElement, pid: i32) -> Option<Vec<u32>> {
    // SAFETY: the control view's walker and the desktop element, compared by identity.
    unsafe {
        let walker = live.automation.ControlViewWalker().ok()?;
        let root = live.automation.GetRootElement().ok()?;
        let mut path = Vec::new();
        let mut current = element.clone();
        for _ in 0..MAX_DEPTH {
            let parent = walker.GetParentElement(&current).ok()?;
            let at_top = live
                .automation
                .CompareElements(&parent, &root)
                .ok()?
                .as_bool();
            let siblings = if at_top {
                live.windows_of(pid)
            } else {
                live.children_of(&parent)
            };
            let index = siblings.iter().position(|sibling| {
                live.automation
                    .CompareElements(sibling, &current)
                    .is_ok_and(|same| same.as_bool())
            })?;
            path.push(u32::try_from(index).ok()?);
            if at_top {
                path.reverse();
                return Some(path);
            }
            current = parent;
        }
        None
    }
}

/// `element` read, with its path below `pid`'s app.
fn located(live: &mut Live, element: IUIAutomationElement, pid: i32) -> Option<Element> {
    let path = path_of(live, &element, pid)?;
    let fresh = live.refreshed(&element)?;
    let mut read = live.element(&Handle::Element(fresh));
    read.path = path;
    Some(read)
}

pub(super) fn focused() -> Result<Focus, Error> {
    // SAFETY: plain window queries.
    let window = unsafe { GetAncestor(GetForegroundWindow(), GA_ROOT) };
    if window.is_invalid() {
        return Err(not_found("no app is in front"));
    }
    let pid = process::of_window(window);
    let app = apps::describe(pid)?;
    // An app above the desk's level shows nothing to UI Automation: its focus stays unknown.
    if process::may_drive(pid, "reading the focus").is_err() {
        return Ok(Focus {
            app,
            window: None,
            element: None,
        });
    }
    let mut live = Live::new()?;
    // SAFETY: the foreground window and the focused element, both live a moment ago.
    let (top, focus) = unsafe {
        (
            live.automation.ElementFromHandle(window).ok(),
            live.automation.GetFocusedElement().ok(),
        )
    };
    let focus = focus.filter(|element| unsafe { element.CurrentProcessId() }.ok() == Some(pid));
    Ok(Focus {
        window: top.and_then(|top| located(&mut live, top, pid)),
        element: focus.and_then(|focus| located(&mut live, focus, pid)),
        app,
    })
}
