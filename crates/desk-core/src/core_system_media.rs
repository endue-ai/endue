//! What ED-30 adds to system.* (ADR 0660): the sound output device and the keyboard input source in
//! system.state and system.set, and the media keys play-pause, next and previous in system.act, on
//! whatever app is playing now; and the microphone with its input volume (ADR 0931). Where the system
//! has no supported way, the call is `unsupported` and the app offers the pane (sound, keyboard).
//!
//! Tiers (#716): picking an output, a microphone or an input source, or setting the input volume, is
//! a change the person can take back, so an agent's runs with no card and the app's notice offers Undo. A media key never waits either: the
//! person's line names it (tier 1), or the app's notice offers the key that takes it back (tier 2).

use desk_bridge::{
    BridgeError, ErrorCode, SystemAct, SystemActParams, SystemActResult, SystemChoice, SystemGroup,
    SystemInputSources, SystemMicrophones, SystemOutputs, SystemSetParams, SystemState, True,
};
use desk_sys::system::{Choices, MAX_VOLUME, Media, System};

use crate::core_system::within;
use crate::core_system_more::readable;
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;

/// system.set's picks of ADR 0660, and the microphone and its input volume (ADR 0931).
pub(crate) struct DeviceSet {
    output: Option<String>,
    input_source: Option<String>,
    microphone: Option<String>,
    input_volume: Option<u8>,
}

/// An input volume past [`MAX_VOLUME`] is `invalid_params`.
pub(crate) fn device_set(params: &SystemSetParams) -> Result<DeviceSet, BridgeError> {
    let input_volume = params
        .input_volume
        .map(|level| {
            let level = u8::try_from(level).ok().filter(|l| *l <= MAX_VOLUME);
            let why = "inputVolume is from 0 to 100";
            level.ok_or_else(|| error(ErrorCode::InvalidParams, why.to_owned()))
        })
        .transpose()?;
    Ok(DeviceSet {
        output: params.output.clone(),
        input_source: params.input_source.clone(),
        microphone: params.microphone.clone(),
        input_volume,
    })
}

impl DeviceSet {
    /// Whether nothing is picked.
    pub(crate) fn none(&self) -> bool {
        self.groups().is_empty()
    }

    /// The groups these picks touch: the output and the microphone are sound, the input source
    /// appearance.
    pub(crate) fn groups(&self) -> Vec<SystemGroup> {
        let mut groups = Vec::new();
        if self.output.is_some() || self.microphone.is_some() || self.input_volume.is_some() {
            groups.push(SystemGroup::Sound);
        }
        if self.input_source.is_some() {
            groups.push(SystemGroup::Appearance);
        }
        groups
    }

    pub(crate) fn apply(&self, system: &dyn System) -> Result<(), BridgeError> {
        if let Some(id) = &self.output {
            system.set_output(id).map_err(or_pane("sound"))?;
        }
        if let Some(id) = &self.input_source {
            system.set_input_source(id).map_err(or_pane("keyboard"))?;
        }
        // The microphone first: the volume is that of the one the system hears through.
        if let Some(id) = &self.microphone {
            system.set_microphone(id).map_err(or_pane("sound"))?;
        }
        if let Some(level) = self.input_volume {
            system.set_input_volume(level).map_err(or_pane("sound"))?;
        }
        Ok(())
    }
}

/// The error of a call, an `unsupported` one naming the pane that is the way.
fn or_pane(pane: &'static str) -> impl Fn(desk_sys::Error) -> BridgeError {
    move |e| {
        let mut out = sys_error(e);
        if out.code == ErrorCode::Unsupported {
            out.message = format!("{} (open-settings pane: {pane})", out.message);
        }
        out
    }
}

/// The media key of a media act.
pub(crate) fn media_key(act: SystemAct) -> Option<Media> {
    match act {
        SystemAct::PlayPause => Some(Media::PlayPause),
        SystemAct::Next => Some(Media::Next),
        SystemAct::Previous => Some(Media::Previous),
        _ => None,
    }
}

fn choices_out(choices: Choices) -> (Option<String>, Vec<SystemChoice>) {
    let list = choices
        .list
        .into_iter()
        .map(|c| SystemChoice {
            id: c.id,
            name: c.name,
        })
        .collect();
    (choices.current, list)
}

impl Core {
    /// Fill in the output devices, the input sources and the microphones with their input volume,
    /// where the system can tell them.
    pub(crate) fn system_state_devices(&self, out: &mut SystemState) -> Result<(), BridgeError> {
        let system = self.system();
        out.outputs = readable(system.outputs())?.map(|choices| {
            let (current, devices) = choices_out(choices);
            SystemOutputs { current, devices }
        });
        out.input_sources = readable(system.input_sources())?.map(|choices| {
            let (current, sources) = choices_out(choices);
            SystemInputSources { current, sources }
        });
        out.microphones = readable(system.microphones())?.map(|choices| {
            let (current, devices) = choices_out(choices);
            SystemMicrophones { current, devices }
        });
        out.input_volume = readable(system.input_volume())?.map(u64::from);
        Ok(())
    }

    /// play-pause, next and previous, in the sound group. None waits for the person.
    pub(crate) fn system_act_media(&self, caller: &str, params: SystemActParams) -> Answer {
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
        let key = media_key(act).ok_or_else(|| error(ErrorCode::Internal, "media".into()))?;
        let extra = to.is_some() || region.is_some() || seconds.is_some();
        let awake = reason.is_some() || run.is_some() || minutes.is_some();
        if extra || awake || pane.is_some() {
            let only = "a media key takes no to, region, seconds, reason, run, minutes or pane";
            return Err(error(ErrorCode::InvalidParams, only.to_owned()));
        }
        let scope = within(scope, &[SystemGroup::Sound])?;
        if let Some(id) = &invocation_id {
            let name = match key {
                Media::PlayPause => "play-pause",
                Media::Next => "next",
                Media::Previous => "previous",
            };
            self.system_invocation(caller, id, name)?;
        }
        self.check(caller, &scope, &Target::None)?;
        self.system().media(key).map_err(or_pane("sound"))?;
        json(SystemActResult {
            done: True,
            file: None,
        })
    }
}
