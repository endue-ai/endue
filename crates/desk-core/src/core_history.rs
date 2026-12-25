//! The history side of `Core` (ADR 0076): every fs.write over a file whose bytes differ keeps the old
//! bytes first (`write_keeping`), fs.history lists what was kept under `fs:read`, and fs.restore
//! writes a version back through the same write under `fs:write`, so what it replaces is kept too.
//! The bounds are desk.files' `history-max-bytes` and `history-max-versions`, read on every write.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::MutexGuard;

use desk_bridge::{
    BridgeError, ErrorCode, FsHistoryParams, FsHistoryResult, FsRestoreParams, FsRestoreResult,
    LogLevel, Permission,
};
use desk_sys::fs as sysfs;

use crate::approval_action::Action;
use crate::approval_versions::AgentChange;
use crate::core_fs::FileChange;
use crate::handler::{Answer, Core, error, io_error, json};
use crate::history::{History, Kept, Limits, real_path};

/// The settings' owner and their defaults: 256 MiB in all, 50 versions per path.
const OWNER: &str = "desk.files";
const MAX_BYTES: u64 = 256 * 1024 * 1024;
const MAX_VERSIONS: u64 = 50;

impl Core {
    /// Keep the history in `dir` (`history` in the app's data folder, next to `store.json`) and
    /// start with what it holds. An index that cannot be read is set aside as `<name>.broken` with
    /// one warning on the `core` log channel; nothing here stops the core. Without it no write keeps
    /// a version.
    pub fn with_history_dir(self, dir: PathBuf) -> Self {
        let (history, warnings) = History::open(dir);
        *self.history() = Some(history);
        for warning in warnings {
            self.log(LogLevel::Warn, warning, None);
        }
        self
    }

    /// Write `bytes` over `path` as fs.write does, keeping the bytes it replaces first. Answers the
    /// bytes written and the kept version's id.
    pub(crate) fn write_keeping(
        &self,
        caller: &str,
        path: &Path,
        bytes: &[u8],
        create_dirs: bool,
    ) -> Result<(u64, Option<String>), BridgeError> {
        let limits = self.history_limits();
        let mut guard = self.history();
        let version = self.keep_before_write(guard.as_mut(), caller, path, bytes, limits);
        let written =
            write_after_keep(guard.as_mut(), path, bytes, create_dirs, version.as_deref())?;
        Ok((written, version))
    }

    /// Replace only if the current bytes can actually be retained. The history lock keeps that
    /// decision and the write together. The caller can ask for approval if keeping bytes failed.
    pub(crate) fn write_if_version_kept(
        &self,
        caller: &str,
        path: &Path,
        bytes: &[u8],
    ) -> Result<Option<(u64, String)>, BridgeError> {
        let limits = self.history_limits();
        let mut guard = self.history();
        let Some(version) = self.keep_before_write(guard.as_mut(), caller, path, bytes, limits)
        else {
            return Ok(None);
        };
        let written = write_after_keep(guard.as_mut(), path, bytes, false, Some(&version))?;
        Ok(Some((written, version)))
    }

    fn keep_before_write(
        &self,
        history: Option<&mut History>,
        caller: &str,
        path: &Path,
        bytes: &[u8],
        limits: Limits,
    ) -> Option<String> {
        let history = history?;
        let real = real_path(path);
        let warning = match history.keep(&real, path, Some(bytes), caller, self.clock.now(), limits)
        {
            Ok(Kept::Version(id)) => return Some(id),
            Ok(Kept::Nothing) => return None,
            Ok(Kept::TooLarge(size)) => format!(
                "fs history: {} is {size} bytes, more than {OWNER}.history-max-bytes; not kept",
                path.display()
            ),
            Err(why) => format!(
                "fs history: could not keep the bytes of {}: {why}",
                path.display()
            ),
        };
        self.log(LogLevel::Warn, warning, None);
        None
    }

    pub(crate) fn undo_file_change(
        &self,
        caller: &str,
        change: &FileChange,
    ) -> Result<(), BridgeError> {
        let path = self.resolve(&change.path)?;
        let limits = self.history_limits();
        let mut history = self.history();
        change.verify(&path)?;
        if let Some(version) = &change.version {
            let restore = read_version(history.as_ref(), &path, version)?;
            let kept = self.keep_before_write(history.as_mut(), caller, &path, &restore, limits);
            write_after_keep(history.as_mut(), &path, &restore, false, kept.as_deref())?;
        } else {
            self.trash_path(&path)?;
            change.remove_empty_parents();
        }
        Ok(())
    }

    pub(crate) fn fs_history(&self, caller: &str, params: FsHistoryParams) -> Answer {
        let path = self.authorize(caller, &Permission::FsRead(params.scope), &params.path)?;
        let mut versions = self
            .history()
            .as_ref()
            .map(|history| history.versions(&real_path(&path)))
            .unwrap_or_default();
        if let Some(limit) = params.limit {
            versions.truncate(usize::try_from(limit).unwrap_or(usize::MAX));
        }
        json(FsHistoryResult { versions })
    }

    pub(crate) fn fs_restore(&self, caller: &str, params: FsRestoreParams) -> Answer {
        let scope = Permission::FsWrite(params.scope);
        let path = self.resolve(&params.path)?;
        let target = Action::Write {
            path: &params.path,
            file: &path,
            bytes: &[],
        };
        let held = self.check_action_scope(caller, &scope, &target)?;
        let bytes = self.version_bytes(&path, &params.version)?;
        // A restore writes over the file: an agent's waits for the person as its writes do.
        let write = Action::Write {
            path: &params.path,
            file: &path,
            bytes: &bytes,
        };
        self.hold_checked(caller, &scope, write, held)?;
        let (bytes_written, version) = self.write_keeping(caller, &path, &bytes, false)?;
        if let Some(version) = &version {
            self.push_write(caller, "fs.restore", &params.path, version.clone());
            self.reversible_change(caller, || {
                AgentChange::File(FileChange::new(
                    &params.path,
                    &path,
                    &bytes,
                    Some(version.clone()),
                    Vec::new(),
                ))
            });
        }
        json(FsRestoreResult {
            bytes_written,
            version,
        })
    }

    /// Restore version `id` of the file at `path` (a bridge path) as `caller`, holding an agent's
    /// write for the person as fs.restore does, for the undo stack: the version that keeps what the
    /// restore replaced. Nothing is pushed.
    pub(crate) fn restore_as(
        &self,
        caller: &str,
        scope: &Permission,
        path: &str,
        id: &str,
    ) -> Result<Option<String>, BridgeError> {
        let file = self.resolve(path)?;
        let bytes = self.version_bytes(&file, id)?;
        let write = Action::Write {
            path,
            file: &file,
            bytes: &bytes,
        };
        self.hold(caller, scope, write)?;
        self.write_keeping(caller, &file, &bytes, false)
            .map(|(_, kept)| kept)
    }

    /// The bytes of version `id` of `path`: `not_found` when its history does not hold them,
    /// `io_error` when they no longer match their sha256.
    fn version_bytes(&self, path: &Path, id: &str) -> Result<Vec<u8>, BridgeError> {
        read_version(self.history().as_ref(), path, id)
    }

    /// The bounds in force: desk.files' settings, or their defaults when unset or not a count.
    pub(crate) fn history_limits(&self) -> Limits {
        let count = |key: &str, default: u64| {
            self.setting_in_force(OWNER, key)
                .and_then(|value| value.as_u64())
                .unwrap_or(default)
        };
        Limits {
            max_bytes: count("history-max-bytes", MAX_BYTES),
            max_versions: usize::try_from(count("history-max-versions", MAX_VERSIONS))
                .unwrap_or(usize::MAX),
        }
    }

    pub(crate) fn history(&self) -> MutexGuard<'_, Option<History>> {
        self.history
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

pub(crate) fn read_version(
    history: Option<&History>,
    path: &Path,
    id: &str,
) -> Result<Vec<u8>, BridgeError> {
    history
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "this desk keeps no history"))
        .and_then(|history| history.read(&real_path(path), id))
        .map_err(|why| match why.kind() {
            io::ErrorKind::NotFound => error(
                ErrorCode::NotFound,
                format!("{} has no version {id}", path.display()),
            ),
            _ => io_error(why),
        })
}

fn write_after_keep(
    history: Option<&mut History>,
    path: &Path,
    bytes: &[u8],
    create_dirs: bool,
    version: Option<&str>,
) -> Result<u64, BridgeError> {
    sysfs::write(path, bytes, create_dirs).map_err(|why| {
        if let (Some(history), Some(version)) = (history, version) {
            history.take_back(&real_path(path), version);
        }
        io_error(why)
    })
}
