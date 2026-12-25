//! Pictures through ScreenCaptureKit, on macOS 14 and later. A picture is taken by a filter, made for
//! a display or a window out of a list of all there are, and the list takes as long as the picture.
//! So the last list is kept, and so are the filters: they serve until what they are of is not of the
//! size it was (ADR 0980).

use std::sync::{Mutex, MutexGuard, PoisonError, mpsc};
use std::time::Duration;

use block2::RcBlock;
use objc2::AnyThread;
use objc2::rc::{Retained, autoreleasepool};
use objc2_core_foundation::{CFRetained, CGRect};
use objc2_core_graphics::{CGDisplayBounds, CGImage};
use objc2_foundation::{NSArray, NSError};
use objc2_screen_capture_kit::{
    SCContentFilter, SCScreenshotManager, SCShareableContent, SCStreamConfiguration,
};

use super::{Area, Of, cg_rect, screen};
use crate::{Error, ErrorCode, Rect, not_found};

/// How long ScreenCaptureKit may take to list content or deliver a frame.
const WAIT: Duration = Duration::from_secs(10);
/// `SCStreamErrorUserDeclined`: the person has not allowed screen capture.
const USER_DECLINED: isize = -3801;
/// The filters kept: an act has its window's, and the display's for a look.
const FILTERS: usize = 8;

/// An object handed from ScreenCaptureKit's queue to the waiting thread.
struct Handed<T>(T);

// SAFETY: SCShareableContent and CGImage are immutable once delivered, and an SCContentFilter is not
// changed once it is made: whichever thread has one only reads it.
unsafe impl<T> Send for Handed<T> {}

type Listed = Retained<SCShareableContent>;
type Filter = Retained<SCContentFilter>;

/// What there was to picture the last time it was asked, and what was made of it.
struct Kept {
    listed: Option<Handed<Listed>>,
    /// Each with what it is of and how large that was, the newest last.
    filters: Vec<(Of, Rect, Handed<Filter>)>,
}

static KEPT: Mutex<Kept> = Mutex::new(Kept {
    listed: None,
    filters: Vec::new(),
});

fn kept() -> MutexGuard<'static, Kept> {
    KEPT.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Kept {
    /// The filter of what is `of` that size now.
    fn filter(&self, of: Of, now: Rect) -> Option<Filter> {
        let known = |(what, then, _): &&(Of, Rect, _)| *what == of && sized(*then, now);
        let (.., Handed(filter)) = self.filters.iter().find(known)?;
        Some(filter.clone())
    }

    /// Keep `filter`, of what is `of` that size, for the one there was.
    fn keeps(&mut self, of: Of, now: Rect, filter: &Filter) {
        self.filters.retain(|(what, ..)| *what != of);
        if self.filters.len() == FILTERS {
            self.filters.remove(0);
        }
        self.filters.push((of, now, Handed(filter.clone())));
    }

    /// What is `of` cannot be pictured as it was.
    fn forgets(&mut self, of: Of) {
        self.filters.retain(|(what, ..)| *what != of);
        self.listed = None;
    }
}

/// Whether two frames are of one size, wherever they are.
fn sized(a: Rect, b: Rect) -> bool {
    let near = |a: f64, b: f64| (a - b).abs() < 1.0;
    near(a.width, b.width) && near(a.height, b.height)
}

fn failure(what: &str, error: Option<&NSError>) -> Error {
    let Some(error) = error else {
        return Error::new(
            ErrorCode::IoError,
            format!("ScreenCaptureKit: {what} failed"),
        );
    };
    let declined =
        error.code() == USER_DECLINED && error.domain().to_string().contains("ScreenCaptureKit");
    let code = if declined {
        ErrorCode::PermissionDenied
    } else {
        ErrorCode::IoError
    };
    Error::new(
        code,
        format!("ScreenCaptureKit: {what}: {}", error.localizedDescription()),
    )
}

/// Wait for one answer from a completion handler.
fn wait<T>(receiver: &mpsc::Receiver<Result<Handed<T>, Error>>, what: &str) -> Result<T, Error> {
    match receiver.recv_timeout(WAIT) {
        Ok(answer) => answer.map(|Handed(value)| value),
        Err(_) => Err(Error::new(
            ErrorCode::Timeout,
            format!("ScreenCaptureKit did not answer the {what} in {WAIT:?}"),
        )),
    }
}

/// Every display and window there is now.
pub(in crate::macos) fn list() -> Result<Listed, Error> {
    let (sender, receiver) = mpsc::channel();
    let listed = RcBlock::new(
        move |content: *mut SCShareableContent, error: *mut NSError| {
            // SAFETY: ScreenCaptureKit passes a live content object or nil, and nil or a live error.
            let (content, error) = unsafe { (Retained::retain(content), error.as_ref()) };
            let _ = sender.send(
                content
                    .map(Handed)
                    .ok_or_else(|| failure("listing content", error)),
            );
        },
    );
    // SAFETY: the block has the handler's signature; ScreenCaptureKit copies it and calls it once.
    unsafe {
        SCShareableContent::getShareableContentExcludingDesktopWindows_onScreenWindowsOnly_completionHandler(
            true, false, &listed,
        );
    }
    wait(&receiver, "content list")
}

/// The filter of what is `of` among `listed`, if it is there and, when that is asked, of the size it
/// has `now`.
pub(in crate::macos) fn filter(listed: &Listed, of: Of, now: Option<Rect>) -> Option<Filter> {
    let same = |frame: CGRect| now.is_none_or(|now| sized(screen::rect(frame), now));
    // SAFETY: getters of delivered content, and filters made from its own displays and windows.
    autoreleasepool(|_| unsafe {
        let new = SCContentFilter::alloc();
        Some(match of {
            Of::Display(id) => {
                let displays = listed.displays();
                let display = (displays.iter()).find(|d| d.displayID() == id && same(d.frame()))?;
                SCContentFilter::initWithDisplay_excludingWindows(new, &display, &NSArray::new())
            }
            Of::Window(id) => {
                let windows = listed.windows();
                let window = (windows.iter()).find(|w| w.windowID() == id && same(w.frame()))?;
                SCContentFilter::initWithDesktopIndependentWindow(new, &window)
            }
        })
    })
}

/// How the picture is to come: its size in pixels, no pointer in it, and the part of the display
/// it is of.
fn configuration(
    area: &Area,
    bounds: Rect,
    width: u32,
    height: u32,
) -> Retained<SCStreamConfiguration> {
    // SAFETY: a fresh configuration; sizes in pixels, the source rect in the display's points.
    unsafe {
        let config = SCStreamConfiguration::new();
        config.setWidth(width as usize);
        config.setHeight(height as usize);
        config.setShowsCursor(false);
        if let (Of::Display(id), Some(region)) = (area.of, area.region) {
            let display = screen::rect(CGDisplayBounds(id));
            let local = Rect::new(
                region.x - display.x,
                region.y - display.y,
                bounds.width,
                bounds.height,
            );
            config.setSourceRect(cg_rect(local));
        }
        config
    }
}

/// One frame of what `filter` lets through.
pub(in crate::macos) fn frame(
    filter: &SCContentFilter,
    area: &Area,
    bounds: Rect,
    (width, height): (u32, u32),
) -> Result<CFRetained<CGImage>, Error> {
    let config = configuration(area, bounds, width, height);
    let (sender, receiver) = mpsc::channel();
    let captured = RcBlock::new(move |image: *mut CGImage, error: *mut NSError| {
        // SAFETY: a live CGImage or null, retained before the handler returns; nil or a live error.
        let image = std::ptr::NonNull::new(image).map(|p| unsafe { CFRetained::retain(p) });
        let error = unsafe { error.as_ref() };
        let _ = sender.send(
            image
                .map(Handed)
                .ok_or_else(|| failure("the capture", error)),
        );
    });
    // SAFETY: filter and configuration are live; the block has the handler's signature.
    unsafe {
        SCScreenshotManager::captureImageWithFilter_configuration_completionHandler(
            filter,
            &config,
            Some(&*captured),
        );
    }
    wait(&receiver, "screenshot")
}

/// A filter that serves for what is `of` that size `now`, made before or of the last list.
fn known(of: Of, now: Rect) -> Option<Filter> {
    if let Some(filter) = kept().filter(of, now) {
        return Some(filter);
    }
    let listed = kept()
        .listed
        .as_ref()
        .map(|Handed(listed)| listed.clone())?;
    let filter = filter(&listed, of, Some(now))?;
    kept().keeps(of, now, &filter);
    Some(filter)
}

/// The filter of what is `of` that size `now`, by a new list. One that changes its size meanwhile has
/// another there: it is pictured, and its filter is not kept.
fn listed_anew(of: Of, now: Rect) -> Result<Filter, Error> {
    let listed = list()?;
    let same = filter(&listed, of, Some(now));
    if let Some(filter) = &same {
        kept().keeps(of, now, filter);
    }
    let found = same.or_else(|| filter(&listed, of, None));
    kept().listed = Some(Handed(listed));
    found.ok_or_else(|| {
        not_found(match of {
            Of::Display(id) => format!("ScreenCaptureKit has no display {id}"),
            Of::Window(id) => format!("ScreenCaptureKit has no window {id}"),
        })
    })
}

/// A picture of `area`, `width` by `height` pixels.
pub(super) fn picture(
    area: &Area,
    bounds: Rect,
    width: u32,
    height: u32,
) -> Result<CFRetained<CGImage>, Error> {
    let (of, size) = (area.of, (width, height));
    let whole = match of {
        Of::Display(id) => screen::rect(CGDisplayBounds(id)),
        Of::Window(_) => bounds,
    };
    if let Some(filter) = known(of, whole) {
        match frame(&filter, area, bounds, size) {
            // Something of it is no longer so: what there is now says what.
            Err(failed) if failed.code == ErrorCode::IoError => kept().forgets(of),
            answer => return answer,
        }
    }
    let filter = listed_anew(of, whole)?;
    frame(&filter, area, bounds, size)
}
