//! When the person's line has ended, from how it was said (ADR 0880): Pipecat's Smart Turn v3.2
//! hears the last eight seconds of a line as Whisper's log mel features and says how likely the
//! turn is complete. It runs on the CPU through tract, nothing leaves the computer and the audio
//! is never kept. The model is BSD-2-Clause (Daily) on Whisper's encoder (MIT, OpenAI): `NOTICE`.

#[cfg(feature = "core")]
mod core;
mod installed;
mod mel;
mod model;

use std::path::Path;

pub use installed::{Installed, pinned};
pub use mel::{FRAMES, MELS, Mel, RATE, SAMPLES};
use model::Model;

/// The model's folder in the desk's data folder, where desk-voice keeps it.
pub use desk_voice::TURN_FOLDER as FOLDER;
/// The licences the model comes under, in full, as Settings shows them.
pub const NOTICE: &str = include_str!("../NOTICE");

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    /// No model on this computer: it has not come yet, or the person turned it off.
    NoModel,
    /// The file is not the release the desk is pinned to.
    NotPinned,
    /// The model would not load or run.
    Model(String),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NoModel => f.write_str("the line-end model is not on this computer"),
            Self::NotPinned => f.write_str("the line-end model is not the release the desk knows"),
            Self::Model(why) => f.write_str(why),
        }
    }
}

impl std::error::Error for Error {}

/// The model, ready to hear lines.
pub struct Turn {
    model: Model,
    mel: Mel,
}

impl Turn {
    pub fn open(path: &Path) -> Result<Self, Error> {
        Ok(Self {
            model: Model::open(path).map_err(Error::Model)?,
            mel: Mel::new(),
        })
    }

    /// How likely the line in `samples` (16 kHz LINEAR16; its last eight seconds are heard) is
    /// complete, from 0 to 1.
    pub fn ended(&self, samples: &[i16]) -> Result<f32, Error> {
        let line: Vec<f32> = samples.iter().map(|&s| f32::from(s) / 32_768.0).collect();
        self.model
            .ended(&self.mel.features(&line))
            .map_err(Error::Model)
    }
}
