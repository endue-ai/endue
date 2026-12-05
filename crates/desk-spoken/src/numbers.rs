//! Numbers as they are said: digits, Korean (Sino-Korean and the native words up to ten) and
//! English words, from 0 to 999.

use crate::Lang;
use crate::text::squeeze;

/// The number a phrase says, or `None` when it says something else.
pub fn number(text: &str, lang: Lang) -> Option<u32> {
    let text = squeeze(text);
    if text.is_empty() {
        return None;
    }
    if text.chars().all(|c| c.is_ascii_digit()) {
        return text.parse().ok().filter(|n| *n <= 999);
    }
    match lang {
        Lang::Ko => korean(&text),
        Lang::En => english(&text),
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
    let digit = |c: char| {
        "영일이삼사오육칠팔구"
            .chars()
            .position(|d| d == c)
            .map(|n| n as u32)
    };
    let (mut total, mut pending, mut seen) = (0u32, None::<u32>, false);
    for c in text.chars() {
        let unit = match c {
            '백' => Some(100),
            '십' => Some(10),
            _ => None,
        };
        if let Some(unit) = unit {
            if total % (unit * 10) >= unit {
                return None;
            }
            total += pending.take().unwrap_or(1) * unit;
        } else {
            if pending.is_some() {
                return None;
            }
            pending = Some(digit(c)?);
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
    let text = text.replace('-', "");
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
        None => below_hundred(&text),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn digits_and_korean() {
        assert_eq!(number("12", Lang::Ko), Some(12));
        assert_eq!(number("십사", Lang::Ko), Some(14));
        assert_eq!(number("사십칠", Lang::Ko), Some(47));
        assert_eq!(number("일", Lang::Ko), Some(1));
        assert_eq!(number("이백 삼", Lang::Ko), Some(203));
        assert_eq!(number("백", Lang::Ko), Some(100));
        assert_eq!(number("세", Lang::Ko), Some(3));
        assert_eq!(number("열", Lang::Ko), Some(10));
    }

    #[test]
    fn english_words() {
        assert_eq!(number("fourteen", Lang::En), Some(14));
        assert_eq!(number("forty seven", Lang::En), Some(47));
        assert_eq!(number("forty-seven", Lang::En), Some(47));
        assert_eq!(number("two hundred and three", Lang::En), Some(203));
    }

    #[test]
    fn other_words_are_no_number() {
        assert_eq!(number("슬랙", Lang::Ko), None);
        assert_eq!(number("십십", Lang::Ko), None);
        assert_eq!(number("일이", Lang::Ko), None);
        assert_eq!(number("slack", Lang::En), None);
        assert_eq!(number("1000", Lang::En), None);
        assert_eq!(number("", Lang::Ko), None);
    }
}
