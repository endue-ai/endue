//! desk-computer's types in the bridge's shapes (specs/bridge/v0/computer.schema.json), and back.

use std::collections::BTreeMap;

use desk_bridge::{
    BridgeError, ComputerApp, ComputerAxAction, ComputerButton, ComputerChecked, ComputerDisplay,
    ComputerElement, ComputerElementRef, ComputerModifier, ComputerOsPermission, ComputerPoint,
    ComputerRect, ComputerTarget, ComputerWindow, ErrorCode,
};
use desk_computer::apps::App;
use desk_computer::ax::{AxAction, Checked, Element, ElementRef, Tree, numbered};
use desk_computer::input::Button;
use desk_computer::keys::Modifiers;
use desk_computer::permissions::Permission;
use desk_computer::screen::{Display, Target, Window};
use desk_computer::{Point, Rect};

use crate::handler::error;

pub(crate) fn rect(rect: Rect) -> ComputerRect {
    ComputerRect {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
    }
}

pub(crate) fn from_rect(rect: &ComputerRect) -> Rect {
    Rect::new(rect.x, rect.y, rect.width, rect.height)
}

pub(crate) fn point(point: &ComputerPoint) -> Point {
    Point::new(point.x, point.y)
}

pub(crate) fn app(app: App) -> ComputerApp {
    ComputerApp {
        pid: i64::from(app.pid),
        name: app.name,
        bundle_id: app.bundle_id,
        path: app.path,
        active: app.active,
        hidden: app.hidden,
        regular: app.regular,
    }
}

/// A window in the bridge's shape; the desk's own (the core runs in the desk's process) say so.
pub(crate) fn window(window: Window) -> ComputerWindow {
    let desk = (window.pid == crate::eris_front::desk_pid()).then_some(true);
    ComputerWindow {
        id: u64::from(window.id),
        pid: i64::from(window.pid),
        app: window.app,
        bundle_id: window.bundle_id,
        title: window.title,
        bounds: rect(window.bounds),
        layer: i64::from(window.layer),
        on_screen: window.on_screen,
        desk,
    }
}

pub(crate) fn display(display: Display) -> ComputerDisplay {
    ComputerDisplay {
        id: u64::from(display.id),
        bounds: rect(display.bounds),
        work: Some(rect(display.work)),
        scale: display.scale,
        main: display.main,
        builtin: display.builtin,
    }
}

/// A walk's elements, the root first, each with how many children it has and, for what a person
/// could press, its number in reading order: the numbers a person says are given the same way.
pub(crate) fn tree(tree: &Tree) -> Vec<ComputerElement> {
    let numbers: BTreeMap<Vec<u32>, u32> = numbered(tree, None)
        .into_iter()
        .map(|found| (found.element.path, found.number))
        .collect();
    let nodes = tree.root.flatten().into_iter();
    nodes
        .map(|node| ComputerElement {
            number: numbers.get(&node.element.path).copied().map(u64::from),
            ..element(node.element.clone(), node.child_count)
        })
        .collect()
}

/// An element with its path, and how many children it has when the walk asked. What a password
/// field holds is never in it (ADR 0896).
pub(crate) fn element(element: Element, child_count: Option<u32>) -> ComputerElement {
    let checked = element.checked().map(|checked| match checked {
        Checked::On => ComputerChecked::On,
        Checked::Off => ComputerChecked::Off,
        Checked::Mixed => ComputerChecked::Mixed,
    });
    let secure = element.is_secure();
    let field = element.takes_text().then_some(true);
    ComputerElement {
        path: element.path.into_iter().map(u64::from).collect(),
        role: element.role,
        subrole: element.subrole,
        title: element.title,
        value: element.value.filter(|_| !secure),
        description: element.description,
        placeholder: element.placeholder,
        help: element.help,
        identifier: element.identifier,
        frame: element.frame.map(rect),
        enabled: element.enabled,
        focused: element.focused,
        selected: element.selected,
        expanded: element.expanded,
        checked,
        field,
        number: None,
        actions: element.actions,
        child_count: child_count.map(u64::from),
    }
}

/// A pid as the OS has them; `invalid_params` beyond what one can be.
pub(crate) fn pid(pid: i64) -> Result<i32, BridgeError> {
    i32::try_from(pid)
        .ok()
        .filter(|pid| *pid > 0)
        .ok_or_else(|| invalid(format!("{pid} is not a process id")))
}

pub(crate) fn element_ref(reference: &ComputerElementRef) -> Result<ElementRef, BridgeError> {
    let path = reference
        .path
        .iter()
        .map(|i| u32::try_from(*i).map_err(|_| invalid(format!("{i} is not a child index"))))
        .collect::<Result<Vec<u32>, _>>()?;
    let mut found = ElementRef::new(pid(reference.pid)?, path);
    if let Some(role) = &reference.role {
        found = found.expecting(role);
    }
    if let Some(title) = &reference.title {
        found = found.named(title);
    }
    if let Some(frame) = &reference.frame {
        found = found.at(from_rect(frame));
    }
    let checked = reference.checked.map(|checked| match checked {
        ComputerChecked::On => Checked::On,
        ComputerChecked::Off => Checked::Off,
        ComputerChecked::Mixed => Checked::Mixed,
    });
    Ok(found.in_state(checked, reference.expanded))
}

/// The keys held through a click or a drag.
pub(crate) fn modifiers(held: &[ComputerModifier]) -> Modifiers {
    let mut keys = Modifiers::default();
    for one in held {
        match one {
            ComputerModifier::Command => keys.command = true,
            ComputerModifier::Shift => keys.shift = true,
            ComputerModifier::Option => keys.option = true,
            ComputerModifier::Control => keys.control = true,
        }
    }
    keys
}

pub(crate) fn os_permission(permission: ComputerOsPermission) -> Permission {
    match permission {
        ComputerOsPermission::Accessibility => Permission::Accessibility,
        ComputerOsPermission::ScreenRecording => Permission::ScreenRecording,
    }
}

pub(crate) fn ax_action(action: ComputerAxAction) -> AxAction {
    match action {
        ComputerAxAction::Press => AxAction::Press,
        ComputerAxAction::Raise => AxAction::Raise,
        ComputerAxAction::ShowMenu => AxAction::ShowMenu,
        ComputerAxAction::Confirm => AxAction::Confirm,
        ComputerAxAction::Cancel => AxAction::Cancel,
        ComputerAxAction::Increment => AxAction::Increment,
        ComputerAxAction::Decrement => AxAction::Decrement,
        ComputerAxAction::Pick => AxAction::Pick,
    }
}

pub(crate) fn button(button: Option<ComputerButton>) -> Button {
    match button {
        None | Some(ComputerButton::Left) => Button::Left,
        Some(ComputerButton::Right) => Button::Right,
        Some(ComputerButton::Middle) => Button::Middle,
    }
}

/// What a screenshot shows: the main display without a target.
pub(crate) fn target(target: Option<&ComputerTarget>) -> Result<Target, BridgeError> {
    let id = |n: u64| u32::try_from(n).map_err(|_| invalid(format!("{n} is not an id")));
    Ok(match target {
        None => Target::MainDisplay,
        Some(ComputerTarget::ComputerDisplay(d)) => Target::Display(id(d.display)?),
        Some(ComputerTarget::ComputerWindow(w)) => Target::Window(id(w.window)?),
        Some(ComputerTarget::ComputerRegion(r)) => Target::Region(from_rect(&r.region)),
    })
}

pub(crate) fn invalid(message: String) -> BridgeError {
    error(ErrorCode::InvalidParams, message)
}

/// A window an act names that the window list no longer has: closed since it was listed, or an id
/// the list never gave. It says so, so an agent closing several windows lists them again instead of
/// trying the same id (ADR 0476).
pub(crate) fn gone(id: u32) -> BridgeError {
    let message = format!(
        "there is no window {id}: it has closed, or the window list never gave that id; list the windows again"
    );
    error(ErrorCode::NotFound, message)
}
