//! Numbers in the languages that set their words apart: English, French and German.

use std::collections::HashMap;

use super::{Digits, Number, words};
use crate::script::Tongue;

/// The most words of a number under a hundred: "quatre-vingt-dix-sept".
const LONGEST: usize = 4;
/// Marks that join two words.
const JOINS: &str = "-'’‐‑";
/// What stands between a hundred and the rest.
const AND: [&str; 3] = ["and", "et", "und"];

/// A word of a text: a number in digits, letters, or a mark, which nothing goes on over.
enum Word {
    Digits(Digits),
    Letters(String),
    Mark,
}

pub(super) fn read(text: &str, tongue: Tongue, said: bool) -> Vec<Number> {
    let reader = Reader {
        words: words_of(text, tongue),
        small: match said {
            true => words::small(tongue),
            false => HashMap::new(),
        },
        tongue,
        said,
    };
    let mut found = Vec::new();
    let mut at = 0;
    while at < reader.words.len() {
        let (numbers, words) = reader.number(at).unwrap_or_default();
        found.extend(numbers);
        at += words.max(1);
    }
    found
}

fn words_of(text: &str, tongue: Tongue) -> Vec<Word> {
    let mut text = text.to_lowercase();
    if tongue == Tongue::German {
        // "zweihundertsechs".
        for unit in ["hundert", "tausend"] {
            text = text.replace(unit, &format!(" {unit} "));
        }
    }
    let mut words = Vec::new();
    let mut rest = text.as_str();
    while let Some(c) = rest.chars().next() {
        let length = if let Some(digits) = Digits::of(rest) {
            let length = digits.length;
            words.push(Word::Digits(digits));
            length
        } else if c.is_alphabetic() {
            let end = rest.find(|c: char| !c.is_alphabetic());
            let word = &rest[..end.unwrap_or(rest.len())];
            words.push(Word::Letters(word.to_owned()));
            word.len()
        } else {
            if !c.is_whitespace() && !JOINS.contains(c) {
                words.push(Word::Mark);
            }
            c.len_utf8()
        };
        rest = &rest[length..];
    }
    words
}

/// The numbers some words may be, and how many words they are.
type Read = (Vec<Number>, usize);

struct Reader {
    words: Vec<Word>,
    /// How the numbers under a hundred are said; none where those in words do not count.
    small: HashMap<String, u64>,
    tongue: Tongue,
    said: bool,
}

impl Reader {
    fn number(&self, at: usize) -> Option<Read> {
        if let Some(Word::Digits(digits)) = self.words.get(at)
            && digits.whole().is_none()
        {
            return Some((digits.numbers(self.said), 1));
        }
        self.before_the_hour(at)
            .or_else(|| self.pair(at))
            .or_else(|| {
                let (of, words) = self.amount(at)?;
                let time = self.after_the_hour(at + words, of);
                let (number, more) = time.unwrap_or((Number::sure(of.to_string()), 0));
                Some((vec![number], words + more))
            })
    }

    fn letters(&self, at: usize) -> Option<&str> {
        match self.words.get(at)? {
            Word::Letters(word) => Some(word),
            _ => None,
        }
    }

    fn is(&self, at: usize, words: &[&str]) -> bool {
        self.letters(at).is_some_and(|word| words.contains(&word))
    }

    /// A number under a hundred in words, and how many they are.
    fn small(&self, at: usize) -> Option<(u64, usize)> {
        (1..=LONGEST).rev().find_map(|words| {
            let of: Option<Vec<&str>> = (at..at + words).map(|at| self.letters(at)).collect();
            Some((*self.small.get(&of?.join(" "))?, words))
        })
    }

    /// A number in digits or in words with its hundreds and thousands.
    fn amount(&self, at: usize) -> Option<(u64, usize)> {
        let (mut all, mut part, mut open) = (0_u64, 0_u64, true);
        let mut end = at;
        loop {
            let from = end + usize::from(end > at && open && self.is(end, &AND));
            let one = match self.words.get(from) {
                Some(Word::Digits(digits)) if end == at => digits.whole().map(|of| (of, 1)),
                _ => self.small(from),
            };
            if let Some((of, words)) = one.filter(|_| open) {
                (part, end, open) = (part.saturating_add(of), from + words, false);
                continue;
            }
            // A note's "million" is none by itself.
            let unit = self.letters(end).filter(|_| self.said || end > at);
            let Some(unit) = unit.and_then(|word| words::unit(word, self.tongue)) else {
                break;
            };
            let times = part.max(1).saturating_mul(unit);
            if unit < 1000 {
                part = times;
            } else {
                (all, part) = (all.saturating_add(times), 0);
            }
            (end, open) = (end + 1, true);
        }
        (end > at).then_some((all.saturating_add(part), end - at))
    }

    /// "Six thirty" and "nineteen eighty-four".
    fn pair(&self, at: usize) -> Option<Read> {
        let (one, words) = self.small(at).filter(|_| self.tongue == Tongue::Latin)?;
        let (other, more) = self.small(at + words)?;
        let number = match (one, other) {
            (1..=12, 10..=59) => Number::time(one, other, true),
            (13..=20, 10..) => Number::sure((one * 100 + other).to_string()),
            _ => return None,
        };
        Some((vec![number], words + more))
    }

    /// "Half past six", "quarter to six", "zehn nach sechs" and "halb sieben".
    fn before_the_hour(&self, at: usize) -> Option<Read> {
        let german = self.tongue == Tongue::German;
        if self.tongue == Tongue::French {
            return None;
        }
        let half = ["half", "halb"];
        if self.is(at, &half) {
            let past = usize::from(self.is(at + 1, &["past"]));
            let (hour, words) = self.hour(at + 1 + past)?;
            let hour = if german { before(hour) } else { hour };
            return Some((vec![Number::time(hour, 30, true)], 1 + past + words));
        }
        let (minutes, words) = match self.is(at, &["quarter", "viertel"]) {
            true => (15, 1),
            // "Two after eight" is no time of day.
            false => self
                .amount(at)
                .filter(|(of, _)| (5..60).contains(of) && of % 5 == 0)?,
        };
        let mut then = at + words;
        then += usize::from(self.is(then, &["minutes", "minuten"]));
        let after = self.is(
            then,
            if german {
                &["nach"]
            } else {
                &["past", "after"]
            },
        );
        let to = self.is(then, if german { &["vor"] } else { &["to", "before"] });
        // "I work ten to six" is no ten minutes, so of a line it is either, and of a note this.
        let either = to && !german && !self.is(at, &["quarter"]);
        if (!after && !to) || (either && !self.said) {
            return None;
        }
        let (hour, more) = self.hour(then + 1)?;
        let words = then + 1 + more - at;
        if after {
            return Some((vec![Number::time(hour, minutes, true)], words));
        }
        let mut found = vec![Number::time(before(hour), 60 - minutes, true)];
        if either {
            found.extend([minutes, hour].map(|of| Number::sure(of.to_string())));
        }
        Some((found, words))
    }

    fn hour(&self, at: usize) -> Option<(u64, usize)> {
        self.amount(at).filter(|(hour, _)| (1..=24).contains(hour))
    }

    /// `hour` as a time where the words at `at` say that it is one, and how many those are.
    fn after_the_hour(&self, at: usize, hour: u64) -> Option<(Number, usize)> {
        let marks: &[&str] = match self.tongue {
            Tongue::French => &["h", "heure", "heures"],
            Tongue::German => &["uhr"],
            _ => return None,
        };
        if hour > 24 || !self.is(at, marks) {
            return None;
        }
        let then = at + 1;
        // "6 h 05", "six heures dix", and not "à six heures deux amis".
        let minutes = |at| match self.words.get(at)? {
            Word::Digits(digits) => (digits.length == 2).then(|| digits.whole()).flatten(),
            _ => self.small(at).map(|(of, _)| of).filter(|of| of % 5 == 0),
        };
        let minutes = |at| {
            let words = self.small(at).map_or(1, |(_, words)| words);
            Some((minutes(at).filter(|minutes| *minutes < 60)?, words))
        };
        if self.is(then, &["et"]) && self.is(then + 1, &["demie", "demi"]) {
            return Some((Number::time(hour, 30, true), 3));
        }
        if self.is(then, &["et"]) && self.is(then + 1, &["quart"]) {
            return Some((Number::time(hour, 15, true), 3));
        }
        if self.is(then, &["moins"]) {
            let (less, words) = match self.is(then + 1, &["le"]) && self.is(then + 2, &["quart"]) {
                true => (15, 2),
                false => minutes(then + 1).filter(|(less, _)| *less > 0)?,
            };
            return Some((Number::time(before(hour), 60 - less, true), 2 + words));
        }
        let (minutes, words) = minutes(then).unwrap_or_default();
        Some((Number::time(hour, minutes, true), 1 + words))
    }
}

/// The hour before `hour`.
fn before(hour: u64) -> u64 {
    if hour <= 1 { 12 } else { hour - 1 }
}
