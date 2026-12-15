//! A PDF's pages' text through PDFKit (`PDFDocument`, `PDFPage.string`), on macOS. The framework
//! is linked here; the classes are looked up by name, so a Mac without them answers in words.
#![allow(unsafe_code)]

use std::path::Path;

use objc2::msg_send;
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyClass, AnyObject};
use objc2_foundation::{NSString, NSURL};

use crate::{Error, ErrorCode};

#[link(name = "PDFKit", kind = "framework")]
unsafe extern "C" {}

pub(super) fn pages(path: &Path) -> Result<Vec<String>, Error> {
    let name = path.display().to_string();
    let class = AnyClass::get(c"PDFDocument")
        .ok_or_else(|| Error::new(ErrorCode::Unsupported, "PDFKit is not on this Mac"))?;
    let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
    // SAFETY: PDFDocument's -initWithURL: takes an NSURL and answers a document or nil.
    let document: Option<Retained<AnyObject>> = unsafe {
        let made: Allocated<AnyObject> = msg_send![class, alloc];
        msg_send![made, initWithURL: &*url]
    };
    let document = document.ok_or_else(|| {
        Error::new(
            ErrorCode::InvalidParams,
            format!("{name}: not a readable PDF"),
        )
    })?;
    // SAFETY: -isLocked and -pageCount take nothing and answer a BOOL and an NSUInteger.
    let (locked, count): (bool, usize) = unsafe {
        (
            msg_send![&*document, isLocked],
            msg_send![&*document, pageCount],
        )
    };
    if locked {
        let why = format!("{name}: the PDF is locked with a password");
        return Err(Error::new(ErrorCode::InvalidParams, why));
    }
    let mut pages = Vec::with_capacity(count);
    for index in 0..count {
        // SAFETY: -pageAtIndex: takes an index below -pageCount; -string answers an NSString or nil.
        let text: Option<Retained<NSString>> = unsafe {
            let page: Option<Retained<AnyObject>> = msg_send![&*document, pageAtIndex: index];
            match page {
                Some(page) => msg_send![&*page, string],
                None => None,
            }
        };
        pages.push(text.map(|t| t.to_string()).unwrap_or_default());
    }
    Ok(pages)
}
