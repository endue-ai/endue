//! What Eris saw of each file in a conversation, by the stamp of its bytes: a file is written over
//! whole only when she read all of what it holds now, so nothing in it is lost unseen.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use desk_work::{Lines, Stamp, stamp};

use crate::sync::lock;

/// The most files remembered of one conversation; past it all are forgotten and read again.
const MOST: usize = 2_000;

/// What was seen, by conversation and file.
#[derive(Default)]
pub(super) struct Seen(Mutex<BTreeMap<String, BTreeMap<PathBuf, Sight>>>);

/// One file as it was seen.
struct Sight {
    stamp: Stamp,
    /// Its lines from the first to this one were shown.
    to: usize,
    whole: bool,
}

/// How much of what a file holds now was seen.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Knows {
    Whole,
    /// From the first line to this one, or bits of it (0).
    Part(usize),
    /// It was seen, and holds something else since.
    Changed,
    Never,
}

impl Seen {
    /// Conversation `id` was shown `lines` of the file at `path`.
    pub(super) fn read(&self, id: &str, path: &Path, lines: &Lines) {
        let Some(stamp) = lines.stamp else {
            return;
        };
        let new = || Sight {
            stamp,
            to: 0,
            whole: false,
        };
        self.with(id, |files| {
            let sight = files.entry(path.to_owned()).or_insert_with(new);
            if sight.stamp != stamp {
                *sight = new();
            }
            // A line that was cut, or shown with what is no text left out, was not seen.
            if lines.from <= sight.to + 1 && !lines.cut && !lines.lossy {
                sight.to = sight.to.max(lines.to);
                sight.whole |= lines.total == Some(sight.to);
            }
        });
    }

    /// Conversation `id` made the file at `path` hold `bytes`: hers, so she knows all of it when
    /// she wrote it whole or knew all of what she changed.
    pub(super) fn wrote(&self, id: &str, path: &Path, bytes: &[u8], whole: bool) {
        let sight = Sight {
            stamp: stamp(bytes),
            to: 0,
            whole,
        };
        self.with(id, |files| files.insert(path.to_owned(), sight));
    }

    /// How much conversation `id` knows of the file at `path`, which holds `bytes`.
    pub(super) fn knows(&self, id: &str, path: &Path, bytes: &[u8]) -> Knows {
        self.with(id, |files| match files.get(path) {
            None => Knows::Never,
            Some(sight) if sight.stamp != stamp(bytes) => Knows::Changed,
            Some(sight) if sight.whole => Knows::Whole,
            Some(sight) => Knows::Part(sight.to),
        })
    }

    /// Conversation `id` is gone, or works elsewhere.
    pub(super) fn forget(&self, id: &str) {
        lock(&self.0).remove(id);
    }

    fn with<T>(&self, id: &str, act: impl FnOnce(&mut BTreeMap<PathBuf, Sight>) -> T) -> T {
        let mut all = lock(&self.0);
        let files = all.entry(id.to_owned()).or_default();
        if files.len() >= MOST {
            files.clear();
        }
        act(files)
    }
}

#[cfg(test)]
mod tests {
    use desk_work::{Room, lines};

    use super::*;

    #[test]
    fn a_file_is_known_whole_once_every_line_of_it_was_shown() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.txt");
        std::fs::write(&path, "1\n2\n3\n4\n5\n").unwrap();
        let bytes = std::fs::read(&path).unwrap();
        let seen = Seen::default();
        let read = |from, lines_| {
            let room = Room {
                lines: lines_,
                bytes: 1_000,
            };
            seen.read("c", &path, &lines(&path, from, room).unwrap());
        };
        assert_eq!(seen.knows("c", &path, &bytes), Knows::Never);
        read(4, 9);
        assert_eq!(seen.knows("c", &path, &bytes), Knows::Part(0));
        read(1, 2);
        assert_eq!(seen.knows("c", &path, &bytes), Knows::Part(2));
        read(2, 2);
        assert_eq!(seen.knows("c", &path, &bytes), Knows::Part(3));
        read(4, 9);
        assert_eq!(seen.knows("c", &path, &bytes), Knows::Whole);
        // Another conversation did not see it, and other bytes were seen by none.
        assert_eq!(seen.knows("d", &path, &bytes), Knows::Never);
        assert_eq!(seen.knows("c", &path, b"6\n"), Knows::Changed);
        seen.forget("c");
        assert_eq!(seen.knows("c", &path, &bytes), Knows::Never);
    }

    #[test]
    fn what_she_wrote_she_knows_as_well_as_what_it_was_made_of() {
        let (seen, path) = (Seen::default(), Path::new("/a"));
        seen.wrote("c", path, b"new", true);
        assert_eq!(seen.knows("c", path, b"new"), Knows::Whole);
        seen.wrote("c", path, b"newer", false);
        assert_eq!(seen.knows("c", path, b"newer"), Knows::Part(0));
    }

    #[test]
    fn a_line_cut_or_garbled_was_not_seen() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.txt");
        std::fs::write(&path, b"a\xff\n").unwrap();
        let room = Room {
            lines: 9,
            bytes: 1_000,
        };
        let seen = Seen::default();
        seen.read("c", &path, &lines(&path, 1, room).unwrap());
        assert_eq!(seen.knows("c", &path, b"a\xff\n"), Knows::Part(0));
    }
}
