//! Whose act an act on the computer is (ADR 0123): an agent's own call, or an app's on an agent's
//! invocation, which is that agent's, within its allowlist; and how it waits for the person, on
//! that agent's run and in its turn.

use desk_bridge::{
    ApprovalAction, BridgeError, ComputerControlPermission, ErrorCode, Permission, RunState,
};
use desk_computer::apps::App;

use super::act::{Act, Reach};
use super::runs::Ended;
use crate::agent_runs::RUNS;
use crate::agents::agent_of;
use crate::approvals::{Action as Approval, in_task};
use crate::handler::{Core, error};
use crate::perm::Target;

/// Whose act it is, when it is an agent's: the agent's caller id and the run it is recorded on.
/// `delegated`: an app acts on the agent's invocation, whose run is the invocation's.
pub(super) struct Acting {
    pub(super) agent: String,
    pub(super) run: Option<String>,
    pub(super) delegated: bool,
    pub(super) turn: Option<String>,
}

/// Why no agent acts on the desk: its windows hold the person's cards and settings.
pub(super) const OWN: &str =
    "an agent may not operate the desk itself: its cards and settings are the person's";

/// Whether `pid` is the desk's own process; one below 0 is no process's.
pub(super) fn is_desk(pid: i32) -> bool {
    u32::try_from(pid).is_ok_and(|pid| pid == std::process::id())
}

impl Core {
    /// Whether `caller` may act on `app` under `scope`: an agent's grant is asked for by its card.
    pub(super) fn may_act(
        &self,
        caller: &str,
        scope: &Permission,
        app: Option<&str>,
    ) -> Result<(), BridgeError> {
        let target = Target::App(app);
        if agent_of(caller).is_some() {
            self.check_approval_scope(caller, scope, &target)
        } else {
            self.check(caller, scope, &target)
        }
    }

    /// Refuse an agent's act on the desk's own windows, and anyone's window act on them (ADR 0476):
    /// `app` is where it reaches, `end` where a drag ends. An agent's run ends with the refusal.
    pub(super) fn not_the_desk(
        &self,
        acting: Option<&Acting>,
        act: &Act,
        app: Option<&App>,
        end: Option<&App>,
    ) -> Result<(), BridgeError> {
        // The window's owner is known even when no running app has an entry for it.
        let own_window = act.method == ApprovalAction::ComputerWindowsAct
            && matches!(act.reach, Reach::Pid(pid) if is_desk(pid));
        let reaches = own_window || [app, end].into_iter().flatten().any(|app| is_desk(app.pid));
        if let (Some(acting), true) = (acting, reaches) {
            let refused = error(ErrorCode::PermissionDenied, OWN.to_owned());
            self.act_ended(acting, &Ended::of(OWN, "endue"), Err(&refused));
            return Err(refused);
        }
        if own_window {
            let why = "computer.windows.act can only control other apps' windows";
            return Err(error(ErrorCode::PermissionDenied, why.to_owned()));
        }
        Ok(())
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

    /// `cancelled` once the person stopped the turn `acting` acts in: brain.stop cannot take back a
    /// command that was sent, and one that makes several acts goes on by itself (ADR 0976).
    pub(super) fn goes_on(&self, acting: &Acting) -> Result<(), BridgeError> {
        let turn = acting.turn.as_deref();
        if turn.is_some_and(|turn| self.turn_stops.was_stopped(turn)) {
            let stopped = "the person stopped this request".to_owned();
            return Err(error(ErrorCode::Cancelled, stopped));
        }
        Ok(())
    }

    /// Hold the act for the person as its agent's, within the agent's turn; its run waits on the
    /// card. A refused act of the agent's own ends its run.
    pub(super) fn approve_act(
        &self,
        acting: &Acting,
        scope: &Permission,
        approval: Approval<'_>,
    ) -> Result<(), BridgeError> {
        let app = match &approval {
            Approval::Computer { name, .. } => *name,
            _ => None,
        };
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
            if let Some(app) = app.filter(|_| self.run_asked(run)) {
                self.computer.tally.asked(app, held.is_ok());
            }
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
