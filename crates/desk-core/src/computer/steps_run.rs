//! computer.steps.run (ADR 0833): kept steps done again, in order, as Eris's acts (`agent:eris`).
//! Each step finds its app by bundle id and its element by role and exact title, in the window in
//! front first and then in the whole app with its menus, waiting a moment for a window or a sheet
//! a step before opened. Then it takes the pipeline every act of hers takes (`act.rs`): her
//! allowlist, the person's approval card unless an allowance or the run's task covers it (the
//! run is one task, so "Allow for this task" covers its later steps), a run on the runs board, the
//! person's hands winning, the stop. A press reaches the nearest element up the tree that offers
//! AXPress; a field that will not take a value is focused, its text selected and typed over. A
//! step whose element is not there ends the run `gone`, for the runtime to have it found again.

use std::time::{Duration, Instant};

use desk_bridge::{
    ApprovalAction, BridgeError, ComputerControlPermission, ComputerStep, ComputerStepAct,
    ComputerStepFailure, ComputerStepsRunParams, ComputerStepsRunResult, ErrorCode, Permission,
};
use desk_computer::apps::{App, AppOp, Launch};
use desk_computer::ax::{AxAction, Budget, Element, ElementRef, Query, Setting};
use desk_computer::keys::Chord;
use desk_computer::{Action, Computer};

use super::trail::desk_only;
use super::{Act, Reach};
use crate::approvals::in_task;
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;

/// Whose acts the steps are.
const ERIS: &str = "agent:eris";
/// How far a step's element is looked for: the window in front, then the whole app.
const WINDOW: Budget = Budget {
    depth: 32,
    nodes: 2_000,
};
const WHOLE: Budget = Budget {
    depth: 32,
    nodes: 5_000,
};
/// How long a step waits for its element to appear, looking again every `AGAIN`.
const WAIT: Duration = Duration::from_secs(3);
const AGAIN: Duration = Duration::from_millis(250);
/// How many parents a press climbs to find one that offers AXPress.
const CLIMB: usize = 3;
/// The chord that selects a field's text.
const SELECT_ALL: &str = if cfg!(target_os = "macos") {
    "cmd+a"
} else {
    "ctrl+a"
};

/// Why a step stopped the run: `gone` when its element is not there.
struct Failure {
    gone: bool,
    error: BridgeError,
}

impl From<BridgeError> for Failure {
    fn from(error: BridgeError) -> Self {
        Self { gone: false, error }
    }
}

fn gone(step: &ComputerStep) -> Failure {
    let role = step.role.as_deref().unwrap_or("element");
    let named = step
        .title
        .as_deref()
        .map_or(String::new(), |title| format!(" titled {title:?}"));
    Failure {
        gone: true,
        error: error(
            ErrorCode::NotFound,
            format!(
                "no {role}{named} in {}: it may have moved or been renamed",
                step.name
            ),
        ),
    }
}

fn not_running(step: &ComputerStep) -> Failure {
    let why = format!("{} is not running: open it first", step.name);
    Failure::from(error(ErrorCode::NotFound, why))
}

/// The running app with the step's bundle id.
fn running(computer: &dyn Computer, bundle: &str) -> Result<Option<App>, BridgeError> {
    let apps = computer.apps().map_err(sys_error)?;
    Ok(apps
        .into_iter()
        .find(|app| app.bundle_id.as_deref() == Some(bundle)))
}

/// The step's element in `pid`: by role and exact title, in the window in front, then anywhere
/// in the app. Without a title, only an element that is the one of its role there.
fn find(
    computer: &dyn Computer,
    pid: i32,
    step: &ComputerStep,
) -> Result<Option<Element>, BridgeError> {
    let mut query = Query::any().limit(8);
    if let Some(role) = &step.role {
        query = query.role(role.clone());
    }
    if let Some(title) = &step.title {
        query = query.title(title.clone()).exact();
    }
    let window = (computer.focused().ok())
        .filter(|focus| focus.app.pid == pid)
        .and_then(|focus| focus.window)
        .map(|window| (ElementRef::new(pid, window.path), WINDOW));
    let roots = window
        .into_iter()
        .chain(std::iter::once((ElementRef::app(pid), WHOLE)));
    for (root, budget) in roots {
        let found = match computer.find(&root, &query, budget) {
            Ok(found) => found,
            Err(e) if e.code == ErrorCode::NotFound => continue,
            Err(e) => return Err(sys_error(e)),
        };
        if step.title.is_none() && found.len() > 1 {
            continue;
        }
        if let Some(element) = found.iter().find(|e| e.enabled).or(found.first()) {
            return Ok(Some(element.clone()));
        }
    }
    Ok(None)
}

/// `find`, waiting up to `WAIT` for the element to appear.
fn find_waiting(
    computer: &dyn Computer,
    pid: i32,
    step: &ComputerStep,
) -> Result<Element, Failure> {
    if step.role.is_none() && step.title.is_none() {
        return Err(gone(step));
    }
    let until = Instant::now() + WAIT;
    loop {
        if let Some(found) = find(computer, pid, step)? {
            return Ok(found);
        }
        if Instant::now() >= until {
            return Err(gone(step));
        }
        std::thread::sleep(AGAIN);
    }
}

/// What a press of `element` reaches: it, or the nearest of its parents that offers AXPress (a
/// text inside a link, an image inside a button).
fn pressable(computer: &dyn Computer, pid: i32, element: &Element) -> ElementRef {
    let presses = |e: &Element| e.actions.iter().any(|a| a == AxAction::Press.name());
    if element.actions.is_empty() || presses(element) {
        return element.reference(pid);
    }
    let mut path = element.path.clone();
    for _ in 0..CLIMB {
        if path.pop().is_none() {
            break;
        }
        let up = ElementRef::new(pid, path.clone());
        if let Ok(tree) = computer.tree(&up, Budget::new(0, 1))
            && presses(&tree.root.element)
        {
            return up.expecting(&tree.root.element.role);
        }
    }
    element.reference(pid)
}

impl Core {
    /// computer.steps.run: the steps in order, as one task of Eris's, until one fails.
    pub(crate) fn computer_steps_run(
        &self,
        caller: &str,
        params: ComputerStepsRunParams,
    ) -> Answer {
        let control = Permission::ComputerControl(params.scope.clone());
        desk_only(caller, &control, "computer.steps.run")?;
        self.check(caller, &control, &Target::None)?;
        let computer = self.computer.computer()?;
        let task = params.task.as_deref().unwrap_or("steps");
        let (result, _) = in_task(task, || {
            self.run_steps(computer.as_ref(), &params.steps, &params.scope)
        });
        json(result)
    }

    fn run_steps(
        &self,
        computer: &dyn Computer,
        steps: &[ComputerStep],
        scope: &ComputerControlPermission,
    ) -> ComputerStepsRunResult {
        // At most 50 steps (the spec's maxItems): a count always fits.
        let count = |n: usize| u64::try_from(n).unwrap_or(u64::MAX);
        for (at, step) in steps.iter().enumerate() {
            if let Err(failure) = self.run_step(computer, step, scope) {
                return ComputerStepsRunResult {
                    done: count(at),
                    failed: Some(ComputerStepFailure {
                        at: count(at),
                        gone: failure.gone,
                        code: Some(failure.error.code),
                        message: failure.error.message,
                    }),
                };
            }
        }
        ComputerStepsRunResult {
            done: count(steps.len()),
            failed: None,
        }
    }

    /// One act of Eris's through the pipeline.
    fn as_eris(
        &self,
        method: ApprovalAction,
        actions: Vec<Action>,
        reach: Reach,
        scope: &ComputerControlPermission,
    ) -> Result<(), Failure> {
        let act = Act {
            method,
            actions,
            reach,
            scope: scope.clone(),
            invocation: None,
        };
        self.act_through(ERIS, act)?;
        Ok(())
    }

    fn run_step(
        &self,
        computer: &dyn Computer,
        step: &ComputerStep,
        scope: &ComputerControlPermission,
    ) -> Result<(), Failure> {
        let app = running(computer, &step.app)?;
        if step.act == ComputerStepAct::Open {
            return self.bring(step, app.as_ref(), scope);
        }
        let app = app.ok_or_else(|| not_running(step))?;
        match step.act {
            ComputerStepAct::Open => Ok(()),
            ComputerStepAct::Press => {
                let element = find_waiting(computer, app.pid, step)?;
                let target = pressable(computer, app.pid, &element);
                let press = Action::Perform {
                    element: target,
                    action: AxAction::Press,
                };
                let method = ApprovalAction::ComputerAxPerform;
                self.as_eris(method, vec![press], Reach::Pid(app.pid), scope)
            }
            ComputerStepAct::Set => {
                let element = find_waiting(computer, app.pid, step)?;
                let target = element.reference(app.pid);
                let value = step.value.clone().unwrap_or_default();
                let set = Action::Set {
                    element: target.clone(),
                    setting: Setting::Value(value.clone()),
                };
                let method = ApprovalAction::ComputerAxPerform;
                match self.as_eris(method, vec![set], Reach::Pid(app.pid), scope) {
                    Err(failure) if failure.error.code == ErrorCode::InvalidParams => {
                        self.type_over(computer, &app, target, value, scope)
                    }
                    done => done,
                }
            }
            ComputerStepAct::Keys => {
                let chords = (step.keys.iter().flatten())
                    .map(|chord| Chord::parse(chord).map(Action::Key))
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(sys_error)?;
                if chords.is_empty() {
                    return Ok(());
                }
                self.to_front(computer, &app, scope)?;
                let method = ApprovalAction::ComputerInputKeys;
                self.as_eris(method, chords, Reach::Frontmost, scope)
            }
        }
    }

    /// An open: the app forward, launched when it does not run, nothing when it is in front.
    fn bring(
        &self,
        step: &ComputerStep,
        running: Option<&App>,
        scope: &ComputerControlPermission,
    ) -> Result<(), Failure> {
        match running {
            Some(app) if app.active => Ok(()),
            Some(app) => {
                let activate = Action::App {
                    pid: app.pid,
                    op: AppOp::Activate,
                };
                let method = ApprovalAction::ComputerAppsActivate;
                self.as_eris(method, vec![activate], Reach::Pid(app.pid), scope)
            }
            None => {
                let launch = Launch::BundleId(step.app.clone());
                self.launch_unwritten(ERIS, None, &launch)?;
                let method = ApprovalAction::ComputerAppsLaunch;
                let reach = Reach::Bundle(step.app.clone());
                self.as_eris(method, vec![Action::Launch(launch)], reach, scope)
            }
        }
    }

    /// Bring `app` in front for keys, unless it is.
    fn to_front(
        &self,
        computer: &dyn Computer,
        app: &App,
        scope: &ComputerControlPermission,
    ) -> Result<(), Failure> {
        let front = computer.front_app().map_err(sys_error)?;
        if front.is_some_and(|front| front.pid == app.pid) {
            return Ok(());
        }
        let activate = Action::App {
            pid: app.pid,
            op: AppOp::Activate,
        };
        let method = ApprovalAction::ComputerAppsActivate;
        self.as_eris(method, vec![activate], Reach::Pid(app.pid), scope)
    }

    /// A field that takes no value: focused, its text selected, and `value` typed over it.
    fn type_over(
        &self,
        computer: &dyn Computer,
        app: &App,
        field: ElementRef,
        value: String,
        scope: &ComputerControlPermission,
    ) -> Result<(), Failure> {
        self.to_front(computer, app, scope)?;
        let focus = Action::Set {
            element: field,
            setting: Setting::Focused(true),
        };
        let method = ApprovalAction::ComputerAxPerform;
        self.as_eris(method, vec![focus], Reach::Pid(app.pid), scope)?;
        let all = Chord::parse(SELECT_ALL).map_err(sys_error)?;
        let keys = ApprovalAction::ComputerInputKeys;
        self.as_eris(keys, vec![Action::Key(all)], Reach::Frontmost, scope)?;
        if value.is_empty() {
            return Ok(());
        }
        let typed = ApprovalAction::ComputerInputType;
        self.as_eris(typed, vec![Action::Text(value)], Reach::Frontmost, scope)
    }
}
