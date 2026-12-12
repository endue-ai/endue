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
//!
//! ADR 0471's radios, brightness, focus, awake hold and panes are in `core_system_more`, ADR 0660's
//! output, input source and media keys in `core_system_media`, and the disk's space (ADR 0625) here.

use std::collections::HashSet;
use std::sync::{Arc, Mutex};

use desk_bridge::{
    BridgeError, ErrorCode, Permission, SystemAct, SystemActParams, SystemActResult,
    SystemAppearance, SystemAwake, SystemControlPermission, SystemDisk, SystemGroup, SystemPower,
    SystemSetParams, SystemState, SystemStateParams, True,
};
use desk_sys::system::{self, Act, Appearance, Shot, State, System, Unsupported};

use crate::agent_runs::RUNS;
use crate::approval_action::Action;
use crate::approvals::in_task;
use crate::core_cmd::AgentInvocation;
use crate::core_system_media::{device_set, media_key};
use crate::core_system_more::more_set;
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;
use crate::system_asked::asks_for;

/// The built-in app whose system.act may name an agent's invocation.
const SYSTEM_APP: &str = "endue.system";

/// The system the core acts on: `Unsupported` until the app gives one; the invocations
/// `endue.system` has already acted for, each good for one act; the awake hold; and the turns a
/// radio change was approved in (ADR 0471).
pub(crate) struct Seat {
    system: Mutex<Arc<dyn System>>,
    spent: Mutex<HashSet<String>>,
    pub(crate) awake: Mutex<Option<SystemAwake>>,
    pub(crate) radio_turns: Mutex<HashSet<String>>,
}

impl Default for Seat {
    fn default() -> Self {
        Self {
            system: Mutex::new(Arc::new(Unsupported)),
            spent: Mutex::default(),
            awake: Mutex::default(),
            radio_turns: Mutex::default(),
        }
    }
}

/// The group of each act (#1097): the displays, the session, the power. open-settings takes its
/// pane's group (`core_system_more`).
fn group_of(act: SystemAct) -> SystemGroup {
    match act {
        SystemAct::SleepDisplay | SystemAct::Screenshot => SystemGroup::Display,
        SystemAct::Lock | SystemAct::LogOut => SystemGroup::Session,
        SystemAct::Sleep | SystemAct::Restart | SystemAct::ShutDown => SystemGroup::Power,
        SystemAct::KeepAwake | SystemAct::AllowSleep | SystemAct::OpenSettings => {
            SystemGroup::Power
        }
        SystemAct::PlayPause | SystemAct::Next | SystemAct::Previous => SystemGroup::Sound,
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
        SystemAct::KeepAwake => "keep-awake",
        SystemAct::AllowSleep => "allow-sleep",
        SystemAct::OpenSettings => "open-settings",
        SystemAct::PlayPause => "play-pause",
        SystemAct::Next => "next",
        SystemAct::Previous => "previous",
    }
}

/// The acts of ADR 0471, served by `core_system_more`.
fn more_act(act: SystemAct) -> bool {
    matches!(
        act,
        SystemAct::KeepAwake | SystemAct::AllowSleep | SystemAct::OpenSettings
    )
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
        brightness: None,
        focus: None,
        awake: None,
        wifi: None,
        bluetooth: None,
        disk: None,
        outputs: None,
        input_sources: None,
    }
}

impl Core {
    /// Serve system.* and hands-free use's system acts through `system`: macOS's tools in the
    /// app, a fake in tests.
    pub fn with_system(self, system: Arc<dyn System>) -> Self {
        *self.system.system.lock().unwrap_or_else(|e| e.into_inner()) = system;
        self
    }

    /// The system the core acts on.
    pub(crate) fn system(&self) -> Arc<dyn System> {
        Arc::clone(&self.system.system.lock().unwrap_or_else(|e| e.into_inner()))
    }

    /// The state now; with `radios`, Wi-Fi and Bluetooth too.
    fn system_state_now(&self, radios: bool) -> Answer {
        let system = self.system();
        let state = system::state(system.as_ref()).map_err(sys_error)?;
        let mut out = state_out(state);
        // The free space on the disk (ADR 0625): left out where it cannot be read.
        out.disk = system.disk().ok().map(|disk| SystemDisk {
            free: disk.free,
            total: disk.total,
        });
        self.system_state_more(&mut out, radios)?;
        self.system_state_devices(&mut out)?;
        json(out)
    }

    pub(crate) fn system_state(&self, caller: &str, params: SystemStateParams) -> Answer {
        self.check(caller, &Permission::SystemRead(params.scope), &Target::None)?;
        self.system_state_now(params.radios == Some(true))
    }

    pub(crate) fn system_set(&self, caller: &str, params: SystemSetParams) -> Answer {
        let more = more_set(&params)?;
        let devices = device_set(&params);
        let SystemSetParams {
            volume,
            muted,
            appearance,
            scope,
            invocation_id,
            ..
        } = params;
        let mut groups = more.groups();
        groups.extend(devices.groups());
        if volume.is_some() || muted.is_some() {
            groups.push(SystemGroup::Sound);
        }
        if appearance.is_some() {
            groups.push(SystemGroup::Appearance);
        }
        if groups.is_empty() {
            let none = "give volume, muted, output, inputSource, appearance, brightness, focus, wifi or bluetooth";
            return Err(error(ErrorCode::InvalidParams, none.to_owned()));
        }
        let volume = volume
            .map(|v| u8::try_from(v).ok().filter(|v| *v <= system::MAX_VOLUME))
            .map(|v| v.ok_or_else(out_of_range))
            .transpose()?;
        let scope = within(scope, &groups)?;
        match invocation_id {
            Some(id) => {
                let alone = volume.is_none() && muted.is_none() && appearance.is_none();
                let alone = alone && devices.none();
                self.radio_tier(caller, &id, &more, alone, &scope)?;
            }
            None => self.check(caller, &scope, &Target::None)?,
        }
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
        devices.apply(system.as_ref())?;
        more.apply(system.as_ref())?;
        self.system_state_now(false)
    }

    pub(crate) fn system_act(&self, caller: &str, params: SystemActParams) -> Answer {
        match params.act {
            act if more_act(act) => return self.system_act_more(caller, params),
            act if media_key(act).is_some() => return self.system_act_media(caller, params),
            _ => {}
        }
        let SystemActParams {
            act,
            to,
            scope,
            invocation_id,
            reason,
            run,
            minutes,
            pane,
        } = params;
        if reason.is_some() || run.is_some() || minutes.is_some() || pane.is_some() {
            let only = "reason, run and minutes are for keep-awake, pane for open-settings";
            return Err(error(ErrorCode::InvalidParams, only.to_owned()));
        }
        let agent = match invocation_id {
            Some(id) => self.system_invocation(caller, &id, name_of(act))?,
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
            // The acts of core_system_more and core_system_media were served above.
            other => return Err(error(ErrorCode::Internal, name_of(other).to_owned())),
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
            let action = Action::System {
                act: name_of(act),
                note: None,
            };
            self.authorize_action(caller, &scope, action)?;
        } else {
            self.check(caller, &scope, &Target::None)?;
        }
        self.system().act(&act_out).map_err(sys_error)?;
        json(SystemActResult { done: True })
    }

    /// The agent `endue.system`'s pending command `invocation` runs for, when an agent asked for it
    /// (`None`: the person ran the command); spent after one call. Any other caller, an id that is
    /// not the app's pending command `endue.system.<name>`, or a spent one is `invalid_params`.
    pub(crate) fn system_invocation(
        &self,
        caller: &str,
        invocation: &str,
        name: &str,
    ) -> Result<Option<AgentInvocation>, BridgeError> {
        let invalid = || {
            let why = "only endue.system names the invocation of its own pending command";
            error(ErrorCode::InvalidParams, why.to_owned())
        };
        if !self.trusted_builtin(caller, SYSTEM_APP) {
            return Err(invalid());
        }
        let command = format!("{SYSTEM_APP}.{name}");
        let agent = self
            .cmd_agent(caller, invocation, Some(&command))
            .map_err(|_| invalid())?;
        let fresh = self
            .system
            .spent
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
        let action = Action::System {
            act: name_of(act),
            note: None,
        };
        self.hold_for(agent, scope, action)
    }

    /// Hold `action` for the person's approval, once, as the run of `agent` that waits on it.
    pub(crate) fn hold_for(
        &self,
        agent: &AgentInvocation,
        scope: &Permission,
        action: Action<'_>,
    ) -> Result<(), BridgeError> {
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
pub(crate) fn within(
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
