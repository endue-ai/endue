//! Elements over AXUIElement: reading one, naming it again by its path, performing actions and
//! setting attributes. `walk` reads the elements below one.

use std::ptr::NonNull;

use objc2_application_services::{
    AXCopyMultipleAttributeOptions, AXError, AXUIElement, AXValue, AXValueType,
};
use objc2_core_foundation::{
    CFArray, CFBoolean, CFIndex, CFRetained, CFString, CFType, CGPoint, CGSize,
};

use super::cf;
use crate::ax::{AxAction, Element, ElementRef, Setting, clip};
use crate::permissions::{Permission, missing};
use crate::{Error, ErrorCode, Rect, invalid, not_found};

/// How long one AX message to an app may take before it answers `kAXErrorCannotComplete`; the
/// default is 6 s, long enough for a hung app to stall a walk.
const TIMEOUT_SECONDS: f32 = 1.5;

/// What `read` asks every element for, in one message, in the order it takes the answers.
const ATTRIBUTES: [&str; 15] = [
    "AXRole",
    "AXSubrole",
    "AXTitle",
    "AXValue",
    "AXDescription",
    "AXPosition",
    "AXSize",
    "AXEnabled",
    "AXFocused",
    "AXPlaceholderValue",
    "AXHelp",
    "AXIdentifier",
    "AXSelected",
    "AXExpanded",
    "AXDisclosing",
];

pub(super) const CHILDREN: &str = "AXChildren";

type Handle = CFRetained<AXUIElement>;
/// The answers of one message, in the order of what was asked: `None` for what the element lacks.
type Answers = Vec<Option<CFRetained<CFType>>>;

/// Set the messaging timeout for every element this process talks to.
pub(super) fn set_timeout() {
    // SAFETY: the system-wide element; setting its timeout sets the process-wide one.
    unsafe {
        let system = AXUIElement::new_system_wide();
        system.set_messaging_timeout(TIMEOUT_SECONDS);
    }
}

pub(super) fn ax_error(error: AXError, what: &str) -> Error {
    let code = match error {
        AXError::ActionUnsupported
        | AXError::AttributeUnsupported
        | AXError::IllegalArgument
        | AXError::ParameterizedAttributeUnsupported => ErrorCode::InvalidParams,
        AXError::InvalidUIElement | AXError::NoValue => ErrorCode::NotFound,
        AXError::CannotComplete => ErrorCode::Timeout,
        AXError::APIDisabled => return missing(Permission::Accessibility, what),
        AXError::NotImplemented => ErrorCode::Unsupported,
        _ => ErrorCode::IoError,
    };
    Error::new(
        code,
        format!("{what}: the app answered AXError {}", error.0),
    )
}

pub(super) fn attribute(element: &AXUIElement, name: &str) -> Result<CFRetained<CFType>, AXError> {
    let name = CFString::from_str(name);
    let mut value: *const CFType = std::ptr::null();
    // SAFETY: `value` is a valid out-pointer; on success it holds a +1 reference we take over.
    let error = unsafe { element.copy_attribute_value(&name, NonNull::from(&mut value)) };
    if error != AXError::Success {
        return Err(error);
    }
    NonNull::new(value.cast_mut())
        .map(|value| unsafe { CFRetained::from_raw(value) })
        .ok_or(AXError::NoValue)
}

pub(super) fn children(element: &AXUIElement) -> Vec<Handle> {
    attribute(element, CHILDREN).map_or_else(|_| Vec::new(), handles)
}

/// The elements a value lists.
pub(super) fn handles(value: CFRetained<CFType>) -> Vec<Handle> {
    let listed = value.downcast::<CFArray>();
    listed.map_or_else(|_| Vec::new(), |array| cf::items(&array))
}

/// The child at `index`, asked for alone: a list or a table may have thousands of them.
fn child(element: &AXUIElement, index: u32) -> Option<Handle> {
    let mut found: *const CFArray = std::ptr::null();
    let name = CFString::from_str(CHILDREN);
    let from = CFIndex::try_from(index).ok()?;
    // SAFETY: an attribute name and a valid out-pointer; on success it holds a +1 array.
    let error = unsafe { element.copy_attribute_values(&name, from, 1, NonNull::from(&mut found)) };
    let found = NonNull::new(found.cast_mut())
        .map(|found| unsafe { CFRetained::<CFArray>::from_raw(found) });
    let alone = found.filter(|_| error == AXError::Success);
    alone
        .and_then(|array| cf::items(&array).into_iter().next())
        // An app that cannot tell one alone tells all of them.
        .or_else(|| children(element).into_iter().nth(index as usize))
}

fn child_count(element: &AXUIElement) -> u32 {
    let mut count: CFIndex = 0;
    let name = CFString::from_str(CHILDREN);
    // SAFETY: `count` is a valid out-pointer.
    let error = unsafe { element.attribute_value_count(&name, NonNull::from(&mut count)) };
    if error == AXError::Success {
        count.max(0) as u32
    } else {
        0
    }
}

pub(super) fn role(element: &AXUIElement) -> Result<String, AXError> {
    attribute(element, "AXRole").map(|role| cf::string(&role).unwrap_or_default())
}

/// An AXValue holding a CGPoint or CGSize.
pub(super) fn ax_value<T: Default>(value: &CFType, kind: AXValueType) -> Option<T> {
    let value = value.downcast_ref::<AXValue>()?;
    let mut out = T::default();
    // SAFETY: `out` is a `T` of the layout `kind` names (CGPoint or CGSize).
    let ok = unsafe { value.value(kind, NonNull::from(&mut out).cast()) };
    ok.then_some(out)
}

/// The attribute names a message asks for.
pub(super) fn names<'a>(all: impl IntoIterator<Item = &'a str>) -> CFRetained<CFArray<CFString>> {
    let all: Vec<CFRetained<CFString>> = all.into_iter().map(CFString::from_str).collect();
    CFArray::from_retained_objects(&all)
}

/// What `element` answers to `names`, in one message; `None` when it does not answer at all.
pub(super) fn answers(element: &AXUIElement, names: &CFArray<CFString>) -> Option<Answers> {
    let mut values: *const CFArray = std::ptr::null();
    // SAFETY: an array of attribute names and a valid out-pointer; on success it holds a +1
    // array with one entry per name, an AXValue of the AXError type where an attribute is missing.
    let error = unsafe {
        element.copy_multiple_attribute_values(
            names.as_opaque(),
            AXCopyMultipleAttributeOptions::empty(),
            NonNull::from(&mut values),
        )
    };
    let values = NonNull::new(values.cast_mut())
        .map(|values| unsafe { CFRetained::<CFArray>::from_raw(values) })
        .filter(|_| error == AXError::Success)?;
    let told = |value: CFRetained<CFType>| {
        let missing = value.downcast_ref::<AXValue>().is_some_and(|v| {
            // SAFETY: reads the type tag of a live AXValue.
            let kind = unsafe { v.r#type() };
            kind == AXValueType::AXError
        });
        (!missing).then_some(value)
    };
    Some(cf::all(&values).into_iter().map(told).collect())
}

/// One element's attributes, in one message, and its actions, in another.
fn read(element: &AXUIElement) -> Element {
    Element {
        actions: actions(element),
        ..read_bare(element)
    }
}

/// One element's attributes alone.
pub(super) fn read_bare(element: &AXUIElement) -> Element {
    attributes(&answers(element, &names(ATTRIBUTES)).unwrap_or_default())
}

/// The attributes of the element that answered `values` to `ATTRIBUTES`.
fn attributes(values: &[Option<CFRetained<CFType>>]) -> Element {
    let get = |index: usize| values.get(index).and_then(Option::as_ref);
    let text = |index: usize| {
        get(index)
            .and_then(|v| cf::text(v))
            .filter(|t| !t.is_empty())
            .map(clip)
    };
    let flag = |index: usize| get(index).and_then(|v| cf::boolean(v));
    let position = get(5).and_then(|v| ax_value::<CGPoint>(v, AXValueType::CGPoint));
    let size = get(6).and_then(|v| ax_value::<CGSize>(v, AXValueType::CGSize));
    Element {
        path: Vec::new(),
        role: text(0).unwrap_or_else(|| "AXUnknown".to_owned()),
        subrole: text(1),
        title: text(2),
        value: text(3),
        description: text(4),
        frame: position
            .zip(size)
            .map(|(p, s)| Rect::new(p.x, p.y, s.width, s.height)),
        enabled: flag(7).unwrap_or(true),
        focused: flag(8).unwrap_or(false),
        placeholder: text(9),
        help: text(10),
        identifier: text(11),
        selected: flag(12),
        // A row of an outline says it is open with AXDisclosing.
        expanded: flag(13).or_else(|| flag(14)),
        actions: Vec::new(),
    }
}

fn actions(element: &AXUIElement) -> Vec<String> {
    let mut names: *const CFArray = std::ptr::null();
    // SAFETY: a valid out-pointer; on success it holds a +1 array of CFStrings.
    let error = unsafe { element.copy_action_names(NonNull::from(&mut names)) };
    if error != AXError::Success {
        return Vec::new();
    }
    NonNull::new(names.cast_mut())
        .map(|names| unsafe { CFRetained::<CFArray>::from_raw(names) })
        .map(|array| {
            cf::items::<CFString>(&array)
                .iter()
                .map(|name| name.to_string())
                .collect()
        })
        .unwrap_or_default()
}

/// Local AX messages can enter the app's accessibility callbacks on the calling thread,
/// even for a read. Those callbacks share state with the main thread's UI updates.
pub(super) fn external_application(pid: i32) -> Option<Handle> {
    if u32::try_from(pid) == Ok(std::process::id()) {
        return None;
    }
    // SAFETY: makes an element for a pid; nothing is sent to the app yet.
    Some(unsafe { AXUIElement::new_application(pid) })
}

pub(super) fn application(pid: i32) -> Result<Handle, Error> {
    external_application(pid).ok_or_else(|| {
        Error::new(
            ErrorCode::PermissionDenied,
            "the computer driver can only inspect or control other apps",
        )
    })
}

/// The element `target` names and what it is now, checked against what the reference expects.
fn resolve_read(target: &ElementRef) -> Result<(Handle, Element), Error> {
    let element = resolve_path(target)?;
    let mut now = read(&element);
    now.path = target.path.clone();
    target.check(&now)?;
    Ok((element, now))
}

/// The element `target` names, checked against what it expects.
fn resolve(target: &ElementRef) -> Result<Handle, Error> {
    if target.expects() {
        return resolve_read(target).map(|(element, _)| element);
    }
    resolve_path(target)
}

/// The element at `target`'s path, whatever it is now.
fn resolve_path(target: &ElementRef) -> Result<Handle, Error> {
    let gone = || {
        not_found(format!(
            "there is no {}; read the tree again",
            target.describe()
        ))
    };
    let mut element = application(target.pid)?;
    role(&element).map_err(|e| match e {
        AXError::APIDisabled => missing(Permission::Accessibility, "the accessibility tree"),
        _ => not_found(format!(
            "no app with an interface runs with pid {}",
            target.pid
        )),
    })?;
    for &index in &target.path {
        element = child(&element, index).ok_or_else(gone)?;
    }
    Ok(element)
}

pub(super) fn perform(target: &ElementRef, action: AxAction) -> Result<Element, Error> {
    let (element, before) = resolve_read(target)?;
    let name = CFString::from_str(action.name());
    // SAFETY: a live element and an action name.
    let error = unsafe { element.perform_action(&name) };
    if error != AXError::Success {
        return Err(ax_error(
            error,
            &format!("{} on {}", action.name(), target.describe()),
        ));
    }
    Ok(before)
}

pub(super) fn set(target: &ElementRef, setting: &Setting) -> Result<Element, Error> {
    let element = resolve(target)?;
    let attribute = CFString::from_str(setting.attribute());
    let what = format!("setting {} of {}", setting.attribute(), target.describe());
    let mut settable: u8 = 0;
    // SAFETY: a live element, an attribute name and a valid out-pointer.
    let error = unsafe { element.is_attribute_settable(&attribute, NonNull::from(&mut settable)) };
    if error != AXError::Success {
        return Err(ax_error(error, &what));
    }
    if settable == 0 {
        return Err(invalid(format!("{what}: the app does not let it be set")));
    }
    let text;
    let value: &CFType = match setting {
        Setting::Value(value) => {
            text = CFString::from_str(value);
            &text
        }
        Setting::Focused(focused) => CFBoolean::new(*focused),
    };
    // SAFETY: a live element, a settable attribute and a CFString or CFBoolean value.
    let error = unsafe { element.set_attribute_value(&attribute, value) };
    if error != AXError::Success {
        return Err(ax_error(error, &what));
    }
    let mut after = read(&element);
    after.path = target.path.clone();
    Ok(after)
}

mod walk;
pub(super) use walk::{find, tree};

#[cfg(test)]
mod tests;
