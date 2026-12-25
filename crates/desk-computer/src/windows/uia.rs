//! The accessibility tree over UI Automation's control view, walked with the shared walker.
//!
//! UI Automation has no element for an application, so the driver makes one: the element of a pid
//! (the empty path) is `AXApplication`, and its children are the pid's top-level windows under the
//! desktop, in UI Automation's order. Below them a path is control-view child indexes. Each child
//! list comes back in one cross-process call with every attribute a walk reads cached on it.
#![allow(unsafe_code)]

use ::windows::Win32::Foundation::RECT;
use ::windows::Win32::System::Variant::{VARIANT, VT_BOOL, VT_BSTR, VT_I4, VT_R8, VariantClear};
use ::windows::Win32::UI::Accessibility::{
    IUIAutomation, IUIAutomationCacheRequest, IUIAutomationCondition, IUIAutomationElement,
    IUIAutomationElementArray, TreeScope_Children, UIA_AutomationIdPropertyId,
    UIA_BoundingRectanglePropertyId, UIA_ControlTypePropertyId,
    UIA_ExpandCollapseExpandCollapseStatePropertyId, UIA_HasKeyboardFocusPropertyId,
    UIA_HelpTextPropertyId, UIA_IsEnabledPropertyId,
    UIA_IsExpandCollapsePatternAvailablePropertyId, UIA_IsInvokePatternAvailablePropertyId,
    UIA_IsLegacyIAccessiblePatternAvailablePropertyId, UIA_IsRangeValuePatternAvailablePropertyId,
    UIA_IsSelectionItemPatternAvailablePropertyId, UIA_IsTogglePatternAvailablePropertyId,
    UIA_IsValuePatternAvailablePropertyId, UIA_IsWindowPatternAvailablePropertyId,
    UIA_LegacyIAccessibleDefaultActionPropertyId, UIA_NamePropertyId,
    UIA_NativeWindowHandlePropertyId, UIA_PROPERTY_ID, UIA_ProcessIdPropertyId,
    UIA_RangeValueValuePropertyId, UIA_SelectionItemIsSelectedPropertyId,
    UIA_ToggleToggleStatePropertyId, UIA_ValueValuePropertyId,
};

use super::roles::{self, Patterns};
use super::{process, session};
use crate::ax::{self as tree, Budget, Element, ElementRef, Query, Source, Tree, clip};
use crate::{Error, Rect, not_found};

/// What every element read asks for, cached with each child list.
const PROPERTIES: [UIA_PROPERTY_ID; 22] = [
    UIA_ControlTypePropertyId,
    UIA_NamePropertyId,
    UIA_HelpTextPropertyId,
    UIA_BoundingRectanglePropertyId,
    UIA_IsEnabledPropertyId,
    UIA_HasKeyboardFocusPropertyId,
    UIA_ProcessIdPropertyId,
    UIA_NativeWindowHandlePropertyId,
    UIA_ValueValuePropertyId,
    UIA_RangeValueValuePropertyId,
    UIA_ToggleToggleStatePropertyId,
    UIA_LegacyIAccessibleDefaultActionPropertyId,
    UIA_IsInvokePatternAvailablePropertyId,
    UIA_IsTogglePatternAvailablePropertyId,
    UIA_IsSelectionItemPatternAvailablePropertyId,
    UIA_IsExpandCollapsePatternAvailablePropertyId,
    UIA_IsRangeValuePatternAvailablePropertyId,
    UIA_IsWindowPatternAvailablePropertyId,
    UIA_IsLegacyIAccessiblePatternAvailablePropertyId,
    UIA_AutomationIdPropertyId,
    UIA_SelectionItemIsSelectedPropertyId,
    UIA_ExpandCollapseExpandCollapseStatePropertyId,
];

/// `ExpandCollapseState_Expanded`, as its property answers it.
const EXPANDED: i32 = 1;

/// A failed UI Automation call as the bridge's error.
pub(super) fn failure(error: ::windows::core::Error, what: &str) -> Error {
    Error::new(
        roles::code(error.code().0),
        format!("{what}: UI Automation answered {}", error.message()),
    )
}

/// A cached property's value, read and cleared.
enum Value {
    Text(String),
    Flag(bool),
    Int(i32),
    Real(f64),
    Empty,
}

fn cached(element: &IUIAutomationElement, id: UIA_PROPERTY_ID) -> Value {
    // SAFETY: a cached read; the VARIANT is ours, read by its tag and cleared once.
    unsafe {
        let Ok(mut variant) = element.GetCachedPropertyValue(id) else {
            return Value::Empty;
        };
        let inner = &variant.Anonymous.Anonymous;
        let value = match inner.vt {
            VT_BSTR => Value::Text(inner.Anonymous.bstrVal.to_string()),
            VT_BOOL => Value::Flag(inner.Anonymous.boolVal.as_bool()),
            VT_I4 => Value::Int(inner.Anonymous.lVal),
            VT_R8 => Value::Real(inner.Anonymous.dblVal),
            _ => Value::Empty,
        };
        let _ = VariantClear(&mut variant as *mut VARIANT);
        value
    }
}

fn text(element: &IUIAutomationElement, id: UIA_PROPERTY_ID) -> Option<String> {
    match cached(element, id) {
        Value::Text(text) if !text.is_empty() => Some(clip(text)),
        _ => None,
    }
}

fn flag(element: &IUIAutomationElement, id: UIA_PROPERTY_ID) -> bool {
    matches!(cached(element, id), Value::Flag(true))
}

fn int(element: &IUIAutomationElement, id: UIA_PROPERTY_ID) -> Option<i32> {
    match cached(element, id) {
        Value::Int(n) => Some(n),
        _ => None,
    }
}

/// One element's attributes, from its cache.
pub(super) fn read(element: &IUIAutomationElement) -> Element {
    let control_type = int(element, UIA_ControlTypePropertyId).unwrap_or(0);
    let (role, subrole) = roles::role(control_type);
    // SAFETY: a cached read of a RECT.
    let frame = unsafe { element.CachedBoundingRectangle() }
        .ok()
        .map(|r: RECT| super::screen::rect(r))
        .filter(|r: &Rect| r.width > 0.0 && r.height > 0.0);
    let toggle = int(element, UIA_ToggleToggleStatePropertyId);
    let value = text(element, UIA_ValueValuePropertyId)
        .or_else(|| match cached(element, UIA_RangeValueValuePropertyId) {
            Value::Real(n) => Some(n.to_string()),
            _ => None,
        })
        .or_else(|| {
            flag(element, UIA_IsTogglePatternAvailablePropertyId)
                .then(|| toggle.map(|state| state.to_string()))
                .flatten()
        });
    let patterns = Patterns {
        invoke: flag(element, UIA_IsInvokePatternAvailablePropertyId),
        toggle: flag(element, UIA_IsTogglePatternAvailablePropertyId),
        selection_item: flag(element, UIA_IsSelectionItemPatternAvailablePropertyId),
        expand_collapse: flag(element, UIA_IsExpandCollapsePatternAvailablePropertyId),
        range_value: flag(element, UIA_IsRangeValuePatternAvailablePropertyId),
        window: flag(element, UIA_IsWindowPatternAvailablePropertyId),
        default_action: flag(element, UIA_IsLegacyIAccessiblePatternAvailablePropertyId)
            && text(element, UIA_LegacyIAccessibleDefaultActionPropertyId).is_some(),
    };
    Element {
        path: Vec::new(),
        role: role.to_owned(),
        subrole: subrole.map(str::to_owned),
        title: text(element, UIA_NamePropertyId),
        value,
        description: text(element, UIA_HelpTextPropertyId),
        frame,
        enabled: !matches!(cached(element, UIA_IsEnabledPropertyId), Value::Flag(false)),
        focused: flag(element, UIA_HasKeyboardFocusPropertyId),
        selected: patterns
            .selection_item
            .then(|| flag(element, UIA_SelectionItemIsSelectedPropertyId)),
        expanded: patterns
            .expand_collapse
            .then(|| int(element, UIA_ExpandCollapseExpandCollapseStatePropertyId))
            .flatten()
            .map(|state| state == EXPANDED),
        identifier: text(element, UIA_AutomationIdPropertyId),
        actions: patterns.actions(),
        ..Element::default()
    }
}

/// Whether the element supports a value pattern, by its cache.
pub(super) fn has_value(element: &IUIAutomationElement) -> bool {
    flag(element, UIA_IsValuePatternAvailablePropertyId)
}

/// An element of the walk: an app (made up) or a UI Automation element.
#[derive(Clone)]
pub(super) enum Handle {
    App(i32),
    Element(IUIAutomationElement),
}

/// The live control view as a walk source.
pub(super) struct Live {
    pub(super) automation: IUIAutomation,
    pub(super) cache: IUIAutomationCacheRequest,
    view: IUIAutomationCondition,
}

fn elements(array: Option<IUIAutomationElementArray>) -> Vec<IUIAutomationElement> {
    let Some(array) = array else {
        return Vec::new();
    };
    // SAFETY: reads of an array UI Automation handed over.
    unsafe {
        let length = array.Length().unwrap_or(0).max(0);
        (0..length)
            .filter_map(|i| array.GetElement(i).ok())
            .collect()
    }
}

impl Live {
    pub(super) fn new() -> Result<Self, Error> {
        let automation = session::automation()?;
        let what = "starting a walk";
        // SAFETY: a fresh cache request filled with property ids, and the control view's filter.
        unsafe {
            let cache = automation
                .CreateCacheRequest()
                .map_err(|e| failure(e, what))?;
            for id in PROPERTIES {
                cache.AddProperty(id).map_err(|e| failure(e, what))?;
            }
            let view = automation
                .ControlViewCondition()
                .map_err(|e| failure(e, what))?;
            cache.SetTreeFilter(&view).map_err(|e| failure(e, what))?;
            Ok(Self {
                automation,
                cache,
                view,
            })
        }
    }

    /// The control-view children of `element`, each with its attributes cached.
    pub(super) fn children_of(&self, element: &IUIAutomationElement) -> Vec<IUIAutomationElement> {
        // SAFETY: one call with a live condition and cache request.
        elements(
            unsafe { element.FindAllBuildCache(TreeScope_Children, &self.view, &self.cache) }.ok(),
        )
    }

    /// The top-level windows of `pid`, in the desktop's order.
    pub(super) fn windows_of(&self, pid: i32) -> Vec<IUIAutomationElement> {
        // SAFETY: the desktop's root element.
        let Ok(root) = (unsafe { self.automation.GetRootElement() }) else {
            return Vec::new();
        };
        self.children_of(&root)
            .into_iter()
            .filter(|window| int(window, UIA_ProcessIdPropertyId) == Some(pid))
            .collect()
    }

    /// `element` again, with its attributes cached now.
    pub(super) fn refreshed(&self, element: &IUIAutomationElement) -> Option<IUIAutomationElement> {
        // SAFETY: a live element and cache request.
        unsafe { element.BuildUpdatedCache(&self.cache) }.ok()
    }
}

impl Source for Live {
    type Handle = Handle;

    fn children(&mut self, of: &Handle) -> Vec<Handle> {
        let found = match of {
            Handle::App(pid) => self.windows_of(*pid),
            Handle::Element(element) => self.children_of(element),
        };
        found.into_iter().map(Handle::Element).collect()
    }

    fn element(&mut self, of: &Handle) -> Element {
        match of {
            Handle::App(pid) => {
                let mut app = Element::new("AXApplication");
                app.title = process::image(*pid).map(|path| process::display_name(&path));
                app
            }
            Handle::Element(element) => read(element),
        }
    }
}

/// The element `target` names, checked against what it expects, with the walk it came from.
pub(super) fn resolve(target: &ElementRef, what: &str) -> Result<(Live, Handle), Error> {
    process::may_drive(target.pid, what)?;
    let mut live = Live::new()?;
    let gone = || {
        not_found(format!(
            "there is no {}; read the tree again",
            target.describe()
        ))
    };
    let mut handle = Handle::App(target.pid);
    for &index in &target.path {
        handle = live
            .children(&handle)
            .into_iter()
            .nth(usize::try_from(index).unwrap_or(usize::MAX))
            .ok_or_else(gone)?;
    }
    if target.expects() {
        target.check(&live.element(&handle))?;
    }
    Ok((live, handle))
}

pub(super) fn tree(root: &ElementRef, budget: Budget) -> Result<Tree, Error> {
    let (mut live, handle) = resolve(root, "reading the accessibility tree")?;
    Ok(tree::tree(
        &mut live,
        root.pid,
        handle,
        root.path.clone(),
        budget,
    ))
}

pub(super) fn find(
    root: &ElementRef,
    query: &Query,
    budget: Budget,
) -> Result<Vec<Element>, Error> {
    let (mut live, handle) = resolve(root, "finding elements")?;
    Ok(tree::find(
        &mut live,
        handle,
        root.path.clone(),
        query,
        budget,
    ))
}
