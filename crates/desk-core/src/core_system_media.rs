//! What ED-30 adds to system.* (ADR 0660): the sound output device and the keyboard input source in
//! system.state and system.set, and the media keys play-pause, next and previous in system.act, on
//! whatever app is playing now. Where the system has no supported way, the call is `unsupported`
//! and the app offers the pane (sound, keyboard).
//!
//! Tiers (#716): picking an output or an input source is a change the person can take back, so an
//! agent's runs with no card and the app's notice offers Undo. A media key never waits either: the
//! person's line names it (tier 1), or the app's notice offers the key that takes it back (tier 2).

use desk_bridge::{
    BridgeError, ErrorCode, SystemAct, SystemActParams, SystemActResult, SystemChoice, SystemGroup,
    SystemInputSources, SystemOutputs, SystemSetParams, SystemState, True,
};
use desk_sys::system::{Choices, Media, System};

use crate::core_system::within;
use crate::core_system_more::readable;
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;

/// system.set's picks of ADR 0660.
pub(crate) struct DeviceSet {
    output: Option<String>,
    input_source: Option<String>,
}

pub(crate) fn device_set(params: &SystemSetParams) -> DeviceSet {
    DeviceSet {
        output: params.output.clone(),
        input_source: params.input_source.clone(),
    }
}

impl DeviceSet {
    /// Whether nothing is picked.
    pub(crate) fn none(&self) -> bool {
        self.output.is_none() && self.input_source.is_none()
    }

    /// The groups these picks touch: the output is sound, the input source appearance.
    pub(crate) fn groups(&self) -> Vec<SystemGroup> {
        let mut groups = Vec::new();
        if self.output.is_some() {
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
    /// Fill in the output devices and the input sources, where the system can list them.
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
        Ok(())
    }

    /// play-pause, next and previous, in the sound group. None waits for the person.
    pub(crate) fn system_act_media(&self, caller: &str, params: SystemActParams) -> Answer {
        let SystemActParams {
            act,
            to,
            reason,
            run,
            minutes,
            pane,
            scope,
            invocation_id,
        } = params;
        let key = media_key(act).ok_or_else(|| error(ErrorCode::Internal, "media".into()))?;
        let extra = to.is_some() || reason.is_some() || run.is_some() || minutes.is_some();
        if extra || pane.is_some() {
            let only = "a media key takes no to, reason, run, minutes or pane";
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
        json(SystemActResult { done: True })
    }
}
