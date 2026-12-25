//! An app's icon as Finder and the Dock show it (ADR 0924): NSWorkspace finds the app by its bundle
//! id and hands its icon, which is drawn at the size asked for and leaves as PNG.

use objc2::rc::autoreleasepool;
use objc2_app_kit::NSWorkspace;
use objc2_foundation::{NSPoint, NSRect, NSSize, NSString};

use super::image;
use crate::screen::encode_png;
use crate::{Error, ErrorCode};

/// The icon of the app `bundle_id`, `pixels` on a side, as PNG; `None` when no app has that id.
pub(super) fn icon(bundle_id: &str, pixels: u32) -> Result<Option<Vec<u8>>, Error> {
    autoreleasepool(|_| {
        let workspace = NSWorkspace::sharedWorkspace();
        let id = NSString::from_str(bundle_id);
        let Some(url) = workspace.URLForApplicationWithBundleIdentifier(&id) else {
            return Ok(None);
        };
        let Some(path) = url.path() else {
            return Ok(None);
        };
        let picture = workspace.iconForFile(&path);
        let side = f64::from(pixels);
        let mut rect = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(side, side));
        // SAFETY: `rect` is a live rectangle for the call; no context and no hints are given.
        let drawn = unsafe { picture.CGImageForProposedRect_context_hints(&mut rect, None, None) }
            .ok_or_else(|| Error::new(ErrorCode::IoError, "the app's icon could not be drawn"))?;
        let rgba = image::rgba(&drawn, pixels, pixels)?;
        encode_png(pixels, pixels, &rgba).map(Some)
    })
}
