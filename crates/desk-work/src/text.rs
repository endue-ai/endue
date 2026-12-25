//! A file's bytes as text and back. UTF-8, with or without a byte order mark, and UTF-16 with one are
//! read and written as they were; CRLF line ends are read as LF and written back as CRLF. Anything
//! else is no text to edit.

use std::fs;
use std::io;
use std::path::Path;

/// The largest file read whole, to be edited or searched.
pub const MOST_EDITED: u64 = 10 * 1024 * 1024;
/// How far into a file a NUL says it is not text.
pub(crate) const SNIFF: u64 = 8_192;

/// Why a file was not read as text.
#[derive(Debug)]
pub enum Unread {
    Io(io::Error),
    /// It is a folder, a device or a pipe.
    NoFile,
    /// It holds bytes that are no text.
    Binary,
    /// Its size, past `MOST_EDITED`.
    Large(u64),
}

impl std::fmt::Display for Unread {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Io(why) if why.kind() == io::ErrorKind::NotFound => {
                write!(f, "there is no such file")
            }
            Self::Io(why) => write!(f, "{why}"),
            Self::NoFile => write!(f, "it is not a file"),
            Self::Binary => write!(f, "it is not text"),
            Self::Large(size) => write!(
                f,
                "it is {} MiB, more than {} MiB",
                size.div_ceil(1024 * 1024),
                MOST_EDITED / (1024 * 1024)
            ),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Coding {
    Utf8,
    Utf8Mark,
    Utf16Le,
    Utf16Be,
}

/// A file's text with LF line ends, and how its bytes said it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Text {
    pub text: String,
    coding: Coding,
    crlf: bool,
}

impl Text {
    /// The text of the file at `path`, read whole.
    pub fn read(path: &Path) -> Result<Self, Unread> {
        let kind = fs::metadata(path).map_err(Unread::Io)?;
        if !kind.is_file() {
            return Err(Unread::NoFile);
        }
        if kind.len() > MOST_EDITED {
            return Err(Unread::Large(kind.len()));
        }
        Self::of(&fs::read(path).map_err(Unread::Io)?).ok_or(Unread::Binary)
    }

    /// A file that is not there yet: UTF-8 with LF.
    pub fn new(text: &str) -> Self {
        Self {
            text: text.replace("\r\n", "\n"),
            coding: Coding::Utf8,
            crlf: false,
        }
    }

    /// `bytes` as text, or none when they are not.
    pub fn of(bytes: &[u8]) -> Option<Self> {
        let (text, coding) = match bytes {
            [0xef, 0xbb, 0xbf, rest @ ..] => {
                (std::str::from_utf8(rest).ok()?.to_owned(), Coding::Utf8Mark)
            }
            [0xff, 0xfe, rest @ ..] => (wide(rest, u16::from_le_bytes)?, Coding::Utf16Le),
            [0xfe, 0xff, rest @ ..] => (wide(rest, u16::from_be_bytes)?, Coding::Utf16Be),
            _ => (std::str::from_utf8(bytes).ok()?.to_owned(), Coding::Utf8),
        };
        if text.contains('\0') {
            return None;
        }
        // Mixed line ends count as LF, so nothing but the edit changes in such a file.
        let ends = text.matches('\n').count();
        let crlf = ends > 0 && text.matches("\r\n").count() == ends;
        Some(Self {
            text: if crlf {
                text.replace("\r\n", "\n")
            } else {
                text
            },
            coding,
            crlf,
        })
    }

    /// The same file with other `text`, as bytes: its coding and its line ends kept.
    pub fn bytes_with(&self, text: &str) -> Vec<u8> {
        let text = if self.crlf {
            text.replace("\r\n", "\n").replace('\n', "\r\n")
        } else {
            text.to_owned()
        };
        match self.coding {
            Coding::Utf8 => text.into_bytes(),
            Coding::Utf8Mark => [&[0xef, 0xbb, 0xbf], text.as_bytes()].concat(),
            Coding::Utf16Le => [vec![0xff, 0xfe], spread(&text, u16::to_le_bytes)].concat(),
            Coding::Utf16Be => [vec![0xfe, 0xff], spread(&text, u16::to_be_bytes)].concat(),
        }
    }
}

/// Whether the first bytes of a file say it is not text: a NUL among them, unless they are UTF-16's.
pub(crate) fn looks_binary(head: &[u8]) -> bool {
    !matches!(head, [0xff, 0xfe, ..] | [0xfe, 0xff, ..]) && head.contains(&0)
}

fn wide(bytes: &[u8], unit: fn([u8; 2]) -> u16) -> Option<String> {
    let (pairs, []) = bytes.as_chunks::<2>() else {
        return None;
    };
    let units: Vec<u16> = pairs.iter().map(|pair| unit(*pair)).collect();
    String::from_utf16(&units).ok()
}

fn spread(text: &str, bytes: fn(u16) -> [u8; 2]) -> Vec<u8> {
    text.encode_utf16().flat_map(bytes).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_written_back_the_way_it_was_said() {
        let utf16: Vec<u8> = [vec![0xff, 0xfe], spread("가\r\n나\r\n", u16::to_le_bytes)].concat();
        let big: Vec<u8> = [vec![0xfe, 0xff], spread("a\nb", u16::to_be_bytes)].concat();
        for bytes in [
            b"one\ntwo\n".to_vec(),
            b"one\r\ntwo\r\n".to_vec(),
            "\u{feff}제목\n".as_bytes().to_vec(),
            utf16,
            big,
            Vec::new(),
        ] {
            let text = Text::of(&bytes).unwrap();
            assert!(!text.text.contains('\r') && !text.text.starts_with('\u{feff}'));
            assert_eq!(text.bytes_with(&text.text), bytes);
        }
    }

    #[test]
    fn mixed_line_ends_are_left_as_they_are() {
        let bytes = b"one\r\ntwo\nthree\r\n";
        let text = Text::of(bytes).unwrap();
        assert_eq!(text.text, "one\r\ntwo\nthree\r\n");
        assert_eq!(text.bytes_with(&text.text), bytes);
    }

    #[test]
    fn a_new_line_of_a_crlf_file_ends_as_the_others() {
        let text = Text::of(b"one\r\ntwo\r\n").unwrap();
        assert_eq!(text.bytes_with("one\nand\ntwo\n"), b"one\r\nand\r\ntwo\r\n");
    }

    #[test]
    fn bytes_that_are_no_text_are_none() {
        assert_eq!(Text::of(&[0x89, 0x50, 0x4e, 0x47, 0, 1]), None);
        assert_eq!(Text::of(&[0xb0, 0xa1, 0xb3, 0xaa]), None, "EUC-KR");
        assert_eq!(Text::of(&[0xff, 0xfe, 0x41]), None, "half a UTF-16 unit");
    }

    #[test]
    fn a_folder_and_a_missing_file_say_so() {
        let dir = tempfile::tempdir().unwrap();
        assert!(matches!(Text::read(dir.path()), Err(Unread::NoFile)));
        let missing = Text::read(&dir.path().join("none")).unwrap_err();
        assert_eq!(missing.to_string(), "there is no such file");
    }
}
