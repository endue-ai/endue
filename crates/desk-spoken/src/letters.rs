//! Which language a line is in, by its letters and the language the desk speaks (ADR 0983): Hangul
//! is Korean, kana Japanese, Han alone Chinese. Latin letters are English, unless the desk speaks
//! another language written with them: no letter tells a French line from an English one.

use crate::command::Lang;

/// The languages `line` may be in on a desk that speaks `desk`, the likeliest first.
pub fn languages(line: &str, desk: Lang) -> &'static [Lang] {
    let has = |script: fn(char) -> bool| line.chars().any(script);
    match desk {
        _ if has(hangul) => &[Lang::Ko],
        _ if has(kana) => &[Lang::Ja],
        // Some Japanese lines have no kana: 全画面.
        Lang::Ja if has(han) => &[Lang::Ja, Lang::Zh],
        _ if has(han) => &[Lang::Zh],
        Lang::Fr => &[Lang::Fr, Lang::En],
        Lang::De => &[Lang::De, Lang::En],
        _ => &[Lang::En],
    }
}

/// The language `line` is in, the likeliest of `languages`. None where a letter is one that no
/// language of the desk is written with ("открой Safari").
pub fn language_of(line: &str, desk: Lang) -> Option<Lang> {
    let known = |c: char| !c.is_alphabetic() || latin(c) || hangul(c) || kana(c) || han(c);
    let known = line.chars().all(known);
    languages(line, desk).first().copied().filter(|_| known)
}

/// Syllables, letters on their own ("ㅋㅋ") and the parts a file's name may be kept in.
pub(crate) fn hangul(c: char) -> bool {
    matches!(c, '\u{ac00}'..='\u{d7a3}' | '\u{3131}'..='\u{318e}' | '\u{1100}'..='\u{11ff}')
}

/// Hiragana and katakana, half as wide too.
pub(crate) fn kana(c: char) -> bool {
    matches!(c, '\u{3041}'..='\u{30ff}' | '\u{ff66}'..='\u{ff9f}')
}

/// Han, with the signs that stand for one (々) and the rare ones of some names (𠮷).
pub(crate) fn han(c: char) -> bool {
    matches!(c, '\u{3400}'..='\u{9fff}' | '\u{3005}'..='\u{3007}' | '\u{f900}'..='\u{faff}'
        | '\u{20000}'..='\u{323af}')
}

/// Latin letters, the ones with accents and the full-width ones among them.
fn latin(c: char) -> bool {
    c.is_ascii_alphabetic()
        || matches!(c, '\u{aa}'..='\u{2ff}' | '\u{1e00}'..='\u{1eff}' | '\u{ff21}'..='\u{ff5a}')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hangul_kana_and_han_tell_a_line_on_every_desk() {
        let lines: [(&str, &[Lang]); 13] = [
            ("사파리 열어 줘", &[Lang::Ko]),
            ("Safari 열어", &[Lang::Ko]),
            ("ㅋㅋ", &[Lang::Ko]),
            // A name as macOS keeps it on some disks: each syllable in its parts.
            ("\u{1112}\u{1161}\u{11ab}.pdf", &[Lang::Ko]),
            ("漢字 말고 カナ로 써 줘", &[Lang::Ko]),
            ("Safariを開いて", &[Lang::Ja]),
            ("サファリ", &[Lang::Ja]),
            ("ｻﾌｧﾘ", &[Lang::Ja]),
            ("画面を消して", &[Lang::Ja]),
            ("打开 Safari", &[Lang::Zh]),
            ("静音", &[Lang::Zh]),
            ("人々", &[Lang::Zh]),
            ("𠮷", &[Lang::Zh]),
        ];
        for (line, langs) in lines {
            for desk in Lang::ALL {
                // Han alone may be Japanese too, but only a Japanese desk takes it so.
                let alone = langs == [Lang::Zh] && desk == Lang::Ja;
                let expected = if alone { &[Lang::Ja, Lang::Zh] } else { langs };
                assert_eq!(languages(line, desk), expected, "{line} on {desk:?}");
                assert_eq!(language_of(line, desk), expected.first().copied(), "{line}");
            }
        }
    }

    #[test]
    fn a_line_in_latin_letters_is_in_the_desks_language_or_in_english() {
        // No letter at all is no other language's either.
        let lines = [
            "open Safari",
            "Zoom",
            "ouvre les Réglages",
            "Lautstärke auf 30",
            "µTorrent",
            "ＡＢＣ",
            "cafe\u{301}",
            "50",
            "👍",
            "⌘S",
            "",
        ];
        for line in lines {
            for desk in Lang::ALL {
                let expected: &[Lang] = match desk {
                    Lang::Fr => &[Lang::Fr, Lang::En],
                    Lang::De => &[Lang::De, Lang::En],
                    _ => &[Lang::En],
                };
                assert_eq!(languages(line, desk), expected, "{line} on {desk:?}");
                assert_eq!(language_of(line, desk), expected.first().copied(), "{line}");
            }
        }
    }

    #[test]
    fn a_letter_of_no_language_of_the_desk_makes_a_line_none_of_them() {
        for line in [
            "открой Safari",
            "افتح Safari",
            "Safari खोलो",
            "เปิด Safari",
            "άνοιξε το Safari",
        ] {
            for desk in Lang::ALL {
                assert_eq!(language_of(line, desk), None, "{line} on {desk:?}");
                // What is pressed may be called so: the grammar still reads the line.
                assert!(
                    languages(line, desk).contains(&Lang::En),
                    "{line} on {desk:?}"
                );
            }
        }
    }
}
