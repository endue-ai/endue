//! A PDF's text, page by page under `--- page N ---`: PDFKit on macOS; elsewhere poppler's
//! `pdftotext` where it is installed, run by its full path with no shell, a time limit and a
//! bounded read. A scanned page without a text layer gives no text (no OCR).

use std::path::Path;
#[cfg(not(target_os = "macos"))]
use std::path::PathBuf;

use super::Bounded;
use crate::Error;
#[cfg(not(target_os = "macos"))]
use crate::ErrorCode;

/// Where `pdftotext` is looked for, in order.
#[cfg(not(target_os = "macos"))]
const PDFTOTEXT: [&str; 3] = [
    "/usr/bin/pdftotext",
    "/usr/local/bin/pdftotext",
    "/opt/homebrew/bin/pdftotext",
];

pub(super) fn text(path: &Path) -> Result<String, Error> {
    let pages = pages(path)?;
    let mut out = Bounded::default();
    for (i, page) in pages.iter().enumerate() {
        out.push(&format!("--- page {} ---\n", i + 1));
        let page = page.trim_end();
        if !page.is_empty() {
            out.push(page);
            out.push("\n");
        }
    }
    Ok(out.into_text())
}

#[cfg(target_os = "macos")]
fn pages(path: &Path) -> Result<Vec<String>, Error> {
    super::pdfkit::pages(path)
}

#[cfg(not(target_os = "macos"))]
fn pages(path: &Path) -> Result<Vec<String>, Error> {
    let Some(program) = PDFTOTEXT.iter().map(PathBuf::from).find(|p| p.is_file()) else {
        let why = "PDF text needs poppler's pdftotext, which is not installed on this computer";
        return Err(Error::new(ErrorCode::Unsupported, why));
    };
    let args = ["-enc", "UTF-8", "-q", "--"]
        .map(str::to_owned)
        .into_iter()
        .chain([path.to_string_lossy().into_owned(), "-".to_owned()])
        .collect::<Vec<_>>();
    let limit = std::time::Duration::from_secs(60);
    let most = u64::try_from(super::MAX_TEXT).map_or(u64::MAX, |n| n.saturating_add(1));
    let ended = crate::limited::run(
        &program,
        &args,
        None,
        limit,
        &crate::stop::Stop::new(),
        most,
    )
    .map_err(|why| {
        let why = match why {
            crate::limited::Unended::Failed(e) => format!("pdftotext did not run: {e}"),
            _ => "pdftotext took longer than a minute".to_owned(),
        };
        Error::new(ErrorCode::IoError, why)
    })?;
    if !ended.status.success() {
        let said = String::from_utf8_lossy(&ended.stderr);
        let why = format!("{}: not a readable PDF ({})", path.display(), said.trim());
        return Err(Error::new(ErrorCode::InvalidParams, why));
    }
    let text = String::from_utf8_lossy(&ended.stdout);
    // pdftotext ends each page with a form feed.
    let mut pages: Vec<String> = text.split('\u{c}').map(str::to_owned).collect();
    if pages.last().is_some_and(|p| p.trim().is_empty()) {
        pages.pop();
    }
    Ok(pages)
}
