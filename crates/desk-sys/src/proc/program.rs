//! Finding the program before it starts, so a missing one is `not_found` in pipe and PTY mode alike.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};

use crate::{Error, ErrorCode};

/// A program with a folder separator is a path (relative ones start from `cwd`); a bare name is looked
/// up on the desk's PATH, then on the spawn's own PATH when `env` sets one, so a spawn finds a program
/// the desk's PATH lacks (an app launched from the Dock has a short one) but never takes the place of
/// one the desk's PATH has. Only absolute folders count, and in the spawn's PATH an entry that starts
/// with `~/` names that folder under the person's home folder (`spawn_path`); a relative entry is
/// ignored. Windows also tries each PATHEXT extension.
pub(super) fn resolve(
    program: &str,
    cwd: &Path,
    env: &BTreeMap<String, String>,
) -> Result<PathBuf, Error> {
    let not_found = || Error::new(ErrorCode::NotFound, format!("{program}: no such program"));
    if program.contains('/') || (cfg!(windows) && program.contains('\\')) {
        let path = cwd.join(program);
        if path.is_dir() {
            return Err(Error::new(
                ErrorCode::InvalidParams,
                format!("{program}: is a folder"),
            ));
        }
        return candidates(&path)
            .find(|c| c.is_file())
            .ok_or_else(not_found);
    }
    let own = desk_env::PATH.os();
    [own, spawn_path(env)]
        .into_iter()
        .flatten()
        .flat_map(|path| std::env::split_paths(&path).collect::<Vec<_>>())
        // Only absolute folders: a relative one would name a folder under the spawn's `cwd`.
        .filter(|dir| dir.is_absolute())
        .flat_map(|dir| candidates(&dir.join(program)).collect::<Vec<_>>())
        .find(|candidate| runnable(candidate))
        .ok_or_else(not_found)
}

/// The spawn's own PATH as `resolve` reads it and the child gets it: an entry that starts with `~/`
/// is that folder under the person's home folder (the desk's `HOME`), written out. Every other entry
/// stays as it is, and a PATH without such an entry is passed on untouched. None when `env` sets no
/// PATH.
pub(super) fn spawn_path(env: &BTreeMap<String, String>) -> Option<OsString> {
    let given = env.get("PATH")?;
    if !std::env::split_paths(given).any(|dir| under_home(&dir).is_some()) {
        return Some(given.into());
    }
    let home = std::env::home_dir();
    let dirs = std::env::split_paths(given).map(|dir| match (under_home(&dir), &home) {
        (Some(rest), Some(home)) => home.join(rest),
        // No home folder: the entry stays relative, so it is ignored.
        _ => dir,
    });
    Some(std::env::join_paths(dirs).unwrap_or_else(|_| given.into()))
}

/// The environment a spawn adds for its child: as given, with `~/` written out in its PATH.
pub(super) fn child_env(
    env: &BTreeMap<String, String>,
) -> impl Iterator<Item = (&String, OsString)> {
    let path = spawn_path(env);
    env.iter().map(move |(key, value)| match &path {
        Some(path) if key == "PATH" => (key, path.clone()),
        _ => (key, value.into()),
    })
}

/// What follows `~/` in a PATH entry that starts with it.
fn under_home(dir: &Path) -> Option<&str> {
    dir.to_str()?.strip_prefix("~/")
}

/// The file itself, then (Windows) the file with each PATHEXT extension.
fn candidates(path: &Path) -> impl Iterator<Item = PathBuf> {
    let mut list = vec![path.to_path_buf()];
    if cfg!(windows) {
        let exts = desk_env::PATHEXT.get();
        let exts = exts.as_deref().unwrap_or(desk_env::PATHEXT.default());
        for ext in exts.split(';').filter(|e| !e.is_empty()) {
            let mut name = path.as_os_str().to_owned();
            name.push(ext);
            list.push(PathBuf::from(name));
        }
    }
    list.into_iter()
}

#[cfg(unix)]
fn runnable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt as _;
    std::fs::metadata(path)
        .is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
}

#[cfg(not(unix))]
fn runnable(path: &Path) -> bool {
    path.is_file()
}
