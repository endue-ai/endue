//! macOS: the key that ends a composition types too. With a Korean syllable being written, a key
//! that is no letter of it (`?`, `.`, a digit) makes the input method say four things in one key
//! press: the syllable as marked text, the syllable as text, marked text of nothing, and then the
//! key's own text. winit 0.30 hears text only while there is marked text, so it took the syllable
//! and dropped the key: the person pressed `?` twice for one. So winit's view is wrapped: the text
//! that comes with nothing marked, inside a key press that began in a composition, is first marked
//! as winit expects, and winit then says it as it says any other (a preedit, then its commit). Text
//! outside a composition stays winit's: it comes as the key itself. Other systems lose no key.

use winit::window::Window;

/// Wrap the view of `window`, whose class every winit window shares. Once, on the main thread.
pub fn keep(window: &Window) {
    #[cfg(target_os = "macos")]
    mac::keep(window);
    let _ = window;
}

/// Whether winit would drop `text`: the key press began with marked text (`composing`), none is
/// left (`marked`), and the text is typed, not a control character, which winit sends as a key.
#[cfg(any(target_os = "macos", test))]
fn dropped(composing: bool, marked: bool, text: &str) -> bool {
    composing && !marked && text.chars().next().is_some_and(|c| !c.is_control())
}

#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
mod mac {
    use std::cell::Cell;
    use std::sync::OnceLock;

    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, Sel};
    use objc2::{msg_send, sel};
    use objc2_foundation::{NSNotFound, NSRange, NSString};
    use winit::window::Window;

    type KeyDown = extern "C-unwind" fn(&AnyObject, Sel, &AnyObject);
    type InsertText = extern "C-unwind" fn(&AnyObject, Sel, &AnyObject, NSRange);

    static KEY_DOWN: OnceLock<Imp> = OnceLock::new();
    static INSERT_TEXT: OnceLock<Imp> = OnceLock::new();

    thread_local! {
        /// The key press being handled began while there was marked text.
        static COMPOSING: Cell<bool> = const { Cell::new(false) };
    }

    fn marked(view: &AnyObject) -> bool {
        // SAFETY: winit's view is an `NSTextInputClient`, which answers this with a BOOL.
        let marked: Bool = unsafe { msg_send![view, hasMarkedText] };
        marked.as_bool()
    }

    /// What an `NSString` or an `NSAttributedString`, the two an input method hands over, says.
    fn text_of(string: &AnyObject) -> String {
        // SAFETY: `string` is one of the two; only the attributed one has a string in it.
        unsafe {
            let attributed = AnyClass::get(c"NSAttributedString").is_some_and(|class| {
                let is: Bool = msg_send![string, isKindOfClass: class];
                is.as_bool()
            });
            let plain: Option<Retained<NSString>> = if attributed {
                msg_send![string, string]
            } else {
                msg_send![string, copy]
            };
            plain.map_or_else(String::new, |s| s.to_string())
        }
    }

    extern "C-unwind" fn key_down(this: &AnyObject, sel: Sel, event: &AnyObject) {
        let Some(original) = KEY_DOWN.get() else {
            return;
        };
        let before = COMPOSING.replace(marked(this));
        // SAFETY: the implementation winit registered for this selector, with its signature.
        let winit = unsafe { std::mem::transmute::<Imp, KeyDown>(*original) };
        winit(this, sel, event);
        COMPOSING.set(before);
    }

    extern "C-unwind" fn insert_text(this: &AnyObject, sel: Sel, text: &AnyObject, over: NSRange) {
        let Some(original) = INSERT_TEXT.get() else {
            return;
        };
        if super::dropped(COMPOSING.get(), marked(this), &text_of(text)) {
            let end = NSRange::new(text_of(text).encode_utf16().count(), 0);
            let nowhere = NSRange::new(NSNotFound.unsigned_abs(), 0);
            // SAFETY: winit's view answers this with the same strings and ranges an input method
            // hands it.
            let _: () = unsafe {
                msg_send![this, setMarkedText: text, selectedRange: end, replacementRange: nowhere]
            };
        }
        // SAFETY: the implementation winit registered for this selector, with its signature.
        let winit = unsafe { std::mem::transmute::<Imp, InsertText>(*original) };
        winit(this, sel, text, over);
    }

    pub fn keep(window: &Window) {
        let Some(view) = crate::float::mac::ns_window(window).and_then(|w| w.contentView()) else {
            return;
        };
        let view: &AnyObject = view.as_ref();
        let class: &AnyClass = view.class();
        let wraps: [(Sel, Imp, &OnceLock<Imp>); 2] = [
            (
                sel!(keyDown:),
                // SAFETY: the wrapper has the selector's signature (`v@:@`).
                unsafe { std::mem::transmute::<KeyDown, Imp>(key_down) },
                &KEY_DOWN,
            ),
            (
                sel!(insertText:replacementRange:),
                // SAFETY: the wrapper has the selector's signature (`v@:@{_NSRange=QQ}`).
                unsafe { std::mem::transmute::<InsertText, Imp>(insert_text) },
                &INSERT_TEXT,
            ),
        ];
        for (sel, wrapper, original) in wraps {
            if let Some(method) = class.instance_method(sel)
                && original.set(method.implementation()).is_ok()
            {
                // SAFETY: the class is the live view's, on the main thread; the method is winit's
                // own, kept to be called by the wrapper.
                unsafe { method.set_implementation(wrapper) };
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::dropped;

    #[test]
    fn the_key_that_ends_a_syllable_is_the_text_winit_drops() {
        for text in ["?", ".", "1", "하", "😀", "?!"] {
            assert!(dropped(true, false, text), "{text}");
        }
    }

    #[test]
    fn the_syllable_itself_is_winits_to_say() {
        assert!(!dropped(true, true, "하"));
        // Space ends a syllable as one text with it.
        assert!(!dropped(true, true, "하 "));
    }

    #[test]
    fn a_key_outside_a_composition_comes_as_the_key_it_is() {
        for text in ["?", "a", "ㅎ"] {
            assert!(!dropped(false, false, text), "{text}");
            assert!(!dropped(false, true, text), "{text}");
        }
    }

    #[test]
    fn nothing_and_control_characters_are_not_text() {
        for text in ["", "\r", "\t", "\u{7f}", "\u{1b}"] {
            assert!(!dropped(true, false, text), "{text:?}");
        }
    }
}
