//! Keys as they are said: "커맨드 에스", "command s", "コマンドエス", "命令键S", "commande s",
//! "Befehl S", "엔터". A letter alone is no key press, so a stray syllable never types. The
//! English names are heard in every language, as keyboards print them; Japanese and Chinese
//! chords may come without spaces, and a key there may end in キー or 键.

use crate::Lang;

type Names = &'static [(&'static str, &'static str)];

const MODIFIERS: Names = &[
    ("command", "cmd"),
    ("control", "ctrl"),
    ("option", "alt"),
    ("alt", "alt"),
    ("shift", "shift"),
    ("cmd", "cmd"),
    ("ctrl", "ctrl"),
];

const NAMED: Names = &[
    ("enter", "enter"),
    ("return", "enter"),
    ("tab", "tab"),
    ("escape", "escape"),
    ("esc", "escape"),
    ("space", "space"),
    ("spacebar", "space"),
    ("backspace", "backspace"),
    ("delete", "backspace"),
    ("up", "up"),
    ("down", "down"),
    ("left", "left"),
    ("right", "right"),
];

/// Each language's own modifier and key names, after the English ones.
fn own(lang: Lang) -> (Names, Names) {
    match lang {
        Lang::Ko => (
            &[
                ("커맨드", "cmd"),
                ("컨트롤", "ctrl"),
                ("옵션", "alt"),
                ("시프트", "shift"),
                ("쉬프트", "shift"),
            ],
            &[
                ("엔터", "enter"),
                ("리턴", "enter"),
                ("탭", "tab"),
                ("이스케이프", "escape"),
                ("스페이스", "space"),
                ("스페이스바", "space"),
                ("백스페이스", "backspace"),
                ("삭제", "backspace"),
                ("위쪽", "up"),
                ("아래쪽", "down"),
                ("왼쪽", "left"),
                ("오른쪽", "right"),
            ],
        ),
        Lang::En => (&[], &[]),
        Lang::Ja => (
            &[
                ("コマンド", "cmd"),
                ("コントロール", "ctrl"),
                ("オプション", "alt"),
                ("シフト", "shift"),
            ],
            &[
                ("エンター", "enter"),
                ("リターン", "enter"),
                ("タブ", "tab"),
                ("エスケープ", "escape"),
                ("スペース", "space"),
                ("バックスペース", "backspace"),
                ("デリート", "backspace"),
                ("上矢印", "up"),
                ("下矢印", "down"),
                ("左矢印", "left"),
                ("右矢印", "right"),
            ],
        ),
        Lang::Zh => (
            &[
                ("命令", "cmd"),
                ("控制", "ctrl"),
                ("选项", "alt"),
                ("上档", "shift"),
                ("换挡", "shift"),
            ],
            &[
                ("回车", "enter"),
                ("制表", "tab"),
                ("空格", "space"),
                ("退格", "backspace"),
                ("删除", "backspace"),
                ("上箭头", "up"),
                ("下箭头", "down"),
                ("左箭头", "left"),
                ("右箭头", "right"),
            ],
        ),
        Lang::Fr => (
            &[
                ("commande", "cmd"),
                ("contrôle", "ctrl"),
                ("majuscule", "shift"),
                ("maj", "shift"),
            ],
            &[
                ("entrée", "enter"),
                ("tabulation", "tab"),
                ("échap", "escape"),
                ("espace", "space"),
                ("effacer", "backspace"),
                ("supprimer", "backspace"),
                ("haut", "up"),
                ("bas", "down"),
                ("gauche", "left"),
                ("droite", "right"),
            ],
        ),
        Lang::De => (
            &[
                ("befehlstaste", "cmd"),
                ("befehl", "cmd"),
                ("steuerung", "ctrl"),
                ("strg", "ctrl"),
                ("wahltaste", "alt"),
                ("umschalttaste", "shift"),
                ("umschalt", "shift"),
            ],
            &[
                ("eingabetaste", "enter"),
                ("eingabe", "enter"),
                ("tabulator", "tab"),
                ("leertaste", "space"),
                ("rückschritt", "backspace"),
                ("löschen", "backspace"),
                ("oben", "up"),
                ("unten", "down"),
                ("links", "left"),
                ("rechts", "right"),
            ],
        ),
    }
}

const LETTERS_KO: Names = &[
    ("에이", "a"),
    ("비", "b"),
    ("씨", "c"),
    ("디", "d"),
    ("이", "e"),
    ("에프", "f"),
    ("지", "g"),
    ("에이치", "h"),
    ("아이", "i"),
    ("제이", "j"),
    ("케이", "k"),
    ("엘", "l"),
    ("엠", "m"),
    ("엔", "n"),
    ("오", "o"),
    ("피", "p"),
    ("큐", "q"),
    ("알", "r"),
    ("에스", "s"),
    ("티", "t"),
    ("유", "u"),
    ("브이", "v"),
    ("더블유", "w"),
    ("엑스", "x"),
    ("와이", "y"),
    ("제트", "z"),
];

const LETTERS_JA: Names = &[
    ("エー", "a"),
    ("エイ", "a"),
    ("ビー", "b"),
    ("シー", "c"),
    ("ディー", "d"),
    ("イー", "e"),
    ("エフ", "f"),
    ("ジー", "g"),
    ("エイチ", "h"),
    ("エッチ", "h"),
    ("アイ", "i"),
    ("ジェー", "j"),
    ("ジェイ", "j"),
    ("ケー", "k"),
    ("ケイ", "k"),
    ("エル", "l"),
    ("エム", "m"),
    ("エヌ", "n"),
    ("オー", "o"),
    ("ピー", "p"),
    ("キュー", "q"),
    ("アール", "r"),
    ("エス", "s"),
    ("ティー", "t"),
    ("ユー", "u"),
    ("ブイ", "v"),
    ("ダブリュー", "w"),
    ("エックス", "x"),
    ("ワイ", "y"),
    ("ゼット", "z"),
    ("ズィー", "z"),
];

/// The chord a normalized line says, as `cmd+shift+z`, or `None` when it says something else.
pub fn chord(line: &str, lang: Lang) -> Option<String> {
    let (modifiers, named) = own(lang);
    let find = |table: Names, common: Names, word: &str| {
        let mut all = table.iter().chain(common);
        all.find(|(said, _)| *said == word).map(|(_, name)| *name)
    };
    let words = if lang.unspaced() {
        unspaced(line, modifiers)?
    } else {
        line.split(' ').filter(|w| !w.is_empty()).collect()
    };
    let (key, held_words) = words.split_last()?;
    let mut held: Vec<&str> = Vec::new();
    for word in held_words {
        let name = find(modifiers, MODIFIERS, word)?;
        if held.contains(&name) {
            return None;
        }
        held.push(name);
    }
    let key = match find(named, NAMED, key) {
        Some(name) => name.to_owned(),
        None if held.is_empty() => return None,
        None => letter(key, lang)?.to_owned(),
    };
    let mut out = String::new();
    for name in ["cmd", "ctrl", "alt", "shift"] {
        if held.contains(&name) {
            out.push_str(name);
            out.push('+');
        }
    }
    out.push_str(&key);
    Some(out)
}

/// A Japanese or Chinese line as its modifiers and then its key, spaces or none: the longest
/// modifier name at the front each time, each with the キー or 键 it may end in.
fn unspaced(line: &str, modifiers: Names) -> Option<Vec<&str>> {
    let suffix = |rest: &str| -> usize {
        ["キー", "键"]
            .iter()
            .find(|end| rest.starts_with(**end))
            .map_or(0, |end| end.len())
    };
    let mut rest = line.trim_start();
    let mut words = Vec::new();
    loop {
        rest = rest.trim_start();
        let name = modifiers
            .iter()
            .chain(MODIFIERS)
            .map(|(said, _)| *said)
            .filter(|said| rest.starts_with(said))
            .max_by_key(|said| said.len());
        let Some(name) = name else { break };
        words.push(name);
        rest = &rest[name.len()..];
        rest = &rest[suffix(rest)..];
    }
    let key = rest.trim();
    let key = key
        .strip_suffix("キー")
        .or_else(|| key.strip_suffix("键"))
        .unwrap_or(key)
        .trim_end();
    if key.is_empty() || key.contains(' ') {
        return None;
    }
    words.push(key);
    Some(words)
}

fn letter(word: &str, lang: Lang) -> Option<&str> {
    let mut chars = word.chars();
    if let (Some(c), None) = (chars.next(), chars.next())
        && (c.is_ascii_lowercase() || c.is_ascii_digit())
    {
        return Some(word);
    }
    let letters = match lang {
        Lang::Ko => LETTERS_KO,
        Lang::Ja => LETTERS_JA,
        Lang::En | Lang::Zh | Lang::Fr | Lang::De => &[],
    };
    letters
        .iter()
        .find(|(said, _)| *said == word)
        .map(|(_, c)| *c)
}

/// Whether `chord` is one this crate writes: known modifiers, then one key.
pub(crate) fn well_formed(chord: &str) -> bool {
    let mut parts: Vec<&str> = chord.split('+').collect();
    let Some(key) = parts.pop() else { return false };
    !key.is_empty()
        && key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "[]\\/;',.-=`".contains(c))
        && parts
            .iter()
            .all(|m| matches!(*m, "cmd" | "ctrl" | "alt" | "shift"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_chords_in_each_language() {
        assert_eq!(chord("커맨드 에스", Lang::Ko).as_deref(), Some("cmd+s"));
        assert_eq!(
            chord("시프트 커맨드 제트", Lang::Ko).as_deref(),
            Some("cmd+shift+z")
        );
        assert_eq!(chord("command s", Lang::En).as_deref(), Some("cmd+s"));
        assert_eq!(chord("엔터", Lang::Ko).as_deref(), Some("enter"));
        assert_eq!(chord("option tab", Lang::En).as_deref(), Some("alt+tab"));
        assert_eq!(
            chord("コマンドキーエス", Lang::Ja).as_deref(),
            Some("cmd+s")
        );
        assert_eq!(chord("command键s", Lang::Zh).as_deref(), Some("cmd+s"));
        assert_eq!(chord("空格键", Lang::Zh).as_deref(), Some("space"));
        assert_eq!(chord("strg c", Lang::De).as_deref(), Some("ctrl+c"));
        assert_eq!(chord("maj tab", Lang::Fr).as_deref(), Some("shift+tab"));
    }

    #[test]
    fn a_letter_alone_or_a_sentence_is_no_chord() {
        assert_eq!(chord("에스", Lang::Ko), None);
        assert_eq!(chord("s", Lang::En), None);
        assert_eq!(chord("커맨드", Lang::Ko), None);
        assert_eq!(chord("커맨드 에스 눌러 줘", Lang::Ko), None);
        assert_eq!(chord("커맨드 커맨드 에스", Lang::Ko), None);
        assert_eq!(chord("コマンドエスを押して", Lang::Ja), None);
        // Another language's key names are not heard: "links" is no arrow in English.
        assert_eq!(chord("links", Lang::En), None);
    }

    #[test]
    fn checks_written_chords() {
        assert!(well_formed("cmd+shift+z"));
        assert!(well_formed("cmd+["));
        assert!(!well_formed("cmd+"));
        assert!(!well_formed("hyper+s"));
    }
}
