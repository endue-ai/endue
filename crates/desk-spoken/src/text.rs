//! Heard text made comparable: lower case, no punctuation, single spaces; and matching that
//! does not care where the recogniser put the spaces.

/// Lower case, punctuation gone, runs of whitespace as one space, trimmed.
pub(crate) fn normalize(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut space = false;
    for c in text.chars() {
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
/// „ “ in German), and the hyphen of "forty-seven" and "repose-toi".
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
    fn counts_edits() {
        assert_eq!(distance("스택", "슬랙"), 2);
        assert_eq!(sounds("스택").len(), 5);
        assert_eq!(distance("slack", "stocks"), 3);
    }
}
