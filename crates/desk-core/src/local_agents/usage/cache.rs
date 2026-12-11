//! The derived cache of the count (`<data>/agents/usage.json`): per session file its identity,
//! the offset reached, what its reader knew there and its counts, and the limit windows Codex's
//! session files stated. Deleting it loses nothing: the next pass reads every file once. One that
//! does not read is ignored the same way.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use desk_bridge::LocalAgentId;

use super::records::{FileCount, State, slot};
use crate::local_agents::limits::Book;

/// The cache's format; another one is counted afresh.
const VERSION: u32 = 2;

#[derive(Serialize, Deserialize)]
struct Cache {
    version: u32,
    files: Vec<(PathBuf, FileCount)>,
    /// Codex's windows; the reporter's are read again from its files.
    #[serde(default)]
    limits: Book,
}

/// Take in the cache at `path`, if there is one of this version.
pub(super) fn load(path: &Path, state: &mut State) {
    let Ok(bytes) = fs::read(path) else {
        return;
    };
    let Ok(cache) = serde_json::from_slice::<Cache>(&bytes) else {
        return;
    };
    if cache.version != VERSION {
        return;
    }
    for (file, count) in cache.files {
        state.keep(file, count);
    }
    state.limits[slot(LocalAgentId::Codex)] = cache.limits;
}

/// Write the cache whole, then move it in place.
pub(super) fn save(path: &Path, state: &State) -> io::Result<()> {
    let mut files: Vec<(PathBuf, FileCount)> = state
        .files
        .iter()
        .map(|(p, f)| (p.clone(), f.clone()))
        .collect();
    files.sort_by(|a, b| a.0.cmp(&b.0));
    let cache = Cache {
        version: VERSION,
        files,
        limits: state.limits[slot(LocalAgentId::Codex)].clone(),
    };
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let spare = path.with_extension("json.tmp");
    fs::write(
        &spare,
        serde_json::to_vec(&cache).map_err(io::Error::other)?,
    )?;
    fs::rename(spare, path)
}
