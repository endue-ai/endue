//! A file read by its lines, each with its number, from any line on and as much as there is room for.

use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::Path;

use sha2::{Digest, Sha256};

use crate::text::{self, MOST_EDITED, Text, Unread};

/// What a file's bytes come to: the same for the same bytes, and for no others.
pub type Stamp = [u8; 32];

/// The stamp of `bytes`.
pub fn stamp(bytes: &[u8]) -> Stamp {
    Sha256::digest(bytes).into()
}

/// The most lines one read answers with.
pub const MOST_LINES: usize = 2_000;
/// The characters a line shows; the rest of a longer one (minified code, a data file) is left out.
const LINE: usize = 2_000;
/// A file up to this size is read to its end to say how many lines it has.
const COUNTED: u64 = 64 * 1024 * 1024;
/// The most bytes of one line held while it is read.
const HELD: u64 = 64 * 1024;

/// How much one read may answer with.
#[derive(Debug, Clone, Copy)]
pub struct Room {
    pub lines: usize,
    pub bytes: usize,
}

/// Some of a file's lines.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Lines {
    /// `12: the line`, one under another.
    pub text: String,
    /// The first and the last line shown, counted from 1; both 0 when none is.
    pub from: usize,
    pub to: usize,
    /// How many lines the file has, when it was read to its end.
    pub total: Option<usize>,
    /// Whether lines follow the last one shown.
    pub more: bool,
    /// Whether a line was too long to show whole.
    pub cut: bool,
    /// Whether bytes that are no UTF-8 are shown as `�`.
    pub lossy: bool,
    /// The stamp of the file these lines are of, when it was read to its end.
    pub stamp: Option<Stamp>,
}

impl Lines {
    /// Whether this is the whole file, every line of it as it is.
    pub fn whole(&self) -> bool {
        self.from <= 1 && !self.more && !self.cut && !self.lossy
    }
}

/// The lines of the file at `path` from line `from` (counted from 1), as many as `room` holds.
pub fn lines(path: &Path, from: usize, room: Room) -> Result<Lines, Unread> {
    let kind = fs::metadata(path).map_err(Unread::Io)?;
    if !kind.is_file() {
        return Err(Unread::NoFile);
    }
    let mut file = File::open(path).map_err(Unread::Io)?;
    let mut head = Vec::new();
    (&mut file)
        .take(text::SNIFF)
        .read_to_end(&mut head)
        .map_err(Unread::Io)?;
    if text::looks_binary(&head) {
        return Err(Unread::Binary);
    }
    if matches!(head[..], [0xff, 0xfe, ..] | [0xfe, 0xff, ..]) {
        if kind.len() > MOST_EDITED {
            return Err(Unread::Large(kind.len()));
        }
        let bytes = fs::read(path).map_err(Unread::Io)?;
        let text = Text::of(&bytes).ok_or(Unread::Binary)?.text;
        let mut lines = shown(&mut text.as_bytes(), from, room, true).map_err(Unread::Io)?;
        lines.stamp = Some(stamp(&bytes));
        return Ok(lines);
    }
    file.seek(SeekFrom::Start(0)).map_err(Unread::Io)?;
    let mut file = BufReader::new(Stamped {
        file,
        hash: Sha256::new(),
    });
    let mut lines = shown(&mut file, from, room, kind.len() <= COUNTED).map_err(Unread::Io)?;
    if lines.total.is_some() {
        lines.stamp = Some(file.into_inner().hash.finalize().into());
    }
    Ok(lines)
}

/// A file whose bytes are stamped as they are read.
struct Stamped {
    file: File,
    hash: Sha256,
}

impl Read for Stamped {
    fn read(&mut self, into: &mut [u8]) -> std::io::Result<usize> {
        let read = self.file.read(into)?;
        self.hash.update(&into[..read]);
        Ok(read)
    }
}

fn shown(
    file: &mut impl BufRead,
    from: usize,
    room: Room,
    to_the_end: bool,
) -> std::io::Result<Lines> {
    let from = from.max(1);
    let mut out = Lines::default();
    let mut at = 0;
    loop {
        let full = at >= from.saturating_add(room.lines.clamp(1, MOST_LINES) - 1) || out.more;
        let mut line = Vec::new();
        let read = (&mut *file).take(HELD).read_until(b'\n', &mut line)?;
        if read == 0 {
            out.total = Some(at);
            return Ok(out);
        }
        let ended = line.last() == Some(&b'\n');
        let long = !ended && u64::try_from(read).is_ok_and(|read| read == HELD);
        if long {
            skip_line(file)?;
        }
        at += 1;
        if at < from {
            continue;
        }
        if full {
            out.more = true;
            if to_the_end {
                continue;
            }
            return Ok(out);
        }
        let (line, cut, lossy) = one(&line, at, long);
        // At least one line, however little room there is.
        if out.from > 0 && out.text.len() + line.len() + 1 > room.bytes {
            out.more = true;
            if to_the_end {
                continue;
            }
            return Ok(out);
        }
        if out.from == 0 {
            out.from = at;
        } else {
            out.text.push('\n');
        }
        out.text.push_str(&line);
        out.to = at;
        out.cut |= cut;
        out.lossy |= lossy;
    }
}

/// A line as it is shown, with its number; whether it was cut, and whether its bytes were all text.
fn one(line: &[u8], number: usize, long: bool) -> (String, bool, bool) {
    let mark = usize::from(number == 1 && line.starts_with(&[0xef, 0xbb, 0xbf])) * 3;
    let line = String::from_utf8_lossy(&line[mark..]);
    let line = line.trim_end_matches(['\n', '\r']);
    let lossy = line.contains(char::REPLACEMENT_CHARACTER);
    match line.char_indices().nth(LINE) {
        Some((end, _)) => (
            format!("{number}: {}… (the line goes on)", &line[..end]),
            true,
            lossy,
        ),
        None if long => (format!("{number}: {line}… (the line goes on)"), true, lossy),
        None => (format!("{number}: {line}"), false, lossy),
    }
}

/// Past the end of the line the reader is in, holding none of it.
fn skip_line(file: &mut impl BufRead) -> std::io::Result<()> {
    loop {
        let buffer = file.fill_buf()?;
        if buffer.is_empty() {
            return Ok(());
        }
        match buffer.iter().position(|byte| *byte == b'\n') {
            Some(end) => {
                file.consume(end + 1);
                return Ok(());
            }
            None => {
                let all = buffer.len();
                file.consume(all);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROOM: Room = Room {
        lines: MOST_LINES,
        bytes: 40_000,
    };

    fn file(bytes: &[u8]) -> tempfile::NamedTempFile {
        let file = tempfile::NamedTempFile::new().unwrap();
        fs::write(file.path(), bytes).unwrap();
        file
    }

    #[test]
    fn lines_come_with_their_numbers_from_any_line_on() {
        let file = file("하나\r\n둘\r\n셋\r\n넷".as_bytes());
        let all = lines(file.path(), 1, ROOM).unwrap();
        assert_eq!(all.text, "1: 하나\n2: 둘\n3: 셋\n4: 넷");
        assert!(all.whole());
        assert_eq!((all.from, all.to, all.total), (1, 4, Some(4)));

        let some = lines(file.path(), 2, Room { lines: 2, ..ROOM }).unwrap();
        assert_eq!(some.text, "2: 둘\n3: 셋");
        assert!(some.more && !some.whole());
        assert_eq!(some.total, Some(4));

        // The last ones are the end of the file, though not the whole of it.
        let last = lines(file.path(), 3, ROOM).unwrap();
        assert!(!last.more && !last.whole());
    }

    #[test]
    fn a_file_read_to_its_end_has_the_stamp_of_its_bytes() {
        let bytes = "하나\r\n둘\n".as_bytes();
        let part = Room { lines: 1, ..ROOM };
        assert_eq!(
            lines(file(bytes).path(), 1, part).unwrap().stamp,
            Some(stamp(bytes))
        );
        assert_eq!(
            lines(file(b"").path(), 1, ROOM).unwrap().stamp,
            Some(stamp(b""))
        );
        assert_ne!(stamp(b"a"), stamp(b"a\n"));

        let utf16: Vec<u8> = "\u{feff}하나\n"
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect();
        assert_eq!(
            lines(file(&utf16).path(), 1, ROOM).unwrap().stamp,
            Some(stamp(&utf16))
        );

        let long = vec![b'\n'; usize::try_from(COUNTED).unwrap() + 2];
        assert_eq!(lines(file(&long).path(), 1, part).unwrap().stamp, None);
    }

    #[test]
    fn a_read_past_the_end_and_an_empty_file_show_nothing() {
        let short = lines(file(b"one\ntwo\n").path(), 9, ROOM).unwrap();
        assert_eq!((short.text.as_str(), short.from), ("", 0));
        assert_eq!(short.total, Some(2));
        let empty = lines(file(b"").path(), 1, ROOM).unwrap();
        assert_eq!(empty.total, Some(0));
        assert!(empty.whole());
    }

    #[test]
    fn a_read_stops_at_a_line_end_where_the_room_does() {
        let text: String = (1..=100).map(|n| format!("line {n}\n")).collect();
        let file = file(text.as_bytes());
        let room = Room { bytes: 45, ..ROOM };
        let some = lines(file.path(), 1, room).unwrap();
        assert_eq!(some.text, "1: line 1\n2: line 2\n3: line 3\n4: line 4");
        assert!(some.more);
        assert_eq!(some.total, Some(100));
        // However little room there is, a line is shown, so the next read gets further.
        let least = lines(file.path(), 5, Room { bytes: 1, ..ROOM }).unwrap();
        assert_eq!((least.from, least.to), (5, 5));
    }

    #[test]
    fn a_line_without_end_is_cut_and_the_next_one_is_still_found() {
        let mut bytes = vec![b'x'; 300_000];
        bytes.extend(b"\nnext\n");
        let file = file(&bytes);
        let all = lines(file.path(), 1, ROOM).unwrap();
        assert!(all.cut && !all.whole());
        assert!(all.text.len() < 3_000);
        assert!(all.text.ends_with("\n2: next"), "{}", &all.text[2_000..]);
        assert_eq!(all.total, Some(2));
    }

    #[test]
    fn a_cut_falls_between_letters() {
        let file = file("가".repeat(5_000).as_bytes());
        let all = lines(file.path(), 1, ROOM).unwrap();
        assert!(all.cut && !all.lossy);
        assert_eq!(all.text.matches('가').count(), LINE);
    }

    #[test]
    fn utf16_reads_as_text_and_another_coding_says_so() {
        let wide: Vec<u8> = "\u{feff}가\n나\n"
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect();
        assert_eq!(
            lines(file(&wide).path(), 1, ROOM).unwrap().text,
            "1: 가\n2: 나"
        );
        let korean = lines(file(&[0xb0, 0xa1, b'\n']).path(), 1, ROOM).unwrap();
        assert!(korean.lossy && !korean.whole());
    }

    #[test]
    fn a_picture_a_folder_and_nothing_are_not_read() {
        let picture = file(&[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
        assert!(matches!(
            lines(picture.path(), 1, ROOM),
            Err(Unread::Binary)
        ));
        let dir = tempfile::tempdir().unwrap();
        assert!(matches!(lines(dir.path(), 1, ROOM), Err(Unread::NoFile)));
        assert!(matches!(
            lines(&dir.path().join("none"), 1, ROOM),
            Err(Unread::Io(_))
        ));
    }
}
