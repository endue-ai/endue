//! Where a text's emoji are, so they are set in the machine's colour emoji font. Fallback alone
//! keeps a character in the text's own font whenever that font has a glyph for it, and some text
//! fonts carry a plain outline of emoji (DejaVu Sans, Linux's usual sans, has 😀): drawn from there
//! an emoji takes the text's colour instead of its own.
//!
//! An emoji here is a character of emoji presentation (not followed by VS15), or any emoji
//! character followed by VS16, with what continues it: VS16, the keycap mark, skin tones, tags and
//! characters joined by ZWJ.

use std::ops::Range;
use unicode_properties::emoji::{self, EmojiStatus, UnicodeEmoji as _};

const VS15: char = '\u{FE0E}';
const VS16: char = '\u{FE0F}';
const KEYCAP: char = '\u{20E3}';

fn presented(c: char) -> bool {
    matches!(
        c.emoji_status(),
        EmojiStatus::EmojiPresentation
            | EmojiStatus::EmojiPresentationAndModifierBase
            | EmojiStatus::EmojiPresentationAndEmojiComponent
            | EmojiStatus::EmojiPresentationAndModifierAndEmojiComponent
    )
}

fn skin_tone(c: char) -> bool {
    matches!(c, '\u{1F3FB}'..='\u{1F3FF}')
}

/// The byte ranges of `text` that are emoji, adjacent ones merged.
pub(crate) fn runs(text: &str) -> Vec<Range<usize>> {
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let at = |i: usize| chars.get(i).map_or(text.len(), |(at, _)| *at);
    let char_at = |i: usize| chars.get(i).map(|(_, c)| *c);
    let mut runs: Vec<Range<usize>> = Vec::new();
    let mut i = 0;
    while let Some(c) = char_at(i) {
        let next = char_at(i + 1);
        let starts =
            (presented(c) && next != Some(VS15)) || (c.is_emoji_char() && next == Some(VS16));
        if !starts {
            i += 1;
            continue;
        }
        let mut end = i + 1;
        while let Some(d) = char_at(end) {
            if d == VS16 || d == KEYCAP || skin_tone(d) || emoji::is_tag_character(d) {
                end += 1;
            } else if emoji::is_zwj(d) && char_at(end + 1).is_some_and(|e| e.is_emoji_char()) {
                end += 2;
            } else {
                break;
            }
        }
        let range = at(i)..at(end);
        match runs.last_mut() {
            Some(last) if last.end == range.start => last.end = range.end,
            _ => runs.push(range),
        }
        i = end;
    }
    runs
}

#[cfg(test)]
mod tests {
    use super::runs;

    fn emoji(text: &str) -> Vec<&str> {
        runs(text).into_iter().map(|r| &text[r]).collect()
    }

    #[test]
    fn emoji_are_found_with_what_continues_them() {
        assert_eq!(emoji("a😀b"), ["😀"]);
        assert_eq!(emoji("😀🎉🍎"), ["😀🎉🍎"]);
        assert_eq!(emoji("👍🏽 ok"), ["👍🏽"]);
        assert_eq!(emoji("family 👨‍👩‍👧 here"), ["👨‍👩‍👧"]);
        assert_eq!(emoji("flag 🇰🇷"), ["🇰🇷"]);
        assert_eq!(emoji("key 1️⃣"), ["1️⃣"]);
        assert_eq!(emoji("love ❤️ you"), ["❤️"]);
    }

    #[test]
    fn text_presentation_stays_text() {
        assert!(
            emoji("plain ❤ heart").is_empty(),
            "no VS16, text by default"
        );
        assert!(emoji("☺︎").is_empty(), "VS15 asks for text");
        assert!(emoji("#1 * 2 © 2026").is_empty());
        assert!(emoji("한글과 English").is_empty());
        assert!(emoji("").is_empty());
    }
}
