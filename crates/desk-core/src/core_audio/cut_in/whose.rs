//! Whose voice cuts in over her (ADR 0879). With the person's voice learned (ADR 0613) and the
//! speaker model on this computer, a cut-in ear checks the near voice before it ends her line. A
//! voice the model tells is another's (a TV, someone else in the room) does not cut her. A check
//! that cannot tell (too little speech, a failed model, a voice learned by another model) leaves
//! the cut as it was. A near voice told to be another's is checked again as more of it is heard.
//! The desk's log (channel `audio`) keeps each check's score, never the audio.

use std::sync::{Arc, Mutex, Weak};

use desk_bridge::LogLevel;
use serde_json::{Map, json};

use crate::core_audio::lock;
use crate::core_audio::speaker::SpeakerModel;
use crate::handler::Core;

/// The least speech a cut is checked on: a second, as a voice is learned from (ADR 0613).
const LEAST_MS: usize = 1_000;
/// How far under the model's own threshold a voice must score to be told another's. Under a
/// second and a half of speech the person's own voice can score under the threshold (ADR 0613).
const MARGIN: f32 = 0.15;
/// A near voice told to be another's is checked again once this much more of it is heard: 300 ms.
const AGAIN: usize = 16 * 300;

pub(in crate::core_audio) struct CutVoice {
    model: Arc<dyn SpeakerModel>,
    version: String,
    learned: Vec<f32>,
    /// How much near voice the last check heard, and whether it was told another's.
    last: Mutex<Option<(usize, bool)>>,
    core: Option<Weak<Core>>,
}

impl CutVoice {
    pub(in crate::core_audio) fn new(
        model: Arc<dyn SpeakerModel>,
        version: String,
        learned: Vec<f32>,
        core: Option<Weak<Core>>,
    ) -> Self {
        Self {
            model,
            version,
            learned,
            last: Mutex::new(None),
            core,
        }
    }

    /// Whether `heard` samples of the near voice are enough for the model to tell (ADR 0886).
    pub(super) fn can_tell(&self, heard: usize) -> bool {
        heard >= LEAST_MS * 16
    }

    /// Whether `near`, the near voice at 16 kHz as it is kept, is told to be another's than the
    /// person's; `heard` is how much of the near voice was heard in all.
    pub(super) fn other(&self, near: &[i16], heard: usize) -> bool {
        let mut last = lock(&self.last);
        if let Some((checked, other)) = *last
            && heard >= checked
            && heard < checked + AGAIN
        {
            return other;
        }
        let score = match self.model.print(near, LEAST_MS) {
            Ok((version, print)) if version == self.version => Some(
                self.learned
                    .iter()
                    .zip(&print)
                    .map(|(a, b)| a * b)
                    .sum::<f32>()
                    .clamp(-1.0, 1.0),
            ),
            _ => None,
        };
        let other = score.is_some_and(|s| s < self.model.threshold() - MARGIN);
        *last = Some((heard, other));
        drop(last);
        self.tell(score, near.len(), other);
        other
    }

    /// The check in the desk's log: its score, rounded, or none when it could not tell.
    fn tell(&self, score: Option<f32>, samples: usize, other: bool) {
        let Some(core) = self.core.as_ref().and_then(Weak::upgrade) else {
            return;
        };
        let mut fields = Map::new();
        let score = score.map(|s| (f64::from(s) * 100.0).round() / 100.0);
        fields.insert("cutVoiceScore".to_owned(), json!(score));
        fields.insert("nearMs".to_owned(), json!(samples / 16));
        let message = match (score, other) {
            (None, _) => "a cut-in's voice could not be told: it cuts her",
            (Some(_), true) => "a cut-in's voice is another's: it does not cut her",
            (Some(_), false) => "a cut-in's voice may be the person's: it cuts her",
        };
        core.append("audio", LogLevel::Debug, message.to_owned(), Some(fields));
    }
}

#[cfg(test)]
#[path = "whose_tests.rs"]
mod tests;
