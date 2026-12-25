//! The one rule for the desk's state files (ADR 0061): a file that cannot be read as what it should
//! hold starts empty, and the unreadable copy is kept beside it as `<name>.broken` (replacing an
//! older one), so nothing the person had is overwritten by the next save. A missing file is simply
//! new. Each state holder says what "readable" means for its file; this module moves the file aside
//! and says which file it was. `write_json` is how a holder writes its file whole.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde::de::DeserializeOwned;

/// A state file that was unreadable at start, now kept beside itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BrokenFile {
    /// The file's name, as the person sees it in the data folder: `store.json`, or with its folder
    /// when it lives in one of its own, `routines/runs.json`.
    pub name: String,
    /// Where the unreadable copy is now: `<path>.broken`.
    pub kept: PathBuf,
}

/// What a state holder says of its file: whether these bytes are what the file should hold.
pub(crate) type Readable = fn(&[u8]) -> bool;

/// Move `path` aside to `<path>.broken`, replacing an older broken copy. `None` when there is no
/// file there or it could not be moved (it then stays, and the holder starts empty all the same).
pub fn keep_broken(path: &Path) -> Option<BrokenFile> {
    let name = path.file_name()?.to_string_lossy().into_owned();
    let kept = beside(path, "", ".broken");
    match fs::rename(path, &kept) {
        Ok(()) => Some(BrokenFile { name, kept }),
        Err(_) => None,
    }
}

/// The file beside `path` named as it is with `before` and `after` around its name.
fn beside(path: &Path, before: &str, after: &str) -> PathBuf {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    path.with_file_name(format!("{before}{name}{after}"))
}

/// Where `write_json` writes what becomes `path`: `.<name>.partial` beside it.
fn partial(path: &Path) -> PathBuf {
    beside(path, ".", ".partial")
}

/// Keep `path` broken when it exists and `readable` says its bytes are not what they should be, or
/// it cannot be read at all. A missing file, or one that reads, reports nothing.
pub(crate) fn screen(path: &Path, readable: Readable) -> Option<BrokenFile> {
    match fs::read(path) {
        Ok(bytes) if readable(&bytes) => None,
        Ok(_) => keep_broken(path),
        Err(why) if why.kind() == io::ErrorKind::NotFound => None,
        Err(_) => keep_broken(path),
    }
}

/// Whether `bytes` are JSON of the shape `T` (the holder's own file type).
pub(crate) fn json_as<T: DeserializeOwned>(bytes: &[u8]) -> bool {
    serde_json::from_slice::<T>(bytes).is_ok()
}

/// Write `value` as the whole of `path`, through a file beside it (`.<name>.partial`) that takes
/// its place only once it is written, so a quit never leaves half a file. When it cannot be
/// written the file stays as it was.
pub(crate) fn write_json<T: Serialize + ?Sized>(path: &Path, value: &T) -> io::Result<()> {
    let bytes = serde_json::to_vec_pretty(value).map_err(io::Error::other)?;
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    let part = partial(path);
    let written = fs::write(&part, bytes).and_then(|()| fs::rename(&part, path));
    if written.is_err() {
        let _ = fs::remove_file(&part);
    }
    written
}

/// Remove what this module may have left beside `path`: the copy kept broken, and what a quit in
/// the middle of `write_json` left. For a holder whose person asked it to forget what it held: both
/// may still say it.
pub(crate) fn forget_beside(path: &Path) {
    let _ = fs::remove_file(beside(path, "", ".broken"));
    let _ = fs::remove_file(partial(path));
}

/// The `.broken` files of the data folder `data`, for `desk doctor`: its own, then those of each
/// folder directly in it (`conversations/`, `routines/`), whichever holder keeps its files there.
pub fn broken_in_data(data: &Path) -> Vec<PathBuf> {
    let mut folders: Vec<PathBuf> = fs::read_dir(data)
        .map(|read| read.flatten().map(|entry| entry.path()).collect())
        .unwrap_or_default();
    folders.retain(|path| path.is_dir());
    folders.sort();
    let mut found = broken_in(data);
    found.extend(folders.iter().flat_map(|folder| broken_in(folder)));
    found
}

/// The `.broken` files directly in `dir`, by name.
pub fn broken_in(dir: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = fs::read_dir(dir)
        .map(|read| read.flatten().map(|entry| entry.path()).collect())
        .unwrap_or_default();
    found.retain(|path| {
        path.is_file()
            && path
                .extension()
                .is_some_and(|extension| extension == "broken")
    });
    found.sort();
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_written_whole_or_left_as_it_was() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("routines").join("held.json");
        write_json(&path, &["가", "나"]).unwrap();
        write_json(&path, &["다"]).unwrap();
        assert!(json_as::<Vec<String>>(&fs::read(&path).unwrap()));
        assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);

        // Where a folder is in the file's place nothing can take it: the folder stays as it was,
        // and no half-written file is left beside it.
        let taken = dir.path().join("runs.json");
        fs::create_dir(&taken).unwrap();
        fs::write(taken.join("inside"), "kept").unwrap();
        assert!(write_json(&taken, &[1, 2]).is_err());
        assert_eq!(fs::read_to_string(taken.join("inside")).unwrap(), "kept");
        assert!(!partial(&taken).exists());

        // What a quit left beside a file goes when its holder forgets, and the file stays.
        fs::write(partial(&path), "[\"").unwrap();
        fs::write(beside(&path, "", ".broken"), "[\"").unwrap();
        forget_beside(&path);
        assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);
        assert!(path.exists());
    }
}
