//! The key that ends a Korean syllable types too (`composed_key`, ADR 0872), a chord pressed with the
//! Korean input source on is its Latin letter's (`chord_key`), and the page hears its keys before the
//! desk's own menu bar takes them (`menu_keys`), on a real winit view: each key goes the way AppKit
//! sends it, and makes the calls macOS's Korean input method makes for it, and what winit says is what a
//! person would see. Runs on the main thread, where winit makes its windows (`harness =
//! false`), and shows none. Other systems lose no key.

#[cfg(not(target_os = "macos"))]
fn main() {}

#[cfg(target_os = "macos")]
fn main() {
    mac::run();
}

#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
mod mac {
    use std::cell::RefCell;
    use std::ffi::CStr;

    use desk_shell::words::Language;
    use desk_shell::{chord_key, composed_key, menu, menu_keys};
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, Sel};
    use objc2::{ffi, msg_send, sel};
    use objc2_foundation::{NSNotFound, NSPoint, NSRange, NSString};
    use winit::application::ApplicationHandler;
    use winit::event::{ElementState, Ime, WindowEvent};
    use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
    use winit::platform::macos::{ActivationPolicy, EventLoopBuilderExtMacOS};
    use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use winit::window::{Window, WindowId};

    #[derive(Clone, Copy)]
    enum Call {
        Marks(&'static str),
        Inserts(&'static str),
        Commands,
    }
    use Call::{Commands, Inserts, Marks};

    /// What is typed, key by key, with the calls the input method made for each as recorded on
    /// macOS 26: a syllable ended by a key that is no letter of it comes with nothing marked.
    const KEYS: &[(&str, &[Call])] = &[
        ("ㅎ", &[Marks("ㅎ")]),
        ("ㅏ", &[Marks("하")]),
        ("?", &[Marks("하"), Inserts("하"), Marks(""), Inserts("?")]),
        ("?", &[Inserts("?")]),
        ("ㅎ", &[Marks("ㅎ")]),
        ("ㅏ", &[Marks("하")]),
        (" ", &[Marks("하"), Inserts("하"), Marks(""), Inserts(" ")]),
        ("ㅎ", &[Marks("ㅎ")]),
        ("ㅏ", &[Marks("하")]),
        ("1", &[Marks("하"), Inserts("하"), Marks(""), Inserts("1")]),
        ("a", &[Inserts("a")]),
    ];
    const TYPED: &str = "하??하 하1a";

    const SHIFT: usize = 1 << 17;
    const CONTROL: usize = 1 << 18;
    const COMMAND: usize = 1 << 20;

    /// Then chords, the Korean input source still on: the modifiers, the key's code, the event's
    /// characters and its characters without the modifiers. The first two are pressed on a syllable
    /// still being written, which they end.
    const CHORDS: &[(usize, u16, &str, &str, &[Call])] = &[
        (0, 5, "ㅎ", "ㅎ", &[Marks("ㅎ")]),
        (0, 40, "ㅏ", "ㅏ", &[Marks("하")]),
        (
            COMMAND,
            0,
            "a",
            "ㅁ",
            &[Marks("하"), Inserts("하"), Marks(""), Commands],
        ),
        (COMMAND, 8, "c", "ㅊ", &[Commands]),
        (COMMAND | SHIFT, 17, "t", "ㅆ", &[Commands]),
        (CONTROL, 8, "\u{3}", "ㅊ", &[Commands]),
        // A Latin input source's, and a key that is no letter.
        (COMMAND, 40, "k", "k", &[Commands]),
        (COMMAND | SHIFT, 33, "[", "{", &[Commands]),
        // The menu bar has these too, and the page hears them first.
        (COMMAND, 0, "a", "a", &[Commands]),
        (COMMAND, 8, "c", "c", &[Commands]),
        (COMMAND, 7, "x", "x", &[Commands]),
        (COMMAND, 9, "v", "v", &[Commands]),
        (COMMAND, 6, "z", "z", &[Commands]),
        (COMMAND | SHIFT, 6, "z", "Z", &[Commands]),
        (COMMAND, 13, "w", "w", &[Commands]),
        // Minimize is the menu bar's alone.
        (COMMAND, 46, "m", "m", &[Commands]),
    ];
    const PRESSED: &str = "하<a><c><t><c><k><{><a><c><x><v><z><Z><w>";

    thread_local! {
        static CALLS: RefCell<&'static [Call]> = const { RefCell::new(&[]) };
    }

    /// Stands in for the input method in the view's `interpretKeyEvents:`.
    extern "C-unwind" fn interpret(view: &AnyObject, _: Sel, _events: &AnyObject) {
        let nowhere = NSRange::new(NSNotFound.unsigned_abs(), 0);
        for call in CALLS.replace(&[]) {
            // SAFETY: winit's view is an `NSTextInputClient`; the arguments are its selectors'.
            unsafe {
                match call {
                    Marks(text) => {
                        let end = NSRange::new(text.encode_utf16().count(), 0);
                        let text = NSString::from_str(text);
                        let _: () = msg_send![view, setMarkedText: &*text, selectedRange: end, replacementRange: nowhere];
                    }
                    Inserts(text) => {
                        let text = NSString::from_str(text);
                        let _: () = msg_send![view, insertText: &*text, replacementRange: nowhere];
                    }
                    Commands => {
                        let _: () = msg_send![view, doCommandBySelector: sel!(noop:)];
                    }
                }
            }
        }
    }

    /// winit's view in `window`.
    fn view_of(window: &Window) -> &AnyObject {
        let handle = window.window_handle().expect("the window has a handle");
        let RawWindowHandle::AppKit(handle) = handle.as_raw() else {
            panic!("winit's window is an NSWindow");
        };
        // SAFETY: the view lives as long as its window.
        unsafe { handle.ns_view.cast::<AnyObject>().as_ref() }
    }

    #[derive(Default)]
    struct Typist {
        window: Option<Window>,
        bar: Option<menu::MenuBar>,
        keys: usize,
        chorded: bool,
        typed: String,
    }

    impl Typist {
        fn press(&self, flags: usize, code: u16, made: &str, key: &str) {
            let view = view_of(self.window.as_ref().expect("a window"));
            let (made, key) = (NSString::from_str(made), NSString::from_str(key));
            let class = AnyClass::get(c"NSEvent").expect("AppKit is loaded");
            // SAFETY: a key event of the window, `NSEventTypeKeyDown`.
            unsafe {
                let window: *mut AnyObject = msg_send![view, window];
                let number: isize = msg_send![window, windowNumber];
                let event: Retained<AnyObject> = msg_send![
                    class,
                    keyEventWithType: 10usize,
                    location: NSPoint::new(0.0, 0.0),
                    modifierFlags: flags,
                    timestamp: 0.0f64,
                    windowNumber: number,
                    context: std::ptr::null_mut::<AnyObject>(),
                    characters: &*made,
                    charactersIgnoringModifiers: &*key,
                    isARepeat: false,
                    keyCode: code
                ];
                // AppKit's way with a Command chord: the window, the menu bar, then the view.
                let app: Retained<AnyObject> = msg_send![
                    AnyClass::get(c"NSApplication").expect("AppKit is loaded"),
                    sharedApplication
                ];
                let bar: Retained<AnyObject> = msg_send![&app, mainMenu];
                if flags & COMMAND != 0 {
                    for first in [window.cast_const(), Retained::as_ptr(&bar)] {
                        let takes: Bool = msg_send![first, performKeyEquivalent: &*event];
                        if takes.as_bool() {
                            return;
                        }
                    }
                }
                let _: () = msg_send![view, keyDown: &*event];
            }
        }
    }

    impl ApplicationHandler for Typist {
        fn resumed(&mut self, event_loop: &ActiveEventLoop) {
            let hidden = Window::default_attributes().with_visible(false);
            let window = event_loop.create_window(hidden).expect("a window");
            window.set_ime_allowed(true);
            composed_key::keep(&window);
            menu_keys::keep(&window);
            self.bar = menu::app_menu(Language::En);
            assert!(self.bar.is_some(), "the desk's menu bar");
            let view = view_of(&window);
            // SAFETY: the view is its window's; a window that never shows gives no view the keys.
            let hears: Bool = unsafe {
                let window: *mut AnyObject = msg_send![view, window];
                msg_send![window, makeFirstResponder: view]
            };
            assert!(hears.as_bool());
            let class: &AnyClass = view.class();
            let types: &CStr = c"v@:@";
            // SAFETY: the stand-in has `interpretKeyEvents:`'s signature, on winit's own view class.
            unsafe {
                let interpret = std::mem::transmute::<
                    extern "C-unwind" fn(&AnyObject, Sel, &AnyObject),
                    Imp,
                >(interpret);
                let class = std::ptr::from_ref(class).cast_mut();
                ffi::class_replaceMethod(
                    class,
                    sel!(interpretKeyEvents:),
                    interpret,
                    types.as_ptr(),
                );
            }
            self.window = Some(window);
            event_loop.set_control_flow(ControlFlow::Poll);
        }

        fn window_event(&mut self, _: &ActiveEventLoop, _: WindowId, event: WindowEvent) {
            match chord_key::named(event) {
                WindowEvent::ModifiersChanged(now) => {
                    let now = now.state();
                    self.chorded = now.super_key() || now.control_key();
                }
                WindowEvent::Ime(Ime::Commit(text)) => self.typed.push_str(&text),
                WindowEvent::KeyboardInput { event, .. }
                    if event.state == ElementState::Pressed =>
                {
                    let text = event.text.as_deref().unwrap_or("");
                    if self.chorded {
                        let key = event.logical_key.to_text().unwrap_or("");
                        assert_eq!(text, key);
                        self.typed.push_str(&format!("<{key}>"));
                    } else {
                        self.typed.push_str(text);
                    }
                }
                _ => {}
            }
        }

        fn about_to_wait(&mut self, event_loop: &ActiveEventLoop) {
            if self.window.is_none() {
                return;
            }
            let key = self.keys;
            self.keys += 1;
            if let Some((text, calls)) = KEYS.get(key) {
                CALLS.set(calls);
                self.press(0, 44, text, text);
            } else if let Some((flags, code, made, key, calls)) = CHORDS.get(key - KEYS.len()) {
                CALLS.set(calls);
                self.press(*flags, *code, made, key);
            } else {
                event_loop.exit();
            }
        }
    }

    pub fn run() {
        let mut typist = Typist::default();
        EventLoop::builder()
            .with_activation_policy(ActivationPolicy::Prohibited)
            .with_activate_ignoring_other_apps(false)
            .build()
            .and_then(|event_loop| event_loop.run_app(&mut typist))
            .expect("winit's event loop");
        assert_eq!(typist.typed, format!("{TYPED}{PRESSED}"));
        println!("composed_key: {:?} typed whole", typist.typed);
    }
}
