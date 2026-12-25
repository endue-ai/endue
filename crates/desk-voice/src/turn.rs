//! The model that hears when the person's line has ended (ADR 0880): where it is kept, the release
//! it is pinned to, its `Voice`, and the yes the desk takes for the person (ADR 0882).

use std::io;
use std::path::PathBuf;
use std::sync::Arc;

use crate::kind::Kind;
use crate::{Voice, held};

/// The line-end model's folder in the desk's data folder, where desk-turn reads it.
pub const TURN_FOLDER: &str = "eris-turn";
/// Its pinned release (`revision`, and each file's `name`, `size` and SHA-256 `hash`): desk-turn
/// checks the file against it again before it loads it.
pub const TURN_RELEASE: &str = include_str!("turn.json");

impl Voice {
    /// The line-end model, on every system. No question is asked: the desk takes it on its own
    /// (`take`), and Settings turns it off, on and removes it.
    pub fn turn(root: PathBuf) -> Arc<Self> {
        Self::of(root, Kind::Turn, false)
    }

    /// Say yes to this version for the person, unless they said no: nothing chosen yet, or a yes
    /// to an earlier version, becomes a yes to this one; a no (turned off, or removed) stays until
    /// they turn it on in Settings. Answers whether the model is wanted now. It downloads nothing:
    /// `prepare` does (ADR 0882). The memory model is taken so too (ADR 0994).
    pub fn take(&self) -> io::Result<bool> {
        let (version, yes) = {
            let s = held(&self.state);
            let current = s.choice.version == s.release.revision;
            if !s.choice.local && !s.choice.version.is_empty() {
                return Ok(false);
            }
            (s.release.revision.clone(), current && s.choice.local)
        };
        if !yes {
            self.choose(&version, Some(true), None)?;
        }
        Ok(true)
    }
}
