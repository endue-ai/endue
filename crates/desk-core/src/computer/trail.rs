//! The trail of an agent's acts (ADR 0833): each act of an agent that ended well, in the turn it
//! served, written as steps by app, role and title (`desk_computer::steps`), so the desk can offer
//! to keep the way that worked as a skill (computer.steps.trail). The newest `TURNS` turns are kept
//! in memory only. What an act's own answer does not name is read just before it runs: the
//! element under a click, and the field typing goes into; a secure field's value is never kept.

use std::collections::VecDeque;
use std::sync::Mutex;

use desk_bridge::{
    BridgeError, ComputerStep, ComputerStepAct, ComputerStepsTrailParams, ComputerStepsTrailResult,
    Permission,
};
use desk_computer::apps::{App, AppOp, Launch};
use desk_computer::ax::{AxAction, Element, Setting};
use desk_computer::input::{Button, Mouse};
use desk_computer::steps::{Doing, Step, Writer};
use desk_computer::{Action, Computer, Done};

use super::act::Acting;
use crate::agents::agent_of;
use crate::approvals::current_task;
use crate::handler::{Answer, Core, denied, json};
use crate::perm::{Denied, Target};

/// The turns whose trail is kept, the oldest dropped first.
const TURNS: usize = 8;

/// Each kept turn's steps so far.
#[derive(Default)]
pub(crate) struct Trails {
    turns: Mutex<VecDeque<(String, Writer)>>,
}

impl Trails {
    fn write(&self, turn: &str, write: impl FnOnce(&mut Writer)) {
        let mut turns = self.turns.lock().unwrap_or_else(|e| e.into_inner());
        let at = match turns.iter().position(|(kept, _)| kept == turn) {
            Some(at) => at,
            None => {
                if turns.len() >= TURNS {
                    turns.pop_front();
                }
                turns.push_back((turn.to_owned(), Writer::new()));
                turns.len() - 1
            }
        };
        if let Some((_, writer)) = turns.get_mut(at) {
            write(writer);
        }
    }

    fn read(&self, turn: &str) -> Option<(Vec<Step>, u32)> {
        let turns = self.turns.lock().unwrap_or_else(|e| e.into_inner());
        turns
            .iter()
            .find(|(kept, _)| kept == turn)
            .map(|(_, writer)| writer.clone().finish())
    }
}

/// What an act's answer does not say, read just before it runs.
#[derive(Debug, Default)]
struct Before {
    /// The element under a click's point.
    under: Option<Element>,
    /// The focused element of the app in front, where typing goes.
    focus: Option<Element>,
}

/// An agent's act in a turn, about to run: what goes on the turn's trail once it ended well.
pub(super) struct Pending {
    turn: String,
    actions: Vec<Action>,
    before: Before,
}

impl Pending {
    /// The act's trail, when it is an agent's in a turn (its invocation's, or the call's own task).
    pub(super) fn of(
        acting: Option<&Acting>,
        computer: &dyn Computer,
        actions: &[Action],
    ) -> Option<Self> {
        let acting = acting?;
        let turn = acting.turn.clone().or_else(current_task)?;
        Some(Self {
            turn,
            actions: actions.to_vec(),
            before: before(computer, actions),
        })
    }
}

/// Read what the trail needs to name `actions`: only what they need, and nothing on failure.
fn before(computer: &dyn Computer, actions: &[Action]) -> Before {
    let click = actions.iter().find_map(|action| match action {
        Action::Mouse(Mouse::Click {
            at,
            button: Button::Left,
            ..
        }) => Some(*at),
        _ => None,
    });
    let types = actions
        .iter()
        .any(|action| matches!(action, Action::Text(_)));
    Before {
        under: click.and_then(|at| computer.element_at(at).ok()),
        focus: types
            .then(|| computer.focused().ok().and_then(|focus| focus.element))
            .flatten(),
    }
}

/// Write one act that ended well: its actions, in `app`, with `last` the answer of its last action.
fn write(
    writer: &mut Writer,
    app: Option<&App>,
    actions: &[Action],
    before: &Before,
    last: Option<&Done>,
) {
    let Some(app) = app else {
        return writer.leave();
    };
    let reached = last.and_then(|done| done.element.as_ref());
    for action in actions {
        match action {
            Action::Perform {
                action: AxAction::Press | AxAction::Pick | AxAction::Confirm,
                ..
            } => match reached {
                Some(element) => writer.press(app, element),
                None => writer.leave(),
            },
            Action::Set {
                setting: Setting::Value(value),
                ..
            } => match reached {
                Some(element) => writer.set(app, element, value),
                None => writer.leave(),
            },
            Action::Set {
                setting: Setting::Focused(focused),
                ..
            } => {
                if let (true, Some(element)) = (*focused, reached) {
                    writer.focus(app, element);
                }
            }
            Action::Mouse(Mouse::Click {
                button: Button::Left,
                ..
            }) => match &before.under {
                Some(element) => writer.press(app, element),
                None => writer.leave(),
            },
            // Moving the pointer and scrolling change nothing a step would do again.
            Action::Mouse(Mouse::Move { .. } | Mouse::Scroll { .. }) => {}
            Action::Text(text) => writer.text(app, before.focus.as_ref(), text),
            Action::Key(chord) => writer.keys(app, &[chord.to_string()]),
            Action::Launch(Launch::BundleId(_))
            | Action::App {
                op: AppOp::Activate,
                ..
            } => writer.open(last.and_then(|done| done.app.as_ref()).unwrap_or(app)),
            _ => writer.leave(),
        }
    }
}

/// A step as the bridge says it.
pub(super) fn bridge_step(step: &Step) -> ComputerStep {
    let (act, value, keys) = match &step.doing {
        Doing::Open => (ComputerStepAct::Open, None, None),
        Doing::Press => (ComputerStepAct::Press, None, None),
        Doing::Set(value) => (ComputerStepAct::Set, Some(value.clone()), None),
        Doing::Keys(chords) => (ComputerStepAct::Keys, None, Some(chords.clone())),
    };
    let element = step.element.as_ref();
    ComputerStep {
        act,
        app: step.app.bundle_id.clone(),
        name: step.app.name.clone(),
        role: element
            .map(|named| named.role.clone())
            .filter(|role| !role.is_empty()),
        title: element.and_then(|named| named.title.clone()),
        value,
        keys,
    }
}

/// Refuse an agent: these calls are the desk's own (ADR 0833).
pub(super) fn desk_only(caller: &str, scope: &Permission, method: &str) -> Result<(), BridgeError> {
    match agent_of(caller) {
        Some(_) => Err(denied(Denied {
            permission: scope.clone(),
            reason: format!("{method} is the desk's own: no agent calls it"),
        })),
        None => Ok(()),
    }
}

impl Core {
    /// An agent's act in a turn ended well: write what it did on the turn's trail.
    pub(super) fn trail_act(
        &self,
        pending: Option<Pending>,
        app: Option<&App>,
        last: Option<&Done>,
    ) {
        let Some(Pending {
            turn,
            actions,
            before,
        }) = pending
        else {
            return;
        };
        let trails = self.computer.trails();
        trails.write(&turn, |writer| write(writer, app, &actions, &before, last));
    }

    /// computer.steps.trail: the steps the acts of a turn came to.
    pub(crate) fn computer_steps_trail(
        &self,
        caller: &str,
        params: ComputerStepsTrailParams,
    ) -> Answer {
        let see = Permission::ComputerSee(params.scope);
        desk_only(caller, &see, "computer.steps.trail")?;
        self.check(caller, &see, &Target::None)?;
        let (steps, left) = self
            .computer
            .trails()
            .read(&params.turn)
            .unwrap_or_default();
        json(ComputerStepsTrailResult {
            steps: steps.iter().map(bridge_step).collect(),
            left: u64::from(left),
        })
    }
}
