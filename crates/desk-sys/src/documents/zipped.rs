//! A docx or xlsx file: a zip archive whose parts are read as text, each part at most
//! [`PART_MAX`] bytes once inflated, so a small archive cannot unfold into gigabytes.

use std::cell::RefCell;
use std::fs::File;
use std::io::Read;
use std::path::Path;

use crate::{Error, ErrorCode};

/// The most bytes one part may inflate to.
pub(super) const PART_MAX: u64 = 256 * 1024 * 1024;

pub(crate) struct Archive {
    name: String,
    zip: RefCell<zip::ZipArchive<File>>,
}

impl Archive {
    pub(crate) fn open(path: &Path) -> Result<Self, Error> {
        let name = path.display().to_string();
        let file = File::open(path).map_err(|e| Error::io(&e, &name))?;
        let zip = zip::ZipArchive::new(file).map_err(|e| broken(&name, &e))?;
        Ok(Self {
            name,
            zip: RefCell::new(zip),
        })
    }

    /// The part `inner` as text, None when the archive has no such part.
    pub(crate) fn part(&self, inner: &str) -> Result<Option<String>, Error> {
        let mut zip = self.zip.borrow_mut();
        let entry = match zip.by_name(inner) {
            Ok(entry) => entry,
            Err(zip::result::ZipError::FileNotFound) => return Ok(None),
            Err(e) => return Err(broken(&self.name, &e)),
        };
        let mut bytes = Vec::new();
        entry
            .take(PART_MAX + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| Error::io(&e, &self.name))?;
        if u64::try_from(bytes.len()).unwrap_or(u64::MAX) > PART_MAX {
            let why = format!("{}: {inner} is larger than {PART_MAX} bytes", self.name);
            return Err(Error::new(ErrorCode::InvalidParams, why));
        }
        let text = String::from_utf8(bytes).map_err(|_| {
            let why = format!("{}: {inner} is not UTF-8 text", self.name);
            Error::new(ErrorCode::IoError, why)
        })?;
        Ok(Some(text))
    }

    /// The part `inner`, which the document must have.
    pub(crate) fn needed(&self, inner: &str) -> Result<String, Error> {
        self.part(inner)?.ok_or_else(|| {
            let why = format!(
                "{}: no {inner}: not a document Word or Excel wrote",
                self.name
            );
            Error::new(ErrorCode::InvalidParams, why)
        })
    }

    pub(crate) fn name(&self) -> &str {
        &self.name
    }
}

fn broken(name: &str, error: &zip::result::ZipError) -> Error {
    Error::new(
        ErrorCode::InvalidParams,
        format!("{name}: not a readable docx or xlsx file ({error})"),
    )
}

/// `xml` parsed, without DTDs; a part that is not XML is refused in words.
pub(crate) fn parse<'a>(
    name: &str,
    inner: &str,
    xml: &'a str,
) -> Result<roxmltree::Document<'a>, Error> {
    roxmltree::Document::parse(xml).map_err(|e| {
        let why = format!("{name}: {inner} is not well-formed XML ({e})");
        Error::new(ErrorCode::IoError, why)
    })
}
