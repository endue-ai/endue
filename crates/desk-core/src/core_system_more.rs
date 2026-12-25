//! What ED-05 adds to system.* (ADR 0471): Wi-Fi, Bluetooth, the brightness and do-not-disturb in
//! system.state and system.set, and the acts keep-awake, allow-sleep and open-settings. Where the
//! system has no supported way, the call is `unsupported` and the app offers the pane.
//!
//! An agent's radio change through `endue.system` names its invocation: it runs when the line of the
//! agent's turn names the radio or a radio change was approved in that turn already, and waits for
//! the person once otherwise; the card for Wi-Fi off says Eris stops answering when her brain is
//! remote. Brightness, do-not-disturb, the awake hold and the panes never wait. An awake hold for a
//! run shows on that run (`awake`) and ends with it.

use std::time::Duration;

use desk_bridge::{
    BrainName, BridgeError, ErrorCode, Permission, RunState, SystemAct, SystemActParams,
    SystemActResult, SystemAwake, SystemBluetooth, SystemBluetoothDevice, SystemGroup, SystemPane,
    SystemSetParams, SystemState, SystemWifi, True,
};
use desk_sys::system::{Pane, System};

use crate::approval_action::Action;
use crate::core_system::within;
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;
use crate::system_asked::{Radio, names_radio};
use crate::time::rfc3339_millis;

/// What the Wi-Fi-off card says when the brain in use is remote.
pub(crate) const OFFLINE: &str =
    "Eris answers over the network: with Wi-Fi off she stops answering until it is back.";

/// A hold's minutes when none are given, and the most.
const AWAKE_MINUTES: u32 = 60;
const AWAKE_MOST: u32 = 720;

/// system.set's changes of ADR 0471.
pub(crate) struct MoreSet {
    brightness: Option<u8>,
    focus: Option<bool>,
    wifi: Option<bool>,
    bluetooth: Option<bool>,
}

/// The changes of ADR 0471 in `params`; a brightness above 100 is `invalid_params`.
pub(crate) fn more_set(params: &SystemSetParams) -> Result<MoreSet, BridgeError> {
    let brightness = params
        .brightness
        .map(|b| u8::try_from(b).ok().filter(|b| *b <= 100))
        .map(|b| {
            b.ok_or_else(|| {
                error(
                    ErrorCode::InvalidParams,
                    "the brightness is from 0 to 100".into(),
                )
            })
        })
        .transpose()?;
    Ok(MoreSet {
        brightness,
        focus: params.focus,
        wifi: params.wifi,
        bluetooth: params.bluetooth,
    })
}

impl MoreSet {
    /// The groups these changes touch.
    pub(crate) fn groups(&self) -> Vec<SystemGroup> {
        let mut groups = Vec::new();
        if self.brightness.is_some() {
            groups.push(SystemGroup::Display);
        }
        if self.focus.is_some() {
            groups.push(SystemGroup::Focus);
        }
        if self.wifi.is_some() || self.bluetooth.is_some() {
            groups.push(SystemGroup::Radios);
        }
        groups
    }

    pub(crate) fn apply(&self, system: &dyn System) -> Result<(), BridgeError> {
        if let Some(level) = self.brightness {
            system.set_brightness(level).map_err(sys_error)?;
        }
        if let Some(on) = self.focus {
            system.set_focus(on).map_err(sys_error)?;
        }
        if let Some(on) = self.wifi {
            system.set_wifi(on).map_err(sys_error)?;
        }
        if let Some(on) = self.bluetooth {
            system.set_bluetooth(on).map_err(sys_error)?;
        }
        Ok(())
    }

    /// The one radio an agent's change turns, and to what.
    fn radio(&self) -> Option<(Radio, bool)> {
        match (self.wifi, self.bluetooth, self.brightness, self.focus) {
            (Some(on), None, None, None) => Some((Radio::Wifi, on)),
            (None, Some(on), None, None) => Some((Radio::Bluetooth, on)),
            _ => None,
        }
    }
}

/// What can be read and what has no way: `unsupported` is none, anything else fails the call.
pub(crate) fn readable<T>(read: Result<T, desk_sys::Error>) -> Result<Option<T>, BridgeError> {
    match read {
        Ok(value) => Ok(Some(value)),
        Err(e) if e.code == ErrorCode::Unsupported => Ok(None),
        Err(e) => Err(sys_error(e)),
    }
}

fn invalid(why: &str) -> BridgeError {
    error(ErrorCode::InvalidParams, why.to_owned())
}

fn pane_in(pane: SystemPane) -> (Pane, SystemGroup) {
    match pane {
        SystemPane::Wifi => (Pane::Wifi, SystemGroup::Radios),
        SystemPane::Bluetooth => (Pane::Bluetooth, SystemGroup::Radios),
        SystemPane::Displays => (Pane::Displays, SystemGroup::Display),
        SystemPane::Focus => (Pane::Focus, SystemGroup::Focus),
        SystemPane::Sound => (Pane::Sound, SystemGroup::Sound),
        SystemPane::Keyboard => (Pane::Keyboard, SystemGroup::Appearance),
        SystemPane::Battery => (Pane::Battery, SystemGroup::Power),
    }
}

impl Core {
    /// Fill in the brightness, do-not-disturb and the awake hold, and with `radios` Wi-Fi and
    /// Bluetooth.
    pub(crate) fn system_state_more(
        &self,
        out: &mut SystemState,
        radios: bool,
    ) -> Result<(), BridgeError> {
        let system = self.system();
        out.brightness = readable(system.brightness())?.map(u64::from);
        out.focus = readable(system.focus())?;
        out.awake = self.awake_now();
        if radios {
            out.wifi = readable(system.wifi())?.flatten().map(|wifi| SystemWifi {
                on: wifi.on,
                network: wifi.network,
            });
            out.bluetooth = readable(system.bluetooth())?.map(|b| SystemBluetooth {
                on: b.on,
                devices: (b.devices.into_iter())
                    .map(|d| SystemBluetoothDevice {
                        name: d.name,
                        connected: d.connected,
                    })
                    .collect(),
            });
        }
        Ok(())
    }

    /// An agent's radio change through `endue.system`: the one radio of its pending command, run
    /// when its turn's line names the radio or a radio change was approved in the turn already,
    /// held for the person once otherwise.
    pub(crate) fn radio_tier(
        &self,
        caller: &str,
        invocation: &str,
        more: &MoreSet,
        alone: bool,
        scope: &Permission,
    ) -> Result<(), BridgeError> {
        let Some((radio, on)) = more.radio().filter(|_| alone) else {
            return Err(invalid(
                "an agent's change turns one radio and nothing else",
            ));
        };
        let agent = self.system_invocation(caller, invocation, radio.name())?;
        self.check(caller, scope, &Target::None)?;
        let Some(agent) = agent else { return Ok(()) };
        let line = agent.turn.as_deref().and_then(|t| self.turn_stops.line(t));
        if line.is_some_and(|line| names_radio(&line, radio)) {
            return Ok(());
        }
        let approved = |turn: &String| {
            self.system
                .radio_turns
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .contains(turn)
        };
        if agent.turn.as_ref().is_some_and(approved) {
            return Ok(());
        }
        let act = match (radio, on) {
            (Radio::Wifi, true) => "wifi-on",
            (Radio::Wifi, false) => "wifi-off",
            (Radio::Bluetooth, true) => "bluetooth-on",
            (Radio::Bluetooth, false) => "bluetooth-off",
        };
        let note = (act == "wifi-off" && self.brain_is_remote()).then_some(OFFLINE);
        self.hold_for(&agent, scope, Action::System { act, note })?;
        if let Some(turn) = agent.turn {
            self.system
                .radio_turns
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .insert(turn);
        }
        Ok(())
    }

    /// Whether the brain turns go to now answers over the network.
    fn brain_is_remote(&self) -> bool {
        let chosen = self.talking().and_then(|picked| picked.chosen);
        matches!(
            chosen,
            Some(BrainName::Endue | BrainName::Claude | BrainName::Codex)
        )
    }

    /// keep-awake, allow-sleep and open-settings. None waits for the person.
    pub(crate) fn system_act_more(&self, caller: &str, params: SystemActParams) -> Answer {
        let SystemActParams {
            act,
            to,
            region,
            seconds,
            reason,
            run,
            minutes,
            pane,
            scope,
            invocation_id,
        } = params;
        let awake = act == SystemAct::KeepAwake;
        let settings = act == SystemAct::OpenSettings;
        let captures = to.is_some() || region.is_some() || seconds.is_some();
        if captures || (!awake && (reason.is_some() || run.is_some() || minutes.is_some())) {
            return Err(invalid(
                "reason, run and minutes are for keep-awake, to, region and seconds for a screenshot \
                 or a recording",
            ));
        }
        if pane.is_some() != settings {
            return Err(invalid("open-settings, and only it, names a pane"));
        }
        let group = pane.map_or(SystemGroup::Power, |p| pane_in(p).1);
        let scope = within(scope, &[group])?;
        if let Some(id) = &invocation_id {
            let name = match act {
                SystemAct::KeepAwake => "keep-awake",
                SystemAct::AllowSleep => "allow-sleep",
                _ => "open-settings",
            };
            self.system_invocation(caller, id, name)?;
        }
        self.check(caller, &scope, &Target::None)?;
        match (act, pane) {
            (SystemAct::KeepAwake, _) => self.keep_awake(reason, run, minutes)?,
            (SystemAct::AllowSleep, _) => self.allow_sleep()?,
            (_, Some(pane)) => self
                .system()
                .open_pane(pane_in(pane).0)
                .map_err(sys_error)?,
            _ => return Err(invalid("open-settings names a pane")),
        }
        json(SystemActResult {
            done: True,
            file: None,
        })
    }

    fn keep_awake(
        &self,
        reason: Option<String>,
        run: Option<String>,
        minutes: Option<u64>,
    ) -> Result<(), BridgeError> {
        let reason = reason
            .filter(|r| !r.trim().is_empty())
            .ok_or_else(|| invalid("keep-awake says why, in reason"))?;
        let minutes = match minutes {
            None => AWAKE_MINUTES,
            Some(m) => u32::try_from(m)
                .ok()
                .filter(|m| (1..=AWAKE_MOST).contains(m))
                .ok_or_else(|| invalid("minutes are from 1 to 720"))?,
        };
        if let Some(run) = &run {
            let live = self.runs_now().into_iter().any(|r| {
                r.item.id == *run && matches!(r.item.state, RunState::Running | RunState::Waiting)
            });
            if !live {
                return Err(invalid(&format!("no run {run} is working now")));
            }
        }
        self.system().keep_awake(Some(minutes)).map_err(sys_error)?;
        let until = self.clock.now() + Duration::from_secs(u64::from(minutes) * 60);
        let hold = SystemAwake {
            reason,
            run,
            until: rfc3339_millis(until),
        };
        let before = self.awake_slot().replace(hold.clone());
        self.mark_awake_run(before.and_then(|b| b.run), None);
        self.mark_awake_run(hold.run, Some(hold.reason));
        Ok(())
    }

    fn allow_sleep(&self) -> Result<(), BridgeError> {
        self.system().keep_awake(None).map_err(sys_error)?;
        let before = self.awake_slot().take();
        self.mark_awake_run(before.and_then(|b| b.run), None);
        Ok(())
    }

    fn awake_slot(&self) -> std::sync::MutexGuard<'_, Option<SystemAwake>> {
        self.system.awake.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The hold now; one whose minutes have passed has ended with its caffeinate.
    fn awake_now(&self) -> Option<SystemAwake> {
        let now = rfc3339_millis(self.clock.now());
        let mut slot = self.awake_slot();
        if slot.as_ref().is_some_and(|hold| hold.until <= now) {
            *slot = None;
        }
        slot.clone()
    }

    /// Show `reason` on the run `run` (none: take it off).
    fn mark_awake_run(&self, run: Option<String>, reason: Option<String>) {
        let Some(run) = run else { return };
        let found = self.runs_now().into_iter().find(|r| r.item.id == run);
        if let Some(found) = found {
            let connector = found.item.source.connector.clone();
            self.change_run(&connector, &run, |item| item.awake = reason);
        }
    }

    /// The awake reason a run kept again carries: the hold's, while it holds for it.
    pub(crate) fn awake_for(&self, item: &desk_bridge::RunItem) -> Option<String> {
        let slot = self.awake_slot();
        let hold = slot
            .as_ref()
            .filter(|h| h.run.as_deref() == Some(item.id.as_str()))?;
        matches!(item.state, RunState::Running | RunState::Waiting).then(|| hold.reason.clone())
    }

    /// A run changed: when it ended and the hold was for it, the computer may sleep again.
    pub(crate) fn awake_run_changed(&self, item: &desk_bridge::RunItem) {
        if matches!(item.state, RunState::Running | RunState::Waiting) {
            return;
        }
        let ended = {
            let mut slot = self.awake_slot();
            let mine = slot
                .as_ref()
                .is_some_and(|h| h.run.as_deref() == Some(item.id.as_str()));
            mine.then(|| slot.take()).flatten()
        };
        if ended.is_some() {
            let _ = self.system().keep_awake(None);
            if item.awake.is_some() {
                self.mark_awake_run(Some(item.id.clone()), None);
            }
        }
    }
}
