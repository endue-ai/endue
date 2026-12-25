//! The numbers of a note stand in the line it is of: in digits, or as the person said them. A model writes
//! "9시" of "아홉 시", "50만 원" of "오십만 원" and "6:30" of "half past six". Each number is read whole, so
//! that no part of one passes for another: "8:00" is not in "8:15", nor "5명" in "백오 명".
//!
//! `letters.rs` reads the scripts that write a number with what it counts, `latin.rs` those that set
//! their words apart, and `words.rs` has the words of the desk's six languages.

mod latin;
mod letters;
mod words;

use crate::script::Tongue;

/// What an hour that has no minutes counts, whichever word says so: "여섯 시" is "6:00".
const HOUR: char = ':';

/// Whether each number in the digits of `fact` stands in `line`.
pub(crate) fn stand(line: &str, fact: &str) -> bool {
    let tongue = Tongue::of(line);
    let said = read(line, tongue, true);
    let told = read(fact, tongue, false);
    told.iter().all(|n| said.iter().any(|said| said.is(n)))
}

/// The numbers of `text`, where it is `said` by the person those in words too.
fn read(text: &str, tongue: Tongue, said: bool) -> Vec<Number> {
    match tongue {
        Tongue::Korean | Tongue::Japanese | Tongue::Chinese => letters::read(text, tongue, said),
        Tongue::French | Tongue::German | Tongue::Latin => latin::read(text, tongue, said),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Number {
    /// Its digits without a nought before them, "6:30" for a time with minutes and "3.5" for a part.
    of: String,
    /// The first letter of what there are so many of, or `HOUR`.
    counts: Option<char>,
    /// It is a number whatever comes after it. The letters of a small one stand in other words too: "이"
    /// is a two in "이 층" and none in "이 집".
    sure: bool,
    /// What it may be as well in a note: "6.30" is a price or a time.
    or: Option<String>,
}

impl Number {
    fn sure(of: String) -> Self {
        Self {
            of,
            counts: None,
            sure: true,
            or: None,
        }
    }

    /// `of`, by what it `counts`.
    fn counting(of: u64, counts: char, sure: bool) -> Self {
        Self {
            counts: Some(counts),
            sure,
            ..Self::sure(of.to_string())
        }
    }

    /// The time `hour`, with its minutes where it has any.
    fn time(hour: u64, minutes: u64, sure: bool) -> Self {
        match minutes {
            0 => Self::counting(hour, HOUR, sure),
            _ => Self::sure(format!("{hour}:{minutes:02}")),
        }
    }

    /// Whether this one, of the line, is `told` in the note.
    fn is(&self, told: &Self) -> bool {
        let counts = self.sure || self.counts == told.counts;
        (self.of == told.of && counts) || told.or.as_ref() == Some(&self.of)
    }
}

/// A number in digits as a text begins with it.
#[derive(Debug, PartialEq, Eq)]
struct Digits {
    of: String,
    /// The digits after a point or a comma, or the minutes after a colon.
    part: Option<(char, String)>,
    /// How long it is in the text.
    length: usize,
}

impl Digits {
    /// "1,200" and "1.200" are one number, "3.5" has a part, and "6:30" is a time.
    fn of(text: &str) -> Option<Self> {
        let run = |from: usize| {
            let rest = text.get(from..).unwrap_or_default();
            let end = rest.find(|c: char| !c.is_ascii_digit());
            &rest[..end.unwrap_or(rest.len())]
        };
        let first = run(0);
        let mut of = first.to_owned();
        let mut length = first.len();
        if first.is_empty() {
            return None;
        }
        let mark = |at: usize| text[at..].chars().next().filter(|c| ",.:：".contains(*c));
        while first.len() <= 3
            && let Some(mark) = mark(length).filter(|mark| ",.".contains(*mark))
            && let thousand = run(length + mark.len_utf8())
            && thousand.len() == 3
        {
            of.push_str(thousand);
            length += mark.len_utf8() + thousand.len();
        }
        let part = mark(length).and_then(|mark| {
            let part = run(length + mark.len_utf8());
            let minutes = part.len() == 2 && part < "60";
            let is = if ",.".contains(mark) {
                !part.is_empty()
            } else {
                minutes
            };
            is.then(|| (mark, part.to_owned()))
        });
        if let Some((mark, part)) = &part {
            length += mark.len_utf8() + part.len();
        }
        let of = match of.trim_start_matches('0') {
            "" => "0".to_owned(),
            of => of.to_owned(),
        };
        Some(Self { of, part, length })
    }

    /// Whether it is a number to go on from, as "50" in "50만".
    fn whole(&self) -> Option<u64> {
        self.of.parse().ok().filter(|_| self.part.is_none())
    }

    /// What it is, as it is `said` in a line or told in a note: "6.30" may be a time, a price or a day and a
    /// month, so of a line each of them is.
    fn numbers(&self, said: bool) -> Vec<Number> {
        let Some((mark, part)) = &self.part else {
            return vec![Number::sure(self.of.clone())];
        };
        let minutes = part.parse().unwrap_or_default();
        let hour = self.of.parse().unwrap_or_default();
        let time = Number::time(hour, minutes, true);
        if !",.".contains(*mark) {
            return vec![time];
        }
        let less = match part.trim_end_matches('0') {
            "" => self.of.clone(),
            part => format!("{}.{part}", self.of),
        };
        let time = (part.len() == 2 && minutes < 60).then_some(time);
        if !said {
            let or = time.map(|time| time.of);
            return vec![Number {
                or,
                ..Number::sure(less)
            }];
        }
        let parts = [&self.of, part.trim_start_matches('0')].map(|of| Number::sure(of.to_owned()));
        let mut all = vec![Number::sure(less)];
        all.extend(parts);
        all.extend(time);
        all
    }
}

#[cfg(test)]
mod tests;
