//! Which acts are small (ADR 0974): at her level `important` Eris does them with no card, because
//! what the person asked for is their yes to its ordinary steps. An act is small when nothing the
//! desk reads of what it reaches says that it costs anything (`risk`), when it only moves or renames
//! and replaces nothing, and when it closes a window or quits an app, which asks by itself about what
//! it has not saved. Not small: what the desk could not read in an app that sends things to people,
//! typing into a password field, opening a script or an installer, a drag into such an app, and any
//! act where no app is known. A small act waits until the person's hands rest (ADR 0784) and never
//! borrows them on a card (ADR 0830), but for what only their pointer does (ADR 1015): a drag.

use std::path::Path;

use desk_computer::Action;
use desk_computer::apps::{App, AppOp};
use desk_computer::ax::{AxAction, Element, normalize_role};
use desk_computer::input::{Button, Mouse};
use desk_computer::keys::Key;
use desk_computer::open::program_kind;
use desk_computer::screen::WindowAct;
use desk_spoken::Risk;

use super::acting::Acting;
use super::aim::Aim;
use super::app_kind::{Kind, kind};
use super::plan::turn_of;
use crate::handler::Core;

impl Core {
    /// Whether `acting`'s small acts run with no card now: Eris's, at `important`, in no brain.run.
    pub(super) fn does_small(&self, acting: &Acting) -> bool {
        self.small_runs(&acting.agent, turn_of(acting).as_deref())
    }

    /// Whether these acts are small and run with no card: `cost` is the dearest they may cost.
    pub(super) fn small(
        &self,
        acting: &Acting,
        actions: &[Action],
        app: Option<&App>,
        aim: &Aim,
        cost: Option<Risk>,
    ) -> bool {
        let typed = |action: &Action| matches!(action, Action::Text(_) | Action::Set { .. });
        app.is_some()
            && self.small_steps(acting, actions, aim, cost)
            && !(aim.secure() && actions.iter().any(typed))
            && !unread(actions, app, aim)
            && !opens_program(actions, app, aim)
    }

    /// The same of a plan's steps, whose controls are read as each comes.
    pub(super) fn small_steps(
        &self,
        acting: &Acting,
        steps: &[Action],
        aim: &Aim,
        cost: Option<Risk>,
    ) -> bool {
        let costs = match cost {
            None => false,
            Some(Risk::Move) => replaces(aim),
            Some(_) => true,
        };
        let mut closing = steps.iter().filter(|step| closes(step, aim));
        !costs && closing.all(leaves) && self.does_small(acting)
    }
}

/// Closing a window and quitting an app may lose work, by whatever it is done: the window's own
/// act, the app's, a chord, or the item of its menu that `aim` is on.
pub(super) fn closes(action: &Action, aim: &Aim) -> bool {
    let quits = |e: &Element| e.name().is_some_and(|name| Risk::quits(&e.role, name));
    match action {
        Action::Window { act, .. } => *act == WindowAct::Close,
        Action::App { op, .. } => matches!(op, AppOp::Quit | AppOp::ForceQuit),
        Action::Key(chord) => {
            let held = chord.modifiers;
            let main = held.command || held.control;
            (chord.key == Key::Char('q') && main) || (chord.key == Key::F(4) && held.option)
        }
        Action::Perform {
            action: AxAction::Press | AxAction::Pick,
            ..
        }
        | Action::Mouse(Mouse::Click { .. }) => aim.element.as_ref().is_some_and(quits),
        _ => false,
    }
}

/// Whether a close leaves the app to ask about what it has not saved, and ends nothing else. A menu
/// item and a chord with more keys may log the person out or turn the computer off.
fn leaves(action: &Action) -> bool {
    match action {
        Action::Window { .. } => true,
        Action::App { op, .. } => *op == AppOp::Quit,
        Action::Key(chord) => {
            let held = chord.modifiers;
            chord.key == Key::Char('q') && held.command && !held.shift && !held.option
        }
        _ => false,
    }
}

/// Whether what is moved takes the place of something, by the control or the words round it.
fn replaces(aim: &Aim) -> bool {
    let asked = aim.asked.as_ref();
    let button = asked.and_then(|asked| asked.button.as_ref());
    [aim.element.as_ref(), button]
        .into_iter()
        .flatten()
        .filter_map(Element::name)
        .chain(asked.and_then(|asked| asked.words.as_deref()))
        .any(Risk::replaces)
}

/// Whether an app's own work is to send things to people.
fn sends(app: Option<&App>) -> bool {
    matches!(kind(app), Kind::Messenger | Kind::Mail)
}

/// Whether a drag that starts in one app may do more than move something where it ends: dropped into
/// a messenger or a mail it is sent, and nobody knows what no app takes.
pub(super) fn drops(end: Option<&App>) -> bool {
    end.is_none() || sends(end)
}

/// Whether the desk could read nothing of what `actions` press in an app that sends things: no
/// control where the click lands, or a button with neither a name nor a tooltip. Elsewhere such a
/// press is like any other: what costs says so, or her brain does (ADR 0896).
fn unread(actions: &[Action], app: Option<&App>, aim: &Aim) -> bool {
    // What stands round it said what it costs, and that it costs little.
    if !sends(app) || aim.asked.is_some() {
        return false;
    }
    let nameless = |e: &Element| {
        matches!(normalize_role(&e.role).as_str(), "button" | "menuitem")
            && e.name().or(e.help.as_deref()).is_none()
    };
    let presses = |action: &Action| {
        matches!(
            action,
            Action::Mouse(Mouse::Click {
                button: Button::Left,
                ..
            }) | Action::Perform {
                action: AxAction::Press | AxAction::Pick,
                ..
            }
        )
    };
    actions.iter().any(presses) && aim.element.as_ref().is_none_or(nameless)
}

/// Whether a double click in a file manager opens a script or an installer, by what its name ends
/// with. An app is opened as `computer.apps.launch` opens it.
fn opens_program(actions: &[Action], app: Option<&App>, aim: &Aim) -> bool {
    let opens = |action: &Action| matches!(action, Action::Mouse(Mouse::Click { button: Button::Left, count, .. }) if *count > 1);
    let program = |name: &str| {
        let name = name.trim();
        !name.ends_with(".app") && program_kind(Path::new(name)).is_some()
    };
    let named = |e: &Element| {
        let read = [e.name(), e.value.as_deref()].into_iter().flatten();
        read.into_iter().any(program)
    };
    kind(app) == Kind::Files && actions.iter().any(opens) && aim.element.as_ref().is_some_and(named)
}

#[cfg(test)]
#[path = "small_tests.rs"]
mod tests;
