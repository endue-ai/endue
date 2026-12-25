//! What a capture hears (ADR 0245, ADR 0850): the microphone, through the injected input, or one
//! app's sound, through the injected app sound (`Core::with_app_sound`), for the runtime alone. An
//! app is the process the call names, else the meeting the desk reads on screen, else the app last
//! in front other than the desk (`Core::heard_app`). Nothing opens or asks here until `open`.

use std::sync::Arc;

use desk_bridge::{AudioAppHeard, AudioCaptureStartParams, AudioSource, BridgeError, ErrorCode};
use desk_sys::audio::app::{AppSound, AppTarget};
use desk_sys::audio::{AudioInput, Authorization, Capture, CaptureOptions, OnEvent};

use super::RUNTIME;
use crate::handler::{Core, error, sys_error};

/// The longest app name a result carries.
const MAX_NAME: usize = 200;

pub(super) enum Source {
    Microphone(Arc<dyn AudioInput>),
    App {
        sound: Arc<dyn AppSound>,
        target: AppTarget,
        heard: AudioAppHeard,
    },
}

impl Core {
    /// What one app's sound the desk can hear, for live subtitles (ADR 0850); without one, a
    /// capture with `app` answers `unsupported`.
    pub fn with_app_sound(mut self, sound: Arc<dyn AppSound>) -> Self {
        self.audio.app_sound = Some(sound);
        self
    }

    /// What `params` ask to hear, checked before anything is asked or opened.
    pub(super) fn source_of(
        &self,
        caller: &str,
        params: &AudioCaptureStartParams,
    ) -> Result<Source, BridgeError> {
        let Some(app) = &params.app else {
            let input = self.audio.input.clone().ok_or_else(|| {
                let no = "this desk has no microphone input";
                error(ErrorCode::Unsupported, no.to_owned())
            })?;
            return Ok(Source::Microphone(input));
        };
        if caller != RUNTIME {
            let only = "only the desk itself hears another app's sound";
            return Err(error(ErrorCode::Forbidden, only.to_owned()));
        }
        if params.wake_word == Some(true) {
            let no = "a capture of an app's sound listens for no wake word";
            return Err(error(ErrorCode::InvalidParams, no.to_owned()));
        }
        let sound = self.audio.app_sound.clone().ok_or_else(|| {
            let no = "this desk cannot hear another app's sound here (macOS 14.2 or later)";
            error(ErrorCode::Unsupported, no.to_owned())
        })?;
        let found = match app.pid {
            Some(pid) => {
                let pid = i32::try_from(pid).map_err(|_| {
                    error(ErrorCode::InvalidParams, format!("{pid} is not a process"))
                })?;
                self.app_of(pid)
            }
            None => self.heard_app().ok_or_else(|| {
                let none = "no meeting, and no other app in front, to hear";
                error(ErrorCode::NotFound, none.to_owned())
            })?,
        };
        let name = found.name.trim().chars().take(MAX_NAME).collect::<String>();
        let heard = AudioAppHeard {
            pid: u64::try_from(found.pid).unwrap_or_default(),
            name: (!name.is_empty()).then_some(name),
            over: self.over_the_desk(found.pid),
        };
        let target = AppTarget {
            pid: found.pid,
            bundle_id: found.bundle_id,
            quiet: app.quiet.unwrap_or(false),
        };
        Ok(Source::App {
            sound,
            target,
            heard,
        })
    }
}

impl Source {
    pub(super) fn is_app(&self) -> bool {
        matches!(self, Self::App { .. })
    }

    /// What `audio.capturing` says it hears: nothing for the microphone, as before.
    pub(super) fn kind(&self) -> Option<AudioSource> {
        self.is_app().then_some(AudioSource::App)
    }

    /// The app heard, for the result.
    pub(super) fn heard(&self) -> Option<AudioAppHeard> {
        match self {
            Self::App { heard, .. } => Some(heard.clone()),
            Self::Microphone(_) => None,
        }
    }

    /// The OS's own ask, the first time: the microphone's. An app's sound has none to read; macOS
    /// asks when its tap first runs.
    pub(super) fn ask(&self) -> Result<(), BridgeError> {
        if let Self::Microphone(input) = self
            && input.authorization() == Authorization::NotDetermined
        {
            input.request_access().map_err(sys_error)?;
        }
        Ok(())
    }

    /// Open it at `sample_rate`, its frames to `on_event`.
    pub(super) fn open(
        &self,
        sample_rate: u32,
        on_event: OnEvent,
    ) -> Result<Capture, desk_sys::Error> {
        match self {
            Self::Microphone(input) => {
                let options = CaptureOptions {
                    device: None,
                    sample_rate,
                };
                input.capture(&options, on_event)
            }
            Self::App { sound, target, .. } => sound.capture(target, sample_rate, on_event),
        }
    }
}
