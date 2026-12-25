//! Keys as Windows virtual-key codes, and typed text as `KEYEVENTF_UNICODE` strokes. Chords use the
//! virtual keys apps read for shortcuts; text goes out as UTF-16 units, which Windows delivers as
//! `WM_CHAR` whatever the keyboard layout or input method, so every script types as written.

use crate::keys::Key;

const VK_BACK: u16 = 0x08;
const VK_TAB: u16 = 0x09;
const VK_RETURN: u16 = 0x0D;
const VK_SHIFT: u16 = 0x10;
const VK_CONTROL: u16 = 0x11;
/// Alt.
const VK_MENU: u16 = 0x12;
const VK_ESCAPE: u16 = 0x1B;
const VK_SPACE: u16 = 0x20;
const VK_PRIOR: u16 = 0x21;
const VK_NEXT: u16 = 0x22;
const VK_END: u16 = 0x23;
const VK_HOME: u16 = 0x24;
const VK_LEFT: u16 = 0x25;
const VK_UP: u16 = 0x26;
const VK_RIGHT: u16 = 0x27;
const VK_DOWN: u16 = 0x28;
const VK_INSERT: u16 = 0x2D;
const VK_DELETE: u16 = 0x2E;
const VK_LWIN: u16 = 0x5B;
const VK_RWIN: u16 = 0x5C;
const VK_APPS: u16 = 0x5D;
const VK_F1: u16 = 0x70;
const VK_RCONTROL: u16 = 0xA3;
const VK_RMENU: u16 = 0xA5;
const VK_DIVIDE: u16 = 0x6F;
const VK_NUMLOCK: u16 = 0x90;

/// The virtual-key code of a key; `None` for `fn`, which no Windows key sends, and for a character
/// the US layout lacks. `cmd` is the Windows key and `option` is Alt.
pub(crate) fn virtual_key(key: Key) -> Option<u16> {
    Some(match key {
        Key::Char(c) => return char_key(c),
        Key::Return => VK_RETURN,
        Key::Tab => VK_TAB,
        Key::Space => VK_SPACE,
        Key::Delete => VK_BACK,
        Key::ForwardDelete => VK_DELETE,
        Key::Escape => VK_ESCAPE,
        Key::Left => VK_LEFT,
        Key::Right => VK_RIGHT,
        Key::Up => VK_UP,
        Key::Down => VK_DOWN,
        Key::Home => VK_HOME,
        Key::End => VK_END,
        Key::PageUp => VK_PRIOR,
        Key::PageDown => VK_NEXT,
        Key::F(n) if (1..=24).contains(&n) => VK_F1 + u16::from(n) - 1,
        Key::F(_) | Key::Function => return None,
        Key::Command => VK_LWIN,
        Key::Shift => VK_SHIFT,
        Key::Option => VK_MENU,
        Key::Control => VK_CONTROL,
    })
}

/// Letters and digits are their ASCII capitals; punctuation is the `VK_OEM_*` key that carries it
/// on the US layout.
fn char_key(c: char) -> Option<u16> {
    let c = c.to_ascii_lowercase();
    Some(match c {
        'a'..='z' | '0'..='9' => return u16::try_from(u32::from(c.to_ascii_uppercase())).ok(),
        ';' => 0xBA,
        '=' => 0xBB,
        ',' => 0xBC,
        '-' => 0xBD,
        '.' => 0xBE,
        '/' => 0xBF,
        '`' => 0xC0,
        '[' => 0xDB,
        '\\' => 0xDC,
        ']' => 0xDD,
        '\'' => 0xDE,
        _ => return None,
    })
}

/// Whether the key sits on the extended part of the keyboard, so its stroke needs
/// `KEYEVENTF_EXTENDEDKEY` (else an arrow arrives as the number pad's).
pub(crate) fn extended(vk: u16) -> bool {
    matches!(
        vk,
        VK_PRIOR
            | VK_NEXT
            | VK_END
            | VK_HOME
            | VK_LEFT
            | VK_UP
            | VK_RIGHT
            | VK_DOWN
            | VK_INSERT
            | VK_DELETE
            | VK_LWIN
            | VK_RWIN
            | VK_APPS
            | VK_RCONTROL
            | VK_RMENU
            | VK_DIVIDE
            | VK_NUMLOCK
    )
}

/// One stroke of typed text: a UTF-16 unit, pressed or released.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Stroke {
    pub unit: u16,
    pub down: bool,
}

/// The strokes that type `text`: each UTF-16 unit pressed and released, in order. A surrogate pair
/// is two units; the window gets two `WM_CHAR`s and joins them.
pub(crate) fn strokes(text: &str) -> Vec<Stroke> {
    text.encode_utf16()
        .flat_map(|unit| [Stroke { unit, down: true }, Stroke { unit, down: false }])
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn virtual_keys_follow_the_us_layout() {
        assert_eq!(virtual_key(Key::Char('a')), Some(0x41));
        assert_eq!(virtual_key(Key::Char('Z')), Some(0x5A));
        assert_eq!(virtual_key(Key::Char('0')), Some(0x30));
        assert_eq!(virtual_key(Key::Char('9')), Some(0x39));
        for (c, vk) in [
            (';', 0xBA),
            ('=', 0xBB),
            (',', 0xBC),
            ('-', 0xBD),
            ('.', 0xBE),
            ('/', 0xBF),
            ('`', 0xC0),
            ('[', 0xDB),
            ('\\', 0xDC),
            (']', 0xDD),
            ('\'', 0xDE),
        ] {
            assert_eq!(virtual_key(Key::Char(c)), Some(vk), "{c}");
        }
        assert_eq!(virtual_key(Key::Char('é')), None);
        assert_eq!(virtual_key(Key::Return), Some(0x0D));
        assert_eq!(virtual_key(Key::Tab), Some(0x09));
        assert_eq!(virtual_key(Key::Space), Some(0x20));
        assert_eq!(virtual_key(Key::Delete), Some(0x08), "backspace");
        assert_eq!(virtual_key(Key::ForwardDelete), Some(0x2E));
        assert_eq!(virtual_key(Key::Escape), Some(0x1B));
        assert_eq!(virtual_key(Key::F(1)), Some(0x70));
        assert_eq!(virtual_key(Key::F(12)), Some(0x7B));
        assert_eq!(virtual_key(Key::F(24)), Some(0x87));
        assert_eq!(virtual_key(Key::F(0)), None);
        assert_eq!(virtual_key(Key::F(25)), None);
        assert_eq!(virtual_key(Key::Command), Some(0x5B), "the Windows key");
        assert_eq!(virtual_key(Key::Option), Some(0x12), "Alt");
        assert_eq!(virtual_key(Key::Control), Some(0x11));
        assert_eq!(virtual_key(Key::Shift), Some(0x10));
        assert_eq!(virtual_key(Key::Function), None);
        let chord = crate::keys::Chord::parse("ctrl+shift+t").unwrap();
        assert_eq!(virtual_key(chord.key), Some(0x54));
    }

    #[test]
    fn navigation_keys_are_extended() {
        for key in [
            Key::Left,
            Key::Right,
            Key::Up,
            Key::Down,
            Key::Home,
            Key::End,
            Key::PageUp,
            Key::PageDown,
            Key::ForwardDelete,
            Key::Command,
        ] {
            assert!(extended(virtual_key(key).unwrap()), "{key:?}");
        }
        for key in [
            Key::Char('a'),
            Key::Char('1'),
            Key::Return,
            Key::Delete,
            Key::Shift,
            Key::Control,
            Key::Option,
            Key::F(5),
        ] {
            assert!(!extended(virtual_key(key).unwrap()), "{key:?}");
        }
    }

    #[test]
    fn text_goes_out_as_utf16_units_pressed_and_released() {
        let units = |text: &str| -> Vec<(u16, bool)> {
            strokes(text).iter().map(|s| (s.unit, s.down)).collect()
        };
        assert_eq!(
            units("한글"),
            vec![
                (0xD55C, true),
                (0xD55C, false),
                (0xAE00, true),
                (0xAE00, false)
            ]
        );
        // An emoji outside the BMP is a surrogate pair: both halves, in order.
        assert_eq!(
            units("😀"),
            vec![
                (0xD83D, true),
                (0xD83D, false),
                (0xDE00, true),
                (0xDE00, false)
            ]
        );
        // Conjoining jamo and a combining mark go out as written, for the app to compose.
        assert_eq!(units("\u{1100}\u{1161}").len(), 4);
        assert_eq!(
            units("e\u{301}"),
            vec![(0x65, true), (0x65, false), (0x301, true), (0x301, false)]
        );
        assert!(strokes("").is_empty());
    }
}
