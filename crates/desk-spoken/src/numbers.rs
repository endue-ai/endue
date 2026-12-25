//! Numbers as they are said, from 0 to 999: digits (half or full width) in every language;
//! Korean (Sino-Korean and the native words up to ten), Japanese and Chinese characters; and
//! English, French and German words, with or without their spaces and hyphens.

use crate::Lang;
use crate::text::squeeze;
use std::collections::HashMap;
use std::sync::OnceLock;

static FRENCH: OnceLock<HashMap<String, u32>> = OnceLock::new();
static GERMAN: OnceLock<HashMap<String, u32>> = OnceLock::new();

/// The number a phrase says, or `None` when it says something else.
pub fn number(text: &str, lang: Lang) -> Option<u32> {
    let text: String = squeeze(text)
        .chars()
        .filter(|c| *c != '-')
        .map(half_width)
        .flat_map(char::to_lowercase)
        .collect();
    if text.is_empty() {
        return None;
    }
    if text.chars().all(|c| c.is_ascii_digit()) {
        return text.parse().ok().filter(|n| *n <= 999);
    }
    match lang {
        Lang::Ko => korean(&text),
        Lang::Ja => characters(&text, "〇一二三四五六七八九", "零"),
        Lang::Zh => characters(&text, "零一二三四五六七八九", "〇两"),
        Lang::En => english(&text),
        Lang::Fr => spelled(&text, &FRENCH, french),
        Lang::De => spelled(&text.replace('ß', "ss"), &GERMAN, german),
    }
}

/// A full-width digit as its ASCII one.
fn half_width(c: char) -> char {
    match c {
        '０'..='９' => "０１２３４５６７８９"
            .chars()
            .position(|d| d == c)
            .and_then(|n| "0123456789".chars().nth(n))
            .unwrap_or(c),
        _ => c,
    }
}

fn korean(text: &str) -> Option<u32> {
    const NATIVE: [(&str, u32); 14] = [
        ("하나", 1),
        ("한", 1),
        ("둘", 2),
        ("두", 2),
        ("셋", 3),
        ("세", 3),
        ("넷", 4),
        ("네", 4),
        ("다섯", 5),
        ("여섯", 6),
        ("일곱", 7),
        ("여덟", 8),
        ("아홉", 9),
        ("열", 10),
    ];
    if let Some((_, n)) = NATIVE.iter().find(|(word, _)| *word == text) {
        return Some(*n);
    }
    sino(text, |c| match c {
        '백' => Some(Unit::Ten(100)),
        '십' => Some(Unit::Ten(10)),
        _ => "영일이삼사오육칠팔구"
            .chars()
            .position(|d| d == c)
            .map(|n| Unit::Digit(n as u32)),
    })
}

/// Japanese or Chinese characters: `digits` from 0 to 9, and `more`, a second zero and a second
/// two (〇 and 两 in Chinese, 零 in Japanese).
fn characters(text: &str, digits: &str, more: &str) -> Option<u32> {
    sino(text, |c| match c {
        '百' => Some(Unit::Ten(100)),
        '十' => Some(Unit::Ten(10)),
        '两' if more.contains('两') => Some(Unit::Digit(2)),
        _ if more.contains(c) => Some(Unit::Digit(0)),
        _ => digits
            .chars()
            .position(|d| d == c)
            .and_then(|n| u32::try_from(n).ok())
            .map(Unit::Digit),
    })
}

enum Unit {
    Digit(u32),
    Ten(u32),
}

/// Digits before their tens and hundreds, as Korean, Japanese and Chinese say them: 사십칠,
/// 四十七. A zero after a hundred only holds the place: 一百零三 is 103.
fn sino(text: &str, read: impl Fn(char) -> Option<Unit>) -> Option<u32> {
    let (mut total, mut pending, mut seen) = (0u32, None::<u32>, false);
    for c in text.chars() {
        match read(c)? {
            Unit::Ten(unit) => {
                if total % (unit * 10) >= unit {
                    return None;
                }
                total += pending.take().unwrap_or(1) * unit;
            }
            Unit::Digit(0) if total >= 100 && pending.is_none() => {}
            Unit::Digit(digit) => {
                if pending.is_some() {
                    return None;
                }
                pending = Some(digit);
            }
        }
        seen = true;
    }
    if let Some(ones) = pending {
        if total % 10 != 0 || (ones == 0 && total != 0) {
            return None;
        }
        total += ones;
    }
    seen.then_some(total)
}

fn english(text: &str) -> Option<u32> {
    const ONES: [&str; 20] = [
        "zero",
        "one",
        "two",
        "three",
        "four",
        "five",
        "six",
        "seven",
        "eight",
        "nine",
        "ten",
        "eleven",
        "twelve",
        "thirteen",
        "fourteen",
        "fifteen",
        "sixteen",
        "seventeen",
        "eighteen",
        "nineteen",
    ];
    const TENS: [&str; 8] = [
        "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety",
    ];
    let ones = |word: &str| ONES.iter().position(|w| *w == word).map(|n| n as u32);
    let below_hundred = |word: &str| -> Option<u32> {
        if let Some(n) = ones(word) {
            return Some(n);
        }
        TENS.iter().enumerate().find_map(|(i, tens)| {
            let rest = word.strip_prefix(tens)?;
            let tens = (i as u32 + 2) * 10;
            if rest.is_empty() {
                return Some(tens);
            }
            ones(rest).filter(|n| (1..=9).contains(n)).map(|n| tens + n)
        })
    };
    match text.split_once("hundred") {
        Some((hundreds, rest)) => {
            let hundreds = ones(hundreds).filter(|n| (1..=9).contains(n))? * 100;
            let rest = rest.strip_prefix("and").unwrap_or(rest);
            if rest.is_empty() {
                Some(hundreds)
            } else {
                below_hundred(rest).map(|n| hundreds + n)
            }
        }
        None => below_hundred(text),
    }
}

/// A language whose numbers are easier to write than to read: every spelling of 0 to 999
/// (squeezed, without hyphens) is written once, and `text` looked up among them.
fn spelled(
    text: &str,
    table: &'static OnceLock<HashMap<String, u32>>,
    spell: fn(usize) -> Vec<String>,
) -> Option<u32> {
    table
        .get_or_init(|| {
            (0..=999u32)
                .flat_map(|n| {
                    spell(n.try_into().unwrap_or_default())
                        .into_iter()
                        .map(move |said| (said, n))
                })
                .collect()
        })
        .get(text)
        .copied()
}

/// French spellings of `n`, with the Belgian and Swiss septante, huitante and nonante.
fn french(n: usize) -> Vec<String> {
    const ONES: [&str; 17] = [
        "zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix",
        "onze", "douze", "treize", "quatorze", "quinze", "seize",
    ];
    const TENS: [&str; 10] = [
        "",
        "",
        "vingt",
        "trente",
        "quarante",
        "cinquante",
        "soixante",
        "septante",
        "huitante",
        "nonante",
    ];
    let small = |n: usize| match n {
        0..=16 => ONES[n].to_owned(),
        _ => format!("dix{}", ONES[n - 10]),
    };
    // Twenty to sixty-nine, and the Belgian and Swiss tens: "et un" after the tens.
    let tens = |tens: &str, ones: usize| match ones {
        0 => tens.to_owned(),
        1 => format!("{tens}etun"),
        _ => format!("{tens}{}", small(ones)),
    };
    let below_hundred = |n: usize| -> Vec<String> {
        let mut out = match n {
            0..=19 => vec![small(n)],
            70 => vec!["soixantedix".to_owned()],
            71 => vec!["soixanteetonze".to_owned()],
            72..=79 => vec![format!("soixante{}", small(n - 60))],
            80 => vec!["quatrevingts".to_owned(), "quatrevingt".to_owned()],
            81..=99 => vec![format!("quatrevingt{}", small(n - 80))],
            _ => vec![tens(TENS[n / 10], n % 10)],
        };
        if n >= 70 {
            out.push(tens(TENS[n / 10], n % 10));
        }
        out
    };
    if n == 1 {
        return vec!["un".into(), "une".into()];
    }
    if n < 100 {
        return below_hundred(n);
    }
    let (hundreds, rest) = (n / 100, n % 100);
    let head = match hundreds {
        1 => "cent".to_owned(),
        h => format!("{}cent", ONES[h]),
    };
    if rest == 0 {
        return if hundreds == 1 {
            vec![head]
        } else {
            vec![format!("{head}s"), head]
        };
    }
    below_hundred(rest)
        .into_iter()
        .map(|rest| format!("{head}{rest}"))
        .collect()
}

/// German spellings of `n`: ein- and eins, zwei and zwo, hundert and einhundert.
fn german(n: usize) -> Vec<String> {
    const ONES: [&str; 20] = [
        "null",
        "eins",
        "zwei",
        "drei",
        "vier",
        "fünf",
        "sechs",
        "sieben",
        "acht",
        "neun",
        "zehn",
        "elf",
        "zwölf",
        "dreizehn",
        "vierzehn",
        "fünfzehn",
        "sechzehn",
        "siebzehn",
        "achtzehn",
        "neunzehn",
    ];
    const TENS: [&str; 10] = [
        "", "", "zwanzig", "dreissig", "vierzig", "fünfzig", "sechzig", "siebzig", "achtzig",
        "neunzig",
    ];
    let below_hundred = |n: usize| -> Vec<String> {
        let mut out = match n {
            0..=19 => vec![ONES[n].to_owned()],
            _ if n.is_multiple_of(10) => vec![TENS[n / 10].to_owned()],
            _ => {
                let ones = if n % 10 == 1 { "ein" } else { ONES[n % 10] };
                vec![format!("{ones}und{}", TENS[n / 10])]
            }
        };
        let zwo: Vec<String> = out
            .iter()
            .filter(|said| said.starts_with("zwei"))
            .map(|said| said.replacen("zwei", "zwo", 1))
            .collect();
        out.extend(zwo);
        out
    };
    if n < 100 {
        let mut out = below_hundred(n);
        if n == 1 {
            out.push("ein".into());
        }
        return out;
    }
    let (hundreds, rest) = (n / 100, n % 100);
    let heads = match hundreds {
        1 => vec!["hundert".to_owned(), "einhundert".to_owned()],
        h => below_hundred(h)
            .into_iter()
            .map(|said| format!("{said}hundert"))
            .collect(),
    };
    let rests = if rest == 0 {
        vec![String::new()]
    } else {
        below_hundred(rest)
    };
    heads
        .iter()
        .flat_map(|head| rests.iter().map(move |rest| format!("{head}{rest}")))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn digits_and_korean() {
        assert_eq!(number("12", Lang::Ko), Some(12));
        assert_eq!(number("십사", Lang::Ko), Some(14));
        assert_eq!(number("일", Lang::Ko), Some(1));
        assert_eq!(number("백", Lang::Ko), Some(100));
        assert_eq!(number("세", Lang::Ko), Some(3));
        assert_eq!(number("열", Lang::Ko), Some(10));
        assert_eq!(number("１４", Lang::Ja), Some(14));
    }

    #[test]
    fn characters_and_words() {
        assert_eq!(number("百十四", Lang::Ja), Some(114));
        assert_eq!(number("两百", Lang::Zh), Some(200));
        assert_eq!(number("一百一十四", Lang::Zh), Some(114));
        assert_eq!(number("forty seven", Lang::En), Some(47));
        assert_eq!(number("vingt et un", Lang::Fr), Some(21));
        assert_eq!(number("soixante-et-onze", Lang::Fr), Some(71));
        assert_eq!(number("quatre-vingts", Lang::Fr), Some(80));
        assert_eq!(number("quatre-vingt-un", Lang::Fr), Some(81));
        assert_eq!(number("nonante-neuf", Lang::Fr), Some(99));
        assert_eq!(number("deux cents", Lang::Fr), Some(200));
        assert_eq!(number("cent un", Lang::Fr), Some(101));
        assert_eq!(number("einundzwanzig", Lang::De), Some(21));
        assert_eq!(number("dreißig", Lang::De), Some(30));
        assert_eq!(number("zwoundvierzig", Lang::De), Some(42));
        assert_eq!(number("einhundertelf", Lang::De), Some(111));
        assert_eq!(number("ein", Lang::De), Some(1));
    }

    #[test]
    fn other_words_are_no_number() {
        assert_eq!(number("슬랙", Lang::Ko), None);
        assert_eq!(number("십십", Lang::Ko), None);
        assert_eq!(number("일이", Lang::Ko), None);
        assert_eq!(number("slack", Lang::En), None);
        assert_eq!(number("1000", Lang::En), None);
        assert_eq!(number("", Lang::Ko), None);
        assert_eq!(number("十十", Lang::Ja), None);
        assert_eq!(number("送信", Lang::Ja), None);
        assert_eq!(number("encore", Lang::Fr), None);
        assert_eq!(number("lauter", Lang::De), None);
    }
}
