//! The practice window on macOS: an app of one window. A view of its own gets the pointer, the
//! wheel and the keys; a button, a field and a line of text of the system's stand under it for
//! what accessibility and text recognition read.

// AppKit's initialisers, a selector as a target's action and a section of the program's own; each
// says why it holds.
#![allow(unsafe_code)]

use std::cell::{Cell, RefCell};
use std::error::Error;
use std::time::Instant;

use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{DefinedClass as _, MainThreadMarker, MainThreadOnly, define_class, msg_send, sel};
use objc2_app_kit::{
    NSApplication, NSApplicationActivationPolicy, NSBackingStoreType, NSButton, NSColor, NSEvent,
    NSEventModifierFlags, NSPasteboard, NSPasteboardTypeString, NSRectFill, NSResponder, NSScreen,
    NSTextField, NSView, NSWindow, NSWindowStyleMask,
};
use objc2_foundation::{NSObject, NSObjectProtocol, NSPoint, NSRect, NSSize, NSString};

use super::seen::{
    ALL_OF_IT, BACKGROUND, BUTTON, BUTTON_TITLE, ENTRY, Part, Seen, TITLE, WORDS, WORDS_TEXT, What,
    whole,
};
use super::shown::Shown;
use super::window::{ends_with_its_starter, place};

/// Who the window's app is, `window::APP`: macOS reads it out of a program that is no bundle, and
/// without it the desk could not let an agent go on in the app.
const PLIST: &str = concat!(
    r#"<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>"#,
    "<key>CFBundleIdentifier</key><string>ai.endue.practice</string>",
    "<key>CFBundleName</key><string>Practice window</string></dict></plist>",
);
// SAFETY: the section is there for a program's own property list, and nothing else is put into it.
#[used]
#[unsafe(link_section = "__TEXT,__info_plist")]
static INFO: [u8; PLIST.len()] = match PLIST.as_bytes().first_chunk() {
    Some(bytes) => *bytes,
    None => [0; PLIST.len()],
};

struct Ivars {
    shown: RefCell<Shown>,
    since: Instant,
    ready: Cell<bool>,
}

define_class!(
    #[unsafe(super(NSView, NSResponder, NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "EndueDeskPracticeView"]
    #[ivars = Ivars]
    struct PracticeView;

    unsafe impl NSObjectProtocol for PracticeView {}

    impl PracticeView {
        #[unsafe(method(isFlipped))]
        fn is_flipped(&self) -> bool {
            true
        }

        #[unsafe(method(acceptsFirstResponder))]
        fn accepts_first_responder(&self) -> bool {
            true
        }

        #[unsafe(method(acceptsFirstMouse:))]
        fn accepts_first_mouse(&self, _event: Option<&NSEvent>) -> bool {
            true
        }

        #[unsafe(method(drawRect:))]
        fn draw(&self, _dirty: NSRect) {
            self.paint();
            if !self.ivars().ready.replace(true) {
                come_forward(MainThreadMarker::from(self));
                self.say_ready();
            }
        }

        #[unsafe(method(mouseDown:))]
        fn left_down(&self, event: &NSEvent) {
            self.press(event, "left");
        }

        #[unsafe(method(rightMouseDown:))]
        fn right_down(&self, event: &NSEvent) {
            self.press(event, "right");
        }

        #[unsafe(method(otherMouseDown:))]
        fn middle_down(&self, event: &NSEvent) {
            self.press(event, "middle");
        }

        #[unsafe(method(mouseUp:))]
        fn left_up(&self, event: &NSEvent) {
            self.say(&self.at(What::Up, event, "left"));
        }

        #[unsafe(method(rightMouseUp:))]
        fn right_up(&self, event: &NSEvent) {
            self.say(&self.at(What::Up, event, "right"));
        }

        #[unsafe(method(otherMouseUp:))]
        fn middle_up(&self, event: &NSEvent) {
            self.say(&self.at(What::Up, event, "middle"));
        }

        #[unsafe(method(mouseDragged:))]
        fn dragged(&self, event: &NSEvent) {
            let seen = self.at(What::Drag, event, "");
            self.shown(|shown| shown.drag(whole(seen.x), whole(seen.y)));
            self.say(&seen);
        }

        #[unsafe(method(scrollWheel:))]
        fn wheel(&self, event: &NSEvent) {
            // Up and left are more than nothing in an event of the system's.
            let turned = Seen {
                dx: -i32::from(whole(event.deltaX())),
                dy: -i32::from(whole(event.deltaY())),
                ..self.at(What::Scroll, event, "")
            };
            if (turned.dx, turned.dy) == (0, 0) {
                return;
            }
            self.shown(|shown| {
                shown.turn(turned.dy);
                true
            });
            self.say(&turned);
        }

        #[unsafe(method(keyDown:))]
        fn key(&self, event: &NSEvent) {
            self.key_pressed(event);
        }

        /// Command chords come here before they are looked for in a menu.
        #[unsafe(method(performKeyEquivalent:))]
        fn command(&self, event: &NSEvent) -> bool {
            let command = event.modifierFlags().contains(NSEventModifierFlags::Command);
            if command {
                self.key_pressed(event);
            }
            command
        }

        #[unsafe(method(practicePressed:))]
        fn button_pressed(&self, _sender: Option<&AnyObject>) {
            self.say(&Seen {
                what: What::Pressed,
                text: BUTTON_TITLE.to_owned(),
                ..self.now()
            });
        }
    }
);

/// Open the window and say what reaches it, until the program ends.
pub fn run() -> Result<(), Box<dyn Error>> {
    let mtm = MainThreadMarker::new().ok_or("a window opens on the main thread")?;
    let app = NSApplication::sharedApplication(mtm);
    app.setActivationPolicy(NSApplicationActivationPolicy::Regular);
    let content = area_of(0, 0, ALL_OF_IT.0, ALL_OF_IT.1);
    let (x, y) = place();
    let from_bottom = NSPoint::new(
        x.into(),
        screen_height(mtm) - f64::from(y) - content.size.height,
    );
    // SAFETY: an ordinary titled window; it is kept for as long as the program runs and does not
    // release itself when closed.
    let window = unsafe {
        let window = NSWindow::initWithContentRect_styleMask_backing_defer(
            NSWindow::alloc(mtm),
            NSRect::new(from_bottom, content.size),
            NSWindowStyleMask::Titled,
            NSBackingStoreType::Buffered,
            false,
        );
        window.setReleasedWhenClosed(false);
        window
    };
    window.setTitle(&NSString::from_str(TITLE));
    let view = PracticeView::new(mtm, content);
    window.setContentView(Some(&view));
    view.add_controls(mtm);
    window.makeKeyAndOrderFront(None);
    window.orderFrontRegardless();
    window.makeFirstResponder(Some(&view));
    let _ring = super::ring::over(&window, mtm);
    ends_with_its_starter(|| ());
    app.run();
    Ok(())
}

/// Come before every other app, as one started from the Dock does. macOS 14 leaves a program that a
/// terminal started behind it until the program asks, and hears that only once it runs.
fn come_forward(mtm: MainThreadMarker) {
    #[expect(
        deprecated,
        reason = "`activate` asks first since macOS 14, and is not there before"
    )]
    NSApplication::sharedApplication(mtm).activateIgnoringOtherApps(true);
}

/// The system counts up from the bottom of the first screen, a picture down from its top.
fn screen_height(mtm: MainThreadMarker) -> f64 {
    let first = NSScreen::screens(mtm).firstObject();
    first.map_or(0.0, |screen| screen.frame().size.height)
}

impl PracticeView {
    fn new(mtm: MainThreadMarker, frame: NSRect) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(Ivars {
            shown: RefCell::new(Shown::new()),
            since: Instant::now(),
            ready: Cell::new(false),
        });
        // SAFETY: NSView's designated initialiser, on a freshly allocated view.
        unsafe { msg_send![super(this), initWithFrame: frame] }
    }

    fn add_controls(&self, mtm: MainThreadMarker) {
        let target: &AnyObject = self;
        // SAFETY: the view answers `practicePressed:` and outlives its own button.
        let button = unsafe {
            NSButton::buttonWithTitle_target_action(
                &NSString::from_str(BUTTON_TITLE),
                Some(target),
                Some(sel!(practicePressed:)),
                mtm,
            )
        };
        button.setFrame(area(BUTTON));
        self.addSubview(&button);
        let entry = NSTextField::textFieldWithString(&NSString::new(), mtm);
        entry.setFrame(area(ENTRY));
        self.addSubview(&entry);
        let words = NSTextField::labelWithString(&NSString::from_str(WORDS_TEXT), mtm);
        words.setFrame(area(WORDS));
        self.addSubview(&words);
    }

    /// Where the window is, once it is drawn for the first time.
    fn say_ready(&self) {
        let Some(window) = self.window() else {
            return;
        };
        let in_window = self.convertRect_toView(self.bounds(), None);
        let on_screen = window.convertRectToScreen(in_window);
        let height = screen_height(MainThreadMarker::from(self));
        self.say(&Seen {
            x: on_screen.origin.x,
            y: height - on_screen.origin.y - on_screen.size.height,
            window: u32::try_from(window.windowNumber()).unwrap_or(0),
            ..Seen::default()
        });
    }

    fn press(&self, event: &NSEvent, button: &str) {
        let mut down = self.at(What::Down, event, button);
        down.clicks = u32::try_from(event.clickCount()).unwrap_or(0);
        self.say(&down);
        if let Some(window) = self.window() {
            window.makeFirstResponder(Some(self));
        }
        self.shown(|shown| shown.press(whole(down.x), whole(down.y)));
    }

    /// Change what is shown, and draw it again where `change` says that it shows.
    fn shown(&self, change: impl FnOnce(&mut Shown) -> bool) {
        if change(&mut self.ivars().shown.borrow_mut()) {
            self.setNeedsDisplay(true);
        }
    }

    fn key_pressed(&self, event: &NSEvent) {
        let held = held(event.modifierFlags());
        let chord = held.iter().any(|key| key != "shift");
        let typed = if chord {
            event.charactersIgnoringModifiers()
        } else {
            event.characters()
        };
        let text = match named(event.keyCode()) {
            Some(name) => name.to_owned(),
            None => typed.map(|text| text.to_string()).unwrap_or_default(),
        };
        let seen = Seen {
            what: What::Key,
            text,
            held,
            ..self.now()
        };
        let paste = seen.text == "v" && seen.held == ["cmd"];
        if let Some(text) = seen.typed() {
            self.shown(|shown| {
                shown.write(text);
                true
            });
        }
        self.say(&seen);
        if paste {
            // SAFETY: the system's own name for text.
            let text = unsafe { NSPasteboardTypeString };
            let text = NSPasteboard::generalPasteboard().stringForType(text);
            self.say(&Seen {
                what: What::Pasted,
                text: text.map(|text| text.to_string()).unwrap_or_default(),
                ..self.now()
            });
        }
    }

    fn paint(&self) {
        fill(BACKGROUND, self.bounds());
        for part in self.ivars().shown.borrow().areas() {
            fill(part.color, area(part));
        }
    }

    fn now(&self) -> Seen {
        let since = self.ivars().since.elapsed().as_millis();
        Seen {
            ms: u64::try_from(since).unwrap_or(u64::MAX),
            ..Seen::default()
        }
    }

    fn at(&self, what: What, event: &NSEvent, button: &str) -> Seen {
        let at = self.convertPoint_fromView(event.locationInWindow(), None);
        Seen {
            what,
            x: at.x,
            y: at.y,
            button: button.to_owned(),
            held: held(event.modifierFlags()),
            ..self.now()
        }
    }

    fn say(&self, seen: &Seen) {
        println!("{}", seen.line());
    }
}

fn held(flags: NSEventModifierFlags) -> Vec<String> {
    [
        ("cmd", NSEventModifierFlags::Command),
        ("ctrl", NSEventModifierFlags::Control),
        ("option", NSEventModifierFlags::Option),
        ("shift", NSEventModifierFlags::Shift),
    ]
    .into_iter()
    .filter(|(_, flag)| flags.contains(*flag))
    .map(|(name, _)| name.to_owned())
    .collect()
}

/// The names of the keys that type nothing.
fn named(code: u16) -> Option<&'static str> {
    Some(match code {
        36 => "return",
        48 => "tab",
        53 => "escape",
        51 => "delete",
        117 => "forward-delete",
        123 => "left",
        124 => "right",
        125 => "down",
        126 => "up",
        96 => "f5",
        _ => return None,
    })
}

fn area_of(x: i16, y: i16, width: i16, height: i16) -> NSRect {
    NSRect::new(
        NSPoint::new(x.into(), y.into()),
        NSSize::new(width.into(), height.into()),
    )
}

fn area(part: Part) -> NSRect {
    area_of(part.x, part.y, part.width, part.height)
}

fn fill(color: u32, area: NSRect) {
    let [_, r, g, b] = color.to_be_bytes().map(|part| f64::from(part) / 255.0);
    NSColor::colorWithSRGBRed_green_blue_alpha(r, g, b, 1.0).set();
    NSRectFill(area);
}
