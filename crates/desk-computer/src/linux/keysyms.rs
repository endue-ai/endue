//! Keys, text and buttons in X's and the kernel's numbers: keysyms (which both X11's XTest and
//! the RemoteDesktop portal's `NotifyKeyboardKeysym` take), evdev button codes (the portal's
//! `NotifyPointerButton`) and X pointer buttons, and where a keysym sits in an X keyboard map.
//! Pure.

use crate::input::Button;
use crate::keys::Key;

/// The keysym of a key. `Command` is Super (the Windows or logo key), `Option` is Alt; `Function`
/// has no keysym: the Fn key never reaches the OS.
pub(crate) fn key(key: Key) -> Option<u32> {
    Some(match key {
        Key::Char(c) => return char_keysym(c),
        Key::Return => 0xff0d,
        Key::Tab => 0xff09,
        Key::Space => 0x20,
        Key::Delete => 0xff08,
        Key::ForwardDelete => 0xffff,
        Key::Escape => 0xff1b,
        Key::Home => 0xff50,
        Key::Left => 0xff51,
        Key::Up => 0xff52,
        Key::Right => 0xff53,
        Key::Down => 0xff54,
        Key::PageUp => 0xff55,
        Key::PageDown => 0xff56,
        Key::End => 0xff57,
        Key::F(n) if (1..=35).contains(&n) => 0xffbe + u32::from(n) - 1,
        Key::F(_) => return None,
        Key::Shift => 0xffe1,
        Key::Control => 0xffe3,
        Key::Option => 0xffe9,
        Key::Command => 0xffeb,
        Key::Function => return None,
    })
}

/// The keysym that types `c`: its code point for printable Latin-1, else the Unicode keysym
/// `0x0100_0000 + code point`. `None` for control characters.
pub(crate) fn char_keysym(c: char) -> Option<u32> {
    let point = u32::from(c);
    if c.is_control() {
        return None;
    }
    if (0x20..=0x7e).contains(&point) || (0xa0..=0xff).contains(&point) {
        Some(point)
    } else {
        Some(0x0100_0000 + point)
    }
}

/// The evdev code of a mouse button (`BTN_LEFT` and its neighbours), for the portal.
pub(crate) fn evdev_button(button: Button) -> i32 {
    match button {
        Button::Left => 0x110,
        Button::Right => 0x111,
        Button::Middle => 0x112,
    }
}

/// The X pointer button of a mouse button.
pub(crate) fn x_button(button: Button) -> u8 {
    match button {
        Button::Left => 1,
        Button::Middle => 2,
        Button::Right => 3,
    }
}

/// The X buttons one scroll clicks, each as often as it moves: 4 up, 5 down, 6 left, 7 right.
pub(crate) fn x_scroll(dx: i32, dy: i32) -> Vec<(u8, u32)> {
    let mut clicks = Vec::new();
    if dy != 0 {
        clicks.push((if dy > 0 { 5 } else { 4 }, dy.unsigned_abs()));
    }
    if dx != 0 {
        clicks.push((if dx > 0 { 7 } else { 6 }, dx.unsigned_abs()));
    }
    clicks
}

/// An X keyboard map (`GetKeyboardMapping` from `min_keycode`): `per` keysyms for each keycode.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct KeyMap {
    pub min_keycode: u8,
    pub per: u8,
    pub keysyms: Vec<u32>,
}

impl KeyMap {
    fn rows(&self) -> impl Iterator<Item = (u8, &[u32])> {
        let per = usize::from(self.per.max(1));
        self.keysyms.chunks(per).enumerate().map(move |(i, row)| {
            // A row past the last keycode is the last, as the addition already makes it.
            let i = u8::try_from(i).unwrap_or(u8::MAX);
            (self.min_keycode.saturating_add(i), row)
        })
    }

    /// The keycode that gives `keysym` and whether it takes Shift (it is in the second column).
    pub(crate) fn find(&self, keysym: u32) -> Option<(u8, bool)> {
        let column = |n: usize| {
            self.rows()
                .find(|(_, row)| row.get(n) == Some(&keysym))
                .map(|(code, _)| code)
        };
        column(0)
            .map(|code| (code, false))
            .or_else(|| column(1).map(|code| (code, true)))
    }

    /// A keycode that gives no keysym, to map one the layout lacks onto for a moment; the
    /// highest, as xdotool takes, so it is the least likely to be one a person presses.
    pub(crate) fn spare(&self) -> Option<u8> {
        self.rows()
            .filter(|(_, row)| row.iter().all(|&keysym| keysym == 0))
            .map(|(code, _)| code)
            .last()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_and_text_map_to_keysyms() {
        assert_eq!(key(Key::Return), Some(0xff0d));
        assert_eq!(key(Key::F(1)), Some(0xffbe));
        assert_eq!(key(Key::F(12)), Some(0xffc9));
        assert_eq!(key(Key::Char('a')), Some(0x61));
        assert_eq!(key(Key::Char('/')), Some(0x2f));
        assert_eq!(key(Key::Command), Some(0xffeb));
        assert_eq!(key(Key::Function), None);
        assert_eq!(char_keysym('é'), Some(0xe9));
        assert_eq!(char_keysym('한'), Some(0x0100_d55c));
        assert_eq!(char_keysym('😀'), Some(0x0101_f600));
        assert_eq!(char_keysym('\u{7}'), None);
        assert_eq!(evdev_button(Button::Left), 272);
        assert_eq!(evdev_button(Button::Right), 273);
        assert_eq!(evdev_button(Button::Middle), 274);
        assert_eq!(
            [Button::Left, Button::Right, Button::Middle].map(x_button),
            [1, 3, 2]
        );
        assert_eq!(x_scroll(0, 3), [(5, 3)]);
        assert_eq!(x_scroll(-2, -1), [(4, 1), (6, 2)]);
        assert_eq!(x_scroll(1, 0), [(7, 1)]);
    }

    #[test]
    fn a_keysym_is_found_in_the_keyboard_map() {
        let map = KeyMap {
            min_keycode: 8,
            per: 2,
            keysyms: vec![0x61, 0x41, 0x31, 0x21, 0, 0, 0xff0d, 0, 0, 0],
        };
        assert_eq!(map.find(0x61), Some((8, false)));
        assert_eq!(map.find(0x21), Some((9, true)));
        assert_eq!(map.find(0xff0d), Some((11, false)));
        assert_eq!(map.find(0x0100_d55c), None);
        assert_eq!(map.spare(), Some(12));
    }
}
