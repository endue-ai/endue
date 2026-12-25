//! The key a chord is, whatever alphabet the keyboard writes. With the Korean input source on (the
//! Russian, the Greek, the Hebrew one too), the key under C is `ㅊ`, and macOS still makes ⌘C of it:
//! the event's characters are `c`, its characters without the modifiers `ㅊ`. winit names a chord by
//! the second, so the desk heard `⌘ㅊ`, `⌘ㅏ`, `⌘ㅈ`: no key of its keymap, of an app's or of the
//! terminal's (⌘K, ⌘W, ⌘C) was ever pressed until the person went back to a Latin input source. So
//! a chord's letter is the one its modifiers make, as AppKit's own menus read it. Text that is
//! typed, and a key the layout already names with a Latin letter, stay winit's.

use winit::event::{KeyEvent, WindowEvent};
use winit::keyboard::Key;
use winit::platform::modifier_supplement::KeyEventExtModifierSupplement;

/// The one character of `text`, if it is one.
fn one(text: &str) -> Option<char> {
    let mut chars = text.chars();
    chars.next().filter(|_| chars.next().is_none())
}

/// The Latin letter of a key press named `name`, whose text with every modifier held is `made`: a
/// letter (Command), or the control character that stands for one (Control). None where `name` is
/// such a letter already, or the modifiers make none.
pub fn latin(name: &str, made: &str) -> Option<char> {
    if one(name)?.is_ascii_alphabetic() {
        return None;
    }
    match one(made)? {
        letter if letter.is_ascii_alphabetic() => Some(letter),
        control @ '\u{1}'..='\u{1a}' => char::from_u32(u32::from(control) + 0x60),
        _ => None,
    }
}

fn rename(event: &mut KeyEvent) {
    let Key::Character(name) = &event.logical_key else {
        return;
    };
    let made = event.text_with_all_modifiers().unwrap_or_default();
    if let Some(letter) = latin(name, made) {
        let text = letter.to_string();
        event.text = event.text.as_ref().map(|_| text.as_str().into());
        event.logical_key = Key::Character(text.into());
    }
}

/// `event`, a chord's key in it named by its Latin letter.
pub fn named(mut event: WindowEvent) -> WindowEvent {
    if let WindowEvent::KeyboardInput { event, .. } = &mut event {
        rename(event);
    }
    event
}

#[cfg(test)]
mod tests {
    use super::latin;

    #[test]
    fn a_chord_on_a_keyboard_of_another_alphabet_is_its_latin_letter() {
        // What macOS 26 says of ⌘C, ⌘K, ⇧⌘T and ⌃C with the Korean input source on.
        for (name, made, letter) in [
            ("ㅊ", "c", 'c'),
            ("ㅏ", "k", 'k'),
            ("ㅆ", "t", 't'),
            ("ㅊ", "\u{3}", 'c'),
            // Russian ⌘С, and Hebrew ⌘W, whose key types an apostrophe.
            ("с", "c", 'c'),
            ("'", "w", 'w'),
        ] {
            assert_eq!(latin(name, made), Some(letter), "{name} {made:?}");
        }
    }

    #[test]
    fn a_latin_key_keeps_the_name_its_layout_gives_it() {
        for (name, made) in [("c", "c"), ("C", "c"), ("c", "\u{3}"), ("k", "\u{b}")] {
            assert_eq!(latin(name, made), None, "{name} {made:?}");
        }
    }

    #[test]
    fn what_is_typed_and_what_makes_no_letter_stay_as_they_are() {
        for (name, made) in [
            ("ㅊ", "ㅊ"),
            ("ㅊ", ""),
            ("한글", "c"),
            ("", "c"),
            ("é", "é"),
            ("{", "["),
            ("1", "1"),
            // ⌃[ is Escape's control character, ⌃/ and ⌃2 make none.
            ("[", "\u{1b}"),
            ("/", "/"),
            ("2", "\0"),
        ] {
            assert_eq!(latin(name, made), None, "{name} {made:?}");
        }
    }
}
