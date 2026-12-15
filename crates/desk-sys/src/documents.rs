//! The text of a PDF, Word (docx) or Excel (xlsx) file (#1499), read without opening it on screen,
//! with the positions a reader cites: a PDF's pages under `--- page N ---`, a sheet's rows by their
//! number under its column letters, a Word document's headings, lists and tables in Markdown's
//! shape. A file over [`MAX_BYTES`] is refused; the text is answered in parts ([`text`] with
//! `from` and `chars`, counted in characters) with its whole length and whether more follows.
//!
//! docx and xlsx are zip archives of XML, read here (zip, roxmltree, no DTDs). PDF text comes from
//! PDFKit on macOS and from poppler's `pdftotext` where it is installed elsewhere; with neither, a
//! PDF is `unsupported`, said in words.

mod docx;
mod pdf;
#[cfg(target_os = "macos")]
mod pdfkit;
mod xlsx;
mod zipped;

use std::path::Path;

use crate::{Error, ErrorCode};

/// The largest file read, in bytes.
pub const MAX_BYTES: u64 = 50 * 1024 * 1024;
/// The characters a part holds when none are asked for, and the most it holds.
pub const CHARS: usize = 20_000;
pub const MOST_CHARS: usize = 100_000;
/// The most text one document gives, in bytes; past it the text says the rest was not read.
pub const MAX_TEXT: usize = 16 * 1024 * 1024;

/// A kind of document the desk reads text out of.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Pdf,
    Docx,
    Xlsx,
}

impl Kind {
    /// The kind a file's name says, by its extension in any case.
    pub fn of(path: &Path) -> Option<Kind> {
        let extension = path.extension()?.to_str()?.to_ascii_lowercase();
        match extension.as_str() {
            "pdf" => Some(Kind::Pdf),
            "docx" => Some(Kind::Docx),
            "xlsx" | "xlsm" => Some(Kind::Xlsx),
            _ => None,
        }
    }

    /// Its name in an answer.
    pub fn name(self) -> &'static str {
        match self {
            Kind::Pdf => "pdf",
            Kind::Docx => "docx",
            Kind::Xlsx => "xlsx",
        }
    }
}

/// A part of a document's text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Text {
    pub kind: Kind,
    /// The characters from `from`, at most as many as asked.
    pub text: String,
    /// Where the part starts, in characters.
    pub from: usize,
    /// The whole text's length, in characters.
    pub total: usize,
    /// Whether text follows the part.
    pub more: bool,
}

/// The part of `path`'s text from character `from`, `chars` characters long (at most
/// [`MOST_CHARS`]; [`CHARS`] when zero).
pub fn text(path: &Path, from: usize, chars: usize) -> Result<Text, Error> {
    let (kind, whole) = whole(path)?;
    let chars = match chars {
        0 => CHARS,
        n => n.min(MOST_CHARS),
    };
    let total = whole.chars().count();
    let start = byte_at(&whole, from);
    let end = start + byte_at(&whole[start..], chars);
    Ok(Text {
        kind,
        text: whole[start..end].to_owned(),
        from: from.min(total),
        total,
        more: end < whole.len(),
    })
}

/// The whole text of `path`, and its kind.
pub fn whole(path: &Path) -> Result<(Kind, String), Error> {
    let kind = Kind::of(path).ok_or_else(|| {
        let why = format!("{}: not a pdf, docx or xlsx file", path.display());
        Error::new(ErrorCode::InvalidParams, why)
    })?;
    let meta = std::fs::metadata(path).map_err(|e| Error::io(&e, path.display()))?;
    if meta.is_dir() {
        let why = format!("{}: a folder, not a document", path.display());
        return Err(Error::new(ErrorCode::InvalidParams, why));
    }
    if meta.len() > MAX_BYTES {
        let why = format!(
            "{}: {} bytes, more than the {MAX_BYTES} a document may have to be read",
            path.display(),
            meta.len()
        );
        return Err(Error::new(ErrorCode::InvalidParams, why));
    }
    let text = match kind {
        Kind::Pdf => pdf::text(path)?,
        Kind::Docx => docx::text(&zipped::Archive::open(path)?)?,
        Kind::Xlsx => xlsx::text(&zipped::Archive::open(path)?)?,
    };
    Ok((kind, text))
}

/// The byte where character `n` of `text` starts; its length when it has fewer.
fn byte_at(text: &str, n: usize) -> usize {
    text.char_indices().nth(n).map_or(text.len(), |(at, _)| at)
}

/// Text that keeps to [`MAX_TEXT`]: what is pushed past it is dropped, and the end says so.
#[derive(Default)]
pub(crate) struct Bounded {
    text: String,
    full: bool,
}

impl Bounded {
    pub(crate) fn push(&mut self, part: &str) {
        if self.full {
            return;
        }
        if self.text.len() + part.len() > MAX_TEXT {
            let room = MAX_TEXT - self.text.len();
            let cut = (0..=room)
                .rev()
                .find(|&at| part.is_char_boundary(at))
                .unwrap_or(0);
            self.text.push_str(&part[..cut]);
            self.text
                .push_str("\n[The rest of the document is too long to read.]\n");
            self.full = true;
            return;
        }
        self.text.push_str(part);
    }

    pub(crate) fn into_text(self) -> String {
        self.text
    }
}
