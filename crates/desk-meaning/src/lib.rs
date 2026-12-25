//! What a text means, as a vector whose angle to another's says how close the two are in meaning
//! (ADR 0994): "점심 먹을 식당 골라 줘" stands near "땅콩 알레르기가 있음", which shares none of its words. Eris's
//! memory (desk-memory) finds a fact by it. The model is hotchpotch's Bekko Embedding v1 a25m (MIT,
//! `NOTICE`), thirteen layers of mmBERT that read some hundred languages. It runs on one core of the
//! CPU in pure Rust, and nothing leaves the computer.

mod gguf;
mod installed;
mod model;
mod words;

use std::path::Path;

pub use installed::{Installed, pinned};
pub use model::{MOST, closeness};

use gguf::Gguf;
use model::Model;
use words::Words;

/// The model's folder in the desk's data folder, where desk-voice keeps it.
pub use desk_voice::MEANING_FOLDER as FOLDER;
/// The licences the model comes under, in full, as Settings shows them.
pub const NOTICE: &str = include_str!("../NOTICE");

/// The model, ready to read texts.
pub struct Reader {
    words: Words,
    model: Model,
}

impl Reader {
    pub fn open(path: &Path) -> Result<Self, String> {
        let mut gguf = Gguf::open(path)?;
        let words = Words::of(&mut gguf)?;
        let model = Model::of(gguf, words.len())?;
        Ok(Self { words, model })
    }

    /// The vector of `text` (its first `MOST` words), at unit length.
    pub fn vector(&self, text: &str) -> Result<Vec<f32>, String> {
        self.model.vector(&self.words(text))
    }

    /// The words the model reads `text` as.
    pub fn words(&self, text: &str) -> Vec<u32> {
        self.words.read(text, MOST)
    }
}
