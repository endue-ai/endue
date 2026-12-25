//! Wake captures (ADR 0503): audio.wake.learn and audio.wake.forget, the sayings each caller's wake
//! word is learned from, kept as features in its own store and never as audio, and what listens to a
//! wake capture before the name: desk-sys's detector alone. Once it hears the name, the capture's
//! caller gets `audio.wake`, and the frames and the words of the line follow as for any capture.

use std::sync::Arc;

use base64::Engine as _;
use desk_bridge::{
    AudioCapturePermission, AudioWakeData, AudioWakeEvent, AudioWakeForgetParams,
    AudioWakeForgetResult, AudioWakeLearnParams, AudioWakeLearnResult, BridgeError, BridgeEvent,
    ErrorCode, Permission,
};
use desk_sys::audio::wake::{CEPS, Ceps, Detector, RATE, THRESHOLD, Template, Wake};
use desk_sys::speech::{Recogniser, Recognition};
use serde_json::{Value, json};

use super::words::Heard;
use crate::events::EventBus;
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;

/// The caller's store key that holds its sayings.
const KEY: &str = "audio.wake";
/// The sayings a wake word is learned from; a new one past these replaces the oldest.
const SAYINGS: usize = 3;
/// The longest saying taken: three seconds at `RATE` (16 kHz).
const MAX_SAMPLES: usize = 48_000;
/// What a wake names as the word heard: the one its caller taught.
const WORD: &str = "learned";
const REASON: &str = "listens for its wake word";

/// The scope a wake capture and its sayings need, whatever the call named.
pub(super) fn scope() -> Permission {
    Permission::AudioCapture(AudioCapturePermission {
        permission: Default::default(),
        wake_word: Some(true),
    })
}

impl Core {
    pub(crate) fn audio_wake_learn(&self, caller: &str, params: AudioWakeLearnParams) -> Answer {
        self.check_or_ask(caller, &scope(), &Target::None, REASON)?;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(params.pcm.as_bytes())
            .map_err(|e| error(ErrorCode::InvalidParams, format!("pcm is not base64: {e}")))?;
        if bytes.len() % 2 != 0 || bytes.len() / 2 > MAX_SAMPLES {
            return Err(error(
                ErrorCode::InvalidParams,
                "pcm is LINEAR16 at 16000 Hz, three seconds at most".to_owned(),
            ));
        }
        let samples: Vec<i16> = bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|b| i16::from_le_bytes(*b))
            .collect();
        let template = Template::learn(&samples).map_err(sys_error)?;
        let mut sayings = self.sayings_of(caller);
        if sayings.len() == SAYINGS {
            sayings.remove(0);
        }
        sayings.push(template);
        let kept =
            json!({ "sayings": sayings.iter().map(|t| stored(&t.ceps)).collect::<Vec<_>>() });
        self.store_put(caller, KEY, kept)
            .map_err(|message| error(ErrorCode::IoError, message))?;
        json(AudioWakeLearnResult {
            sayings: u64::try_from(sayings.len()).unwrap_or(u64::MAX),
        })
    }

    pub(crate) fn audio_wake_forget(&self, caller: &str, _params: AudioWakeForgetParams) -> Answer {
        self.check_or_ask(caller, &scope(), &Target::None, REASON)?;
        self.store_put(caller, KEY, json!({ "sayings": [] }))
            .map_err(|message| error(ErrorCode::IoError, message))?;
        json(AudioWakeForgetResult {})
    }

    /// The detector for a wake capture of `caller`'s: `not_found` before any saying is learned, and
    /// `invalid_params` at a rate other than the engine's.
    pub(super) fn wake_detector(&self, caller: &str, rate: u32) -> Result<Detector, BridgeError> {
        if rate != RATE {
            return Err(error(
                ErrorCode::InvalidParams,
                format!("a wake capture is {RATE} Hz, not {rate}"),
            ));
        }
        let sayings = self.sayings_of(caller);
        Detector::new(sayings, THRESHOLD).map_err(|_| {
            error(
                ErrorCode::NotFound,
                format!("{caller} has no wake word learned; audio.wake.learn it first"),
            )
        })
    }

    fn sayings_of(&self, caller: &str) -> Vec<Template> {
        let Some(Value::Array(sayings)) = self.stored(caller, KEY).map(|v| v["sayings"].clone())
        else {
            return Vec::new();
        };
        sayings
            .iter()
            .filter_map(read)
            .map(Template::from_ceps)
            .collect()
    }
}

/// A saying as the store keeps it: one line of text, frames by `;`, cepstra to two decimals by a
/// space, so three sayings of two seconds fit the store's 64 KiB per key.
fn stored(ceps: &[Ceps]) -> Value {
    let frames: Vec<String> = ceps
        .iter()
        .map(|frame| {
            let numbers: Vec<String> = frame.iter().map(|c| format!("{c:.2}")).collect();
            numbers.join(" ")
        })
        .collect();
    Value::String(frames.join(";"))
}

fn read(saying: &Value) -> Option<Vec<Ceps>> {
    saying
        .as_str()?
        .split(';')
        .map(|frame| {
            let mut ceps = [0.0; CEPS];
            let mut numbers = frame.split(' ');
            for c in &mut ceps {
                *c = numbers.next()?.parse().ok()?;
            }
            numbers.next().is_none().then_some(ceps)
        })
        .collect::<Option<Vec<_>>>()
        .filter(|frames| !frames.is_empty())
}

/// What hears a wake capture before the name: the detector, and the recogniser to open after it.
pub(super) struct BeforeName {
    pub(super) detector: Detector,
    pub(super) speech: Option<(Arc<dyn Recogniser>, &'static str)>,
}

impl BeforeName {
    /// The next frame: `None` while the name is not heard; once it is, `audio.wake` for the caller,
    /// and the line's recognition when the capture transcribes.
    pub(super) fn hear(
        &mut self,
        samples: &[i16],
        heard: &Heard,
        events: &EventBus,
    ) -> Option<Option<Box<dyn Recognition>>> {
        let Wake { at_ms, confidence } = self.detector.push(samples)?;
        events.publish_to(
            vec![heard.caller.clone()],
            BridgeEvent::AudioWake(AudioWakeEvent {
                event: Default::default(),
                data: AudioWakeData {
                    capture_id: heard.capture_id.clone(),
                    word: WORD.to_owned(),
                    confidence: f64::from(confidence),
                    at_ms,
                },
            }),
        );
        let words = self
            .speech
            .as_ref()
            .and_then(|(speech, lang)| heard.start(speech.as_ref(), lang, RATE).ok());
        Some(words)
    }
}
