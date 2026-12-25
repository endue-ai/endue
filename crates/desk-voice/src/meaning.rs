//! The model that tells what a text means, for Eris's memory (ADR 0994): where it is kept, the
//! release it is pinned to, and its `Voice`. The desk takes it on its own, as the line-end model.

use std::path::PathBuf;
use std::sync::Arc;

use crate::Voice;
use crate::kind::Kind;

/// The memory model's folder in the desk's data folder, where desk-meaning reads it.
pub const MEANING_FOLDER: &str = "eris-meaning";
/// Its pinned release (`revision`, and each file's `name`, `size` and SHA-256 `hash`): desk-meaning
/// checks the file against it again before it loads it.
pub const MEANING_RELEASE: &str = include_str!("meaning.json");

impl Voice {
    /// The memory model, on every system. No question is asked: the desk takes it on its own
    /// (`take`), and Settings turns it off, on and removes it.
    pub fn meaning(root: PathBuf) -> Arc<Self> {
        Self::of(root, Kind::Meaning, false)
    }
}
