//! What a Korean verb asks for, where a line joins it to the next one: "닫고 …" is "닫아", "끄고 …" is
//! "꺼", and "연 다음에 …" is "열어". Verbs that change in ways of their own ("듣고": "들어") are left as
//! the rule has them, and then ask for nothing anyone reads.

/// The vowels of a syllable by their places in Unicode's order, and the ㄴ and ㄹ it may end with.
const A: u32 = 0;
const AE: u32 = 1;
const EO: u32 = 4;
const YEO: u32 = 6;
const O: u32 = 8;
const WA: u32 = 9;
const WAE: u32 = 10;
const OE: u32 = 11;
const U: u32 = 13;
const WEO: u32 = 14;
const WI: u32 = 16;
const EU: u32 = 18;
const UI: u32 = 19;
const I: u32 = 20;
const OPEN: u32 = 0;
const N: u32 = 4;
const L: u32 = 8;

/// The first letter of a syllable, its vowel and what it ends with.
fn letters(syllable: char) -> Option<[u32; 3]> {
    let hangul = ('가'..='힣').contains(&syllable);
    let at = hangul.then(|| u32::from(syllable) - u32::from('가'))?;
    Some([at / 588, at % 588 / 28, at % 28])
}

/// Whether `word` ends with a consonant; what is no Korean may.
pub(super) fn closed(word: &str) -> bool {
    let last = word.chars().next_back();
    last.is_some_and(|last| letters(last).is_none_or(|[_, _, end]| end != OPEN))
}

fn syllable([first, vowel, end]: [u32; 3]) -> Option<char> {
    char::from_u32(u32::from('가') + first * 588 + vowel * 28 + end)
}

/// The verb of `stem` as it asks for what it does: "닫" is "닫아", "내리" is "내려". None for what is no
/// Korean word.
pub(super) fn asked(stem: &str) -> Option<String> {
    let mut said: Vec<char> = stem.chars().collect();
    let last = said.pop()?;
    let [first, vowel, end] = letters(last)?;
    let before = said.last().copied().and_then(letters);
    // "아" follows a bright vowel and "어" any other.
    let bright = |vowel| matches!(vowel, A | O);
    let vowel_after = |vowel| if bright(vowel) { A } else { EO };
    let open = |vowel| syllable([first, vowel, OPEN]);
    if last == '하' {
        said.extend(open(AE));
    } else if end != OPEN || matches!(vowel, WI | UI) {
        said.push(last);
        said.push(if bright(vowel) { '아' } else { '어' });
    } else if let ('르', Some([first, vowel, OPEN])) = (last, before) {
        // "누르" is "눌러", "고르" is "골라".
        said.pop();
        said.extend(syllable([first, vowel, L]));
        said.push(if bright(vowel) { '라' } else { '러' });
    } else {
        let joined = match vowel {
            O => WA,
            U => WEO,
            I => YEO,
            OE => WAE,
            // "끄고" is a verb by itself, whatever is written before it: "크롬끄고".
            EU if matches!(last, '끄' | '쓰' | '뜨' | '크' | '트') => EO,
            EU => before.map_or(EO, |[_, vowel, _]| vowel_after(vowel)),
            same => same,
        };
        said.extend(open(joined));
    }
    Some(said.into_iter().collect())
}

/// The stems of a verb that says what is done by then: "닫은 다음에" has "닫", "끈" has "끄", and "연" may
/// have "여" or "열". None for a word that says no such thing.
pub(super) fn stems(done: &str) -> Vec<String> {
    let mut said: Vec<char> = done.chars().collect();
    let Some(([first, vowel, N], last)) = said.pop().and_then(|last| Some((letters(last)?, last)))
    else {
        return Vec::new();
    };
    let before: String = said.iter().collect();
    if last == '은' && closed(&before) {
        return vec![before];
    }
    let with = |end| {
        let stem = said.iter().copied().chain(syllable([first, vowel, end]));
        stem.collect()
    };
    [OPEN, L].map(with).to_vec()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_verb_asks_for_what_it_does() {
        for (stem, said) in [
            ("닫", "닫아"),
            ("열", "열어"),
            ("놓", "놓아"),
            ("찍", "찍어"),
            ("없애", "없애"),
            ("넣", "넣어"),
            ("붙여넣", "붙여넣어"),
            ("만들", "만들어"),
            ("하", "해"),
            ("복사하", "복사해"),
            ("종료하", "종료해"),
            ("가", "가"),
            ("돌아가", "돌아가"),
            ("켜", "켜"),
            ("보내", "보내"),
            ("끄", "꺼"),
            ("크롬끄", "크롬꺼"),
            ("뜨", "떠"),
            ("잠그", "잠가"),
            ("누르", "눌러"),
            ("고르", "골라"),
            ("두", "둬"),
            ("멈추", "멈춰"),
            ("낮추", "낮춰"),
            ("키우", "키워"),
            ("바꾸", "바꿔"),
            ("내리", "내려"),
            ("종료시키", "종료시켜"),
            ("옮기", "옮겨"),
            ("불러오", "불러와"),
            ("보", "봐"),
            ("건너뛰", "건너뛰어"),
            ("되", "돼"),
        ] {
            assert_eq!(asked(stem).as_deref(), Some(said), "{stem}");
        }
        assert_eq!(asked(""), None);
        assert_eq!(asked("Chrome"), None);
        assert_eq!(asked("르").as_deref(), Some("러"));
    }

    #[test]
    fn what_is_done_by_then_has_the_verb_it_was() {
        for (done, stem) in [
            ("닫은", &["닫"][..]),
            ("놓은", &["놓"]),
            ("연", &["여", "열"]),
            ("만든", &["만드", "만들"]),
            ("끈", &["끄", "끌"]),
            ("복사한", &["복사하", "복사할"]),
            ("내린", &["내리", "내릴"]),
            // No syllable is closed before it: this is a name's own.
            ("은", &["으", "을"]),
        ] {
            assert_eq!(stems(done), stem, "{done}");
        }
        for word in ["닫고", "닫", "", "Zoom", "창을"] {
            assert_eq!(stems(word), [""; 0], "{word}");
        }
    }
}
