//! fs.watch and its `fs.changed` events, each for the caller that watches alone. A watch reports
//! paths in the caller's own terms (under the path it asked for) and ends when the caller unloads or
//! its grants no longer cover it (after a revoke, or the call that spent a once grant). Bridge v0 has
//! no unwatch, so a window that opens a folder again watches it again: watches of one folder share
//! one OS watch.

use std::collections::HashSet;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime};

use desk_bridge::{
    BridgeEvent, FsChange, FsChangedData, FsChangedEvent, FsWatchParams, FsWatchResult, Permission,
};
use desk_sys::fs as sysfs;

use crate::events::EventBus;
use crate::handler::{Answer, Core, io_error, json};
use crate::paths::normalize;
use crate::perm::Target;

/// How long a path is quiet before its change is reported: one save is several OS events.
const QUIET: Duration = Duration::from_millis(50);

/// The watches callers started.
#[derive(Default)]
pub(crate) struct Watches {
    next: u64,
    entries: Vec<WatchEntry>,
}

struct WatchEntry {
    id: String,
    caller: String,
    scope: Permission,
    path: String,
    os: Arc<OsWatch>,
}

impl Drop for WatchEntry {
    fn drop(&mut self) {
        lock(&self.os.listeners).retain(|listener| listener.id != self.id);
    }
}

/// The OS's watch of one folder, for every watch of it.
struct OsWatch {
    path: PathBuf,
    recursive: bool,
    /// When what it watches was made: what replaces it is not watched by every OS.
    made: Option<SystemTime>,
    listeners: Arc<Mutex<Vec<Listener>>>,
    _watch: sysfs::Watch,
}

struct Listener {
    id: String,
    caller: String,
    /// The path as the caller gave it.
    base: String,
}

impl Core {
    pub(crate) fn fs_watch(&self, caller: &str, params: FsWatchParams) -> Answer {
        let scope = Permission::FsRead(params.scope);
        let resolved = self.authorize(caller, &scope, &params.path)?;
        let recursive = params.recursive.unwrap_or(false);
        if recursive {
            // Sub-folders are watched only where the scope reaches all of them.
            super::ops::subtree(&scope, &params.path)?;
        }
        let base = normalize(&params.path).unwrap_or(params.path.clone());
        let mut watches = self.watches();
        let os = watches
            .os_watch(&resolved, recursive, self.events())
            .map_err(io_error)?;
        watches.next += 1;
        let watch_id = format!("w-{}", watches.next);
        lock(&os.listeners).push(Listener {
            id: watch_id.clone(),
            caller: caller.to_owned(),
            base,
        });
        watches.entries.push(WatchEntry {
            id: watch_id.clone(),
            caller: caller.to_owned(),
            scope,
            path: params.path,
            os,
        });
        drop(watches);
        // One started under a once grant ends with the call that spent it.
        self.prune_watches(caller);
        json(FsWatchResult { watch_id })
    }

    /// The caller unloaded: its watches end.
    pub(crate) fn drop_watches(&self, caller: &str) {
        let ended = self.watches().take(|watch| watch.caller == caller);
        drop(ended);
    }

    /// Stop the caller's watches that its grants no longer cover.
    pub(crate) fn prune_watches(&self, caller: &str) {
        let ended = {
            let mut watches = self.watches();
            let permissions = self.permissions();
            watches.take(|watch| {
                watch.caller == caller
                    && permissions
                        .authorize(caller, &watch.scope, &Target::Path(&watch.path))
                        .is_err()
            })
        };
        drop(ended);
    }

    /// How many watches are running, for tests and diagnostics.
    pub fn watch_count(&self) -> usize {
        self.watches().entries.len()
    }

    /// How many OS watches they share, for tests and diagnostics.
    pub fn os_watch_count(&self) -> usize {
        let watches = self.watches();
        let shared: HashSet<_> = watches.entries.iter().map(|w| Arc::as_ptr(&w.os)).collect();
        shared.len()
    }

    fn watches(&self) -> MutexGuard<'_, Watches> {
        lock(&self.watches)
    }
}

impl Watches {
    /// Remove the watches `ends` picks, to be dropped once the table is unlocked.
    fn take(&mut self, ends: impl Fn(&WatchEntry) -> bool) -> Vec<WatchEntry> {
        self.entries.extract_if(.., |watch| ends(watch)).collect()
    }

    /// The OS watch of `path`, started unless it runs.
    fn os_watch(
        &self,
        path: &Path,
        recursive: bool,
        events: &EventBus,
    ) -> io::Result<Arc<OsWatch>> {
        let made = std::fs::metadata(path).and_then(|meta| meta.created()).ok();
        let running = self.entries.iter().map(|watch| &watch.os).find(|os| {
            os.path == path && os.recursive == recursive && made.is_some() && os.made == made
        });
        if let Some(running) = running {
            return Ok(Arc::clone(running));
        }
        let listeners: Arc<Mutex<Vec<Listener>>> = Arc::default();
        let (heard, root, events) = (Arc::clone(&listeners), path.to_path_buf(), events.clone());
        let options = sysfs::WatchOptions {
            recursive,
            debounce: QUIET,
        };
        let watch = sysfs::watch_debounced(path, options, move |batch| {
            for changed in &batch {
                for listener in lock(&heard).iter() {
                    if let Some(event) = listener.event(&root, changed) {
                        events.publish_to(vec![listener.caller.clone()], event);
                    }
                }
            }
        })?;
        Ok(Arc::new(OsWatch {
            path: path.to_path_buf(),
            recursive,
            made,
            listeners,
            _watch: watch,
        }))
    }
}

impl Listener {
    fn event(&self, root: &Path, changed: &sysfs::Changed) -> Option<BridgeEvent> {
        Some(BridgeEvent::FsChanged(FsChangedEvent {
            event: Default::default(),
            data: FsChangedData {
                watch_id: self.id.clone(),
                path: bridge_path(root, &self.base, &changed.path)?,
                change: match changed.change {
                    sysfs::Change::Created => FsChange::Created,
                    sysfs::Change::Modified => FsChange::Modified,
                    sysfs::Change::Removed => FsChange::Removed,
                },
            },
        }))
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// `changed` under `root` as a bridge path under `base` (the path the caller watched).
fn bridge_path(root: &Path, base: &str, changed: &Path) -> Option<String> {
    // Watchers may report canonical paths (/private/var on macOS) for a root given without them.
    let relative = changed
        .strip_prefix(root)
        .ok()
        .map(Path::to_path_buf)
        .or_else(|| {
            let canonical = root.canonicalize().ok()?;
            changed.strip_prefix(&canonical).ok().map(Path::to_path_buf)
        })?;
    let rest: Vec<String> = relative
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect();
    let base = base.trim_end_matches('/');
    Some(if rest.is_empty() {
        base.to_owned()
    } else {
        format!("{base}/{}", rest.join("/"))
    })
}
