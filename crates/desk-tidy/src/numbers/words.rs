//! How English, French and German say the numbers under a hundred, and the units of the larger ones.

use std::collections::HashMap;

use crate::script::Tongue;

const ENGLISH: [&str; 19] = [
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
const ENGLISH_TENS: [&str; 8] = [
    "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety",
];
const FRENCH: [&str; 19] = [
    "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze",
    "treize", "quatorze", "quinze", "seize", "dix sept", "dix huit", "dix neuf",
];
const FRENCH_TENS: [&str; 8] = [
    "vingt",
    "trente",
    "quarante",
    "cinquante",
    "soixante",
    "soixante",
    "quatre vingt",
    "quatre vingt",
];
const GERMAN: [&str; 19] = [
    "ein",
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
const GERMAN_TENS: [&str; 8] = [
    "zwanzig", "dreißig", "vierzig", "fünfzig", "sechzig", "siebzig", "achtzig", "neunzig",
];

const MILLION: u64 = 1_000_000;
const ENGLISH_UNITS: [(&str, u64); 5] = [
    ("dozen", 12),
    ("hundred", 100),
    ("thousand", 1000),
    ("million", MILLION),
    ("billion", 1000 * MILLION),
];
const FRENCH_UNITS: [(&str, u64); 7] = [
    ("cent", 100),
    ("cents", 100),
    ("mille", 1000),
    ("million", MILLION),
    ("millions", MILLION),
    ("milliard", 1000 * MILLION),
    ("milliards", 1000 * MILLION),
];
const GERMAN_UNITS: [(&str, u64); 7] = [
    ("dutzend", 12),
    ("hundert", 100),
    ("tausend", 1000),
    ("million", MILLION),
    ("millionen", MILLION),
    ("milliarde", 1000 * MILLION),
    ("milliarden", 1000 * MILLION),
];

/// Every way `tongue` says a number from 1 to 99, its words with a space between them.
pub(super) fn small(tongue: Tongue) -> HashMap<String, u64> {
    let mut all = HashMap::new();
    for (of, n) in (1..=99).zip(1..) {
        let words = match tongue {
            Tongue::French => french(n),
            Tongue::German => german(n),
            _ => vec![english(n)],
        };
        all.extend(words.into_iter().map(|words| (words, of)));
    }
    all
}

/// How many `word` makes of what stands before it: "two hundred".
pub(super) fn unit(word: &str, tongue: Tongue) -> Option<u64> {
    let units: &[(&str, u64)] = match tongue {
        Tongue::French => &FRENCH_UNITS,
        Tongue::German => &GERMAN_UNITS,
        _ => &ENGLISH_UNITS,
    };
    let unit = units.iter().find(|(unit, _)| *unit == word);
    unit.map(|(_, of)| *of)
}

fn english(n: usize) -> String {
    match (n / 10, n % 10) {
        _ if n < 20 => ENGLISH[n - 1].to_owned(),
        (tens, 0) => ENGLISH_TENS[tens - 2].to_owned(),
        (tens, ones) => format!("{} {}", ENGLISH_TENS[tens - 2], ENGLISH[ones - 1]),
    }
}

/// Seventy and ninety count on to nineteen from the ten before.
fn french(n: usize) -> Vec<String> {
    let (ten, left) = match n {
        1..20 => ("", n),
        70..80 | 90..100 => (FRENCH_TENS[n / 10 - 2], n % 10 + 10),
        _ => (FRENCH_TENS[n / 10 - 2], n % 10),
    };
    let ones: Vec<&str> = match left {
        0 if n == 80 => return vec!["quatre vingts".to_owned()],
        0 => return vec![ten.to_owned()],
        1 => vec!["un", "une"],
        _ => vec![FRENCH[left - 1]],
    };
    let and = if matches!(left, 1 | 11) && (20..80).contains(&n) {
        " et "
    } else {
        " "
    };
    let joined = ones.into_iter().map(|one| match ten {
        "" => one.to_owned(),
        _ => format!("{ten}{and}{one}"),
    });
    joined.collect()
}

fn german(n: usize) -> Vec<String> {
    match (n / 10, n % 10) {
        (0, 1) => ["ein", "eins", "eine", "einen", "einem", "einer"]
            .map(str::to_owned)
            .to_vec(),
        _ if n < 20 => vec![GERMAN[n - 1].to_owned()],
        (tens, 0) => vec![GERMAN_TENS[tens - 2].to_owned()],
        (tens, ones) => vec![format!("{}und{}", GERMAN[ones - 1], GERMAN_TENS[tens - 2])],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_number_is_said_in_its_own_way() {
        for tongue in [Tongue::French, Tongue::German, Tongue::Latin] {
            let small = small(tongue);
            for n in 1..=99 {
                assert!(small.values().any(|of| *of == n), "{tongue:?} {n}");
            }
        }
        let of = |tongue, words: &str| small(tongue).get(words).copied();
        for (n, words) in [
            (80, "quatre vingts"),
            (81, "quatre vingt une"),
            (61, "soixante et un"),
            (71, "soixante et onze"),
            (97, "quatre vingt dix sept"),
        ] {
            assert_eq!(of(Tongue::French, words), Some(n), "{words}");
        }
        assert_eq!(of(Tongue::German, "einundzwanzig"), Some(21));
        assert_eq!(of(Tongue::Latin, "twenty one"), Some(21));
        assert_eq!(unit("cents", Tongue::Latin), None, "fifty cents");
    }
}
