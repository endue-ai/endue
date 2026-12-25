//! What is directly in a folder: folders first, each part by name. What git leaves out is listed and
//! said to be left out, a link says where it leads and a file too long for one read says its size.

use std::fs;

use crate::folder::{Folder, Place};
use crate::read::{Lines, MOST_LINES, Room};
use crate::text::Unread;
use crate::walk::kept;

/// A file from this size on says how large it is.
const LARGE: u64 = 40_000;

/// The names in the folder at `place` from the `from`th on (counted from 1), as many as `room` holds.
pub fn list(folder: &Folder, place: &Place, from: usize, room: Room) -> Result<Lines, Unread> {
    let mut entries = Vec::new();
    for entry in fs::read_dir(&place.path).map_err(Unread::Io)?.flatten() {
        let name = entry.file_name();
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        let shown = if kind.is_dir() {
            format!("{}/", name.to_string_lossy())
        } else if kind.is_symlink() {
            let to = fs::read_link(entry.path()).unwrap_or_default();
            format!("{} -> {}", name.to_string_lossy(), folder.shown(&to))
        } else {
            let size = entry.metadata().map_or(0, |file| file.len());
            format!("{}{}", name.to_string_lossy(), sized(size))
        };
        entries.push((!kind.is_dir(), name, shown));
    }
    entries.sort();
    let kept = kept(&place.path);
    let from = from.max(1);
    let mut out = Lines {
        total: Some(entries.len()),
        ..Lines::default()
    };
    for (at, (_, name, shown)) in entries.iter().enumerate().skip(from - 1) {
        let left_out = if kept.contains(name) {
            ""
        } else {
            " (ignored)"
        };
        let line = format!("{shown}{left_out}\n");
        let full = out.text.len() + line.len() > room.bytes
            || at + 1 - from >= room.lines.clamp(1, MOST_LINES);
        if out.from > 0 && full {
            out.more = true;
            break;
        }
        if out.from == 0 {
            out.from = at + 1;
        }
        out.to = at + 1;
        out.text.push_str(&line);
    }
    out.text.truncate(out.text.trim_end().len());
    Ok(out)
}

/// ` (1.2 MB)` for a file one read does not show, nothing for a smaller one.
fn sized(size: u64) -> String {
    match size {
        0..LARGE => String::new(),
        LARGE..1_000_000 => format!(" ({} KB)", size.div_ceil(1_000)),
        _ => format!(" ({}.{} MB)", size / 1_000_000, size % 1_000_000 / 100_000),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROOM: Room = Room {
        lines: MOST_LINES,
        bytes: 40_000,
    };

    fn project() -> (tempfile::TempDir, Folder) {
        let dir = tempfile::tempdir().unwrap();
        for name in ["src", "target", "node_modules", ".git", "문서"] {
            fs::create_dir(dir.path().join(name)).unwrap();
        }
        fs::write(dir.path().join(".gitignore"), "target\n").unwrap();
        fs::write(dir.path().join("a.txt"), "x").unwrap();
        fs::write(dir.path().join("log.txt"), "x".repeat(1_250_000)).unwrap();
        fs::write(dir.path().join("lock.yaml"), "x".repeat(40_001)).unwrap();
        let folder = Folder::open(dir.path(), dir.path()).unwrap();
        (dir, folder)
    }

    #[test]
    fn folders_come_first_and_what_git_leaves_out_says_so() {
        let (_dir, folder) = project();
        let listed = list(&folder, &folder.place(".").unwrap(), 1, ROOM).unwrap();
        assert_eq!(
            listed.text,
            ".git/ (ignored)\nnode_modules/ (ignored)\nsrc/\ntarget/ (ignored)\n문서/\n\
             .gitignore\na.txt\nlock.yaml (41 KB)\nlog.txt (1.2 MB)"
        );
        assert_eq!((listed.total, listed.more), (Some(9), false));
    }

    #[test]
    fn a_long_list_goes_on_where_it_stopped() {
        let (_dir, folder) = project();
        let place = folder.place(".").unwrap();
        let first = list(&folder, &place, 1, Room { lines: 3, ..ROOM }).unwrap();
        assert!(first.more);
        assert_eq!((first.from, first.to), (1, 3));
        let next = list(&folder, &place, 4, Room { bytes: 30, ..ROOM }).unwrap();
        assert_eq!(next.text, "target/ (ignored)\n문서/");
        assert!(next.more);
        let past = list(&folder, &place, 10, ROOM).unwrap();
        assert_eq!((past.text.as_str(), past.from), ("", 0));
    }

    #[cfg(unix)]
    #[test]
    fn a_link_says_where_it_leads() {
        let (dir, folder) = project();
        std::os::unix::fs::symlink("src", dir.path().join("code")).unwrap();
        std::os::unix::fs::symlink("/etc", dir.path().join("etc")).unwrap();
        let listed = list(&folder, &folder.place(".").unwrap(), 1, ROOM).unwrap();
        assert!(listed.text.contains("\ncode -> src\n"), "{}", listed.text);
        assert!(listed.text.contains("\netc -> /etc\n"), "{}", listed.text);
    }

    #[test]
    fn an_empty_folder_lists_nothing_and_a_file_is_none() {
        let (_dir, folder) = project();
        let empty = list(&folder, &folder.place("src").unwrap(), 1, ROOM).unwrap();
        assert_eq!((empty.text.as_str(), empty.total), ("", Some(0)));
        assert!(list(&folder, &folder.place("a.txt").unwrap(), 1, ROOM).is_err());
    }
}
