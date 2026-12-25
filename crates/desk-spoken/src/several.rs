//! A line that asks for several things: "크롬 닫고 슬랙 열어 줘", "turn off wifi and bluetooth",
//! "Chromeを閉じてSlackを開いて" (ADR 0992). It is cut where its language joins two requests or two names
//! (`several/cuts.rs`), and each part is read by whoever asks, as a line of its own. What a part leaves
//! out, as "와이파이" does in "와이파이랑 블루투스 꺼 줘", comes from the part beside it. A line is
//! several things only where every part of it is one, so one that asks for anything more is none.

use std::cell::RefCell;
use std::collections::HashMap;

use crate::everyday::{edges, forms};
use crate::grammar::bare;
use crate::text::{normalize, without_start};
use crate::{Lang, languages};

use cuts::{Cut, cuts, first};

mod asked;
mod cuts;
mod run_on;
#[cfg(test)]
mod tests;

/// The most characters of a line that asks for several things, the most places it may be cut at, and
/// the most things it asks for: a longer one is a task.
const LONG: usize = 200;
const CUTS: usize = 6;
const MOST: usize = 5;
/// The most that a part takes from the one beside it: words, or characters where a language puts no
/// spaces between words.
const WORDS: usize = 5;
const LETTERS: usize = 16;
/// The most texts of a line that are read: a request takes some thirty, and talk of many parts hundreds.
const READS: usize = 80;

/// One of the things a line asks for, as its reader is asked about it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Part<'a> {
    /// The words that ask for it, as a line of its own.
    pub text: &'a str,
    /// The language of the line.
    pub lang: Lang,
    /// All of them are its own, none taken from the part beside it.
    pub whole: bool,
}

/// What `line` asks for, in its order, where that is two things or more and nothing besides; `desk` is
/// the language the desk speaks. `read` answers what one part asks for, if it asks for one thing.
/// None where the line may be cut in two ways that ask for different things, and where it asks for the
/// same thing twice.
pub fn several<T: Clone + PartialEq>(
    line: &str,
    desk: Lang,
    read: &dyn Fn(Part<'_>) -> Option<T>,
) -> Option<Vec<T>> {
    if line.chars().nth(LONG).is_some() {
        return None;
    }
    let mut langs = languages(line, desk).iter();
    langs.find_map(|lang| Reader::new(line, *lang, read)?.read())
}

/// The words a part was read by, and what they ask for.
type Said<T> = (String, T);

/// Reads one line in one language.
struct Reader<'a, T> {
    line: String,
    lang: Lang,
    cuts: Vec<Cut>,
    ask: &'a dyn Fn(Part<'_>) -> Option<T>,
    /// What each text asked for, so that none is read twice.
    known: RefCell<HashMap<(String, bool), Option<T>>>,
}

impl<'a, T: Clone + PartialEq> Reader<'a, T> {
    /// None for a line that only asks about something ("크롬 닫고 슬랙 열었어?").
    fn new(line: &str, lang: Lang, ask: &'a dyn Fn(Part<'_>) -> Option<T>) -> Option<Self> {
        forms(line, lang)?;
        let said = bare(edges(line, lang).swap_remove(0));
        let mut first = first(lang).iter();
        let line = first.find_map(|word| without_start(&said, word, lang.unspaced()));
        let line = line.unwrap_or(&said).to_owned();
        let cuts = cuts(&line, lang);
        (1..=CUTS).contains(&cuts.len()).then(|| Self {
            line,
            lang,
            cuts,
            ask,
            known: RefCell::default(),
        })
    }

    /// The line in as few parts as it can be read in.
    fn read(&self) -> Option<Vec<T>> {
        let most = MOST.min(self.cuts.len() + 1);
        let found = (2..=most).map(|parts| self.in_parts(parts));
        let read = found.into_iter().find(|read| *read != Ok(None))?;
        // Where not all of them were, it may ask for something else as well.
        let all_read = self.known.borrow().len() < READS;
        let all = read.ok().flatten()?;
        let twice = |(at, one): (usize, &T)| all[..at].contains(one);
        (all_read && !all.iter().enumerate().any(twice)).then_some(all)
    }

    /// What the line asks for in just as many `parts`; an error where it may be cut into so many in
    /// two ways, and asks for something else in each.
    fn in_parts(&self, parts: usize) -> Result<Option<Vec<T>>, ()> {
        let mut found = None;
        for chosen in 1..1_u32 << self.cuts.len() {
            let at = |(place, cut)| (chosen >> place & 1 == 1).then_some(cut);
            let at: Vec<&Cut> = self.cuts.iter().enumerate().filter_map(at).collect();
            if at.len() + 1 != parts {
                continue;
            }
            // What Korean and Japanese ask for stands at the end, and in the others at the beginning.
            let read = match self.lang {
                Lang::Ko | Lang::Ja => self.backwards(&at),
                _ => self.forwards(&at),
            };
            match (&found, read) {
                (Some(other), Some(read)) if *other != read => return Err(()),
                (None, read) => found = read,
                _ => {}
            }
        }
        Ok(found)
    }

    /// The parts of the line cut `at` these places, the last one read first: each may leave out what
    /// the one after it ends with.
    fn backwards(&self, at: &[&Cut]) -> Option<Vec<T>> {
        let last = at.last()?;
        let mut all = vec![self.whole(&self.line[last.after..])?];
        for (place, cut) in at.iter().enumerate().rev() {
            let from = place.checked_sub(1).map_or(0, |before| at[before].after);
            let ways = cut.asks.iter().filter(|(kept, _)| *kept >= from);
            let mut ways = ways.map(|(kept, end)| format!("{}{end}", &self.line[from..*kept]));
            let own = ways.find_map(|said| self.whole(&said));
            let (after, next) = all.last()?;
            let read = own.or_else(|| {
                let name = self.trimmed(&self.line[from..cut.name.filter(|end| *end > from)?]);
                let mut ends = self.ends(after).into_iter();
                ends.find_map(|end| self.borrowed(&[&name, end], next))
            });
            all.push(read?);
        }
        Some(all.into_iter().rev().map(|(_, asks)| asks).collect())
    }

    /// As `backwards`, the first one read first: each of the others may leave out what the one
    /// before it begins with, and each what a later one ends with ("turn wifi and bluetooth off").
    fn forwards(&self, at: &[&Cut]) -> Option<Vec<T>> {
        let begin = [0].into_iter().chain(at.iter().map(|cut| cut.after));
        let end = at.iter().map(|cut| cut.before).chain([self.line.len()]);
        let own = begin.zip(end).map(|(begin, end)| self.line.get(begin..end));
        let own: Vec<String> = own
            .map(|own| own.map(|own| self.trimmed(own)))
            .collect::<Option<_>>()?;
        let mut all: Vec<Said<T>> = Vec::new();
        for (place, part) in own.iter().enumerate() {
            let starts = all.last().map(|(before, _)| self.starts(before));
            let starts = starts.unwrap_or_default();
            let ends: Vec<&str> = own[place + 1..]
                .iter()
                .flat_map(|own| self.ends(own))
                .collect();
            let near = all.last().map(|(_, asks)| asks);
            let takes = |around: &[&str]| match near {
                Some(near) => self.borrowed(around, near),
                None => self.read_as(self.joined(around), false),
            };
            let read = self
                .whole(part)
                .or_else(|| starts.iter().find_map(|start| takes(&[start, part])))
                .or_else(|| ends.iter().find_map(|end| takes(&[part, end])))
                .or_else(|| {
                    let mut both = starts
                        .iter()
                        .flat_map(|start| ends.iter().map(move |end| (start, end)));
                    both.find_map(|(start, end)| takes(&[start, part, end]))
                });
            all.push(read?);
        }
        Some(all.into_iter().map(|(_, asks)| asks).collect())
    }

    /// `said` without the words around a request at its two ends.
    fn trimmed(&self, said: &str) -> String {
        bare(edges(said, self.lang).swap_remove(0))
    }

    /// What `said` asks for in its own words.
    fn whole(&self, said: &str) -> Option<Said<T>> {
        self.read_as(self.trimmed(said), true)
    }

    /// What the words `around` ask for together, unless it is what the part `near` it does.
    fn borrowed(&self, around: &[&str], near: &T) -> Option<Said<T>> {
        let read = self.read_as(self.joined(around), false);
        read.filter(|(_, asks)| asks != near)
    }

    fn joined(&self, around: &[&str]) -> String {
        around.join(if self.lang.unspaced() { "" } else { " " })
    }

    fn read_as(&self, text: String, whole: bool) -> Option<Said<T>> {
        if normalize(&text).is_empty() {
            return None;
        }
        let key = (text, whole);
        let known = self.known.borrow().get(&key).cloned();
        if let Some(asks) = known {
            return Some((key.0, asks?));
        }
        if self.known.borrow().len() >= READS {
            return None;
        }
        let (text, lang) = (key.0.as_str(), self.lang);
        let asks = (self.ask)(Part { text, lang, whole });
        self.known.borrow_mut().insert(key.clone(), asks.clone());
        Some((key.0, asks?))
    }

    /// What `said` ends with, the most of it first.
    fn ends<'t>(&self, said: &'t str) -> Vec<&'t str> {
        let mut places = self.places(said);
        let most = if self.lang.unspaced() { LETTERS } else { WORDS };
        places.drain(..places.len().saturating_sub(most));
        places
            .into_iter()
            .map(|at| said[at..].trim_start())
            .collect()
    }

    /// What `said` begins with, the most of it first.
    fn starts<'t>(&self, said: &'t str) -> Vec<&'t str> {
        let mut places = self.places(said);
        places.truncate(if self.lang.unspaced() { LETTERS } else { WORDS });
        places
            .into_iter()
            .rev()
            .map(|at| said[..at].trim_end())
            .collect()
    }

    /// Where `said` may be cut in two: between its words, or between any two characters where a
    /// language runs them together, but in no word of Latin letters.
    fn places(&self, said: &str) -> Vec<usize> {
        let latin = |c: char| c.is_ascii_alphanumeric();
        let apart = |(before, after): (char, char)| match self.lang.unspaced() {
            true => !(latin(before) && latin(after)),
            false => after.is_whitespace(),
        };
        let pairs = said.chars().zip(said.char_indices().skip(1));
        let places = pairs.filter_map(|(before, (at, after))| apart((before, after)).then_some(at));
        places.collect()
    }
}
