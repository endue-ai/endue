//! The book's files in the desk's folder (`routines/`): `routines.json` (each routine with when it
//! was set and its next time, and the next id), `runs.json` (the last runs, oldest first) and
//! `held.json` (the held calls). Each is written whole, through a file beside it, so a quit never
//! leaves half of one; one that cannot be read starts empty.

use std::fs;
use std::path::Path;

use desk_bridge::{Routine, RoutineHeld, RoutineRun};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

/// One routine as `routines.json` keeps it.
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Entry {
    pub(super) routine: Routine,
    /// When it was set, in seconds since the epoch: where an `every` routine counts from.
    #[serde(rename = "setAt")]
    pub(super) set_at: u64,
    /// Its next time, in seconds since the epoch; none while it is paused.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) next: Option<u64>,
}

#[derive(Default, Serialize, Deserialize)]
pub(super) struct Kept {
    pub(super) routines: Vec<Entry>,
    /// The next number of a run or a held call.
    #[serde(default)]
    pub(super) next: u64,
    /// The calendar events that started a routine already, as `<routine> <event>`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(super) fired: Vec<String>,
}

pub(super) const ROUTINES: &str = "routines.json";
pub(super) const RUNS: &str = "runs.json";
pub(super) const HELD: &str = "held.json";

pub(super) fn read<T: DeserializeOwned + Default>(dir: &Path, name: &str) -> T {
    fs::read(dir.join(name))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

pub(super) fn write<T: Serialize>(dir: &Path, name: &str, value: &T) {
    let Ok(bytes) = serde_json::to_vec_pretty(value) else {
        return;
    };
    let _ = fs::create_dir_all(dir);
    let part = dir.join(format!(".{name}.partial"));
    if fs::write(&part, bytes).is_ok() {
        let _ = fs::rename(&part, dir.join(name));
    }
}

/// Every file of the book, after a change.
pub(super) fn save(dir: &Path, kept: &Kept, runs: &[RoutineRun], held: &[RoutineHeld]) {
    write(dir, ROUTINES, kept);
    write(dir, RUNS, &runs);
    write(dir, HELD, &held);
}
