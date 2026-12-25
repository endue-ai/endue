//! The fs side of `Core` beyond fs.read's answer: reading a byte range and fs.write (which keeps what
//! it replaces first, `core_history`). fs.stat, fs.mkdir, fs.rename, fs.copy and fs.trash are `ops`,
//! with their undo (`undo`), moves across volumes (`moves`) and the trash (`trash`); fs.watch is
//! `watches`.

mod moves;
mod ops;
mod reversible;
mod sheets_save;
mod trash;
mod undo;
mod watches;

pub(crate) use reversible::FileChange;
pub(crate) use trash::{TrashFn, system_trash};
pub(crate) use undo::is_fs_op;
pub(crate) use watches::Watches;

use std::fs::{File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::Path;

use base64::Engine as _;
use desk_app_host::rfc3339;
use desk_bridge::{
    DirEntry, Encoding, EntryKind, ErrorCode, FsListResult, FsReadResult, FsWriteParams,
    FsWriteResult, Permission,
};
use desk_sys::fs as sysfs;

use crate::approval_versions::AgentChange;
use crate::approvals::Action;
use crate::handler::{Answer, Core, denied, error, io_error, json};
use crate::perm::{Denied, Target, scope_allows};

impl Core {
    /// Whether `caller` holds a grant that lets it read `path` (a bridge path, or an absolute one
    /// under the home folder), asking nobody and spending nothing: which of the files an app drags
    /// out of the desk the OS may carry (ADR 0436).
    pub fn may_read(&self, caller: &str, path: &str) -> bool {
        let home = self.home().to_string_lossy().into_owned();
        let bridge = match path.strip_prefix(home.as_str()) {
            Some(rest) if rest.is_empty() || rest.starts_with('/') => format!("~{rest}"),
            _ => path.to_owned(),
        };
        let scope = Permission::FsRead(desk_bridge::FsReadPermission {
            permission: Default::default(),
            paths: vec![bridge.clone()],
        });
        let target = Target::Path(&bridge);
        self.permissions()
            .authorize(caller, &scope, &target)
            .is_ok()
    }

    pub(crate) fn fs_write(&self, caller: &str, mut params: FsWriteParams) -> Answer {
        match params.invocation_id.take() {
            Some(id) => self.sheets_save(caller, &id, params),
            None => self.write_file(caller, params),
        }
    }

    fn write_file(&self, caller: &str, params: FsWriteParams) -> Answer {
        let scope = Permission::FsWrite(params.scope);
        let path = self.resolve(&params.path)?;
        let create_dirs = params.create_dirs.unwrap_or(false);
        if create_dirs && let Some((parent, _)) = params.path.rsplit_once('/') {
            // Folders it creates must be inside the scope too. The grant was checked above, once:
            // a second check would find a once grant already spent.
            let target = Target::Path(parent);
            if !parent.is_empty()
                && !parent.ends_with(':')
                && parent != "~"
                && !scope_allows(&scope, &target)
            {
                return Err(denied(Denied {
                    reason: format!("the scope does not cover {target:?}"),
                    permission: scope,
                }));
            }
        }
        let bytes = match params.encoding.unwrap_or(Encoding::Utf8) {
            Encoding::Utf8 => params.content.into_bytes(),
            Encoding::Base64 => base64::engine::general_purpose::STANDARD
                .decode(params.content)
                .map_err(|e| error(ErrorCode::InvalidParams, format!("not base64: {e}")))?,
        };
        let write = Action::Write {
            path: &params.path,
            file: &path,
            bytes: &bytes,
        };
        let append_only = params.append == Some(true);
        if !append_only && self.use_action_grant(caller, &scope, &write)? {
            if let Some((bytes_written, change)) =
                self.write_reversibly(caller, &scope, &params.path, &path, &bytes, create_dirs)?
            {
                let version = change.version.clone();
                if let Some(version) = &version {
                    self.push_write(caller, "fs.write", &params.path, version.clone());
                }
                self.reversible_change(caller, || AgentChange::File(change));
                return json(FsWriteResult {
                    bytes_written,
                    version,
                });
            }
            self.hold(caller, &scope, write)?;
        } else {
            self.authorize_action(caller, &scope, write)?;
        }
        if append_only {
            // A chunk at the end, in place: it replaces nothing, so nothing is kept (ADR 0356).
            let _history = self.history();
            let bytes_written = append(&path, &bytes).map_err(io_error)?;
            return json(FsWriteResult {
                bytes_written,
                version: None,
            });
        }
        // The bytes it replaces are kept first (ADR 0076).
        let (bytes_written, version) = self.write_keeping(caller, &path, &bytes, create_dirs)?;
        if let Some(version) = &version {
            // Undoable by restoring the version (ADR 0077).
            self.push_write(caller, "fs.write", &params.path, version.clone());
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
        json(FsWriteResult {
            bytes_written,
            version,
        })
    }
}

/// `length` bytes at most from `offset`, or to the end of the file without a length, and the file's
/// size. Only the range is read; a range past the end reads what is there, nothing from an offset at
/// or past it. A folder is `IsADirectory`.
pub(crate) fn read_range(
    path: &Path,
    offset: u64,
    length: Option<u64>,
) -> io::Result<(Vec<u8>, u64)> {
    // Before opening: Windows cannot open a folder as a file, and would call it access denied.
    let kind = std::fs::metadata(path)?;
    if kind.is_dir() {
        return Err(io::Error::from(io::ErrorKind::IsADirectory));
    }
    // A pipe, a device or a socket has no end to read to (/dev/zero) or waits forever (a FIFO).
    if !kind.is_file() {
        let why = format!("{} is not a regular file", path.display());
        return Err(io::Error::new(io::ErrorKind::InvalidInput, why));
    }
    let mut file = File::open(path)?;
    let size = file.metadata()?.len();
    let mut bytes = Vec::new();
    match length {
        Some(0) => {}
        Some(length) => {
            if offset < size {
                file.seek(SeekFrom::Start(offset))?;
                let length = length.min(size - offset);
                bytes.reserve_exact(usize::try_from(length).unwrap_or(0));
                file.take(length).read_to_end(&mut bytes)?;
            }
        }
        // To the end, however long the file has grown (or files that report no size).
        None => {
            file.seek(SeekFrom::Start(offset))?;
            file.read_to_end(&mut bytes)?;
        }
    }
    // A file that grew while it was read to the end is as long as what was read.
    let read_to = offset.saturating_add(bytes.len() as u64);
    let size = if bytes.is_empty() {
        size
    } else {
        size.max(read_to)
    };
    Ok((bytes, size))
}

/// fs.read: `length` bytes at most from `offset` (to the end without a length), with the file's size.
pub(crate) fn read(path: &Path, encoding: Encoding, offset: u64, length: Option<u64>) -> Answer {
    let (bytes, size) = read_range(path, offset, length).map_err(io_error)?;
    let content = match encoding {
        Encoding::Utf8 => String::from_utf8(bytes).map_err(|_| {
            let what = if offset == 0 && length.is_none() {
                "the file is"
            } else {
                "the range is"
            };
            error(
                ErrorCode::InvalidParams,
                format!("{what} not UTF-8; read it as base64"),
            )
        })?,
        Encoding::Base64 => base64::engine::general_purpose::STANDARD.encode(bytes),
    };
    json(FsReadResult {
        content,
        encoding,
        size: Some(size),
    })
}

pub(crate) fn list(path: &Path) -> Answer {
    let entries = sysfs::list(path)
        .map_err(io_error)?
        .into_iter()
        .map(|entry| DirEntry {
            name: entry.name,
            kind: match entry.kind {
                sysfs::EntryKind::File => EntryKind::File,
                sysfs::EntryKind::Dir => EntryKind::Dir,
                sysfs::EntryKind::Symlink => EntryKind::Symlink,
            },
            size: entry.size,
            modified_at: entry.modified.map(rfc3339),
        })
        .collect();
    json(FsListResult { entries })
}

/// Add `bytes` at the end of the existing file at `path`; a missing one is NotFound (no create).
fn append(path: &Path, bytes: &[u8]) -> io::Result<u64> {
    let mut file = OpenOptions::new().append(true).open(path)?;
    file.write_all(bytes)?;
    file.flush()?;
    Ok(bytes.len() as u64)
}
