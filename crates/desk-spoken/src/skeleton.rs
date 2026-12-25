//! How a word sounds, written in any script: its consonants as classes Hangul and Latin letters
//! share, so "시드" and "Seed" sound alike to the question back (ADR 0696).

/// The consonants of a word as classes a Korean and a Latin spelling share: p (ㅂ ㅍ b p f v),
/// t (ㄷ ㅌ d t), k (ㄱ ㅋ g k c q x), s (ㅅ ㅈ ㅊ s z j ch sh), l (ㄹ l r), m, n (ㄴ n, ㅇ final).
/// Vowels, h, w and y drop, and a class repeated in a row counts once.
pub fn skeleton(word: &str) -> Vec<char> {
    let mut out: Vec<char> = Vec::new();
    let push = |class: Option<char>, out: &mut Vec<char>| {
        if let Some(class) = class
            && out.last() != Some(&class)
        {
            out.push(class);
        }
    };
    let chars: Vec<char> = word.to_lowercase().chars().collect();
    let mut at = 0;
    while at < chars.len() {
        let c = chars[at];
        let next = chars.get(at + 1).copied();
        if is_hangul(c) {
            let code = u32::from(c) - 0xAC00;
            push(initial(code / 588), &mut out);
            push(last(code % 28), &mut out);
            at += 1;
            continue;
        }
        let class = match (c, next) {
            ('c' | 's', Some('h')) => {
                at += 1;
                Some('s')
            }
            ('t', Some('h')) | ('p', Some('h')) => {
                at += 1;
                Some(if c == 't' { 't' } else { 'p' })
            }
            ('c', Some('e' | 'i' | 'y')) => Some('s'),
            ('n', Some('g')) => {
                at += 1;
                Some('n')
            }
            ('b' | 'p' | 'f' | 'v', _) => Some('p'),
            ('d' | 't', _) => Some('t'),
            ('g' | 'k' | 'c' | 'q' | 'x', _) => Some('k'),
            ('s' | 'z' | 'j', _) => Some('s'),
            ('l' | 'r', _) => Some('l'),
            ('m', _) => Some('m'),
            ('n', _) => Some('n'),
            _ => None,
        };
        push(class, &mut out);
        at += 1;
    }
    out
}

/// The class of a Hangul syllable's first consonant (its index in ㄱ ㄲ ㄴ ㄷ ㄸ ㄹ ㅁ ㅂ ㅃ ㅅ ㅆ ㅇ ㅈ
/// ㅉ ㅊ ㅋ ㅌ ㅍ ㅎ); ㅇ and ㅎ are silent.
fn initial(index: u32) -> Option<char> {
    Some(match index {
        0 | 1 | 15 => 'k',
        2 => 'n',
        3 | 4 | 16 => 't',
        5 => 'l',
        6 => 'm',
        7 | 8 | 17 => 'p',
        9 | 10 | 12 | 13 | 14 => 's',
        _ => return None,
    })
}

/// The class of a Hangul syllable's last consonant (0 is none).
fn last(index: u32) -> Option<char> {
    Some(match index {
        1..=3 | 9 | 24 => 'k',
        4..=6 => 'n',
        7 | 19..=23 | 25 | 27 => 't',
        8 | 10..=15 => 'l',
        16 => 'm',
        17 | 18 | 26 => 'p',
        _ => return None,
    })
}

pub(crate) fn is_hangul(c: char) -> bool {
    ('\u{AC00}'..='\u{D7A3}').contains(&c)
}
