//! Heard text made comparable: lower case, no punctuation, single spaces; and matching that
//! does not care where the recogniser put the spaces.

use std::borrow::Cow;

use unicode_normalization::{IsNormalized, UnicodeNormalization, is_nfc_quick};

use crate::Lang;

/// Whether a recogniser runs a language's words together, so that one is found inside another:
/// "찍어줘", "찍어 줘".
pub(crate) fn glued(lang: Lang) -> bool {
    matches!(lang, Lang::Ko | Lang::Ja | Lang::Zh)
}

/// The text with each letter whole: a file's name may hold "한" as the three it is written with.
fn whole(text: &str) -> Cow<'_, str> {
    match is_nfc_quick(text.chars()) {
        IsNormalized::Yes => text.into(),
        _ => text.nfc().collect::<String>().into(),
    }
}

/// Lower case, punctuation gone, runs of whitespace as one space, trimmed.
pub(crate) fn normalize(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut space = false;
    for c in whole(text).chars() {
        if apart(c) {
            space = !out.is_empty();
            continue;
        }
        if space {
            out.push(' ');
            space = false;
        }
        out.extend(c.to_lowercase());
    }
    out
}

/// Whether a character only sets words apart: whitespace and the punctuation a recogniser adds,
/// in any of the desk's languages (「」 and 、。 in Japanese, ，！？ in Chinese, « » in French,
/// „ “ in German), the hyphen of "forty-seven" and "repose-toi", and what ends "알려 줘~".
fn apart(c: char) -> bool {
    c.is_whitespace()
        || matches!(
            c,
            ',' | '.'
                | '!'
                | '?'
                | '…'
                | '"'
                | '\''
                | '“'
                | '”'
                | '‘'
                | '’'
                | '·'
                | '-'
                | '~'
                | '～'
                | '〜'
                | '«'
                | '»'
                | '„'
                | '‚'
                | '‹'
                | '›'
                | '、'
                | '。'
                | '，'
                | '！'
                | '？'
                | '：'
                | '；'
                | '「'
                | '」'
                | '『'
                | '』'
                | '・'
        )
}

/// The text without its spaces.
pub(crate) fn squeeze(text: &str) -> String {
    text.chars().filter(|c| !c.is_whitespace()).collect()
}

/// The lines of a table that is written down in a file, without the empty ones and the comments.
pub(crate) fn rows(written: &'static str) -> impl Iterator<Item = &'static str> {
    let lines = written.lines();
    lines.filter(|line| !line.is_empty() && !line.starts_with('#'))
}

/// The text with its Latin letters bare, as people often write them: "meteo" for "météo", "Dusseldorf"
/// for "Düsseldorf".
pub(crate) fn unaccented(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            'ß' => out.push_str("ss"),
            // The letters with accents; a letter in its parts begins with the bare one.
            '\u{c0}'..='\u{24f}' | '\u{1e00}'..='\u{1eff}' => out.extend(c.nfd().next()),
            _ => out.push(c),
        }
    }
    out
}

/// Whether two texts are the same but for their spaces.
pub(crate) fn same(a: &str, b: &str) -> bool {
    a.chars()
        .filter(|c| !c.is_whitespace())
        .eq(b.chars().filter(|c| !c.is_whitespace()))
}

/// What follows `literal` at the start of `text`, spaces, punctuation and case aside; `None`
/// when it is not there. `literal` is lower case.
pub(crate) fn after<'a>(text: &'a str, literal: &str) -> Option<&'a str> {
    let mut rest = text.char_indices().peekable();
    let mut end = 0;
    for want in literal.chars().filter(|c| !c.is_whitespace()) {
        loop {
            let (at, got) = rest.next()?;
            if apart(got) {
                continue;
            }
            if !got.to_lowercase().eq(std::iter::once(want)) {
                return None;
            }
            end = at + got.len_utf8();
            break;
        }
    }
    Some(text[end..].trim_start())
}

/// What precedes `literal` at the end of `text`, spaces, punctuation and case aside; `None`
/// when it is not there. `literal` is lower case.
pub(crate) fn before<'a>(text: &'a str, literal: &str) -> Option<&'a str> {
    let mut rest = text.char_indices().rev();
    let mut start = text.len();
    for want in literal.chars().rev().filter(|c| !c.is_whitespace()) {
        loop {
            let (at, got) = rest.next()?;
            if apart(got) {
                continue;
            }
            if !got.to_lowercase().eq(std::iter::once(want)) {
                return None;
            }
            start = at;
            break;
        }
    }
    Some(text[..start].trim_end())
}

/// `text` without `word` at its start, or `None` when it does not start with it. Unless `glued`
/// (a language whose words a recogniser runs together), only whole words come off: "can your" does
/// not start with "can you".
pub(crate) fn without_start<'a>(text: &'a str, word: &str, glued: bool) -> Option<&'a str> {
    let rest = after(text, word)?;
    let taken = &text[..text.len() - rest.len()];
    (glued || taken.ends_with(apart) || rest.starts_with(apart)).then_some(rest)
}

/// `text` without `word` at its end, or `None` when it does not end with it; as whole words unless
/// `glued`.
pub(crate) fn without_end<'a>(text: &'a str, word: &str, glued: bool) -> Option<&'a str> {
    let rest = before(text, word)?;
    let taken = &text[rest.len()..];
    let whole = !rest.is_empty() && (taken.starts_with(apart) || rest.ends_with(apart));
    (glued || whole).then_some(rest)
}

/// What `text` has between `start` and `end`, each of which may be empty; as whole words unless
/// `glued`. None where it does not have both, or nothing between them.
pub(crate) fn between<'a>(text: &'a str, start: &str, end: &str, glued: bool) -> Option<&'a str> {
    let mut inner = text;
    if !start.is_empty() {
        inner = without_start(inner, start, glued)?;
    }
    if !end.is_empty() {
        inner = without_end(inner, end, glued)?;
    }
    (!normalize(inner).is_empty()).then_some(inner)
}

/// Each way to cut `text` in two around `word`, the earliest first: what stands before it and after
/// it. At each space where `word` is empty; else where it `begins` and `ends` as words do that are
/// written apart, as far as each has to.
pub(crate) fn cuts<'a>(
    text: &'a str,
    word: &str,
    [begins, ends]: [bool; 2],
) -> Vec<(&'a str, &'a str)> {
    let at_a_space = |(at, c): (usize, char)| {
        c.is_whitespace()
            .then(|| (text[..at].trim_end(), text[at..].trim_start()))
    };
    let around_it = |(at, c): (usize, char)| {
        let (first, rest) = (&text[..at], after(&text[at..], word)?);
        let taken = &text[at..text.len() - rest.len()];
        let begun = !begins || first.is_empty() || first.ends_with(apart);
        let ended = !ends || rest.is_empty() || taken.ends_with(apart) || rest.starts_with(apart);
        (!apart(c) && begun && ended).then(|| (first.trim_end(), rest))
    };
    let places = text.char_indices();
    match word.is_empty() {
        true => places.filter_map(at_a_space).collect(),
        false => places.filter_map(around_it).collect(),
    }
}

/// The sounds of a text: a Hangul syllable as its two or three letters, any other character
/// as itself. "스택" and "슬랙" differ in two of five, not in two of two.
pub(crate) fn sounds(text: &str) -> Vec<u32> {
    let mut out = Vec::new();
    for c in text.chars() {
        let code = c as u32;
        if !(0xAC00..=0xD7A3).contains(&code) {
            out.push(code);
            continue;
        }
        let at = code - 0xAC00;
        out.push(0x1100 + at / 588);
        out.push(0x1161 + at % 588 / 28);
        if !at.is_multiple_of(28) {
            out.push(0x11A7 + at % 28);
        }
    }
    out
}

/// How many single-sound edits turn `a` into `b`.
pub(crate) fn distance(a: &str, b: &str) -> usize {
    let (a, b) = (sounds(a), sounds(b));
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.iter().enumerate() {
        let mut diagonal = row[0];
        row[0] = i + 1;
        for (j, cb) in b.iter().enumerate() {
            let above = row[j + 1];
            row[j + 1] = if ca == cb {
                diagonal
            } else {
                1 + diagonal.min(above).min(row[j])
            };
            diagonal = above;
        }
    }
    row[b.len()]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_case_punctuation_and_spaces() {
        assert_eq!(normalize("  Open   Safari. "), "open safari");
        assert_eq!(normalize("에리스, 음소거!"), "에리스 음소거");
        assert_eq!(
            normalize("エリス、「送信」を押して。"),
            "エリス 送信 を押して"
        );
        assert_eq!(normalize("Arrête !"), "arrête");
        assert_eq!(normalize("„Send“ drücken"), "send drücken");
        // As a Mac writes a file's name: each letter in its parts.
        let parts: String = "한글 ブック é".nfd().collect();
        assert_ne!(parts, "한글 ブック é");
        assert_eq!(normalize(&parts), "한글 ブック é");
    }

    #[test]
    fn a_latin_letter_is_the_same_without_its_accent() {
        assert_eq!(unaccented("météo à düsseldorf"), "meteo a dusseldorf");
        assert_eq!(unaccented("straße são señor"), "strasse sao senor");
        // Other letters stay whole: 가 is one, and が is no か.
        assert_eq!(unaccented("날씨 が 天気 1×2"), "날씨 が 天気 1×2");
    }

    #[test]
    fn literals_match_wherever_the_spaces_are() {
        assert!(same("왼쪽절반", "왼쪽 절반"));
        assert_eq!(after("입력 내일 봬요", "입력"), Some("내일 봬요"));
        assert_eq!(before("슬랙 열어", "열어"), Some("슬랙"));
        assert_eq!(before("슬랙으로", "으로"), Some("슬랙"));
        assert_eq!(before("슬랙", "열어"), None);
        assert_eq!(after("받아 쓰기 끝", "받아쓰기"), Some("끝"));
        assert_eq!(after("Type Hello, Jimin.", "type"), Some("Hello, Jimin."));
        assert_eq!(before("“Send” 눌러.", "눌러"), Some("“Send”"));
    }

    #[test]
    fn a_word_comes_off_whole_where_words_have_spaces() {
        assert_eq!(without_start("The Save", "the", false), Some("Save"));
        assert_eq!(without_start("Theme", "the", false), None);
        assert_eq!(
            without_start("S’il te plaît, ferme", "s il te plaît", false),
            Some(", ferme")
        );
        assert_eq!(without_end("Save, please.", "please", false), Some("Save,"));
        assert_eq!(without_end("unpleased", "pleased", false), None);
        assert_eq!(without_end("please", "please", false), None);
        assert_eq!(without_end("저장버튼", "버튼", true), Some("저장"));
    }

    #[test]
    fn a_text_is_cut_around_a_word_wherever_it_stands() {
        let whole = [true, true];
        assert_eq!(
            cuts("search on Google on a phone", "on", whole),
            [
                ("search", "Google on a phone"),
                ("search on Google", "a phone")
            ]
        );
        assert_eq!(cuts("only one", "on", whole), []);
        assert_eq!(cuts("in Chrome", "in chrome", whole), [("", "")]);
        assert_eq!(
            cuts("맛집 구글 지도", "", [false, false]),
            [("맛집", "구글 지도"), ("맛집 구글", "지도")]
        );
        assert_eq!(cuts("", "에서", [false, false]), []);
        // A particle joins the word before it, and the next one begins after a space.
        let line = "네이버에 서울 날씨";
        assert_eq!(cuts(line, "에서", [false, true]), []);
        assert_eq!(cuts(line, "에", [false, true]), [("네이버", "서울 날씨")]);
        assert_eq!(
            cuts("유튜브에서아이유", "에서", [false, false]),
            [("유튜브", "아이유")]
        );
    }

    #[test]
    fn a_text_has_something_between_two_words() {
        assert_eq!(
            between("search for cats", "search for", "", false),
            Some("cats")
        );
        assert_eq!(between("검색해", "", "검색해", true), None);
        assert_eq!(between("search for", "search for", "", false), None);
    }

    #[test]
    fn counts_edits() {
        assert_eq!(distance("스택", "슬랙"), 2);
        assert_eq!(sounds("스택").len(), 5);
        assert_eq!(distance("slack", "stocks"), 3);
    }
}
