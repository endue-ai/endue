//! macOS: the desk's page hears its keys before the menu bar does. AppKit asks the window in use for
//! a Command chord, then the menu bar, and only a chord neither takes comes as a key. A menu takes
//! the chord of any item of its own, one that is off or that nothing answers too, and the desk's view
//! answers none of Edit's actions: ⌘C, ⌘V, ⌘X, ⌘A, ⌘Z and ⇧⌘Z ended there and did nothing, and ⌘W
//! hid the desk instead of closing the tab in use. So winit's view answers for those chords itself
//! and hears each as the key it is, which the page then gets (`web_host/edit_keys.rs`, the keymap).
//! The rest stay the menu bar's: Quit, Hide, Minimize and what AppKit adds. A window that holds a
//! browser's own view (the palette, the island, one popped out) has that view in use, which answers
//! Edit's actions: nothing changes there.

use winit::window::Window;

/// Wrap the view of `window`, whose class every winit window shares. Once, on the main thread.
pub fn keep(window: &Window) {
    #[cfg(target_os = "macos")]
    mac::keep(window);
    let _ = window;
}

/// Whether the page hears the chord of Command, Shift when `shift`, and the key that makes `text`:
/// one of Edit's items, Close Window's or Dock's (which is for a window popped out).
#[cfg(any(target_os = "macos", test))]
fn pages(shift: bool, text: &str) -> bool {
    let key = text.to_lowercase();
    match key.as_str() {
        "z" => true,
        "x" | "c" | "v" | "a" | "w" => !shift,
        "\\" | "|" => shift,
        _ => false,
    }
}

#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
mod mac {
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, Sel};
    use objc2::{ffi, msg_send, sel};
    use objc2_foundation::NSString;
    use winit::window::Window;

    type Perform = extern "C-unwind" fn(&AnyObject, Sel, &AnyObject) -> Bool;

    const SHIFT: usize = 1 << 17;
    const CONTROL: usize = 1 << 18;
    const OPTION: usize = 1 << 19;
    const COMMAND: usize = 1 << 20;
    const KEY_DOWN: usize = 10;

    /// Whether `event` is a chord the page hears first.
    fn pages(event: &AnyObject) -> bool {
        // SAFETY: an `NSEvent`, whose `characters` is asked of a key event only.
        unsafe {
            let (kind, flags): (usize, usize) =
                (msg_send![event, type], msg_send![event, modifierFlags]);
            if kind != KEY_DOWN || flags & (COMMAND | CONTROL | OPTION) != COMMAND {
                return false;
            }
            let text: Option<Retained<NSString>> = msg_send![event, characters];
            text.is_some_and(|text| super::pages(flags & SHIFT != 0, &text.to_string()))
        }
    }

    extern "C-unwind" fn perform(this: &AnyObject, _: Sel, event: &AnyObject) -> Bool {
        // SAFETY: winit's view in its window (or in none), asked on the main thread; `NSView`'s own
        // answer is its superclass's, whose subviews it asks.
        unsafe {
            let window: Option<Retained<AnyObject>> = msg_send![this, window];
            let hears: Option<Retained<AnyObject>> =
                window.and_then(|window| msg_send![&window, firstResponder]);
            if hears.is_some_and(|view| std::ptr::eq(&raw const *view, this)) && pages(event) {
                let _: () = msg_send![this, keyDown: event];
                return Bool::YES;
            }
            AnyClass::get(c"NSView").map_or(
                Bool::NO,
                |view| msg_send![super(this, view), performKeyEquivalent: event],
            )
        }
    }

    pub fn keep(window: &Window) {
        let Some(view) = crate::float::mac::ns_window(window).and_then(|w| w.contentView()) else {
            return;
        };
        let view: &AnyObject = view.as_ref();
        let class = std::ptr::from_ref::<AnyClass>(view.class()).cast_mut();
        // SAFETY: the class is the live view's, on the main thread; winit's has no such method, so
        // this adds one (and changes nothing the second time), with the selector's signature.
        unsafe {
            let perform = std::mem::transmute::<Perform, Imp>(perform);
            ffi::class_addMethod(
                class,
                sel!(performKeyEquivalent:),
                perform,
                c"B@:@".as_ptr(),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::pages;

    #[test]
    fn the_page_hears_edits_keys_and_the_close_key_before_the_menu_bar() {
        for (shift, text) in [
            (false, "z"),
            (true, "z"),
            (false, "x"),
            (false, "c"),
            (false, "v"),
            (false, "a"),
            (false, "w"),
            (true, "\\"),
            // With Caps Lock on, or as a layout shifts the key.
            (false, "C"),
            (true, "Z"),
            (true, "|"),
        ] {
            assert!(pages(shift, text), "{shift} {text}");
        }
    }

    #[test]
    fn the_rest_is_the_menu_bars_or_comes_as_a_key_anyway() {
        for (shift, text) in [
            (false, "q"),
            (false, "h"),
            (false, "m"),
            (false, "k"),
            (true, "c"),
            (true, "w"),
            (false, "\\"),
            (false, " "),
            (false, ""),
            (false, "ab"),
            (false, "ㅊ"),
        ] {
            assert!(!pages(shift, text), "{shift} {text}");
        }
    }
}
