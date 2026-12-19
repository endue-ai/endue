//! The guide panel's own views on macOS (ADR 0827): the close button's target and the desk's tile,
//! which drags the desk's bundle, with the plates and labels the panel is made of.
#![allow(unsafe_code)]

use std::cell::{Cell, RefCell};
use std::sync::atomic::{AtomicBool, Ordering};

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, ProtocolObject};
use objc2::{AllocAnyThread, DefinedClass, MainThreadOnly, define_class, msg_send};
use objc2_app_kit::{
    NSAutoresizingMaskOptions, NSBox, NSBoxType, NSColor, NSDragOperation, NSDraggingContext,
    NSDraggingItem, NSDraggingSession, NSDraggingSource, NSEvent, NSFont, NSImage, NSResponder,
    NSTextField, NSTitlePosition, NSView,
};
use objc2_foundation::{
    MainThreadMarker, NSArray, NSObject, NSObjectProtocol, NSPoint, NSRect, NSSize, NSString, NSURL,
};

/// The desk's icon in the tile, from the tile's left and bottom.
pub const ICON: NSRect = NSRect::new(NSPoint::new(10.0, 7.0), NSSize::new(32.0, 32.0));

/// The person closed the panel: the watcher stops following the page.
static CLOSED: AtomicBool = AtomicBool::new(false);

/// A new page: the close of the one before is forgotten.
pub fn forget_close() {
    CLOSED.store(false, Ordering::Relaxed);
}

/// Whether the person closed the panel of the page followed now.
pub fn closed_by_person() -> bool {
    CLOSED.load(Ordering::Relaxed)
}

define_class!(
    /// What the close button calls: the panel hides, and the watcher ends the page.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "EndueDeskGuideCloser"]
    pub struct Closer;

    unsafe impl NSObjectProtocol for Closer {}

    impl Closer {
        #[unsafe(method(close:))]
        fn close_pressed(&self, _sender: Option<&AnyObject>) {
            CLOSED.store(true, Ordering::Relaxed);
            // Hidden only: the button and this target live until the watcher closes the panel.
            super::macos::hide();
        }
    }
);

impl Closer {
    pub fn new(mtm: MainThreadMarker) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(());
        // SAFETY: NSObject's init, on a freshly allocated object.
        unsafe { msg_send![super(this), init] }
    }
}

pub struct TileIvars {
    /// The desk's bundle, on a page that takes a dragged app; `None` where it does not.
    pub bundle: RefCell<Option<Retained<NSURL>>>,
    pub icon: RefCell<Option<Retained<NSImage>>>,
    /// A drag of it is under way.
    dragging: Cell<bool>,
}

define_class!(
    /// The desk's icon and name: the whole tile takes the press, and dragging it drags the bundle.
    #[unsafe(super(NSView, NSResponder, NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "EndueDeskGuideTile"]
    #[ivars = TileIvars]
    pub struct Tile;

    unsafe impl NSObjectProtocol for Tile {}

    impl Tile {
        /// The panel never activates the desk, so its first press must already count.
        #[unsafe(method(acceptsFirstMouse:))]
        fn accepts_first_mouse(&self, _event: Option<&NSEvent>) -> bool {
            true
        }

        /// The icon and the name inside take no press of their own.
        #[unsafe(method(hitTest:))]
        fn hit_test(&self, point: NSPoint) -> *mut NSView {
            let frame = self.frame();
            let inside = point.x >= frame.origin.x
                && point.x < frame.origin.x + frame.size.width
                && point.y >= frame.origin.y
                && point.y < frame.origin.y + frame.size.height;
            if inside {
                let this: *const Self = self;
                this.cast_mut().cast::<NSView>()
            } else {
                std::ptr::null_mut()
            }
        }

        /// Taken, so the press is the tile's and the drag that follows comes here.
        #[unsafe(method(mouseDown:))]
        fn mouse_down(&self, _event: &NSEvent) {}

        #[unsafe(method(mouseDragged:))]
        fn mouse_dragged(&self, event: &NSEvent) {
            self.drag(event);
        }
    }

    unsafe impl NSDraggingSource for Tile {
        #[unsafe(method(draggingSession:sourceOperationMaskForDraggingContext:))]
        fn operation_mask(
            &self,
            _session: &NSDraggingSession,
            _context: NSDraggingContext,
        ) -> NSDragOperation {
            NSDragOperation::Copy | NSDragOperation::Link | NSDragOperation::Generic
        }

        #[unsafe(method(draggingSession:endedAtPoint:operation:))]
        fn ended_at(&self, _session: &NSDraggingSession, _at: NSPoint, _operation: NSDragOperation) {
            self.ivars().dragging.set(false);
        }
    }
);

impl Tile {
    pub fn new(mtm: MainThreadMarker, frame: NSRect) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(TileIvars {
            bundle: RefCell::new(None),
            icon: RefCell::new(None),
            dragging: Cell::new(false),
        });
        // SAFETY: NSView's designated initializer, on a freshly allocated view with its ivars set.
        unsafe { msg_send![super(this), initWithFrame: frame] }
    }

    /// Start the OS drag of the desk's bundle, once per press.
    fn drag(&self, event: &NSEvent) {
        let Some(url) = self.ivars().bundle.borrow().clone() else {
            return;
        };
        if self.ivars().dragging.replace(true) {
            return;
        }
        let writer = ProtocolObject::from_ref(&*url);
        let item = NSDraggingItem::initWithPasteboardWriter(NSDraggingItem::alloc(), writer);
        if let Some(icon) = self.ivars().icon.borrow().as_ref() {
            // SAFETY: the contents are an NSImage, as AppKit takes for a dragging item's image.
            unsafe {
                item.setDraggingFrame_contents(ICON, Some(AsRef::<AnyObject>::as_ref(&**icon)))
            };
        }
        let items = NSArray::from_retained_slice(&[item]);
        let _session = self.beginDraggingSessionWithItems_event_source(
            &items,
            event,
            ProtocolObject::from_ref(self),
        );
    }
}

/// A rounded plate of `fill`, edged with `edge` when given.
pub fn plate(
    mtm: MainThreadMarker,
    frame: NSRect,
    fill: &NSColor,
    edge: Option<&NSColor>,
    radius: f64,
) -> Retained<NSBox> {
    let plate = NSBox::initWithFrame(NSBox::alloc(mtm), frame);
    plate.setBoxType(NSBoxType::Custom);
    plate.setTitlePosition(NSTitlePosition::NoTitle);
    plate.setCornerRadius(radius);
    plate.setFillColor(fill);
    match edge {
        Some(edge) => {
            plate.setBorderColor(edge);
            plate.setBorderWidth(1.0);
        }
        None => plate.setBorderWidth(0.0),
    }
    plate
}

pub fn label(
    mtm: MainThreadMarker,
    frame: NSRect,
    text: &str,
    font: &NSFont,
    color: &NSColor,
    wraps: bool,
) -> Retained<NSTextField> {
    let text = NSString::from_str(text);
    let label = if wraps {
        NSTextField::wrappingLabelWithString(&text, mtm)
    } else {
        NSTextField::labelWithString(&text, mtm)
    };
    label.setFrame(frame);
    label.setFont(Some(font));
    label.setTextColor(Some(color));
    label.setAutoresizingMask(NSAutoresizingMaskOptions::ViewWidthSizable);
    label
}

pub fn symbol(name: &str) -> Option<Retained<NSImage>> {
    NSImage::imageWithSystemSymbolName_accessibilityDescription(&NSString::from_str(name), None)
}
