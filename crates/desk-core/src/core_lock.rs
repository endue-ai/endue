//! apps.lock on the core's side (ADR 0079): with `with_lock_file`, the core rewrites the lock after
//! every install, removal, version change and turn on or off (every `app.changed`), only when its
//! text changes, atomically. A whole folder of installs writes once, and so does a start, which does
//! not wait for it. Folder digests are kept by app revision, so only installs and reloads hash a
//! folder.

use std::collections::BTreeMap;
use std::fs;
use std::io::{self, Write as _};
use std::path::{Path, PathBuf};
use std::sync::{Arc, MutexGuard};
use std::thread::{self, JoinHandle};

use desk_bridge::{AppChange, AppStatus, AppsLock, LockedApp};

use crate::handler::Core;
use crate::lock::{LOCK_VERSION, folder_sha256, folder_source, render};

/// What the core keeps for apps.lock.
#[derive(Default)]
pub(crate) struct LockState {
    path: Option<PathBuf>,
    /// Open holds (a folder being installed); the lock is written when the last one ends.
    holds: u32,
    /// Folder digests by app id: (revision, sha256).
    digests: BTreeMap<String, (u64, String)>,
    /// The text last written or read, to write only changes.
    last: Option<String>,
    writes: u64,
}

/// Holds the lock's writes until it drops, then writes once.
pub(crate) struct LockHold<'a>(&'a Core);

impl Drop for LockHold<'_> {
    fn drop(&mut self) {
        let last = {
            let mut state = self.0.lock_state();
            state.holds = state.holds.saturating_sub(1);
            state.holds == 0
        };
        if last {
            self.0.write_lock();
        }
    }
}

impl Core {
    /// Keep the app set in `path` (`~/.desk/apps.lock` in the app). Nothing is written until an
    /// app is installed, removed or turned on or off.
    pub fn with_lock_file(self, path: PathBuf) -> Self {
        self.lock_state().path = Some(path);
        self
    }

    /// How many times the lock was written: tests check that a folder writes it once.
    #[doc(hidden)]
    pub fn lock_writes(&self) -> u64 {
        self.lock_state().writes
    }

    /// Remove an installed app: it unloads, leaves the registry and app.list, its views go, and
    /// `app.changed` says `removed`. Every grant it held, session and `always`, is taken back, as
    /// are those of each app a pack brought, so an app installed later under the same id starts
    /// with none (issue 328). Its connectors' instances, items and secrets go, the database
    /// passwords it kept (ADR 0311), and its whole store, so nothing it kept reaches an app
    /// installed later under its id (issue 338). An install over it (an update) keeps all of these.
    /// Its folder stays on disk. Returns whether it was installed.
    pub fn remove_app(&self, id: &str) -> bool {
        let Some(mut info) = self.registry().get(id) else {
            return false;
        };
        self.remove_pack_apps(&info);
        self.revoke_all(id);
        self.unloaded(id);
        self.forget_wasm(id);
        self.forget_http(id);
        self.forget_endue(id);
        if let Some(host) = self.connector_host() {
            host.remove(id);
        }
        if let Err(why) = self.lock_secrets().remove_connector(id) {
            eprintln!("desk: secrets.json kept {id}'s secrets: {why}");
        }
        self.forget_db_passwords(id);
        self.forget_db_ssh_hosts(id);
        self.forget_store(id);
        self.registry().remove(id);
        self.lock_state().digests.remove(id);
        info.enabled = false;
        self.app_views_changed(&info);
        self.app_changed(id, AppChange::Removed, info.revision);
        true
    }

    /// Install the apps of a start with `install`, then hash their folders and write the lock on a
    /// thread of its own: hashing reads every file of every app.
    pub fn install_at_start(self: &Arc<Self>, install: impl FnOnce(&Self)) -> JoinHandle<()> {
        self.lock_state().holds += 1;
        install(self);
        let core = Arc::clone(self);
        thread::spawn(move || {
            let _hold = LockHold(&core);
            // Under the hold, so the lock says what the registry holds once they are hashed.
            for app in core.apps() {
                if let (AppStatus::Ready, Some(folder)) = (app.status, &app.folder) {
                    core.digest(&app.id, app.revision, Path::new(folder));
                }
            }
        })
    }

    /// Hold the lock's writes until the returned guard drops.
    pub(crate) fn hold_lock(&self) -> LockHold<'_> {
        self.lock_state().holds += 1;
        LockHold(self)
    }

    /// Write the lock as the registry stands, when there is a lock file, no hold, and new text.
    pub(crate) fn write_lock(&self) {
        let path = {
            let state = self.lock_state();
            match (&state.path, state.holds) {
                (Some(path), 0) => path.clone(),
                _ => return,
            }
        };
        let apps = self.apps();
        let mut locked = Vec::new();
        for info in apps.iter().filter(|p| p.status == AppStatus::Ready) {
            let (Some(manifest), Some(folder)) = (&info.manifest, &info.folder) else {
                continue;
            };
            let Some(sha256) = self.digest(&info.id, info.revision, Path::new(folder)) else {
                continue;
            };
            let source = if let Some(source) = self.market_source(&info.id) {
                source
            } else if info.built_in {
                "builtin".to_owned()
            } else {
                folder_source(Path::new(folder), self.home())
            };
            let enabled = self
                .registry()
                .kept_enabled(&info.id)
                .unwrap_or(info.enabled);
            locked.push(LockedApp {
                id: info.id.clone(),
                version: manifest.version.clone(),
                source,
                sha256,
                enabled,
            });
        }
        let text = render(&AppsLock {
            version: LOCK_VERSION,
            apps: locked,
        });
        let mut state = self.lock_state();
        if state.last.is_none() {
            state.last = fs::read_to_string(&path).ok();
        }
        if state.last.as_deref() == Some(text.as_str()) {
            return;
        }
        // A refused write leaves the old lock; the next change tries again.
        if write_atomic(&path, &text).is_ok() {
            state.last = Some(text);
            state.writes += 1;
        }
    }

    /// The folder's digest at this revision, hashing it only when the revision is new.
    fn digest(&self, id: &str, revision: u64, folder: &Path) -> Option<String> {
        if let Some((at, sha)) = self.lock_state().digests.get(id)
            && *at == revision
        {
            return Some(sha.clone());
        }
        let sha = folder_sha256(folder).ok()?;
        let entry = (revision, sha.clone());
        self.lock_state().digests.insert(id.to_owned(), entry);
        Some(sha)
    }

    pub(crate) fn lock_state(&self) -> MutexGuard<'_, LockState> {
        self.apps_lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/// Write `text` to a temp file beside `path`, then rename it over `path`.
fn write_atomic(path: &Path, text: &str) -> io::Result<()> {
    let parent = path.parent().unwrap_or(Path::new("."));
    fs::create_dir_all(parent)?;
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let temp = parent.join(format!(".{name}.{}.tmp", std::process::id()));
    let written = fs::File::create(&temp).and_then(|mut file| {
        file.write_all(text.as_bytes())?;
        file.sync_all()
    });
    let renamed = written.and_then(|()| fs::rename(&temp, path));
    if renamed.is_err() {
        let _ = fs::remove_file(&temp);
    }
    renamed
}
