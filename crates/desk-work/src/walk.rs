//! Every file under a place, as git sees the folder: what `.gitignore` and `.ignore` leave out is left
//! out, hidden files are not, links are not followed. Git's own folder and installed packages are
//! never walked unless the place is in them. The order is by name, so a later read goes on where an
//! earlier one stopped.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use ignore::{DirEntry, WalkBuilder};

/// Asked now and then: true ends the walk early.
pub(crate) type Halted<'a> = &'a (dyn Fn() -> bool + Sync);

/// The most files one walk gathers.
pub(crate) const MOST_FILES: usize = 200_000;
/// Folders that are never worked in as a whole.
const LEFT_OUT: [&str; 5] = [".git", ".hg", ".jj", ".svn", "node_modules"];

/// What a walk found.
pub(crate) struct Walked {
    pub files: Vec<Item>,
    /// Whether it ended before the last file.
    pub more: bool,
}

pub(crate) struct Item {
    pub path: PathBuf,
    pub folder: bool,
    /// A file that is no link, pipe or device.
    pub plain: bool,
}

/// The files under `start` (or `start` itself when it is one), with the folders on the way when
/// `folders` says so.
pub(crate) fn walk(start: &Path, folders: bool, halted: Halted<'_>) -> Walked {
    let mut out = Walked {
        files: Vec::new(),
        more: false,
    };
    for entry in seen(start).build().flatten() {
        let kind = entry.file_type();
        let folder = kind.is_some_and(|kind| kind.is_dir());
        if folder && (!folders || entry.depth() == 0) {
            continue;
        }
        if out.files.len() == MOST_FILES || (out.files.len().is_multiple_of(1_024) && halted()) {
            out.more = true;
            break;
        }
        out.files.push(Item {
            folder,
            plain: kind.is_some_and(|kind| kind.is_file()),
            path: entry.into_path(),
        });
    }
    out
}

/// The names directly in the folder `dir` that git does not leave out.
pub(crate) fn kept(dir: &Path) -> Vec<std::ffi::OsString> {
    let mut walk = seen(dir);
    walk.max_depth(Some(1))
        .build()
        .flatten()
        .filter(|entry| entry.depth() == 1)
        .map(|entry| entry.file_name().to_owned())
        .collect()
}

fn seen(start: &Path) -> WalkBuilder {
    let mut walk = WalkBuilder::new(start);
    walk.hidden(false)
        .require_git(false)
        .follow_links(false)
        .sort_by_file_name(OsStr::cmp)
        .filter_entry(|entry| entry.depth() == 0 || !left_out(entry));
    walk
}

fn left_out(entry: &DirEntry) -> bool {
    entry.file_type().is_some_and(|kind| kind.is_dir())
        && LEFT_OUT.iter().any(|name| entry.file_name() == *name)
}
