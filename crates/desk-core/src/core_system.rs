//! system.* (ADR 0465): the computer itself, through the `desk_sys::system::System` the app gives
//! (`Core::with_system`; `os()` in desk-boot, `FakeSystem` in tests). `system.state` needs
//! `system:read`; `system.set` and `system.act` need `system:control` naming every group the call
//! touches. An agent's restart, shut-down and log-out wait for the person's approval, once at a
//! time (ADR 0078); every other act and change is reversible or harmless and passes the permission
//! check alone. Hands-free use calls the same system (`core_voice`), with its own spoken tiers.
//! A desk given none answers `unsupported`.
//!
//! The built-in `endue.system` runs agents' commands (ADR 0470) and names each one's invocation in
//! `system.act`, so the act takes the agent's tier: its restart, shut-down and log-out were held at
//! cmd.invoke and run once approved; its lock, sleep and display sleep run when the person's line of
//! the agent's turn asked for them (`system_asked`) and wait for the person otherwise.

use std::collections::HashSet;
use std::sync::{Arc, Mutex};

use desk_bridge::{
    BridgeError, ErrorCode, Permission, SystemAct, SystemActParams, SystemActResult,
    SystemAppearance, SystemControlPermission, SystemGroup, SystemPower, SystemSetParams,
    SystemState, SystemStateParams, True,
};
use desk_sys::system::{self, Act, Appearance, Shot, State, System, Unsupported};

use crate::agent_runs::RUNS;
use crate::approval_action::Action;
use crate::approvals::in_task;
use crate::core_cmd::AgentInvocation;
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;
use crate::system_asked::asks_for;

/// The built-in app whose system.act may name an agent's invocation.
const SYSTEM_APP: &str = "endue.system";

/// The system the core acts on: `Unsupported` until the app gives one; and the invocations
/// `endue.system` has already acted for, each good for one act.
pub(crate) struct Seat(Mutex<Arc<dyn System>>, Mutex<HashSet<String>>);

impl Default for Seat {
    fn default() -> Self {
        Self(Mutex::new(Arc::new(Unsupported)), Mutex::default())
    }
}

/// The group of each act (#1097): the displays, the session, the power.
fn group_of(act: SystemAct) -> SystemGroup {
    match act {
        SystemAct::SleepDisplay | SystemAct::Screenshot => SystemGroup::Display,
        SystemAct::Lock | SystemAct::LogOut => SystemGroup::Session,
        SystemAct::Sleep | SystemAct::Restart | SystemAct::ShutDown => SystemGroup::Power,
    }
}

/// The acts an agent waits for the person on: what ends the person's work.
fn irreversible(act: SystemAct) -> bool {
    matches!(
        act,
        SystemAct::Restart | SystemAct::ShutDown | SystemAct::LogOut
    )
}

fn name_of(act: SystemAct) -> &'static str {
    match act {
        SystemAct::SleepDisplay => "sleep-display",
        SystemAct::Lock => "lock",
        SystemAct::Sleep => "sleep",
        SystemAct::Restart => "restart",
        SystemAct::ShutDown => "shut-down",
        SystemAct::LogOut => "log-out",
        SystemAct::Screenshot => "screenshot",
    }
}

fn appearance_in(appearance: SystemAppearance) -> Appearance {
    match appearance {
        SystemAppearance::Light => Appearance::Light,
        SystemAppearance::Dark => Appearance::Dark,
    }
}

fn state_out(state: State) -> SystemState {
    SystemState {
        volume: u64::from(state.sound.volume),
        muted: state.sound.muted,
        appearance: match state.appearance {
            Appearance::Light => SystemAppearance::Light,
            Appearance::Dark => SystemAppearance::Dark,
        },
        power: SystemPower {
            battery: state.power.battery,
            charge: state.power.charge.map(u64::from),
            charging: state.power.charging,
            minutes_left: state.power.minutes_left.map(u64::from),
        },
    }
}

impl Core {
    /// Serve system.* and hands-free use's system acts through `system`: macOS's tools in the
    /// app, a fake in tests.
    pub fn with_system(self, system: Arc<dyn System>) -> Self {
        *self.system.0.lock().unwrap_or_else(|e| e.into_inner()) = system;
        self
    }

    /// The system the core acts on.
    pub(crate) fn system(&self) -> Arc<dyn System> {
        Arc::clone(&self.system.0.lock().unwrap_or_else(|e| e.into_inner()))
    }

    fn system_state_now(&self) -> Answer {
        let state = system::state(self.system().as_ref()).map_err(sys_error)?;
        json(state_out(state))
    }

    pub(crate) fn system_state(&self, caller: &str, params: SystemStateParams) -> Answer {
        self.check(caller, &Permission::SystemRead(params.scope), &Target::None)?;
        self.system_state_now()
    }

    pub(crate) fn system_set(&self, caller: &str, params: SystemSetParams) -> Answer {
        let SystemSetParams {
            volume,
            muted,
            appearance,
            scope,
        } = params;
        let mut groups = Vec::new();
        if volume.is_some() || muted.is_some() {
            groups.push(SystemGroup::Sound);
        }
        if appearance.is_some() {
            groups.push(SystemGroup::Appearance);
        }
        if groups.is_empty() {
            let none = "give volume, muted or appearance";
            return Err(error(ErrorCode::InvalidParams, none.to_owned()));
        }
        let volume = volume
            .map(|v| u8::try_from(v).ok().filter(|v| *v <= system::MAX_VOLUME))
            .map(|v| v.ok_or_else(out_of_range))
            .transpose()?;
        let scope = within(scope, &groups)?;
        self.check(caller, &scope, &Target::None)?;
        let system = self.system();
        if let Some(volume) = volume {
            system.set_volume(volume).map_err(sys_error)?;
        }
        if let Some(muted) = muted {
            system.set_muted(muted).map_err(sys_error)?;
        }
        if let Some(appearance) = appearance {
            let appearance = appearance_in(appearance);
            system.set_appearance(appearance).map_err(sys_error)?;
        }
        self.system_state_now()
    }

    pub(crate) fn system_act(&self, caller: &str, params: SystemActParams) -> Answer {
        let SystemActParams {
            act,
            to,
            scope,
            invocation_id,
        } = params;
        let agent = match invocation_id {
            Some(id) => self.system_invocation(caller, &id, act)?,
            None => None,
        };
        let act_out = match act {
            SystemAct::SleepDisplay => Act::SleepDisplay,
            SystemAct::Lock => Act::Lock,
            SystemAct::Sleep => Act::Sleep,
            SystemAct::Restart => Act::Restart,
            SystemAct::ShutDown => Act::ShutDown,
            SystemAct::LogOut => Act::LogOut,
            SystemAct::Screenshot => Act::Screenshot(self.shot(to.as_deref())?),
        };
        if act != SystemAct::Screenshot && to.is_some() {
            let only = "to is for a screenshot only";
            return Err(error(ErrorCode::InvalidParams, only.to_owned()));
        }
        let scope = within(scope, &[group_of(act)])?;
        if let Some(agent) = agent {
            // The app runs its agent's command: the app's grant does the act, the agent's tier
            // says whether the person is asked first.
            self.check(caller, &scope, &Target::None)?;
            if matches!(
                act,
                SystemAct::Lock | SystemAct::Sleep | SystemAct::SleepDisplay
            ) {
                self.hold_unasked_act(&agent, &scope, act)?;
            }
        } else if irreversible(act) {
            let action = Action::System { act: name_of(act) };
            self.authorize_action(caller, &scope, action)?;
        } else {
            self.check(caller, &scope, &Target::None)?;
        }
        self.system().act(&act_out).map_err(sys_error)?;
        json(SystemActResult { done: True })
    }

    /// The agent `endue.system`'s pending command `invocation` runs for, when an agent asked for it
    /// (`None`: the person ran the command); spent after one act. Any other caller, an id that is
    /// not the app's pending command for this act, or a spent one is `invalid_params`.
    fn system_invocation(
        &self,
        caller: &str,
        invocation: &str,
        act: SystemAct,
    ) -> Result<Option<AgentInvocation>, BridgeError> {
        let invalid = || {
            let why = "only endue.system names the invocation of its own pending command";
            error(ErrorCode::InvalidParams, why.to_owned())
        };
        if !self.trusted_builtin(caller, SYSTEM_APP) {
            return Err(invalid());
        }
        let command = format!("{SYSTEM_APP}.{}", name_of(act));
        let agent = self
            .cmd_agent(caller, invocation, Some(&command))
            .map_err(|_| invalid())?;
        let fresh = self
            .system
            .1
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(invocation.to_owned());
        if !fresh {
            return Err(invalid());
        }
        Ok(agent)
    }

    /// An agent's lock, sleep or display sleep: no card when the person's line of its turn asked
    /// for the act, else the person's approval, once, as the run that waits on it.
    fn hold_unasked_act(
        &self,
        agent: &AgentInvocation,
        scope: &Permission,
        act: SystemAct,
    ) -> Result<(), BridgeError> {
        let line = agent.turn.as_deref().and_then(|t| self.turn_stops.line(t));
        if line.is_some_and(|line| asks_for(&line, act)) {
            return Ok(());
        }
        let action = Action::System { act: name_of(act) };
        let hold = || {
            self.held_as(Some(&agent.run), || {
                self.hold_checked(&agent.caller, scope, action, true)
            })
        };
        let held = match &agent.turn {
            Some(turn) => in_task(turn, hold).0,
            None => hold(),
        };
        self.change_run(RUNS, &agent.run, |item| {
            item.state = desk_bridge::RunState::Running;
            item.approval = None;
        });
        held
    }

    /// Where a screenshot goes: the clipboard, or a path rooted as bridge paths are.
    fn shot(&self, to: Option<&str>) -> Result<Shot, BridgeError> {
        match to {
            None | Some("clipboard") => Ok(Shot::Clipboard),
            Some(path) => {
                let path = self.resolve(path)?;
                Shot::parse(path.to_str()).map_err(sys_error)
            }
        }
    }
}

/// The scope, when it names every group in `touched`: a group it leaves out is `permission_denied`
/// naming the scope the call needs, as a target outside a scope is.
fn within(
    scope: SystemControlPermission,
    touched: &[SystemGroup],
) -> Result<Permission, BridgeError> {
    let missing: Vec<&SystemGroup> = touched
        .iter()
        .filter(|group| !scope.groups.contains(group))
        .collect();
    if missing.is_empty() {
        return Ok(Permission::SystemControl(scope));
    }
    let mut needed = scope;
    needed.groups.extend(missing.iter().copied());
    Err(BridgeError {
        code: ErrorCode::PermissionDenied,
        message: format!("the scope does not name the groups {missing:?}"),
        permission: Some(Permission::SystemControl(needed)),
    })
}

fn out_of_range() -> BridgeError {
    let message = format!("the volume is from 0 to {}", system::MAX_VOLUME);
    error(ErrorCode::InvalidParams, message)
}
