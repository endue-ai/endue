//! Replays of agents' errands (ADR 0831). Each act of an agent leaves two pictures of the window it
//! reached, before and after it (`record`), with where the act went (`mark`) and the text that holds
//! an email address or an amount (`masks`), under the replay of the turn it served (or of the run of
//! an agent acting on its own). A replay is a folder beside the screenshots' folder, `replays/<id>`:
//! `replay.json` and its PNGs. What the desk's app scripts do is a step too (`script`). It goes after `KEEP`, at the next replay or start; the desk setting
//! `computer.replays` (on unless false) records nothing while off. `computer.replays.*` read them
//! under computer:see without apps; forgetting and saving a video are the person's, never an agent's.

mod bridge;
mod export;
mod masks;
mod record;
mod script;

pub(super) use record::Pending;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, SystemTime};

use desk_bridge::{BridgeError, ComputerReplaysGetResult, ErrorCode};
use serde::{Deserialize, Serialize};

use crate::handler::{Core, error};

/// How long a replay is kept.
pub(crate) const KEEP: Duration = Duration::from_secs(7 * 24 * 60 * 60);
/// The folder of replays, beside the screenshots' folder.
const FOLDER: &str = "replays";
/// The file that says what a replay holds.
const INDEX: &str = "replay.json";
/// The desk setting that turns recording off when false.
const SETTING: &str = "computer.replays";
/// The runtime's settings layer owner.
const DESK: &str = "desk";

/// A replay as it is kept: its own times in milliseconds, and what computer.replays.get answers.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct Kept {
    pub(crate) started_ms: u64,
    pub(crate) ended_ms: u64,
    pub(crate) replay: ComputerReplaysGetResult,
}

/// One writer at a time for the replays' files.
#[derive(Default)]
pub(crate) struct Lock(Mutex<()>);

impl Lock {
    pub(crate) fn hold(&self) -> MutexGuard<'_, ()> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// Whether `id` may name a folder: the replay id's own characters, never a path.
pub(crate) fn safe_id(id: &str) -> bool {
    let mut chars = id.chars();
    chars.next().is_some_and(|c| c.is_ascii_alphanumeric())
        && id.len() <= 128
        && chars.all(|c| c.is_ascii_alphanumeric() || "_.:-".contains(c))
        && !id.contains("..")
}

/// Milliseconds since the Unix epoch.
pub(crate) fn millis(at: SystemTime) -> u64 {
    let since = at
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default();
    u64::try_from(since.as_millis()).unwrap_or(u64::MAX)
}

impl Core {
    /// The replays' folder, beside the screenshots' folder, when the desk keeps screenshots.
    pub(crate) fn replays_dir(&self) -> Option<PathBuf> {
        let shots = self.computer.shots()?;
        Some(shots.parent().unwrap_or(&shots).join(FOLDER))
    }

    /// Whether the person lets acts be recorded (the desk setting `computer.replays`).
    pub(crate) fn replays_on(&self) -> bool {
        let layers = self.layers();
        let value = layers.in_force(DESK, SETTING).map(|(value, _)| value);
        value != Some(serde_json::Value::Bool(false))
    }

    /// The replay `id` as kept, or `not_found`.
    pub(crate) fn kept_replay(&self, id: &str) -> Result<(PathBuf, Kept), BridgeError> {
        let gone = || error(ErrorCode::NotFound, format!("no replay {id}"));
        if !safe_id(id) {
            return Err(gone());
        }
        let dir = self.replays_dir().ok_or_else(gone)?.join(id);
        let text = fs::read_to_string(dir.join(INDEX)).map_err(|_| gone())?;
        let kept = serde_json::from_str(&text).map_err(|_| gone())?;
        Ok((dir, kept))
    }

    /// Every replay kept, newest first; one that cannot be read is left out.
    pub(crate) fn kept_replays(&self) -> Vec<Kept> {
        let Some(dir) = self.replays_dir() else {
            return Vec::new();
        };
        let Ok(read) = fs::read_dir(&dir) else {
            return Vec::new();
        };
        let mut all: Vec<Kept> = read
            .flatten()
            .filter_map(|entry| fs::read_to_string(entry.path().join(INDEX)).ok())
            .filter_map(|text| serde_json::from_str(&text).ok())
            .collect();
        all.sort_by_key(|kept: &Kept| std::cmp::Reverse(kept.started_ms));
        all
    }

    /// Remove the replays last written more than `KEEP` ago, by the core's clock.
    pub(crate) fn prune_replays(&self) {
        let Some(dir) = self.replays_dir() else {
            return;
        };
        let now = millis(self.clock.now());
        let keep = u64::try_from(KEEP.as_millis()).unwrap_or(u64::MAX);
        for kept in self.kept_replays() {
            if now.saturating_sub(kept.ended_ms) > keep {
                let _ = fs::remove_dir_all(dir.join(&kept.replay.replay.id));
            }
        }
    }
}

/// Write `kept` into `dir` whole, through a file beside it.
pub(crate) fn save(dir: &Path, kept: &Kept) -> std::io::Result<()> {
    fs::create_dir_all(dir)?;
    let text = serde_json::to_vec_pretty(kept).map_err(std::io::Error::other)?;
    let next = dir.join(format!("{INDEX}.next"));
    fs::write(&next, text)?;
    fs::rename(next, dir.join(INDEX))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_id_never_names_another_folder() {
        assert!(safe_id("turn-41"));
        assert!(safe_id("run:7.a_b"));
        for id in ["", "../etc", "a/b", ".hidden", "a..b", "-x"] {
            assert!(!safe_id(id), "{id}");
        }
    }
}
