//! computer.plan (ADR 0885): several acts of an agent in one app, asked once. The card lists every
//! step; once the person approves it, an act of that agent in the same request and the same app
//! that is a step not taken yet runs with no card of its own (`take`, from the act pipeline). A
//! step not listed, another app (for a key press or typing, another app in front), or anything once
//! the plan ended asks as any act does. It ends when its steps are taken, when one of them fails
//! (`broken`), when its request ends, at the stop or when the conversation changes. A plan of small
//! steps (ADR 0974) asks nothing of Eris's person and holds nothing: its steps are small too.

use desk_bridge::{
    ApprovalAction, BridgeError, ComputerControlPermission, ComputerPlanParams, ComputerPlanResult,
    ComputerPlanStep, ComputerWindowAct, ErrorCode, Permission,
};
use desk_computer::Action;
use desk_computer::apps::App;
use desk_computer::keys::Chord;
use desk_computer::screen::{Window, WindowAct, WindowScope};
use desk_spoken::Risk;

use super::act::Reach;
use super::acting::{Acting, OWN, is_desk};
use super::aim::Aim;
use super::map::{gone, invalid};
use super::plan_words::{self, Step};
use super::runs::Ended;
use super::{app_of, doors, label, risk};
use crate::approvals::{Action as Approval, Asks, current_task};
use crate::handler::{Answer, Core, error, json, sys_error};

/// A plan the person approved: whose acts, in which request and app, and its steps not yet taken.
struct Plan {
    agent: String,
    turn: String,
    generation: u64,
    app: (i32, Option<String>),
    steps: Vec<Action>,
    /// The dearest of what the card said its steps may cost (ADR 0896).
    risk: Option<Risk>,
}

/// The act a plan is asked about: what it does and what it may cost where it goes now.
#[derive(Clone, Copy)]
struct Wants<'a> {
    actions: &'a [Action],
    cost: Option<Risk>,
}

/// The plans approved and not yet ended.
#[derive(Default)]
pub(crate) struct Plans(Vec<Plan>);

impl Plans {
    /// Take the act `wants` from `agent`'s plan in `turn` for `app`, when each of its actions is a
    /// step not taken yet and it costs no more than the card said: whether it was. A plan with no
    /// step left ends.
    fn take(
        &mut self,
        (agent, turn, generation): (&str, &str, u64),
        app: (i32, Option<&str>),
        wants: Wants<'_>,
    ) -> bool {
        self.0.retain(|plan| plan.generation == generation);
        let Some(at) = self.0.iter().position(|plan| {
            plan.agent == agent && plan.turn == turn && (plan.app.0, plan.app.1.as_deref()) == app
        }) else {
            return false;
        };
        // The dearest comes first in `Risk`'s order.
        let told = |cost| self.0[at].risk.is_some_and(|told| told <= cost);
        if !wants.cost.is_none_or(told) {
            return false;
        }
        let mut left = self.0[at].steps.clone();
        for action in wants.actions {
            match left.iter().position(|step| step == action) {
                Some(found) => drop(left.remove(found)),
                None => return false,
            }
        }
        if left.is_empty() {
            self.0.remove(at);
        } else {
            self.0[at].steps = left;
        }
        true
    }

    /// `agent`'s plan in `turn` ends: one of its steps failed.
    fn end(&mut self, agent: &str, turn: &str) {
        self.0
            .retain(|plan| plan.agent != agent || plan.turn != turn);
    }

    /// The request `turn` ended, and its plans with it.
    pub(crate) fn end_turn(&mut self, turn: &str) {
        self.0.retain(|plan| plan.turn != turn);
    }

    /// The stop, or a change of conversation: every plan ends.
    pub(crate) fn clear(&mut self) {
        self.0.clear();
    }
}

/// A plan to ask for: the app, its steps as actions and in words, and what its card says when
/// it is not a plain list of steps (a quit offered as closing windows).
pub(super) struct Ask {
    pub(super) app: App,
    pub(super) steps: Vec<(Vec<Action>, Step)>,
    pub(super) scope: ComputerControlPermission,
    pub(super) invocation: Option<String>,
    pub(super) said: Option<String>,
}

/// The request an act of `acting` belongs to.
pub(super) fn turn_of(acting: &Acting) -> Option<String> {
    acting.turn.clone().or_else(current_task)
}

impl Core {
    /// computer.plan: check the steps, ask the person once, and keep what they approved.
    pub(crate) fn computer_plan(&self, caller: &str, params: ComputerPlanParams) -> Answer {
        let computer = self.computer.computer()?;
        let pid = i32::try_from(params.pid)
            .map_err(|_| invalid(format!("{} is not a pid", params.pid)))?;
        let app = app_of(computer.as_ref(), pid)?
            .ok_or_else(|| error(ErrorCode::NotFound, format!("no app runs with pid {pid}")))?;
        let windows = computer.windows(WindowScope::All).map_err(sys_error)?;
        let steps = params
            .steps
            .iter()
            .map(|step| step_of(step, &app, &windows))
            .collect::<Result<Vec<_>, _>>()?;
        let ask = Ask {
            app,
            steps,
            scope: params.scope,
            invocation: params.invocation_id,
            said: None,
        };
        let (summary, steps, run_id) = self.plan_through(caller, ask)?;
        json(ComputerPlanResult {
            summary,
            steps,
            run_id,
        })
    }

    /// Ask for `ask` as `caller`'s plan, and keep it once approved: its words, its count of steps
    /// and the run it was asked on.
    pub(super) fn plan_through(
        &self,
        caller: &str,
        ask: Ask,
    ) -> Result<(String, u64, Option<String>), BridgeError> {
        let bundle = ask.app.bundle_id.as_deref();
        let scope = Permission::ComputerControl(ask.scope.clone());
        self.may_act(caller, &scope, bundle)?;
        if is_desk(ask.app.pid) {
            return Err(error(ErrorCode::PermissionDenied, OWN.to_owned()));
        }
        let method = ApprovalAction::ComputerPlan;
        let invocation = ask.invocation.as_deref();
        let Some(acting) = self.acting(caller, method, invocation, bundle, None)? else {
            let why =
                "a plan holds an agent's acts: call it as an agent, or on an agent's invocation";
            return Err(invalid(why.to_owned()));
        };
        let language = self.eris_language();
        let words: Vec<String> = ask.steps.iter().map(|(_, s)| s.said(language)).collect();
        let summary = ask
            .said
            .clone()
            .unwrap_or_else(|| plan_words::plan(language, &ask.app.name, &words));
        let named = label(Some(&ask.app));
        let ended = |failed: BridgeError| {
            self.act_ended(&acting, &Ended::of(&summary, &named), Err(&failed));
            Err(failed)
        };
        let Some(turn) = turn_of(&acting) else {
            return ended(invalid(
                "a plan belongs to one request, and none is going on".to_owned(),
            ));
        };
        if self.computer_stopped() {
            return ended(error(
                ErrorCode::Cancelled,
                "computer use is stopped".to_owned(),
            ));
        }
        let steps: Vec<Action> = ask
            .steps
            .iter()
            .flat_map(|(actions, _)| actions.clone())
            .collect();
        let computer = self.computer.computer()?;
        let reach = Reach::Pid(ask.app.pid);
        let apps = [Some(&ask.app), None];
        if let Some(why) = doors::closed(computer.as_ref(), &reach, apps, &steps) {
            return ended(error(ErrorCode::PermissionDenied, why.to_owned()));
        }
        if let Err(elsewhere) = self.only_app(computer.as_ref(), ask.app.pid) {
            return ended(elsewhere);
        }
        // Where the keys will be is not known yet: a step that costs more by then asks again.
        let cost = risk::of(&steps, Some(&ask.app), &Aim::default());
        let small = self.small_steps(&acting, &steps, &Aim::default(), cost);
        let epoch = self.approvals().apps.generation();
        let approval = Approval::Computer {
            method,
            app: bundle,
            name: Some(ask.app.name.as_str()),
            label: &named,
            summary: &summary,
            detail: None,
            risk: cost.map(risk::bridge),
            asks: if small { Asks::Small } else { Asks::Each },
        };
        if let Err(refused) = self.approve_act(&acting, &scope, approval) {
            if acting.delegated {
                self.act_ended(&acting, &Ended::of(&summary, &named), Err(&refused));
            }
            return Err(refused);
        }
        // Nobody saw the list of a small one: each step is held to what it costs as it comes.
        if !small {
            let mut approvals = self.approvals();
            if approvals.apps.generation() == epoch {
                approvals.plans.0.push(Plan {
                    agent: acting.agent.clone(),
                    turn,
                    generation: epoch,
                    app: (ask.app.pid, ask.app.bundle_id.clone()),
                    steps,
                    risk: cost,
                });
            } else {
                drop(approvals);
                let changed = "the app or computer approval changed before the plan was kept";
                return ended(error(ErrorCode::Cancelled, changed.to_owned()));
            }
        }
        self.act_ended(&acting, &Ended::of(&summary, &named), Ok(()));
        Ok((
            summary,
            u64::try_from(ask.steps.len()).unwrap_or(u64::MAX),
            acting.run.clone(),
        ))
    }

    /// Whether `acting`'s act of `actions` in `app`, which may cost `cost`, is steps of its plan,
    /// which it takes; the request it belongs to when it is, for `broken`.
    pub(super) fn planned(
        &self,
        acting: &Acting,
        app: Option<&App>,
        actions: &[Action],
        cost: Option<Risk>,
    ) -> Option<String> {
        let app = app?;
        let turn = turn_of(acting)?;
        let mut approvals = self.approvals();
        let generation = approvals.apps.generation();
        let who = (acting.agent.as_str(), turn.as_str(), generation);
        let found = (app.pid, app.bundle_id.as_deref());
        let wants = Wants { actions, cost };
        approvals.plans.take(who, found, wants).then_some(turn)
    }

    /// A step of `acting`'s plan in `turn` failed: the plan ends.
    pub(super) fn broken(&self, acting: &Acting, turn: Option<&str>) {
        if let Some(turn) = turn {
            self.approvals().plans.end(&acting.agent, turn);
        }
    }
}

/// One step as the actions its call will make, and in words: a window of `app` (not a frame), its
/// chords, or its text; one kind only.
fn step_of(
    step: &ComputerPlanStep,
    app: &App,
    windows: &[Window],
) -> Result<(Vec<Action>, Step), BridgeError> {
    let one = "a step is one of a window and its act, keys or text";
    match (step.window, step.act, &step.keys, &step.text) {
        (Some(id), Some(act), None, None) => {
            let id = u32::try_from(id).map_err(|_| invalid(format!("{id} is not a window id")))?;
            let window = windows
                .iter()
                .find(|w| w.id == id)
                .ok_or_else(|| gone(id))?;
            if window.pid != app.pid {
                let theirs = format!("window {id} is {}'s, not {}'s", window.app, app.name);
                return Err(invalid(theirs));
            }
            let act = match act {
                ComputerWindowAct::Frame => {
                    let why = "a plan lists no frame: say where it goes when you move it";
                    return Err(invalid(why.to_owned()));
                }
                ComputerWindowAct::Minimize => WindowAct::Minimize,
                ComputerWindowAct::Restore => WindowAct::Restore,
                ComputerWindowAct::Raise => WindowAct::Raise,
                ComputerWindowAct::FullScreen => WindowAct::FullScreen(true),
                ComputerWindowAct::ExitFullScreen => WindowAct::FullScreen(false),
                ComputerWindowAct::Close => WindowAct::Close,
            };
            let title = window.title.clone().filter(|t| !t.trim().is_empty());
            let said = Step::Window(act, title.unwrap_or_else(|| format!("{id}")));
            Ok((vec![Action::Window { id, act }], said))
        }
        (None, None, Some(keys), None) => {
            let chords = keys.iter().map(|k| Chord::parse(k).map(Action::Key));
            let actions = chords.collect::<Result<Vec<_>, _>>().map_err(sys_error)?;
            Ok((actions, Step::Keys(keys.join(", "))))
        }
        (None, None, None, Some(text)) => {
            Ok((vec![Action::Text(text.clone())], Step::Text(text.clone())))
        }
        _ => Err(invalid(one.to_owned())),
    }
}
