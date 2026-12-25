//! A keyboard layout as the keys that type each character (ADR 0899): a shortcut is the key the
//! person would press for its letter, which on a French keyboard is not where the US one is (there
//! the US key of A types Q, and Command and Q quits the app).

/// The unshifted symbols of the US layout and what each types with Shift, as chords name them.
const BASE: &str = "`1234567890-=[]\\;',./";
const SHIFTED: &str = "~!@#$%^&*()_+{}|:\"<>?";

/// The character a chord means by the US key `c` with Shift: `/` is `?`, `a` is `A`.
fn with_shift(c: char) -> char {
    let at = BASE.chars().position(|base| base == c);
    let symbol = at.and_then(|at| SHIFTED.chars().nth(at));
    symbol.unwrap_or_else(|| c.to_uppercase().next().unwrap_or(c))
}

/// What each key types while a chord's modifier is held: its code, the character, and the one it
/// types with Shift.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Layout {
    keys: Vec<(u16, Option<char>, Option<char>)>,
}

impl Layout {
    pub fn new(keys: Vec<(u16, Option<char>, Option<char>)>) -> Self {
        Self { keys }
    }

    /// Whether it says anything: a layout with no letters is no keyboard's.
    pub fn is_usable(&self) -> bool {
        self.key('a').is_some() && self.key('z').is_some()
    }

    fn key(&self, c: char) -> Option<u16> {
        self.keys
            .iter()
            .find(|(_, plain, _)| *plain == Some(c))
            .map(|(code, ..)| *code)
    }

    fn shifted(&self, c: char) -> Option<u16> {
        self.keys
            .iter()
            .find(|(.., shifted)| *shifted == Some(c))
            .map(|(code, ..)| *code)
    }

    /// The key to press for the chord's key `c`, and whether with Shift; `shift` when the chord
    /// holds it. `None` when the layout has no such key.
    pub fn press(&self, c: char, shift: bool) -> Option<(u16, bool)> {
        if shift {
            let meant = with_shift(c);
            return (self.shifted(meant).or_else(|| self.key(c))).map(|code| (code, true));
        }
        self.key(c)
            .map(|code| (code, false))
            .or_else(|| self.shifted(c).map(|code| (code, true)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn layout(keys: &[(u16, char, char)]) -> Layout {
        let keys = keys.iter().map(|(code, a, b)| (*code, Some(*a), Some(*b)));
        Layout::new(keys.collect())
    }

    #[test]
    fn a_french_keyboard_selects_all_where_its_own_a_is() {
        let french = layout(&[
            (0, 'q', 'Q'),
            (12, 'a', 'A'),
            (6, 'w', 'W'),
            (13, 'z', 'Z'),
            (43, ';', '.'),
            (46, ',', '?'),
            (26, 'è', '7'),
            (47, ':', '/'),
        ]);
        assert!(french.is_usable());
        assert_eq!(french.press('a', false), Some((12, false)));
        assert_eq!(french.press('q', false), Some((0, false)));
        assert_eq!(french.press('a', true), Some((12, true)));
        // A symbol its layout types with Shift gets Shift.
        assert_eq!(french.press('/', false), Some((47, true)));
        assert_eq!(french.press('7', false), Some((26, true)));
        // cmd+? is `/` with Shift in a chord, and here it is another key.
        assert_eq!(french.press('/', true), Some((46, true)));
        assert_eq!(french.press('[', false), None);
    }

    #[test]
    fn a_us_keyboard_presses_what_it_always_did() {
        let us = layout(&[(0, 'a', 'A'), (6, 'z', 'Z'), (44, '/', '?'), (24, '=', '+')]);
        assert_eq!(us.press('/', true), Some((44, true)));
        assert_eq!(us.press('=', true), Some((24, true)));
        assert_eq!(us.press('z', false), Some((6, false)));
        assert!(!Layout::default().is_usable());
        assert_eq!(Layout::default().press('a', false), None);
    }
}
