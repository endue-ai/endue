//! Apps missing at a start (ADR 0963). An app the previous run's apps.lock held that a start lacks
//! (a build that does not carry it, a folder that is gone, an install that failed) is kept in
//! `apps.missing.json` beside the lock: its lock line and when the start that first lacked it ran.
//! The next starts read it with the lock, so the app stays missing, and lost when it was
//! (`core_lost`), until a start holds it again or 90 days have passed since it went missing; an
//! install during the run takes it in. `app.list` answers these as `missing`, with the apps removed
//! with keep (ADR 0929), and the runtime keeps what the person had with them while they are
//! listed. The lock's own format does not change, so a desk before this one reads it as it did.

use std::collections::BTreeMap;
use std::fs;
use std::io::Read as _;
use std::path::{Path, PathBuf};

use desk_bridge::{AppsLock, LockedApp, MissingApp};
use serde::{Deserialize, Serialize};

use crate::handler::Core;
use crate::time::rfc3339;

/// The file beside the lock.
const FILE: &str = "apps.missing.json";
/// The file's format version: a newer one reads as none.
const VERSION: u32 = 0;
/// How long a missing app is kept: 90 days from the start that first lacked it.
const KEPT_FOR: u64 = 90 * 24 * 60 * 60;
/// The most apps kept (the schema's `maxItems`).
const MAX_MISSING: usize = 512;
/// A file larger than this does not read: a desk's own is a line per app.
const MAX_BYTES: u64 = 1 << 20;

/// One missing app: the line the lock had for it, and when it went missing (Unix seconds).
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Missing {
    pub(crate) line: LockedApp,
    pub(crate) since: u64,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Kept {
    version: u32,
    apps: Vec<Missing>,
}

fn beside(lock: &Path) -> PathBuf {
    lock.with_file_name(FILE)
}

/// The missing apps kept beside the lock at `lock`, or none: no file, too large, not this shape,
/// or newer than this desk reads. A line whose id an app cannot have is left out.
pub(crate) fn read(lock: &Path) -> Vec<Missing> {
    let Ok(file) = fs::File::open(beside(lock)) else {
        return Vec::new();
    };
    let mut bytes = Vec::new();
    let read = file.take(MAX_BYTES + 1).read_to_end(&mut bytes);
    if read.is_err() || u64::try_from(bytes.len()).map_or(true, |n| n > MAX_BYTES) {
        return Vec::new();
    }
    let kept: Option<Kept> = serde_json::from_slice(&bytes).ok();
    let Some(kept) = kept.filter(|kept| kept.version == VERSION) else {
        return Vec::new();
    };
    let apps = kept.apps.into_iter();
    let apps = apps.filter(|m| crate::core_lost::app_id(&m.line.id));
    apps.take(MAX_MISSING).collect()
}

/// The lines a start goes by, by id, each with when it went missing if it already was: the
/// previous lock's, then the kept lines of apps the lock does not name that went missing less than
/// 90 days before `now`.
pub(crate) fn lines(
    previous: Option<AppsLock>,
    kept: Vec<Missing>,
    now: u64,
) -> BTreeMap<String, (LockedApp, Option<u64>)> {
    let mut lines = BTreeMap::new();
    for missing in kept {
        if now < missing.since.saturating_add(KEPT_FOR) {
            let id = missing.line.id.clone();
            lines.insert(id, (missing.line, Some(missing.since)));
        }
    }
    for line in previous.map(|lock| lock.apps).unwrap_or_default() {
        // The lock's line is the newer; a day it went missing stays (a start that never wrote).
        let since = lines.get(&line.id).and_then(|(_, since)| *since);
        lines.insert(line.id.clone(), (line, since));
    }
    lines
}

impl Core {
    /// Keep `absent`, the lines a start goes by whose apps it does not hold, as this run's missing
    /// apps, those new to it missing since `now`, and write the file.
    pub(crate) fn keep_missing(&self, absent: &[(LockedApp, Option<u64>)], now: u64) {
        let missing = absent.iter().take(MAX_MISSING).map(|(line, since)| {
            let since = since.unwrap_or(now);
            let line = line.clone();
            (line.id.clone(), Missing { line, since })
        });
        self.lock_state().missing = missing.collect();
        self.write_missing();
    }

    /// The registry took `id`: it is missing no longer.
    pub(crate) fn found_missing(&self, id: &str) {
        if self.lock_state().missing.remove(id).is_some() {
            self.write_missing();
        }
    }

    /// Write this run's missing apps beside the lock when they changed; none leaves no file.
    fn write_missing(&self) {
        let (path, apps) = {
            let state = self.lock_state();
            let Some(path) = state.path.as_deref().map(beside) else {
                return;
            };
            (path, state.missing.values().cloned().collect::<Vec<_>>())
        };
        if apps.is_empty() {
            if path.exists()
                && let Err(why) = fs::remove_file(&path)
            {
                eprintln!("desk: {FILE} stayed: {why}");
            }
            return;
        }
        let kept = Kept {
            version: VERSION,
            apps,
        };
        let Ok(text) = serde_json::to_string_pretty(&kept) else {
            return;
        };
        if fs::read_to_string(&path).is_ok_and(|old| old == text) {
            return;
        }
        // A refused write leaves the old file; the next change tries again.
        if let Err(why) = crate::core_lock::write_atomic(&path, &text) {
            eprintln!("desk: {FILE} was not written: {why}");
        }
    }

    /// `app.list`'s `missing`: this run's missing apps the registry does not hold, and the apps
    /// removed with keep whose seven days have not ended, sorted by id; none when there are none.
    pub(crate) fn missing_apps(&self) -> Option<Vec<MissingApp>> {
        let kept = self.lock_state().missing.clone();
        let held = self.held_apps();
        let registry = self.registry();
        let mut all = BTreeMap::new();
        for (id, missing) in kept {
            let since = rfc3339(missing.since);
            let app = MissingApp {
                id: id.clone(),
                since,
                removed: None,
            };
            all.insert(id, app);
        }
        for (id, at, until) in held {
            let (since, removed) = (rfc3339(at), Some(rfc3339(until)));
            all.insert(id.clone(), MissingApp { id, since, removed });
        }
        all.retain(|id, _| registry.get(id).is_none());
        let all: Vec<MissingApp> = all.into_values().take(MAX_MISSING).collect();
        (!all.is_empty()).then_some(all)
    }
}
