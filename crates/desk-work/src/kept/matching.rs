//! The lines of a kept text that a pattern matches: the one that says what failed may be among
//! thousands no answer showed.

use std::fs::File;
use std::io::{self, BufReader, Read, Seek, SeekFrom};

use regex::Regex;

use super::Kept;
use crate::read::Room;

/// Some lines of a kept text that a pattern matches.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Matching {
    /// Each with its number: `12: the line`.
    pub text: String,
    pub shown: usize,
    /// How many match in all, from where it was looked.
    pub count: usize,
    /// The first of them there was no room for.
    pub next: Option<usize>,
}

impl Kept {
    /// The lines from `from` on (counted from 1) that `pattern` matches, as many as `room` holds, at
    /// least one. What is past the most kept is not looked through.
    pub fn matching(&self, pattern: &Regex, from: usize, room: Room) -> io::Result<Matching> {
        let from = from.max(1);
        let mut out = Matching::default();
        let Some(start) = self.starts.get(from - 1) else {
            return Ok(out);
        };
        let mut file = BufReader::new(File::open(&self.path)?);
        file.seek(SeekFrom::Start(*start))?;
        let mut bytes = Vec::new();
        for line in from..=self.starts.len() {
            bytes.clear();
            let size = self.end(line) - self.starts[line - 1];
            file.by_ref().take(size).read_to_end(&mut bytes)?;
            let text = String::from_utf8_lossy(&bytes);
            let text = text.trim_end_matches(['\n', '\r']);
            if !pattern.is_match(text) {
                continue;
            }
            out.count += 1;
            let shown = format!("{line}: {text}\n");
            let fits = out.shown < room.lines && out.text.len() + shown.len() <= room.bytes;
            if out.next.is_none() && (fits || out.shown == 0) {
                out.text.push_str(&shown);
                out.shown += 1;
            } else {
                out.next.get_or_insert(line);
            }
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::pattern;

    const ROOM: Room = Room {
        lines: 3,
        bytes: 1_000,
    };

    /// A thousand lines, every hundredth of which failed.
    fn kept(dir: &tempfile::TempDir) -> Kept {
        let mut kept = Kept::new(&dir.path().join("a.txt")).unwrap();
        for n in 1..=1_000 {
            let how = if n % 100 == 0 { "실패" } else { "ok" };
            kept.add(&format!("{how} {n}\r\n")).unwrap();
        }
        kept
    }

    #[test]
    fn the_lines_that_match_come_with_their_numbers_as_many_as_there_is_room_for() {
        let dir = tempfile::tempdir().unwrap();
        let mut kept = kept(&dir);
        let failed = pattern("^실패", false).0.unwrap();
        let found = kept.matching(&failed, 1, ROOM).unwrap();
        assert_eq!(found.text, "100: 실패 100\n200: 실패 200\n300: 실패 300\n");
        assert_eq!((found.shown, found.count, found.next), (3, 10, Some(400)));
        let rest = kept.matching(&failed, 900, ROOM).unwrap();
        assert_eq!(rest.text, "900: 실패 900\n1000: 실패 1000\n");
        assert_eq!((rest.shown, rest.count, rest.next), (2, 2, None));

        // A line's end belongs to no line, and one that has none yet is looked at too.
        let whole = pattern("^ok 7$", false).0.unwrap();
        assert_eq!(kept.matching(&whole, 1, ROOM).unwrap().text, "7: ok 7\n");
        kept.add("실패: 끝").unwrap();
        let last = kept.matching(&failed, 1_001, ROOM).unwrap();
        assert_eq!(last.text, "1001: 실패: 끝\n");
        for from in [1_002, usize::MAX] {
            let none = kept.matching(&failed, from, ROOM).unwrap();
            assert_eq!(none, Matching::default());
        }
    }

    #[test]
    fn one_line_is_shown_however_little_room_there_is_and_a_long_one_in_its_pieces() {
        let dir = tempfile::tempdir().unwrap();
        let mut kept = Kept::new(&dir.path().join("a.txt")).unwrap();
        // One line of two pieces, with what is looked for in the second.
        kept.add(&format!("{}error here\nafter\n", "x".repeat(2_500)))
            .unwrap();
        let error = pattern("error", false).0.unwrap();
        let room = Room {
            lines: 10,
            bytes: 10,
        };
        let found = kept.matching(&error, 1, room).unwrap();
        assert!(found.text.starts_with("2: xxx") && found.text.ends_with("error here\n"));
        assert_eq!((found.shown, found.count, found.next), (1, 1, None));
        let after = kept.from(3, room).unwrap();
        assert_eq!(after.text, "after\n", "the numbers are those read on by");
    }
}
