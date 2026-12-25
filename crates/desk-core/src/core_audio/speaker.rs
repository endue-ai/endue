//! The person's voice (ADR 0613): audio.speaker.learn, audio.speaker.check and
//! audio.speaker.forget over the injected speaker model (`Core::with_speaker`: desk-speaker's in
//! the app, a fake in tests). A caller's voice is up to five sayings' embeddings, kept in its own
//! store with the model's version and never as audio; a check hears a line against their mean and
//! keeps nothing. A model of another version than the sayings' has not learned the voice.

use base64::Engine as _;
use desk_bridge::{
    AudioCapturePermission, AudioSpeakerCheckParams, AudioSpeakerCheckResult,
    AudioSpeakerForgetParams, AudioSpeakerForgetResult, AudioSpeakerLearnParams,
    AudioSpeakerLearnResult, BridgeError, ErrorCode, Permission,
};
use serde_json::{Value, json};

use super::RUNTIME;
use super::cut_in::CutVoice;
use crate::handler::{Answer, Core, error, json};
use crate::perm::Target;

/// The caller's store key that holds its voice.
const KEY: &str = "audio.speaker";
/// The sayings a voice is learned from; a new one past these replaces the oldest.
const SAYINGS: usize = 5;
/// The longest line taken: ten seconds at 16 kHz.
const MAX_SAMPLES: usize = 160_000;
/// The least speech in a saying to learn from, and in a line to check.
const LEARN_MS: usize = 1_000;
const CHECK_MS: usize = 400;
const REASON: &str = "learns and checks your voice";

/// What tells voices apart: a speaker model on this computer.
pub trait SpeakerModel: Send + Sync {
    /// The unit embedding of the speech in `pcm` (16 kHz LINEAR16) and the model's version:
    /// `Short` with less than `least_ms` of speech.
    fn print(&self, pcm: &[i16], least_ms: usize) -> Result<(String, Vec<f32>), SpeakerError>;
    /// The similarity at and above which a line is the learned voice.
    fn threshold(&self) -> f32;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SpeakerError {
    /// No model on this computer.
    NoModel,
    /// Too little speech to tell a voice by.
    Short,
    /// The model would not load or run.
    Failed(String),
}

/// The scope learning and checking need, whatever the call named: the microphone's.
pub(super) fn scope() -> Permission {
    Permission::AudioCapture(AudioCapturePermission {
        permission: Default::default(),
        wake_word: None,
    })
}

fn refused(e: SpeakerError) -> BridgeError {
    match e {
        SpeakerError::NoModel => error(
            ErrorCode::Unsupported,
            "the speaker model is not on this computer".to_owned(),
        ),
        SpeakerError::Short => error(
            ErrorCode::InvalidParams,
            "too little speech to tell a voice by".to_owned(),
        ),
        SpeakerError::Failed(why) => error(ErrorCode::Internal, why),
    }
}

/// A caller's voice as its store keeps it: the model's version and each saying's embedding.
struct Voice {
    model: String,
    sayings: Vec<Vec<f32>>,
}

impl Core {
    pub(crate) fn audio_speaker_learn(
        &self,
        caller: &str,
        params: AudioSpeakerLearnParams,
    ) -> Answer {
        self.check_or_ask(caller, &scope(), &Target::None, REASON)?;
        let model = self.speaker_model()?;
        let (version, print) = model
            .print(&samples(&params.pcm)?, LEARN_MS)
            .map_err(refused)?;
        let mut sayings = match self.voice_of(caller) {
            Some(voice) if voice.model == version => voice.sayings,
            _ => Vec::new(),
        };
        if sayings.len() == SAYINGS {
            sayings.remove(0);
        }
        sayings.push(print);
        let kept: Vec<Value> = sayings.iter().map(|s| stored(s)).collect();
        self.store_put(caller, KEY, json!({ "model": version, "sayings": kept }))
            .map_err(|message| error(ErrorCode::IoError, message))?;
        json(AudioSpeakerLearnResult {
            sayings: u64::try_from(sayings.len()).unwrap_or(u64::MAX),
        })
    }

    pub(crate) fn audio_speaker_check(
        &self,
        caller: &str,
        params: AudioSpeakerCheckParams,
    ) -> Answer {
        self.check_or_ask(caller, &scope(), &Target::None, REASON)?;
        let model = self.speaker_model()?;
        let unlearned = || {
            error(
                ErrorCode::NotFound,
                format!("{caller} has no voice learned; audio.speaker.learn it first"),
            )
        };
        let voice = self.voice_of(caller).ok_or_else(unlearned)?;
        let learned = mean(&voice.sayings).ok_or_else(unlearned)?;
        let (version, heard) = model
            .print(&samples(&params.pcm)?, CHECK_MS)
            .map_err(refused)?;
        if version != voice.model {
            return Err(unlearned());
        }
        let score: f32 = learned.iter().zip(&heard).map(|(a, b)| a * b).sum();
        let score = score.clamp(-1.0, 1.0);
        json(AudioSpeakerCheckResult {
            same: score >= model.threshold(),
            score: f64::from(score),
        })
    }

    pub(crate) fn audio_speaker_forget(
        &self,
        caller: &str,
        _params: AudioSpeakerForgetParams,
    ) -> Answer {
        self.check_or_ask(caller, &scope(), &Target::None, REASON)?;
        self.store_put(caller, KEY, json!({ "sayings": [] }))
            .map_err(|message| error(ErrorCode::IoError, message))?;
        json(AudioSpeakerForgetResult {})
    }

    /// The runtime's voice to check a cut-in ear's near voice by (ADR 0879): none without the
    /// model, without a voice learned, or for a capture at another rate than the model's 16 kHz.
    pub(super) fn cut_voice(&self, sample_rate: u32) -> Option<std::sync::Arc<CutVoice>> {
        let model = self
            .audio
            .speaker
            .clone()
            .filter(|_| sample_rate == 16_000)?;
        let voice = self.voice_of(RUNTIME)?;
        let learned = mean(&voice.sayings)?;
        let core = self.connectors.me.get().cloned();
        let check = CutVoice::new(model, voice.model, learned, core);
        Some(std::sync::Arc::new(check))
    }

    fn speaker_model(&self) -> Result<std::sync::Arc<dyn SpeakerModel>, BridgeError> {
        self.audio
            .speaker
            .clone()
            .ok_or_else(|| refused(SpeakerError::NoModel))
    }

    fn voice_of(&self, caller: &str) -> Option<Voice> {
        let kept = self.stored(caller, KEY)?;
        let model = kept["model"].as_str()?.to_owned();
        let sayings: Vec<Vec<f32>> = kept["sayings"]
            .as_array()?
            .iter()
            .filter_map(read)
            .collect();
        (!sayings.is_empty()).then_some(Voice { model, sayings })
    }
}

/// LINEAR16 at 16 kHz from base64, ten seconds at most.
pub(super) fn samples(pcm: &str) -> Result<Vec<i16>, BridgeError> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(pcm.as_bytes())
        .map_err(|e| error(ErrorCode::InvalidParams, format!("pcm is not base64: {e}")))?;
    if bytes.len() % 2 != 0 || bytes.len() / 2 > MAX_SAMPLES {
        return Err(error(
            ErrorCode::InvalidParams,
            "pcm is LINEAR16 at 16000 Hz, ten seconds at most".to_owned(),
        ));
    }
    Ok(bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|b| i16::from_le_bytes(*b))
        .collect())
}

/// The unit mean of the sayings' embeddings: the voice they share.
fn mean(sayings: &[Vec<f32>]) -> Option<Vec<f32>> {
    let dim = sayings.first()?.len();
    if dim == 0 || sayings.iter().any(|s| s.len() != dim) {
        return None;
    }
    let sum: Vec<f32> = (0..dim)
        .map(|i| sayings.iter().map(|s| s[i]).sum())
        .collect();
    let norm = sum.iter().map(|x| x * x).sum::<f32>().sqrt();
    norm.is_normal()
        .then(|| sum.iter().map(|x| x / norm).collect())
}

/// A saying's embedding as the store keeps it: one line of numbers to four decimals, so five
/// sayings fit the store's 64 KiB per key.
fn stored(print: &[f32]) -> Value {
    let numbers: Vec<String> = print.iter().map(|x| format!("{x:.4}")).collect();
    Value::String(numbers.join(" "))
}

fn read(saying: &Value) -> Option<Vec<f32>> {
    saying
        .as_str()?
        .split(' ')
        .map(|n| n.parse().ok())
        .collect::<Option<Vec<f32>>>()
        .filter(|print| !print.is_empty())
}
