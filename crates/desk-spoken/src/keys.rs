//! Keys as they are said: "커맨드 에스", "command s", "엔터". A letter alone is no key press, so
//! a stray syllable never types.

use crate::Lang;

const MODIFIERS: [(&str, &str); 12] = [
    ("커맨드", "cmd"),
    ("컨트롤", "ctrl"),
    ("옵션", "alt"),
    ("시프트", "shift"),
    ("쉬프트", "shift"),
    ("command", "cmd"),
    ("control", "ctrl"),
    ("option", "alt"),
    ("alt", "alt"),
    ("shift", "shift"),
    ("cmd", "cmd"),
    ("ctrl", "ctrl"),
];

const NAMED: [(&str, &str); 22] = [
    ("엔터", "enter"),
    ("리턴", "enter"),
    ("탭", "tab"),
    ("이스케이프", "escape"),
    ("스페이스", "space"),
    ("백스페이스", "backspace"),
    ("삭제", "backspace"),
    ("위쪽", "up"),
    ("아래쪽", "down"),
    ("왼쪽", "left"),
    ("오른쪽", "right"),
    ("enter", "enter"),
    ("return", "enter"),
    ("tab", "tab"),
    ("escape", "escape"),
    ("space", "space"),
    ("backspace", "backspace"),
    ("delete", "backspace"),
    ("up", "up"),
    ("down", "down"),
    ("left", "left"),
    ("right", "right"),
];

const LETTERS_KO: [(&str, char); 26] = [
    ("에이", 'a'),
    ("비", 'b'),
    ("씨", 'c'),
    ("디", 'd'),
    ("이", 'e'),
    ("에프", 'f'),
    ("지", 'g'),
    ("에이치", 'h'),
    ("아이", 'i'),
    ("제이", 'j'),
    ("케이", 'k'),
    ("엘", 'l'),
    ("엠", 'm'),
    ("엔", 'n'),
    ("오", 'o'),
    ("피", 'p'),
    ("큐", 'q'),
    ("알", 'r'),
    ("에스", 's'),
    ("티", 't'),
    ("유", 'u'),
    ("브이", 'v'),
    ("더블유", 'w'),
    ("엑스", 'x'),
    ("와이", 'y'),
    ("제트", 'z'),
];

/// The chord a normalized line says, as `cmd+shift+z`, or `None` when it says something else.
pub fn chord(line: &str, lang: Lang) -> Option<String> {
    let mut words = line.split(' ').filter(|w| !w.is_empty()).peekable();
    let mut held: Vec<&str> = Vec::new();
    while let Some(word) = words.peek() {
        let Some((_, name)) = MODIFIERS.iter().find(|(said, _)| said == word) else {
            break;
        };
        if held.contains(name) {
            return None;
        }
        held.push(name);
        words.next();
    }
    let key = words.next()?;
    if words.next().is_some() {
        return None;
    }
    let key = match NAMED.iter().find(|(said, _)| *said == key) {
        Some((_, name)) => (*name).to_owned(),
        None if held.is_empty() => return None,
        None => letter(key, lang)?.to_string(),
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

fn letter(word: &str, lang: Lang) -> Option<char> {
    let mut chars = word.chars();
    if let (Some(c), None) = (chars.next(), chars.next())
        && (c.is_ascii_lowercase() || c.is_ascii_digit())
    {
        return Some(c);
    }
    match lang {
        Lang::Ko => LETTERS_KO
            .iter()
            .find(|(said, _)| *said == word)
            .map(|(_, c)| *c),
        Lang::En => None,
    }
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
    fn says_chords_in_both_languages() {
        assert_eq!(chord("커맨드 에스", Lang::Ko).as_deref(), Some("cmd+s"));
        assert_eq!(
            chord("시프트 커맨드 제트", Lang::Ko).as_deref(),
            Some("cmd+shift+z")
        );
        assert_eq!(chord("command s", Lang::En).as_deref(), Some("cmd+s"));
        assert_eq!(chord("엔터", Lang::Ko).as_deref(), Some("enter"));
        assert_eq!(chord("option tab", Lang::En).as_deref(), Some("alt+tab"));
    }

    #[test]
    fn a_letter_alone_or_a_sentence_is_no_chord() {
        assert_eq!(chord("에스", Lang::Ko), None);
        assert_eq!(chord("s", Lang::En), None);
        assert_eq!(chord("커맨드", Lang::Ko), None);
        assert_eq!(chord("커맨드 에스 눌러 줘", Lang::Ko), None);
        assert_eq!(chord("커맨드 커맨드 에스", Lang::Ko), None);
    }

    #[test]
    fn checks_written_chords() {
        assert!(well_formed("cmd+shift+z"));
        assert!(well_formed("cmd+["));
        assert!(!well_formed("cmd+"));
        assert!(!well_formed("hyper+s"));
    }
}
