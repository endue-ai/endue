//! Displays and the window list, from CoreGraphics. Neither needs a permission, but without Screen
//! Recording the window server leaves other apps' window titles out.

use std::collections::HashMap;

use objc2_app_kit::NSRunningApplication;
use objc2_core_foundation::{CFDictionary, CFRetained, CFString, CGRect};
use objc2_core_graphics::{
    CGDirectDisplayID, CGDisplayBounds, CGDisplayCopyDisplayMode, CGDisplayIsBuiltin,
    CGDisplayMode, CGError, CGGetActiveDisplayList, CGMainDisplayID,
    CGRectMakeWithDictionaryRepresentation, CGWindowID, CGWindowListCopyWindowInfo,
    CGWindowListOption, kCGNullWindowID, kCGWindowAlpha, kCGWindowBounds, kCGWindowIsOnscreen,
    kCGWindowLayer, kCGWindowName, kCGWindowNumber, kCGWindowOwnerName, kCGWindowOwnerPID,
};

use super::cf;
use crate::screen::{Display, Window, WindowScope};
use crate::{Error, ErrorCode, Rect};

/// The most displays a Mac drives at once, with room to spare.
const MAX_DISPLAYS: usize = 32;
/// The window server draws over everything too: the pointer, the dot that says a microphone is on.
/// Those are nobody's windows; its menu bar, at this layer, is one a person presses.
const SERVER: &str = "Window Server";
const MENU_BAR: i32 = 24;

type Listed = Vec<CFRetained<CFDictionary>>;
/// The bundle ids of the apps met so far, by pid.
type Bundles = HashMap<i32, Option<String>>;

pub(super) fn rect(rect: CGRect) -> Rect {
    Rect::new(
        rect.origin.x,
        rect.origin.y,
        rect.size.width,
        rect.size.height,
    )
}

pub(super) fn display_ids() -> Result<Vec<CGDirectDisplayID>, Error> {
    let mut ids = [0 as CGDirectDisplayID; MAX_DISPLAYS];
    let mut count = 0u32;
    // SAFETY: `ids` holds `MAX_DISPLAYS` entries and `count` is a valid out-pointer.
    let error =
        unsafe { CGGetActiveDisplayList(MAX_DISPLAYS as u32, ids.as_mut_ptr(), &mut count) };
    if error != CGError::Success {
        return Err(Error::new(
            ErrorCode::IoError,
            format!("the display list failed (CGError {})", error.0),
        ));
    }
    Ok(ids[..(count as usize).min(MAX_DISPLAYS)].to_vec())
}

/// Pixels per point of a display: its mode's pixel width over its width in points.
pub(super) fn scale(id: CGDirectDisplayID) -> f64 {
    let mode = CGDisplayCopyDisplayMode(id);
    let (pixels, points) = (
        CGDisplayMode::pixel_width(mode.as_deref()),
        CGDisplayMode::width(mode.as_deref()),
    );
    if pixels == 0 || points == 0 {
        1.0
    } else {
        pixels as f64 / points as f64
    }
}

pub(super) fn displays() -> Result<Vec<Display>, Error> {
    let main = CGMainDisplayID();
    let work = super::work::areas();
    let mut displays: Vec<Display> = display_ids()?
        .into_iter()
        .map(|id| Display {
            id,
            bounds: rect(CGDisplayBounds(id)),
            work: work
                .get(&id)
                .copied()
                .unwrap_or_else(|| rect(CGDisplayBounds(id))),
            scale: scale(id),
            main: id == main,
            builtin: CGDisplayIsBuiltin(id),
        })
        .collect();
    displays.sort_by_key(|d| !d.main);
    Ok(displays)
}

/// What the window server tells of the windows that `options` names, `id` where they name one.
pub(super) fn listed(options: CGWindowListOption, id: CGWindowID) -> Result<Listed, Error> {
    let options = options | CGWindowListOption::ExcludeDesktopElements;
    let list = CGWindowListCopyWindowInfo(options, id).ok_or_else(|| {
        Error::new(
            ErrorCode::IoError,
            "the window server did not answer the window list",
        )
    })?;
    Ok(cf::items(&list))
}

/// The windows front to back; titles only when `titles` (Screen Recording) allows them.
pub(super) fn windows(scope: WindowScope, titles: bool) -> Result<Vec<Window>, Error> {
    let options = match scope {
        WindowScope::OnScreen => CGWindowListOption::OptionOnScreenOnly,
        WindowScope::All => CGWindowListOption::OptionAll,
    };
    let mut bundles = HashMap::new();
    Ok(listed(options, kCGNullWindowID)?
        .iter()
        .filter_map(|info| described(info, titles, &mut bundles))
        .collect())
}

/// The window `id` alone, on the screen or not.
pub(super) fn window(id: CGWindowID, titles: bool) -> Result<Option<Window>, Error> {
    let mut bundles = HashMap::new();
    let alone = listed(CGWindowListOption::OptionIncludingWindow, id)?;
    let mut alone = (alone.iter()).filter_map(|info| described(info, titles, &mut bundles));
    if let Some(window) = alone.find(|window| window.id == id) {
        return Ok(Some(window));
    }
    // The system does not promise to tell of one alone.
    let all = windows(WindowScope::All, titles)?;
    Ok(all.into_iter().find(|window| window.id == id))
}

/// The bundle id of the app that runs with `pid`.
pub(super) fn bundle(pid: i32) -> Option<String> {
    NSRunningApplication::runningApplicationWithProcessIdentifier(pid)
        .and_then(|app| app.bundleIdentifier())
        .map(|id| id.to_string())
}

fn described(info: &CFDictionary, titles: bool, bundles: &mut Bundles) -> Option<Window> {
    // SAFETY: the window list's keys are the framework's constant strings.
    let key = |key: &'static CFString| cf::entry(info, key);
    let (number, pid, owner, name, bounds, layer, on_screen, alpha) = unsafe {
        (
            key(kCGWindowNumber),
            key(kCGWindowOwnerPID),
            key(kCGWindowOwnerName),
            key(kCGWindowName),
            key(kCGWindowBounds),
            key(kCGWindowLayer),
            key(kCGWindowIsOnscreen),
            key(kCGWindowAlpha),
        )
    };
    let (number, pid) = (number?, pid?);
    let id = cf::number(&number)? as u32;
    let pid = cf::number(&pid)? as i32;
    let app = owner.and_then(|o| cf::string(&o)).unwrap_or_default();
    let layer = layer.and_then(|l| cf::number(&l)).unwrap_or(0.0) as i32;
    if app == SERVER && layer > MENU_BAR {
        return None;
    }
    let mut frame = CGRect::default();
    if let Some(bounds) = bounds.and_then(|b| b.downcast::<CFDictionary>().ok()) {
        // SAFETY: `kCGWindowBounds` is a CGRect dictionary representation; `frame` is valid.
        unsafe { CGRectMakeWithDictionaryRepresentation(Some(&*bounds), &mut frame) };
    }
    let bundle_id = bundles.entry(pid).or_insert_with(|| bundle(pid)).clone();
    Some(Window {
        id,
        pid,
        app,
        bundle_id,
        title: name
            .filter(|_| titles)
            .and_then(|n| cf::string(&n))
            .filter(|t| !t.is_empty()),
        bounds: rect(frame),
        layer,
        on_screen: on_screen.and_then(|o| cf::boolean(&o)).unwrap_or(false),
        alpha: alpha.and_then(|a| cf::number(&a)).unwrap_or(1.0),
    })
}
