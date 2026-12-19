//! The pipeline of every act (ADR 0123). It finds the app the act reaches, checks the caller's
//! `computer:control` and the scope's apps against it, and works out whose act it is: an agent's
//! own (`agent:<id>`), or an app's on an agent's invocation (`invocationId`, capped by that
//! agent's allowlist). Then it holds an agent's act for the person's approval (ADR 0078; "Allow
//! for this task" covers the same app until the turn ends), tells the banner, and runs it through
//! the core's `Control`. An agent's act is a run on the runs board, with a screenshot after it.

use std::sync::Arc;

use desk_bridge::{
    ApprovalAction, BridgeError, ComputerActivityState, ComputerControlPermission, ComputerDone,
    ErrorCode, Permission, RunState,
};
use desk_computer::apps::{App, AppOp};
use desk_computer::screen::WindowAct;
use desk_computer::{Action, Computer, Done, HandsState, Point};

use super::{app_at, app_of, frontmost, label, map, run, trail};
use crate::agent_runs::RUNS;
use crate::agents::agent_of;
use crate::approvals::{Action as Approval, in_task};
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;

/// How to find the app an act reaches.
pub(crate) enum Reach {
    /// The app under the pointer at this point (the mouse).
    Point(Point),
    /// A drag: the app it starts on, and the one it ends on.
    Drag(Point, Point),
    /// The frontmost app (the keyboard, and a scroll where the pointer is).
    Frontmost,
    /// The frontmost window at the live pointer (a scroll without coordinates).
    Pointer,
    /// A running app by pid.
    Pid(i32),
    /// An app by bundle id, running or not.
    Bundle(String),
    /// An app by bundle id and the name to show while it is not running (opening a document).
    Named(String, String),
    /// No app known before the act (launching by path).
    Unknown,
}

/// One act asked for over the bridge: its method, what it does (a keys call is several chords),
/// the app it reaches, the scope it carries and the invocation it serves.
pub(crate) struct Act {
    pub(crate) method: ApprovalAction,
    pub(crate) actions: Vec<Action>,
    pub(crate) reach: Reach,
    pub(crate) scope: ComputerControlPermission,
    pub(crate) invocation: Option<String>,
}

/// Whose act it is, when it is an agent's: the agent's caller id and the run it is recorded on.
/// `delegated`: an app acts on the agent's invocation, whose run is the invocation's.
pub(super) struct Acting {
    pub(super) agent: String,
    pub(super) run: Option<String>,
    pub(super) delegated: bool,
    pub(super) turn: Option<String>,
}

impl Core {
    pub(crate) fn computer_act(&self, caller: &str, act: Act) -> Answer {
        json(self.act_through(caller, act)?.0)
    }

    /// Run `act` through the pipeline: what it did, and the last action's own answer.
    pub(crate) fn act_through(
        &self,
        caller: &str,
        act: Act,
    ) -> Result<(ComputerDone, Option<Done>), BridgeError> {
        let control = self.computer.control()?;
        let computer = Arc::clone(control.computer());
        let (app, end) = reach(computer.as_ref(), &act.reach)?;
        let bundle = app.as_ref().and_then(|a| a.bundle_id.as_deref());
        let scope = Permission::ComputerControl(act.scope.clone());
        let check = |app| {
            let target = Target::App(app);
            if agent_of(caller).is_some() {
                self.check_approval_scope(caller, &scope, &target)
            } else {
                self.check(caller, &scope, &target)
            }
        };
        check(bundle)?;
        let end_bundle = end
            .as_ref()
            .map(|app| app.as_ref().and_then(|app| app.bundle_id.as_deref()));
        if let Some(end_bundle) = end_bundle {
            check(end_bundle)?;
        }
        let invocation = act.invocation.as_deref();
        let acting = self.acting(caller, act.method, invocation, bundle, end_bundle)?;
        let desk = std::process::id() as i32;
        // A window act is only for other apps (ADR 0476). The window's owner PID
        // is known even when the running app list has no entry for it.
        let own_window = act.method == ApprovalAction::ComputerWindowsAct
            && matches!(act.reach, Reach::Pid(pid) if pid == desk);
        // The desk's own windows hold the person's cards and settings: no agent operates them.
        let ends_in_desk = matches!(&end, Some(Some(app)) if app.pid == desk);
        if let Some(acting) = &acting
            && (own_window || app.as_ref().is_some_and(|a| a.pid == desk) || ends_in_desk)
        {
            let own =
                "an agent may not operate the desk itself: its cards and settings are the person's";
            let refused = error(ErrorCode::PermissionDenied, own.to_owned());
            self.act_ended(acting, own, "endue", Err(&refused));
            return Err(refused);
        }
        if own_window {
            let why = "computer.windows.act can only control other apps' windows";
            return Err(error(ErrorCode::PermissionDenied, why.to_owned()));
        }
        let what = act
            .actions
            .iter()
            .map(Action::describe)
            .collect::<Vec<_>>()
            .join(", then ");
        let start_label = label(app.as_ref());
        let spans_apps = end_bundle.is_some_and(|end| end.is_none() || end != bundle);
        let label = if spans_apps {
            let end_label = label(end.as_ref().and_then(Option::as_ref));
            format!("{start_label} to {end_label}")
        } else {
            start_label
        };
        let summary = match &app {
            // An open names its app already: "open … in Numbers".
            Some(_) if act.method == ApprovalAction::ComputerFilesOpen => what.clone(),
            Some(app) if !spans_apps => format!("{what} in {}", app.name),
            Some(_) => format!("{what} from {label}"),
            None => what.clone(),
        };
        if let Some(acting) = &acting {
            let fresh = || self.approvals().apps.generation();
            let epoch = fresh();
            if self.computer_stopped() {
                let stopped = error(ErrorCode::Cancelled, "computer use is stopped".to_owned());
                self.act_ended(acting, &summary, &label, Err(&stopped));
                return Err(stopped);
            }
            // A hide is undone by showing the app again (ADR 0662): no card, as a move.
            let hides = !act.actions.is_empty()
                && act.actions.iter().all(|a| {
                    matches!(
                        a,
                        Action::App {
                            op: AppOp::Hide,
                            ..
                        }
                    )
                });
            let harmless = hides
                || matches!(
                    act.method,
                    ApprovalAction::ComputerInputMove | ApprovalAction::ComputerInputScroll
                );
            if !harmless {
                let approval = Approval::Computer {
                    method: act.method,
                    app: bundle.filter(|_| !spans_apps),
                    name: app.as_ref().map(|app| app.name.as_str()),
                    label: &label,
                    summary: &summary,
                    // Closing a window may lose work: asked every time, as quit is.
                    each: act.actions.iter().any(|a| {
                        matches!(
                            a,
                            Action::Window {
                                act: WindowAct::Close,
                                ..
                            }
                        )
                    }),
                };
                self.approve_act(acting, &scope, approval)?;
            }
            let check = || {
                if let Some(invocation) = &act.invocation {
                    self.cmd_agent(caller, invocation, None)?;
                }
                let (now, to) = reach(computer.as_ref(), &act.reach)?;
                if epoch != fresh()
                    || identity(now.as_ref()) != identity(app.as_ref())
                    || to.as_ref().map(|app| identity(app.as_ref()))
                        != end.as_ref().map(|app| identity(app.as_ref()))
                {
                    return Err(error(
                        ErrorCode::Cancelled,
                        "the app or computer approval changed before input".to_owned(),
                    ));
                }
                Ok(())
            };
            if let Err(failed) = check() {
                self.act_ended(acting, &summary, &label, Err(&failed));
                return Err(failed);
            }
        }
        let agent = acting.as_ref().and_then(|a| agent_of(&a.agent));
        let run_id = acting.as_ref().and_then(|a| a.run.clone());
        let name = app.as_ref().map(|a| a.name.as_str());
        let tell = |state| {
            let action = Some(what.as_str());
            self.activity(state, caller, agent, action, name, run_id.as_deref());
        };
        tell(ComputerActivityState::Acting);
        // While the person's hands are on the computer its next input waits; it goes on only
        // into the app it was allowed for (ADR 0784).
        let watch = |hands| {
            if hands == HandsState::Back {
                (still(computer.as_ref(), &act.reach, (&app, &end)))
                    .map_err(|e| desk_computer::Error::new(e.code, e.message))?;
            }
            tell(match hands {
                HandsState::Waiting => ComputerActivityState::Waiting,
                HandsState::Back => ComputerActivityState::Acting,
            });
            Ok(())
        };
        let trail = trail::Pending::of(acting.as_ref(), computer.as_ref(), &act.actions);
        let mut events = 0;
        let mut last: Option<Done> = None;
        for action in act.actions {
            // Each step reaches the approved app or none runs: the person, or a step before, may
            // have brought another app to the front while the card waited.
            let moved = still(computer.as_ref(), &act.reach, (&app, &end))
                .and_then(|()| run(&control, action, &watch));
            match moved {
                Ok(done) => {
                    events += u64::from(done.events);
                    last = Some(done);
                }
                Err(failed) => {
                    tell(ComputerActivityState::Failed);
                    if let Some(acting) = &acting {
                        self.act_ended(acting, &summary, &label, Err(&failed));
                    }
                    return Err(failed);
                }
            }
        }
        tell(ComputerActivityState::Done);
        if let Some(acting) = &acting {
            self.act_ended(acting, &summary, &label, Ok(()));
            self.trail_act(trail, app.as_ref(), last.as_ref());
        }
        let (element, reached) = last.as_ref().map_or((None, None), |done| {
            (done.element.clone(), done.app.clone())
        });
        let done = ComputerDone {
            summary,
            events,
            app: reached.or(app).map(map::app),
            element: element.map(|e| map::element(e, None)),
            run_id,
        };
        Ok((done, last))
    }

    /// Whose act this is: an agent's own call is a new run of its own; an app's act on an agent's
    /// invocation is that agent's, on the invocation's run, within the agent's allowlist. Any other
    /// call is its caller's own.
    pub(super) fn acting(
        &self,
        caller: &str,
        method: ApprovalAction,
        invocation: Option<&str>,
        app: Option<&str>,
        end: Option<Option<&str>>,
    ) -> Result<Option<Acting>, BridgeError> {
        if agent_of(caller).is_some() {
            let run = self.run_started(caller, super::runs::method_name(method), None);
            return Ok(Some(Acting {
                agent: caller.to_owned(),
                run,
                delegated: false,
                turn: None,
            }));
        }
        let Some(id) = invocation else {
            return Ok(None);
        };
        let Some(agent) = self.cmd_agent(caller, id, None)? else {
            return Ok(None);
        };
        for app in std::iter::once(app).chain(end) {
            let narrowed = Permission::ComputerControl(ComputerControlPermission {
                permission: Default::default(),
                apps: app.map(|app| vec![app.to_owned()]),
            });
            self.check_approval_scope(&agent.caller, &narrowed, &Target::App(app))?;
        }
        Ok(Some(Acting {
            agent: agent.caller,
            run: Some(agent.run),
            delegated: true,
            turn: agent.turn,
        }))
    }

    /// Hold the act for the person as its agent's, within the agent's turn; its run waits on the
    /// card. A refused act of the agent's own ends its run.
    pub(super) fn approve_act(
        &self,
        acting: &Acting,
        scope: &Permission,
        approval: Approval<'_>,
    ) -> Result<(), BridgeError> {
        let hold = || {
            self.held_as(acting.run.as_deref(), || {
                self.hold(&acting.agent, scope, approval)
            })
        };
        let held = match &acting.turn {
            Some(turn) => in_task(turn, hold).0,
            None => hold(),
        };
        if let Some(run) = &acting.run {
            match &held {
                Err(refused) if !acting.delegated => {
                    let why = Some(refused.message.clone());
                    self.end_run(RUNS, run, RunState::Cancelled, why);
                }
                _ => self.change_run(RUNS, run, |item| {
                    item.state = RunState::Running;
                    item.approval = None;
                }),
            }
        }
        held
    }
}

fn identity(app: Option<&App>) -> Option<(i32, Option<&str>)> {
    app.map(|app| (app.pid, app.bundle_id.as_deref()))
}

/// The app an act reaches (`None`: the screen) and, for a drag, the one it ends on.
type Reached = (Option<App>, Option<Option<App>>);

/// Whether an act that finds its app where the pointer or the focus is (`reach`) still finds the
/// one it was checked against (`then`); an act on a named app finds the same app every time.
fn still(
    computer: &dyn Computer,
    reach: &Reach,
    then: (&Option<App>, &Option<Option<App>>),
) -> Result<(), BridgeError> {
    if !matches!(reach, Reach::Point(_) | Reach::Drag(..) | Reach::Frontmost) {
        return Ok(());
    }
    let (app, end) = self::reach(computer, reach)?;
    let pid = |app: &Option<App>| app.as_ref().map(|a| a.pid);
    let ends = |end: &Option<Option<App>>| end.as_ref().map(pid);
    if pid(&app) == pid(then.0) && ends(&end) == ends(then.1) {
        return Ok(());
    }
    let now = app.as_ref().map_or("the screen", |a| a.name.as_str());
    Err(error(
        ErrorCode::Cancelled,
        format!("{now} is where it would act now, not the app it was allowed for: ask again"),
    ))
}

fn reach(computer: &dyn Computer, reach: &Reach) -> Result<Reached, BridgeError> {
    Ok(match reach {
        Reach::Point(point) => (app_at(computer, *point)?, None),
        Reach::Drag(from, to) => (app_at(computer, *from)?, Some(app_at(computer, *to)?)),
        Reach::Frontmost => (frontmost(computer)?, None),
        Reach::Pointer => (
            app_at(computer, computer.pointer_position().map_err(sys_error)?)?,
            None,
        ),
        Reach::Pid(pid) => (app_of(computer, *pid)?, None),
        Reach::Bundle(id) | Reach::Named(id, _) => {
            let apps = computer.apps().map_err(crate::handler::sys_error)?;
            let running = apps
                .into_iter()
                .find(|a| a.bundle_id.as_deref() == Some(id));
            let shown = match reach {
                Reach::Named(_, name) => name,
                _ => id,
            };
            let named = || App {
                pid: 0,
                name: shown.clone(),
                bundle_id: Some(id.clone()),
                path: None,
                active: false,
                hidden: false,
                regular: true,
            };
            (Some(running.unwrap_or_else(named)), None)
        }
        Reach::Unknown => (None, None),
    })
}
