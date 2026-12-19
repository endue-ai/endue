//! AppKit's half of the guide (ADR 0827): one panel at the floating level that never activates the
//! desk or takes the focus from the system's settings. It holds a close button, an arrow up to the
//! page's list, what to do there and the desk's icon. Where the page takes a dragged app, the icon
//! starts a drag of the desk's bundle (its file URL), which the list takes as it takes an app
//! chosen with its + button. Every function runs on the main thread; `place` takes global points
//! (origin at the top left of the main display, y down) and turns them into AppKit's.
#![allow(unsafe_code)]

use std::cell::RefCell;
use std::path::Path;

use desk_computer::Rect;
use objc2::rc::Retained;
use objc2::{DefinedClass, MainThreadOnly, sel};
use objc2_app_kit::{
    NSAutoresizingMaskOptions, NSBackingStoreType, NSButton, NSColor, NSFloatingWindowLevel,
    NSFont, NSImageScaling, NSImageView, NSPanel, NSScreen, NSTextField, NSView,
    NSWindowCollectionBehavior, NSWindowStyleMask, NSWorkspace,
};
use objc2_foundation::{MainThreadMarker, NSPoint, NSRect, NSSize, NSString, NSURL};

use super::views::{Closer, ICON, Tile, label, plate, symbol};
pub use super::views::{closed_by_person, forget_close};
use super::{HEIGHT, Look};

/// The panel's width before it is placed; `place` gives it the window's.
const WIDTH: f64 = 420.0;
/// The tile's height.
const TILE: f64 = 46.0;
/// Where the words start, from the panel's left.
const TEXT_X: f64 = 72.0;
/// Room kept right of the words and the tile.
const INSET_RIGHT: f64 = 16.0;

/// The panel and the parts that change.
struct Panel {
    window: Retained<NSPanel>,
    arrow: Retained<NSImageView>,
    title: Retained<NSTextField>,
    body: Retained<NSTextField>,
    tile: Retained<Tile>,
    /// The desk's icon in the tile.
    icon: Retained<NSImageView>,
    look: Look,
    /// Where it stands now, in AppKit's coordinates.
    frame: Option<NSRect>,
    shown: bool,
    // The close button's target: a button does not keep its target alive.
    _closer: Retained<Closer>,
}

thread_local! {
    static PANEL: RefCell<Option<Panel>> = const { RefCell::new(None) };
}

/// The panel, made on first use.
fn make(mtm: MainThreadMarker, look: &Look) -> Panel {
    let size = NSSize::new(WIDTH, HEIGHT);
    let window = NSPanel::initWithContentRect_styleMask_backing_defer(
        NSPanel::alloc(mtm),
        NSRect::new(NSPoint::new(0.0, 0.0), size),
        NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel,
        NSBackingStoreType::Buffered,
        false,
    );
    window.setFloatingPanel(true);
    window.setBecomesKeyOnlyIfNeeded(true);
    window.setHidesOnDeactivate(false);
    window.setLevel(NSFloatingWindowLevel);
    window.setOpaque(false);
    window.setBackgroundColor(Some(&NSColor::clearColor()));
    window.setHasShadow(true);
    // SAFETY: the panel is kept in `Panel` and closed only by dropping it.
    unsafe { window.setReleasedWhenClosed(false) };
    window.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    let content = window.contentView().unwrap_or_else(|| {
        let view = NSView::initWithFrame(
            NSView::alloc(mtm),
            NSRect::new(NSPoint::new(0.0, 0.0), size),
        );
        window.setContentView(Some(&view));
        view
    });
    let whole = NSRect::new(NSPoint::new(0.0, 0.0), size);
    let back = plate(
        mtm,
        whole,
        &NSColor::colorWithWhite_alpha(0.12, 0.97),
        Some(&NSColor::colorWithWhite_alpha(1.0, 0.12)),
        14.0,
    );
    back.setAutoresizingMask(
        NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewHeightSizable,
    );
    content.addSubview(&back);

    let closer = Closer::new(mtm);
    if let Some(image) = symbol("xmark.circle.fill") {
        // SAFETY: the target is a live object kept as long as the button; the action is its method.
        let close = unsafe {
            NSButton::buttonWithImage_target_action(&image, Some(&closer), Some(sel!(close:)), mtm)
        };
        close.setBordered(false);
        close.setFrame(NSRect::new(
            NSPoint::new(10.0, HEIGHT - 32.0),
            NSSize::new(22.0, 22.0),
        ));
        close.setContentTintColor(Some(&NSColor::colorWithWhite_alpha(1.0, 0.45)));
        close.setToolTip(Some(&NSString::from_str(&look.close)));
        content.addSubview(&close);
    }

    let arrow = NSImageView::initWithFrame(
        NSImageView::alloc(mtm),
        NSRect::new(NSPoint::new(40.0, HEIGHT - 46.0), NSSize::new(24.0, 32.0)),
    );
    arrow.setImageScaling(NSImageScaling::ScaleProportionallyUpOrDown);
    content.addSubview(&arrow);

    let width = WIDTH - TEXT_X - INSET_RIGHT;
    let title = label(
        mtm,
        NSRect::new(
            NSPoint::new(TEXT_X, HEIGHT - 38.0),
            NSSize::new(width, 20.0),
        ),
        "",
        &NSFont::boldSystemFontOfSize(14.0),
        &NSColor::whiteColor(),
        false,
    );
    content.addSubview(&title);
    let body = label(
        mtm,
        NSRect::new(
            NSPoint::new(TEXT_X, HEIGHT - 74.0),
            NSSize::new(width, 34.0),
        ),
        "",
        &NSFont::systemFontOfSize(12.0),
        &NSColor::colorWithWhite_alpha(1.0, 0.68),
        true,
    );
    content.addSubview(&body);

    let tile_frame = NSRect::new(
        NSPoint::new(40.0, 14.0),
        NSSize::new(WIDTH - 40.0 - INSET_RIGHT, TILE),
    );
    let tile = Tile::new(mtm, tile_frame);
    tile.setAutoresizingMask(NSAutoresizingMaskOptions::ViewWidthSizable);
    let tile_whole = NSRect::new(NSPoint::new(0.0, 0.0), tile_frame.size);
    let tile_back = plate(
        mtm,
        tile_whole,
        &NSColor::colorWithWhite_alpha(1.0, 0.07),
        Some(&NSColor::colorWithWhite_alpha(1.0, 0.18)),
        10.0,
    );
    tile_back.setAutoresizingMask(
        NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewHeightSizable,
    );
    tile.addSubview(&tile_back);
    let icon = NSImageView::initWithFrame(NSImageView::alloc(mtm), ICON);
    icon.setImageScaling(NSImageScaling::ScaleProportionallyUpOrDown);
    tile.addSubview(&icon);
    let name = label(
        mtm,
        NSRect::new(
            NSPoint::new(52.0, 13.0),
            NSSize::new(tile_frame.size.width - 62.0, 20.0),
        ),
        super::APP_NAME,
        &NSFont::boldSystemFontOfSize(13.0),
        &NSColor::whiteColor(),
        false,
    );
    tile.addSubview(&name);
    content.addSubview(&tile);

    Panel {
        window,
        arrow,
        title,
        body,
        tile,
        icon,
        look: look.clone(),
        frame: None,
        shown: false,
        _closer: closer,
    }
}

/// Words and the arrow for `look`, before the permission is on.
fn word(panel: &Panel) {
    panel
        .title
        .setStringValue(&NSString::from_str(&panel.look.title));
    panel
        .body
        .setStringValue(&NSString::from_str(&panel.look.body));
    panel.arrow.setImage(symbol("arrow.up").as_deref());
    panel
        .arrow
        .setContentTintColor(Some(&NSColor::controlAccentColor()));
    panel.tile.setHidden(false);
}

/// Show `look` for a new page, hidden until `place` finds the system's window; `bundle` is the
/// desk's, which the tile drags when `drags`.
pub fn open(look: &Look, bundle: &Path, drags: bool) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let path = NSString::from_str(&bundle.to_string_lossy());
    let icon = NSWorkspace::sharedWorkspace().iconForFile(&path);
    PANEL.with(|panel| {
        let mut panel = panel.borrow_mut();
        let panel = panel.get_or_insert_with(|| make(mtm, look));
        panel.look = look.clone();
        let tile = panel.tile.ivars();
        *tile.bundle.borrow_mut() = drags.then(|| NSURL::fileURLWithPath(&path));
        panel.icon.setImage(Some(&icon));
        *tile.icon.borrow_mut() = Some(icon);
        word(panel);
        panel.window.orderOut(None);
        (panel.shown, panel.frame) = (false, None);
    });
}

/// Stand at `frame` (global points, y down), shown when the system's window is `front`.
pub fn place(frame: Rect, front: bool) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let Some(top) = NSScreen::screens(mtm)
        .firstObject()
        .map(|s| s.frame().size.height)
    else {
        return;
    };
    let at = NSRect::new(
        NSPoint::new(frame.x, top - (frame.y + frame.height)),
        NSSize::new(frame.width, frame.height),
    );
    PANEL.with(|panel| {
        let mut panel = panel.borrow_mut();
        let Some(panel) = panel.as_mut() else {
            return;
        };
        if panel.frame != Some(at) {
            panel.window.setFrame_display(at, true);
            panel.frame = Some(at);
        }
        if front && !panel.shown {
            panel.window.orderFrontRegardless();
        } else if !front && panel.shown {
            panel.window.orderOut(None);
        }
        panel.shown = front;
    });
}

/// Out of sight, kept for the page.
pub fn hide() {
    PANEL.with(|panel| {
        if let Some(panel) = panel.borrow_mut().as_mut() {
            panel.window.orderOut(None);
            panel.shown = false;
        }
    });
}

/// The permission is on: say so, and nothing more to drag.
pub fn on() {
    PANEL.with(|panel| {
        if let Some(panel) = panel.borrow().as_ref() {
            panel
                .title
                .setStringValue(&NSString::from_str(&panel.look.on));
            panel.body.setStringValue(&NSString::from_str(""));
            panel
                .arrow
                .setImage(symbol("checkmark.circle.fill").as_deref());
            panel
                .arrow
                .setContentTintColor(Some(&NSColor::systemGreenColor()));
            panel.tile.setHidden(true);
        }
    });
}

/// Gone, until the next page.
pub fn close() {
    let gone = PANEL.with(|panel| panel.borrow_mut().take());
    if let Some(panel) = gone {
        panel.window.orderOut(None);
        panel.window.close();
    }
}
