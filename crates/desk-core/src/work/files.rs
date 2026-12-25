//! Files of the folder changed so that it can be taken back (ADR 0892). Every file of one call
//! changes or none does, each only while it still is what the change was made from, and what it was
//! is kept in the desk's history first. An undo puts each file back as it was, and is such a change
//! itself: a redo is the undo of it.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use desk_bridge::{BridgeError, ErrorCode, UndoEntry};
use desk_sys::fs as sysfs;
use serde::{Deserialize, Serialize};

use crate::core_history::read_version;
use crate::handler::{Core, error, io_error};
use crate::history::{Kept, real_path};

/// What takes back every change of files she made: it names no command, `put_back` does it.
pub(super) const BACK: &str = "desk.work.back";
/// What is said of a file that is no longer as it was a moment ago.
pub(super) const CHANGED: &str = "was changed by someone else just now";

/// One file, from what it is to what it will be.
#[derive(Debug)]
pub(super) struct Step {
    /// Where it is, its links followed.
    pub(super) path: PathBuf,
    /// Its bytes as they were read; none: there is no file.
    pub(super) was: Option<Vec<u8>>,
    /// Its bytes from now on; none: the file goes.
    pub(super) will: Option<Vec<u8>>,
    /// What a new file may do (`rwx`): that of the file it is made from.
    pub(super) mode: Option<u32>,
    /// What it is now is hers, and an undo of this turn puts back what it was before: it is not
    /// kept again.
    pub(super) hers: bool,
}

/// How a file stood before a change, as the undo stack keeps it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Was {
    pub(super) path: String,
    /// The version of the desk's history that holds it; none: there was no file.
    #[serde(skip_serializing_if = "Option::is_none")]
    version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    mode: Option<u32>,
    /// The folders made for it, the outermost first, which go again once they are empty.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    folders: Vec<String>,
    /// There was a file and no version of it could be kept.
    #[serde(skip)]
    pub(super) lost: bool,
    /// It was what this turn left there (`Step::hers`).
    #[serde(skip)]
    pub(super) hers: bool,
}

/// What an entry of the undo stack keeps of a change.
#[derive(Debug, Serialize, Deserialize)]
pub(super) struct Back {
    /// What it changed, as people read it.
    pub(super) title: String,
    pub(super) files: Vec<Was>,
}

/// Whether `entry` is a change of files she made, undone and redone by `put_back`.
pub(crate) fn is_work_change(entry: &UndoEntry) -> bool {
    entry.inverse == BACK
}

/// What `entry` changed, as people read it, when it is a change of files she made.
pub(crate) fn work_title(entry: &UndoEntry) -> Option<String> {
    let title = entry.result.as_ref().filter(|_| is_work_change(entry))?;
    Some(title.get("title")?.as_str()?.to_owned())
}

/// The files `entry` changed, as grants name them, when it is a change of files she made.
pub(crate) fn work_paths(entry: &UndoEntry) -> Vec<&str> {
    let files = (entry.result.as_ref())
        .filter(|_| is_work_change(entry))
        .and_then(|result| result.get("files")?.as_array());
    let files = files.map(Vec::as_slice).unwrap_or_default();
    (files.iter())
        .filter_map(|file| file.get("path")?.as_str())
        .collect()
}

impl Core {
    /// Whether the desk's history can keep a file of `size` bytes.
    pub(super) fn keeps(&self, size: usize) -> bool {
        let limits = self.history_limits();
        let fits = u64::try_from(size).is_ok_and(|size| size <= limits.max_bytes);
        self.history().is_some() && limits.max_versions > 0 && fits
    }

    /// Make every change of `steps` as `caller`, or none: first the files that go, then the folders
    /// `empty` where nothing is left in them, then the files that are written.
    pub(super) fn change_files(
        &self,
        caller: &str,
        mut steps: Vec<Step>,
        empty: &[PathBuf],
    ) -> Result<Vec<Was>, String> {
        steps.sort_by_key(|step| step.will.is_some());
        let mut done: Vec<Was> = Vec::new();
        for (at, step) in steps.iter().enumerate() {
            if step.will.is_some() && (at == 0 || steps[at - 1].will.is_none()) {
                remove_empty(empty);
            }
            match self.change_one(caller, step) {
                Ok(was) => done.push(was),
                Err(why) => {
                    for (step, was) in steps.iter().zip(&done).rev() {
                        self.take_back(step, was);
                    }
                    return Err(why);
                }
            }
        }
        if steps.iter().all(|step| step.will.is_none()) {
            remove_empty(empty);
        }
        Ok(done)
    }

    fn change_one(&self, caller: &str, step: &Step) -> Result<Was, String> {
        let path = &step.path;
        let shown = self.tilde(path);
        let limits = self.history_limits();
        let mut history = self.history();
        let now = held(path).map_err(|why| format!("{shown}: {why}"))?;
        if now != step.was || desk_work::real(path) != *path {
            return Err(format!("{shown} {CHANGED}"));
        }
        let mut was = Was {
            path: shown.clone(),
            mode: mode_of(path),
            hers: step.hers,
            ..Was::default()
        };
        if step.was.is_some() && !step.hers {
            let (real, will) = (real_path(path), step.will.as_deref());
            let kept = (history.as_mut())
                .map(|history| history.keep(&real, path, will, caller, self.clock.now(), limits));
            match kept.transpose() {
                Ok(Some(Kept::Version(id))) => was.version = Some(id),
                Ok(_) => was.lost = true,
                Err(why) => return Err(format!("what {shown} was could not be kept: {why}")),
            }
        }
        let made = match &step.will {
            Some(bytes) => {
                put(path, bytes, step.mode, step.was.is_none()).map_err(|why| why.to_string())
            }
            None if was.lost => (self.trash_path(path))
                .map(|()| Vec::new())
                .map_err(|why| why.message),
            None => (fs::remove_file(path))
                .map(|()| Vec::new())
                .map_err(|why| why.to_string()),
        };
        match made {
            Ok(folders) => {
                was.folders = folders.iter().map(|folder| self.tilde(folder)).collect();
                Ok(was)
            }
            Err(why) => {
                if let (Some(history), Some(version)) = (history.as_mut(), &was.version) {
                    history.take_back(&real_path(path), version);
                }
                Err(format!("{shown}: {why}"))
            }
        }
    }

    /// A later file of the same call could not be changed: `step` is taken back.
    fn take_back(&self, step: &Step, was: &Was) {
        let _ = match &step.was {
            Some(bytes) => put(&step.path, bytes, was.mode, step.will.is_none()).map(drop),
            None => fs::remove_file(&step.path),
        };
        remove_empty(&self.folders_of(was));
        if let (Some(history), Some(version)) = (self.history().as_mut(), &was.version) {
            history.take_back(&real_path(&step.path), version);
        }
    }

    fn folders_of(&self, was: &Was) -> Vec<PathBuf> {
        let folders = was.folders.iter();
        folders
            .filter_map(|path| self.place_of(path).ok())
            .collect()
    }

    /// Where the file kept as `shown` is. The home folder may itself be reached through a link; one
    /// in the place of a folder below it leads to another place, where nothing is put back.
    pub(super) fn place_of(&self, shown: &str) -> Result<PathBuf, BridgeError> {
        let path = self.resolve(shown)?;
        let below = path.strip_prefix(self.home()).ok();
        let real = below.map(|rest| desk_work::real(self.home()).join(rest));
        Ok(real.unwrap_or(path))
    }

    /// Put every file of `entry` back as it was, as `caller`: the entry that does it again, none
    /// when what was there could not be kept.
    pub(crate) fn put_back(
        &self,
        caller: &str,
        entry: &UndoEntry,
    ) -> Result<Option<UndoEntry>, BridgeError> {
        let result = entry.result.clone().unwrap_or_default();
        let back: Back = serde_json::from_value(result)
            .map_err(|why| error(ErrorCode::Internal, why.to_string()))?;
        let (mut steps, mut same, mut empty) = (Vec::new(), Vec::new(), Vec::new());
        for was in back.files {
            let path = self.place_of(&was.path)?;
            if desk_work::real(&path) != path {
                let why = format!("{} {CHANGED}", was.path);
                return Err(error(ErrorCode::IoError, why));
            }
            let will = (was.version.as_deref())
                .map(|version| read_version(self.history().as_ref(), &path, version))
                .transpose()?;
            let now = held(&path).map_err(io_error)?;
            empty.extend(self.folders_of(&was));
            if now == will {
                same.push(was);
                continue;
            }
            steps.push(Step {
                path,
                was: now,
                will,
                mode: was.mode,
                hers: false,
            });
        }
        let was = self.change_files(caller, steps, &empty);
        let was = was.map_err(|why| error(ErrorCode::IoError, why))?;
        if was.iter().any(|was| was.lost) {
            return Ok(None);
        }
        let files = same.into_iter().chain(was).collect();
        let title = back.title;
        let mut again = entry.clone();
        again.result = serde_json::to_value(Back { title, files }).ok();
        Ok(Some(again))
    }
}

/// What the file at `path` holds; none when there is none.
pub(super) fn held(path: &Path) -> io::Result<Option<Vec<u8>>> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(why) if why.kind() == io::ErrorKind::NotFound => Ok(None),
        // `a/b` where `a` is a file: there is no such file either.
        Err(why) if why.kind() == io::ErrorKind::NotADirectory => Ok(None),
        Err(why) => Err(why),
    }
}

/// Write `bytes` to `path`, with the folders to it when it is `new`: the folders made.
fn put(path: &Path, bytes: &[u8], mode: Option<u32>, new: bool) -> io::Result<Vec<PathBuf>> {
    if !new {
        return sysfs::write(path, bytes, false).map(|_| Vec::new());
    }
    let folders = match path.parent() {
        Some(parent) if !parent.is_dir() => sysfs::mkdir(parent, true)?,
        _ => Vec::new(),
    };
    let written = match sysfs::write_new(path, bytes) {
        // A disk without hard links has no other way to a whole new file.
        Err(why) if why.kind() == io::ErrorKind::Unsupported && !path.exists() => {
            sysfs::write(path, bytes, false)
        }
        written => written,
    };
    match written {
        Ok(_) => {
            set_mode(path, mode);
            Ok(folders)
        }
        Err(why) => {
            remove_empty(&folders);
            Err(why)
        }
    }
}

/// Remove `folders`, the innermost first, as long as nothing is in them.
fn remove_empty(folders: &[PathBuf]) {
    let mut folders: Vec<&PathBuf> = folders.iter().collect();
    folders.sort_by_key(|folder| std::cmp::Reverse(folder.components().count()));
    for folder in folders {
        let _ = fs::remove_dir(folder);
    }
}

#[cfg(unix)]
pub(super) fn mode_of(path: &Path) -> Option<u32> {
    use std::os::unix::fs::PermissionsExt;
    let mode = fs::metadata(path).ok()?.permissions().mode() & 0o777;
    // Most files are as any new one: only a program's bits are worth a word.
    (mode & 0o111 != 0).then_some(mode)
}

#[cfg(unix)]
fn set_mode(path: &Path, mode: Option<u32>) {
    use std::os::unix::fs::PermissionsExt;
    if let Some(mode) = mode {
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(mode));
    }
}

#[cfg(not(unix))]
pub(super) fn mode_of(_: &Path) -> Option<u32> {
    None
}

#[cfg(not(unix))]
fn set_mode(_: &Path, _: Option<u32>) {}
