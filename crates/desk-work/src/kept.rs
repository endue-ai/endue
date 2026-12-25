//! A long text kept whole as it comes, in a file, and shown in parts: where it stands now, the lines
//! from any one on, or its start and its end with what is between them named. A line too long for
//! that counts as several, so every part of it can be read as well.

mod matching;

use std::fs::{File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

pub use matching::Matching;

use crate::read::Room;

/// The most of one text that is kept. What comes after it is counted, and its end is shown.
const MOST: u64 = 64 * 1024 * 1024;
/// How much of what is past `MOST` is held to show the end of it.
const TAIL: usize = 16 * 1024;
/// The most bytes of one line that are shown in one piece. The least room a part has is as much.
const PIECE: usize = 2_000;

/// A text that is kept, and removed when it is dropped.
#[derive(Debug)]
pub struct Kept {
    path: PathBuf,
    file: File,
    /// Where each line begins, and each piece of a long one.
    starts: Vec<u64>,
    /// How long the kept text is.
    long: u64,
    /// The most kept of this one.
    most: u64,
    /// Lines that came after the most was kept, and the end of them.
    lost: usize,
    tail: String,
}

/// Some lines of a kept text.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Part {
    pub text: String,
    /// The first and the last line, counted from 1; both 0 when none is there.
    pub from: usize,
    pub to: usize,
    /// How many lines there are.
    pub total: usize,
}

/// A length in memory as one in a file.
fn long(bytes: usize) -> u64 {
    u64::try_from(bytes).unwrap_or(u64::MAX)
}

/// `line` in pieces that are not too long.
fn pieces(mut line: &str) -> impl Iterator<Item = &str> {
    std::iter::from_fn(move || {
        let (piece, rest) = line.split_at(line.floor_char_boundary(PIECE));
        line = rest;
        (!piece.is_empty()).then_some(piece)
    })
}

impl Kept {
    /// An empty text kept in a new file at `path`, which only the person's account reads.
    pub fn new(path: &Path) -> io::Result<Self> {
        if let Some(folder) = path.parent() {
            std::fs::create_dir_all(folder)?;
        }
        let mut options = OpenOptions::new();
        options.read(true).write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        Ok(Self {
            path: path.to_path_buf(),
            file: options.open(path)?,
            starts: Vec::new(),
            long: 0,
            most: MOST,
            lost: 0,
            tail: String::new(),
        })
    }

    /// Whole lines that came, each with its line end but for the very last.
    pub fn add(&mut self, text: &str) -> io::Result<()> {
        for piece in text.split_inclusive('\n').flat_map(pieces) {
            if self.long + long(piece.len()) > self.most || self.lost > 0 {
                self.lost += 1;
                self.tail.push_str(piece);
                continue;
            }
            self.starts.push(self.long);
            self.long += long(piece.len());
        }
        if self.tail.len() > 2 * TAIL {
            let cut = self.tail.len() - TAIL;
            let cut = self.tail[cut..].find('\n').map_or(cut, |at| cut + at + 1);
            let cut = (cut..=self.tail.len()).find(|at| self.tail.is_char_boundary(*at));
            self.tail.drain(..cut.unwrap_or(0));
        }
        let written = self.file.seek(SeekFrom::End(0))?;
        let room = usize::try_from(self.long.saturating_sub(written)).unwrap_or(0);
        self.file
            .write_all(&text.as_bytes()[..room.min(text.len())])
    }

    /// How many lines came.
    pub fn lines(&self) -> usize {
        self.starts.len() + self.lost
    }

    /// The lines from `from` on (counted from 1), as many as `room` holds, at least one.
    pub fn from(&self, from: usize, room: Room) -> io::Result<Part> {
        let from = from.max(1);
        let total = self.lines();
        if from > self.starts.len() {
            return Ok(Part {
                total,
                ..Part::default()
            });
        }
        let first = self.starts[from - 1];
        let within = |start: &&u64| **start - first < long(room.bytes);
        let fit = self.starts[from - 1..].iter().take_while(within).count();
        // The last of them may run past the room: it is left for the next part, unless it is alone.
        let mut to = from - 1 + fit.min(room.lines).max(1);
        if to > from && self.end(to) - first > long(room.bytes) {
            to -= 1;
        }
        Ok(Part {
            text: self.between(from, to)?,
            from,
            to,
            total,
        })
    }

    /// The lines from `from` on when `room` holds them all, else the first of them and the last, with
    /// a line between that says which are left out, as `left` words it.
    pub fn both_ends(
        &self,
        from: usize,
        room: Room,
        left: impl Fn(usize, usize) -> String,
    ) -> io::Result<Part> {
        let whole = self.from(from, room)?;
        if self.lost == 0 && (whole.to == whole.total || whole.from == 0) {
            return Ok(whole);
        }
        // A third for how it began, the rest for how it ended.
        let third = |of: usize| of / 3;
        let head = self.from(
            from,
            Room {
                lines: third(room.lines),
                bytes: third(room.bytes),
            },
        )?;
        let (lines, bytes) = (
            room.lines - third(room.lines),
            room.bytes - third(room.bytes),
        );
        let last = self.starts.len();
        let mut start = last + 1;
        while self.lost == 0
            && start > head.to + 1
            && last + 1 - start < lines
            && self.long - self.starts[start - 2] <= long(bytes)
        {
            start -= 1;
        }
        let end = if self.lost > 0 {
            self.tail_of(bytes)
        } else {
            self.between(start, last)?
        };
        let shown = if self.lost > 0 {
            self.lines() + 1 - end.lines().count().min(self.lost)
        } else {
            start
        };
        let mut text = head.text;
        if !text.is_empty() && !text.ends_with('\n') {
            text.push('\n');
        }
        text.push_str(&left(head.to + 1, shown - 1));
        text.push('\n');
        text.push_str(&end);
        Ok(Part {
            text,
            from: head.from,
            to: self.lines(),
            total: self.lines(),
        })
    }

    /// The end of what is past the most kept, from a line's start when one is near.
    fn tail_of(&self, bytes: usize) -> String {
        let cut = self.tail.len().saturating_sub(bytes);
        let line = self.tail[..].match_indices('\n').map(|(at, _)| at + 1);
        let start = line
            .filter(|at| *at >= cut)
            .find(|at| *at < self.tail.len());
        let near = (cut..=self.tail.len()).find(|at| self.tail.is_char_boundary(*at));
        let start = if cut == 0 { Some(0) } else { start.or(near) };
        self.tail[start.unwrap_or(0)..].to_owned()
    }

    fn end(&self, line: usize) -> u64 {
        self.starts.get(line).copied().unwrap_or(self.long)
    }

    fn between(&self, from: usize, to: usize) -> io::Result<String> {
        if from > to || from == 0 {
            return Ok(String::new());
        }
        let (start, end) = (self.starts[from - 1], self.end(to));
        let mut file = File::open(&self.path)?;
        file.seek(SeekFrom::Start(start))?;
        let mut bytes = Vec::new();
        file.take(end - start).read_to_end(&mut bytes)?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }

    /// Where it is kept.
    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for Kept {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROOM: Room = Room {
        lines: 100,
        bytes: 1_000,
    };

    fn left(from: usize, to: usize) -> String {
        format!("[{from} to {to} left out]")
    }

    fn kept(dir: &tempfile::TempDir, lines: usize) -> Kept {
        let mut kept = Kept::new(&dir.path().join("in/a.txt")).unwrap();
        for n in 1..=lines {
            kept.add(&format!("줄 {n}\n")).unwrap();
        }
        kept
    }

    #[test]
    fn a_short_text_is_shown_whole() {
        let dir = tempfile::tempdir().unwrap();
        let mut kept = kept(&dir, 2);
        kept.add("끝").unwrap();
        let part = kept.both_ends(1, ROOM, left).unwrap();
        assert_eq!(part.text, "줄 1\n줄 2\n끝");
        assert_eq!((part.from, part.to, part.total), (1, 3, 3));
        let part = kept.both_ends(3, ROOM, left).unwrap();
        assert_eq!((part.text.as_str(), part.from), ("끝", 3));
        let none = kept.both_ends(4, ROOM, left).unwrap();
        assert_eq!((none.text.as_str(), none.from, none.total), ("", 0, 3));
    }

    #[test]
    fn a_long_text_shows_its_ends_and_every_part_can_be_read() {
        let dir = tempfile::tempdir().unwrap();
        let kept = kept(&dir, 5_000);
        let part = kept.both_ends(1, ROOM, left).unwrap();
        assert!(part.text.starts_with("줄 1\n줄 2\n"), "{}", part.text);
        assert!(part.text.ends_with("줄 4999\n줄 5000\n"), "{}", part.text);
        assert!(part.text.len() < 1_100, "{}", part.text.len());
        let note = part
            .text
            .lines()
            .find(|line| line.starts_with('['))
            .unwrap();
        let last_shown = part.text.lines().position(|line| line == note).unwrap();
        assert!(
            note.starts_with(&format!("[{} to ", last_shown + 1)),
            "{note}"
        );

        let (mut at, mut all) = (1, String::new());
        while at <= kept.lines() {
            let part = kept.from(at, ROOM).unwrap();
            assert!(part.to >= at && part.text.len() <= 1_000);
            all.push_str(&part.text);
            at = part.to + 1;
        }
        assert_eq!(all.lines().count(), 5_000);
        assert!(all.ends_with("줄 5000\n"));
    }

    #[test]
    fn every_part_of_a_line_longer_than_the_room_can_be_read() {
        let dir = tempfile::tempdir().unwrap();
        let mut kept = kept(&dir, 1);
        // Characters of three bytes, none of which is split.
        let line = "가".repeat(3_000);
        kept.add(&format!("{line}\n")).unwrap();
        kept.add("after\n").unwrap();
        let room = Room {
            lines: 100,
            bytes: 2 * PIECE,
        };
        let (mut at, mut read) = (2, Vec::new());
        while at <= kept.lines() {
            let part = kept.from(at, room).unwrap();
            assert!(part.text.len() <= room.bytes);
            read.push(part.text);
            at = part.to + 1;
        }
        assert_eq!(read.len(), 3);
        assert_eq!(read.concat(), format!("{line}\nafter\n"));
        // One piece is given however little room there is.
        let part = kept.from(2, ROOM).unwrap();
        assert_eq!((part.from, part.to, part.text.len()), (2, 2, 1_998));
        // Its end is shown as that of any other text.
        let part = kept.both_ends(1, room, left).unwrap();
        assert!(part.text.starts_with("줄 1\n"), "{}", part.text);
        assert!(part.text.ends_with("가\nafter\n"), "{}", part.text);
    }

    #[test]
    fn past_the_most_kept_the_end_is_still_known_and_the_file_is_bounded() {
        let dir = tempfile::tempdir().unwrap();
        let mut kept = Kept::new(&dir.path().join("a.txt")).unwrap();
        kept.most = 1_000;
        for n in 1..=20_000 {
            kept.add(&format!("line {n}\n")).unwrap();
        }
        assert_eq!(kept.lines(), 20_000);
        assert!(std::fs::metadata(kept.path()).unwrap().len() <= 1_000);
        let part = kept.both_ends(1, ROOM, left).unwrap();
        assert!(part.text.starts_with("line 1\n") && part.text.ends_with("line 20000\n"));
        let past = kept.from(5_000, ROOM).unwrap();
        assert_eq!((past.from, past.total), (0, 20_000));
    }

    #[test]
    fn it_is_gone_once_dropped() {
        let dir = tempfile::tempdir().unwrap();
        let kept = kept(&dir, 3);
        let path = kept.path().to_path_buf();
        assert!(path.is_file());
        drop(kept);
        assert!(!path.exists());
    }
}
