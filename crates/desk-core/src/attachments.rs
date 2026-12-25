//! What the person hands Eris with a line (ED-12, ADR 0485): files dropped on her or picked with
//! Attach, by path, and bytes pasted or dropped without one. The core reads each one once, for
//! that turn: a text file goes as an excerpt with its path, cut on a line within its share of the
//! budget and saying how to read the rest, and so does a PDF, Word or Excel file's text (#1499);
//! a PNG, JPEG or WebP picture as an image part; anything else as its name, type and size with
//! the command that opens it. Only the person's own surfaces
//! attach paths, and each path grants the app that answers Eris's file commands a read of exactly
//! that file until the turn ends. Memory keeps the names only.

use std::fs::File;
use std::io::Read;
use std::path::Path;

use base64::Engine;
use desk_brain::{ImageMediaType, ImagePart, MAX_IMAGE_BYTES};
use desk_bridge::{BrainAttachment, BridgeError, ErrorCode};

use crate::handler::{Core, error};
use crate::media_types::media_type;

/// The most characters of one text attachment the brain is sent.
pub(crate) const TEXT_CHARS: usize = 4_000;
/// The most characters of all a line's text attachments together.
pub(crate) const ALL_TEXT_CHARS: usize = 12_000;
/// The bytes read from a file for its excerpt: enough for `TEXT_CHARS` in any script.
const READ_BYTES: usize = 4 * TEXT_CHARS;
/// What the reader of Eris's file commands reads more with, and how much it reads at most.
pub(crate) const READ_COMMAND: &str = "endue.explorer.read";
const READ_MOST: usize = 262_144;
/// The app that answers Eris's file commands: the turn's read grant is its.
pub(crate) const READER: &str = "endue.explorer";

/// One attachment as the brain gets it.
#[derive(Debug, Clone)]
pub(crate) enum Attached {
    /// Words: a text excerpt, or what a file is when its contents are not sent.
    Words { name: String, text: String },
    /// A picture: the words that name it, then the picture, when the brain takes pictures.
    Picture {
        name: String,
        intro: String,
        part: ImagePart,
    },
}

impl Attached {
    pub(crate) fn name(&self) -> &str {
        match self {
            Attached::Words { name, .. } | Attached::Picture { name, .. } => name,
        }
    }
}

/// A line's attachments, read, and the literal paths among them.
#[derive(Debug, Default)]
pub(crate) struct Attachments {
    pub items: Vec<Attached>,
    pub paths: Vec<String>,
}

/// The line as memory and the session store keep it: the names, never the contents.
pub(crate) fn remembered(text: &str, attached: &[Attached]) -> String {
    if attached.is_empty() {
        return text.to_owned();
    }
    let names: Vec<&str> = attached.iter().map(Attached::name).collect();
    format!("{text}\n(Attached: {})", names.join(", "))
}

impl Core {
    /// Read what `caller` attached to its line. A path from a caller that is not the person's own
    /// surface is refused: dropping, pasting and picking are the person's acts (#721).
    pub(crate) fn read_attachments(
        &self,
        given: &[BrainAttachment],
        person: bool,
    ) -> Result<Attachments, BridgeError> {
        let mut read = Attachments::default();
        let mut left = ALL_TEXT_CHARS;
        for attachment in given {
            let item = match attachment {
                BrainAttachment::BrainAttachedFile(file) => {
                    if !person {
                        return Err(error(
                            ErrorCode::PermissionDenied,
                            "only the person attaches files by path".to_owned(),
                        ));
                    }
                    let shown = crate::paths::normalize(&file.path).ok_or_else(|| {
                        let why = format!("not a rooted path: {}", file.path);
                        error(ErrorCode::InvalidParams, why)
                    })?;
                    let item = self.read_file(&shown, &mut left);
                    read.paths.push(shown);
                    item
                }
                BrainAttachment::BrainAttachedBytes(bytes) => {
                    let decoded = base64::engine::general_purpose::STANDARD
                        .decode(&bytes.data)
                        .map_err(|_| {
                            let why = format!("{} is not base64", bytes.name);
                            error(ErrorCode::InvalidParams, why)
                        })?;
                    let name = bytes.name.clone();
                    pasted(name, &bytes.media_type, &bytes.data, &decoded, &mut left)
                }
            };
            read.items.push(item);
        }
        Ok(read)
    }

    fn read_file(&self, path: &str, left: &mut usize) -> Attached {
        let name = path.rsplit('/').next().unwrap_or(path).to_owned();
        let words = |text: String| Attached::Words {
            name: name.clone(),
            text,
        };
        let Ok(real) = self.resolve(path) else {
            return words(format!("[Attached file {path}: it could not be found.]"));
        };
        let Ok(meta) = std::fs::metadata(&real) else {
            return words(format!("[Attached file {path}: it could not be read.]"));
        };
        if meta.is_dir() {
            return words(format!(
                "[Attached folder {path}. endue.explorer.list with {{\"path\": \"{path}\"}} lists it.]"
            ));
        }
        let size = usize::try_from(meta.len()).unwrap_or(usize::MAX);
        let kind = media_type(&name);
        if let Some(media) = ImageMediaType::parse(kind).filter(|_| size <= MAX_IMAGE_BYTES)
            && let Ok(bytes) = std::fs::read(&real)
        {
            let data = base64::engine::general_purpose::STANDARD.encode(&bytes);
            let intro = format!("[Attached picture {path} ({kind}, {size} bytes).]");
            return Attached::Picture {
                name,
                intro,
                part: ImagePart::new(media, data),
            };
        }
        // A PDF, Word or Excel file goes as an excerpt of its text (#1499).
        if desk_sys::documents::Kind::of(&real).is_some()
            && let Some(text) = document_excerpt(path, &real, size, left)
        {
            return words(text);
        }
        let mut head = Vec::with_capacity(READ_BYTES);
        let opened = File::open(&real).and_then(|f| {
            f.take(u64::try_from(READ_BYTES).unwrap_or(u64::MAX))
                .read_to_end(&mut head)
        });
        if opened.is_err() {
            return words(format!("[Attached file {path}: it could not be read.]"));
        }
        let budget = TEXT_CHARS.min(*left);
        if let Some((shown, used)) = excerpt(&head, size, budget) {
            *left -= shown.chars().count().min(*left);
            let more = size.saturating_sub(used);
            let mut text = format!("[Attached file {path} ({size} bytes):]\n{shown}");
            if more > 0 {
                text.push_str(&format!(
                    "\n[{more} more bytes not shown. {READ_COMMAND} with {{\"path\": \"{path}\", \
                     \"maxBytes\": {READ_MOST}}} reads more.]"
                ));
            }
            return words(text);
        }
        words(format!(
            "[Attached file {path}: {kind}, {size} bytes. Its contents are not shown; \
             desk.files.open with {{\"path\": \"{path}\"}} opens it in the app that reads it.]"
        ))
    }
}

/// A document's text from its start within its share of the budget, cut on a line, saying how
/// to read on; None when its text cannot be read.
fn document_excerpt(path: &str, real: &Path, size: usize, left: &mut usize) -> Option<String> {
    let budget = TEXT_CHARS.min(*left);
    let part = desk_sys::documents::text(real, 0, budget.max(1)).ok()?;
    let mut shown = if budget == 0 { "" } else { part.text.as_str() };
    if part.more
        && let Some(line) = shown.rfind('\n').filter(|&at| at >= shown.len() / 2)
    {
        shown = &shown[..=line];
    }
    let count = shown.chars().count();
    *left -= count.min(*left);
    let (kind, total) = (part.kind.name(), part.total);
    let mut text = format!(
        "[Attached {kind} file {path} ({size} bytes, {total} characters of text):]\n{shown}"
    );
    if count < total {
        text.push_str(&format!(
            "\n[{} more characters not shown. {READ_COMMAND} with {{\"path\": \"{path}\", \
             \"from\": {count}}} reads more.]",
            total - count
        ));
    }
    Some(text)
}

/// Bytes the person pasted or dropped without a path.
fn pasted(name: String, kind: &str, data: &str, bytes: &[u8], left: &mut usize) -> Attached {
    let size = bytes.len();
    let part = ImageMediaType::parse(kind)
        .map(|media| ImagePart::new(media, data.to_owned()))
        .filter(ImagePart::fits);
    if let Some(part) = part {
        let intro = format!("[Pasted picture {name} ({kind}, {size} bytes).]");
        return Attached::Picture { name, intro, part };
    }
    if let Some((shown, used)) = excerpt(bytes, size, TEXT_CHARS.min(*left)) {
        *left -= shown.chars().count().min(*left);
        let mut text = format!("[Pasted text {name} ({size} bytes):]\n{shown}");
        if used < size {
            let more = size - used;
            text.push_str(&format!(
                "\n[{more} more bytes not shown; it was pasted, so no file holds the rest.]"
            ));
        }
        return Attached::Words { name, text };
    }
    let text = format!("[Pasted {name}: {kind}, {size} bytes. Its contents are not shown.]");
    Attached::Words { name, text }
}

/// The text at the start of `bytes` (of a file of `size` bytes) within `budget` characters, cut
/// at the last line that fits when it is cut, and the bytes it covers. None for bytes that are not
/// text: a NUL, or UTF-8 that breaks before the end of what was read.
pub(crate) fn excerpt(bytes: &[u8], size: usize, budget: usize) -> Option<(String, usize)> {
    if bytes.contains(&0) {
        return None;
    }
    let text = match std::str::from_utf8(bytes) {
        Ok(text) => text,
        // Read short of the file's end, a character may be cut in two: keep what comes before.
        Err(e) if bytes.len() < size && e.error_len().is_none() => {
            std::str::from_utf8(&bytes[..e.valid_up_to()]).ok()?
        }
        Err(_) => return None,
    };
    let cut = text
        .char_indices()
        .nth(budget)
        .map_or(text.len(), |(at, _)| at);
    let mut shown = &text[..cut];
    if cut < text.len()
        && let Some(line) = shown.rfind('\n').filter(|&at| at >= cut / 2)
    {
        shown = &text[..=line];
    }
    Some((shown.to_owned(), shown.len()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_excerpt_is_cut_on_a_line_and_counts_its_bytes() {
        let text = "one\ntwo\nthree\n";
        assert_eq!(
            excerpt(text.as_bytes(), 14, 100),
            Some((text.to_owned(), 14))
        );
        assert_eq!(
            excerpt(text.as_bytes(), 14, 10),
            Some(("one\ntwo\n".to_owned(), 8))
        );
        assert_eq!(excerpt(b"a\0b", 3, 10), None, "a NUL is not text");
        let korean = "한글".as_bytes();
        assert_eq!(excerpt(&korean[..4], 6, 10), Some(("한".to_owned(), 3)));
        assert_eq!(
            excerpt(&korean[..4], 4, 10),
            None,
            "broken at the file's end"
        );
    }

    #[test]
    fn memory_keeps_the_names() {
        let words = Attached::Words {
            name: "notes.md".to_owned(),
            text: "secret".to_owned(),
        };
        assert_eq!(remembered("look", &[]), "look");
        assert_eq!(remembered("look", &[words]), "look\n(Attached: notes.md)");
    }
}
