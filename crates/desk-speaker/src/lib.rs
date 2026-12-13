//! Whose voice a line is, on this computer (ADR 0613): a speaker model turns the speech of a line
//! into an embedding, a point that lines of one voice share; two lines' similarity is the cosine
//! of theirs. The model (3D-Speaker's ERes2Net, Apache-2.0) runs on the CPU through tract, and
//! nothing leaves the computer. The audio is never kept: only embeddings are, by the caller.

#[cfg(feature = "core")]
mod core;
mod fbank;
mod installed;
mod model;
mod speech;

use std::path::Path;

pub use fbank::{BANDS, Fbank, RATE, subtract_mean};
pub use installed::{Installed, approved};
use model::Model;
pub use speech::trimmed;

/// The model's folder in the desk's data folder, where desk-voice keeps it.
pub use desk_voice::SPEAKER_FOLDER as FOLDER;
/// The similarity at and above which a line is the learned voice. Chosen for no false accept on
/// the recorded voices, short lines included (ADR 0613).
pub const THRESHOLD: f32 = 0.40;
/// The least speech a saying to learn from has, and a line to check.
pub const LEARN_MS: usize = 1_000;
pub const CHECK_MS: usize = 400;
/// The most speech a line is heard to.
pub const MAX_MS: usize = 10_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    /// No model on this computer: the person has not said yes to it, or it has not come yet.
    NoModel,
    /// Too little speech in the line to tell a voice by.
    Short,
    /// The model would not load or run.
    Model(String),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NoModel => f.write_str("the speaker model is not on this computer"),
            Self::Short => f.write_str("too little speech to tell a voice by"),
            Self::Model(why) => f.write_str(why),
        }
    }
}

impl std::error::Error for Error {}

/// The model, ready to hear lines.
pub struct Speaker {
    model: Model,
    fbank: Fbank,
}

impl Speaker {
    pub fn open(path: &Path) -> Result<Self, Error> {
        Ok(Self {
            model: Model::open(path).map_err(Error::Model)?,
            fbank: Fbank::new(),
        })
    }

    /// The unit embedding of the speech in `samples` (16 kHz LINEAR16): `Short` with less than
    /// `least_ms` of it; past `MAX_MS`, its first `MAX_MS`.
    pub fn print(&self, samples: &[i16], least_ms: usize) -> Result<Vec<f32>, Error> {
        let line: Vec<f32> = samples.iter().map(|&s| f32::from(s) / 32_768.0).collect();
        let speech = trimmed(&line);
        let speech = &speech[..speech.len().min(MAX_MS * RATE / 1000)];
        if speech.len() < least_ms * RATE / 1000 {
            return Err(Error::Short);
        }
        self.embed(speech)
    }

    /// The unit embedding of `speech` (−1..1 at 16 kHz) as it is, quiet and all.
    pub fn embed(&self, speech: &[f32]) -> Result<Vec<f32>, Error> {
        let mut frames = self.fbank.frames(speech);
        subtract_mean(&mut frames);
        let embedding = self.model.embed(&frames).map_err(Error::Model)?;
        unit(embedding).ok_or_else(|| Error::Model("the speaker model gave no embedding".into()))
    }
}

/// `v` at unit length; none for an empty or zero vector.
pub fn unit(mut v: Vec<f32>) -> Option<Vec<f32>> {
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if v.is_empty() || !norm.is_normal() {
        return None;
    }
    for x in &mut v {
        *x /= norm;
    }
    Some(v)
}

/// A voice learned from several sayings: the unit mean of their embeddings.
pub fn voice(prints: &[Vec<f32>]) -> Option<Vec<f32>> {
    let dim = prints.first()?.len();
    if prints.iter().any(|p| p.len() != dim) {
        return None;
    }
    let sum = (0..dim)
        .map(|i| prints.iter().map(|p| p[i]).sum())
        .collect();
    unit(sum)
}

/// The cosine of two unit embeddings; 0 when their lengths differ.
pub fn score(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() {
        return 0.0;
    }
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_voice_is_the_unit_mean_and_scores_are_cosines() {
        let a = unit(vec![1.0, 0.0]).unwrap();
        let b = unit(vec![0.0, 2.0]).unwrap();
        let v = voice(&[a.clone(), b.clone()]).unwrap();
        assert!((score(&v, &a) - std::f32::consts::FRAC_1_SQRT_2).abs() < 1e-6);
        assert!((score(&a, &a) - 1.0).abs() < 1e-6);
        assert_eq!(score(&a, &[1.0]), 0.0);
        assert_eq!(unit(vec![0.0, 0.0]), None);
        assert_eq!(voice(&[a, vec![1.0]]), None);
        assert_eq!(voice(&[]), None);
    }
}
