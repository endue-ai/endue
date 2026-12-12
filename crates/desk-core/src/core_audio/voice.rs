//! Her voice through the desk (ADR 0610): audio.play and audio.hush, the runtime's alone, over the
//! injected output (`Core::with_voice_out`: cpal's default output in the app, the fake in tests), and
//! audio.played to the runtime once per line. What the speaker plays is the far end of every echo
//! capture's canceller; the desk keeps one canceller and lends it to each echo capture in turn, so it
//! has learned the room by her second line.

use std::sync::{Arc, Mutex};

use base64::Engine as _;
use desk_bridge::{
    AudioHushParams, AudioHushResult, AudioPlayParams, AudioPlayResult, AudioPlayedData,
    AudioPlayedEvent, AudioPlayedReason, BridgeEvent, ErrorCode,
};
use desk_sys::audio::echo::{Canceller, ECHO_RATE};
use desk_sys::audio::speaker::{OutputDevice, Played, Speaker};

use super::{RUNTIME, lock};
use crate::events::EventBus;
use crate::handler::{Answer, Core, error, json, sys_error};

/// The longest piece of a line: ten seconds.
const MAX_PIECE_SECONDS: usize = 10;

/// The speaker, what the line playing says, and the canceller between echo captures.
pub(crate) struct Voice {
    pub(super) speaker: Arc<Speaker>,
    /// The line whose `text` the runtime gave, and that text.
    pub(super) said: Arc<Mutex<Option<(String, String)>>>,
    pub(super) canceller: Arc<Mutex<Option<Canceller>>>,
}

impl Voice {
    /// What the line playing says, as the runtime gave it; empty when it gave none.
    pub(super) fn says(&self, line: &str) -> String {
        match lock(&self.said).as_ref() {
            Some((said, text)) if said == line => text.clone(),
            _ => String::new(),
        }
    }

    /// The desk's canceller for a capture at `sample_rate`, or a new one while another echo capture
    /// holds it; none for a rate the canceller does not serve.
    pub(super) fn lend(&self, sample_rate: u32) -> Option<Canceller> {
        if sample_rate != ECHO_RATE {
            return None;
        }
        let kept = lock(&self.canceller).take();
        kept.or_else(|| Canceller::new(self.speaker.reference(), sample_rate))
    }

    /// A capture ended: its canceller is the desk's again, unless another came back first.
    pub(super) fn give_back(&self, canceller: Canceller) {
        lock(&self.canceller).get_or_insert(canceller);
    }
}

impl Core {
    /// The output her voice plays through; without one audio.play is `unsupported` and no capture
    /// has her voice taken out (`echo: false`).
    pub fn with_voice_out(mut self, device: Arc<dyn OutputDevice>) -> Self {
        let events = self.events().clone();
        let on_played = move |line: &str, played: Played| {
            let reason = match played {
                Played::Done => AudioPlayedReason::Done,
                Played::Hushed => AudioPlayedReason::Hushed,
            };
            played_event(&events, line, reason, None);
        };
        self.audio.voice = Some(Arc::new(Voice {
            speaker: Arc::new(Speaker::new(device, Box::new(on_played))),
            said: Arc::default(),
            canceller: Arc::default(),
        }));
        self
    }

    pub(crate) fn audio_play(&self, caller: &str, params: AudioPlayParams) -> Answer {
        let voice = self.voice_for(caller)?;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(params.pcm.as_bytes())
            .ok()
            .filter(|bytes| bytes.len() % 2 == 0)
            .ok_or_else(|| {
                error(
                    ErrorCode::InvalidParams,
                    "pcm is base64 of 16-bit samples".to_owned(),
                )
            })?;
        let rate = usize::try_from(params.sample_rate).unwrap_or(usize::MAX);
        if bytes.len() / 2 > rate.saturating_mul(MAX_PIECE_SECONDS) {
            return Err(error(
                ErrorCode::InvalidParams,
                format!("a piece of her voice is {MAX_PIECE_SECONDS} seconds at most"),
            ));
        }
        let samples: Vec<i16> = bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|&pair| i16::from_le_bytes(pair))
            .collect();
        if let Some(text) = params.text {
            *lock(&voice.said) = Some((params.line.clone(), text));
        }
        let rate = u32::try_from(params.sample_rate).unwrap_or(u32::MAX);
        voice
            .speaker
            .play(&params.line, &samples, rate, params.last)
            .map_err(sys_error)?;
        json(AudioPlayResult {})
    }

    pub(crate) fn audio_hush(&self, caller: &str, _params: AudioHushParams) -> Answer {
        self.voice_for(caller)?.speaker.stop(true);
        json(AudioHushResult {})
    }

    /// Her voice, for the runtime alone.
    fn voice_for(&self, caller: &str) -> Result<&Arc<Voice>, desk_bridge::BridgeError> {
        if caller != RUNTIME {
            return Err(error(
                ErrorCode::PermissionDenied,
                "only the desk itself plays Eris's voice".to_owned(),
            ));
        }
        self.audio.voice.as_ref().ok_or_else(|| {
            error(
                ErrorCode::Unsupported,
                "this desk has no output to play her voice through".to_owned(),
            )
        })
    }
}

/// `audio.played` for the runtime.
pub(super) fn played_event(
    events: &EventBus,
    line: &str,
    reason: AudioPlayedReason,
    cut: Option<(String, String)>,
) {
    let (heard, capture_id) = cut.unzip();
    events.publish_to(
        vec![RUNTIME.to_owned()],
        BridgeEvent::AudioPlayed(AudioPlayedEvent {
            event: Default::default(),
            data: AudioPlayedData {
                line: line.to_owned(),
                reason,
                heard,
                capture_id,
            },
        }),
    );
}
