//! A line that asks for the weather and nothing else (ADR 1002): "오늘 날씨 알려 줘", "부산 주말 날씨
//! 어때?", "what's the weather like in Paris tomorrow?". How people ask is written down per language in
//! `weather/ko.txt` and its neighbours. A line is one only if it is made of those words and of the name of a
//! town from end to end, in whatever order, so one that asks for more ("우산 가져갈까?") is none.

use std::collections::HashMap;
use std::sync::OnceLock;

use crate::everyday::{barer, ways_of};
use crate::text::{glued, normalize, rows, squeeze, unaccented};
use crate::towns::{Town, key, town};
use crate::{Lang, languages};

/// The most words a line that only asks for the weather has, or characters where its language runs words
/// together; and the most that one word of the table or a town's name has.
const LONG: usize = 60;
const RUN: usize = 24;

/// What a line asks of the weather.
#[derive(Debug, Clone, PartialEq)]
pub struct Weather {
    /// The day it says, or the days, by the word the weather's command takes: `today`, `after-tomorrow`,
    /// `week`, `saturday`.
    pub day: Option<&'static str>,
    /// The place it names.
    pub place: Option<Place>,
    /// It says that the weather is meant. One that does not ("내일은?") may ask for it only after an
    /// answer that told of it.
    pub plain: bool,
    /// The language it was said in.
    pub lang: Lang,
}

/// A place a line names.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Place {
    /// Where the person is: "여기".
    Here,
    /// A town, and its name, which is the one the line has.
    In(&'static Town, &'static str),
}

/// What `line` asks of the weather and nothing else, `desk` being the language the desk speaks.
pub fn weather(line: &str, desk: Lang) -> Option<Weather> {
    let langs = languages(line, desk).iter();
    langs.filter_map(|lang| read(line, *lang)).next()
}

fn read(line: &str, lang: Lang) -> Option<Weather> {
    let (forms, _) = barer(line, lang);
    let said = forms
        .iter()
        .find_map(|form| Reader::of(form, lang)?.read())?;
    Some(Weather {
        day: said.day,
        place: said.place,
        plain: said.weather || said.degrees,
        lang,
    })
}

/// What a word of a table is in a line.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Is {
    /// What the line is about.
    Weather,
    /// It is where the line says a day or a place, too: how warm it is.
    Degrees,
    Day(&'static str),
    Here,
    /// It asks, wherever it stands, and says nothing more.
    Ask,
    /// It does, and a line that goes on from an answer about the weather may have it too.
    And,
    /// It stands behind a day, a place or the weather.
    After,
    /// It stands ahead of a town.
    ToTown,
    /// It stands ahead of a day.
    ToDay,
}

impl Is {
    /// What the words of a line that begins with `kind` are.
    fn read(kind: &'static str) -> Self {
        match kind {
            "weather" => Self::Weather,
            "degrees" => Self::Degrees,
            "here" => Self::Here,
            "ask" => Self::Ask,
            "and" => Self::And,
            "after" => Self::After,
            "ahead of a town" => Self::ToTown,
            "ahead of a day" => Self::ToDay,
            day => Self::Day(day),
        }
    }
}

/// What was read last, by what may follow it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
enum Last {
    #[default]
    Any,
    /// A day, a place or the weather.
    Told,
    ToTown,
    ToDay,
}

/// What a line said so far.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
struct Said {
    weather: bool,
    degrees: bool,
    asks: bool,
    day: Option<&'static str>,
    place: Option<Place>,
    last: Last,
}

impl Said {
    /// With a word that `is` that; none where it cannot stand there, or a line has just one of it.
    fn and(self, is: Is) -> Option<Self> {
        let follows = match self.last {
            Last::Any => is != Is::After,
            Last::Told => true,
            Last::ToTown => false,
            Last::ToDay => matches!(is, Is::Day(_)),
        };
        let last = match is {
            Is::Weather | Is::Degrees | Is::Day(_) | Is::Here | Is::After => Last::Told,
            Is::Ask | Is::And => Last::Any,
            Is::ToTown => Last::ToTown,
            Is::ToDay => Last::ToDay,
        };
        let mut said = Self { last, ..self };
        said.weather |= is == Is::Weather;
        said.degrees |= is == Is::Degrees;
        said.asks |= is == Is::Ask;
        let one = match is {
            Is::Day(day) => said.day.replace(day).is_none_or(|before| before == day),
            Is::Here => {
                let before = said.place.replace(Place::Here);
                before.is_none_or(|before| before == Place::Here)
            }
            _ => true,
        };
        (follows && one).then_some(said)
    }

    /// With the name of a town. Of two, one is a part of the other: "서울 강남", "Shibuya, Tokyo".
    fn at(self, town: &'static Town, name: &'static str) -> Option<Self> {
        let place = match self.place {
            _ if self.last == Last::ToDay => return None,
            None => Place::In(town, name),
            Some(Place::In(before, _)) if town.is_in(before) => Place::In(town, name),
            Some(Place::In(before, its)) if before.is_in(town) => Place::In(before, its),
            Some(_) => return None,
        };
        Some(Self {
            place: Some(place),
            last: Last::Told,
            ..self
        })
    }

    /// Whether a line may end here and ask for the weather. One that does not name it has to say a day or
    /// a place, and asks for no more than that: "부산 알려 줘" may be about the town.
    fn is_whole(&self) -> bool {
        let told = self.day.is_some() || self.place.is_some();
        let asked = self.weather || (told && (self.degrees || !self.asks));
        asked && matches!(self.last, Last::Any | Last::Told)
    }
}

/// Reads one line in one language.
struct Reader {
    lang: Lang,
    words: &'static HashMap<String, Vec<Is>>,
    /// The line's words, or its characters where the language runs words together.
    line: Vec<String>,
    /// From where, and after what, the rest of it says nothing.
    tried: Vec<(usize, Said)>,
}

impl Reader {
    /// None for a line that is too long to only ask for the weather.
    fn of(line: &str, lang: Lang) -> Option<Self> {
        let said = unaccented(&normalize(line));
        let line: Vec<String> = match glued(lang) {
            true => squeeze(&said).chars().map(String::from).collect(),
            false => said.split(' ').map(str::to_owned).collect(),
        };
        (line.len() <= LONG).then(|| Self {
            lang,
            words: words(lang),
            line,
            tried: Vec::new(),
        })
    }

    fn read(mut self) -> Option<Said> {
        self.rest(0, Said::default())
    }

    /// What the line says once the rest of it, from `at`, is read after what it `said`: the longest words
    /// that lead to its end.
    fn rest(&mut self, at: usize, said: Said) -> Option<Said> {
        if at == self.line.len() {
            return said.is_whole().then_some(said);
        }
        if self.tried.contains(&(at, said)) {
            return None;
        }
        let most = self.line.len().min(at + RUN);
        let read = (at + 1..=most).rev().find_map(|end| {
            let run = self.line[at..end].concat();
            let nexts = self.nexts(said, &run);
            nexts.into_iter().find_map(|next| self.rest(end, next))
        });
        if read.is_none() {
            self.tried.push((at, said));
        }
        read
    }

    /// What was `said` with `run` after it, by each thing that may be.
    fn nexts(&self, said: Said, run: &str) -> Vec<Said> {
        let town = town(run, self.lang).and_then(|(town, name)| said.at(town, name));
        let words = self.words.get(run).into_iter().flatten();
        let words = words.filter_map(|is| said.and(*is));
        town.into_iter().chain(words).collect()
    }
}

/// How one language asks: what each word of its table is, by the word's `key`.
fn words(lang: Lang) -> &'static HashMap<String, Vec<Is>> {
    static KO: OnceLock<HashMap<String, Vec<Is>>> = OnceLock::new();
    static EN: OnceLock<HashMap<String, Vec<Is>>> = OnceLock::new();
    static JA: OnceLock<HashMap<String, Vec<Is>>> = OnceLock::new();
    static ZH: OnceLock<HashMap<String, Vec<Is>>> = OnceLock::new();
    static FR: OnceLock<HashMap<String, Vec<Is>>> = OnceLock::new();
    static DE: OnceLock<HashMap<String, Vec<Is>>> = OnceLock::new();
    let (words, written) = match lang {
        Lang::Ko => (&KO, include_str!("weather/ko.txt")),
        Lang::En => (&EN, include_str!("weather/en.txt")),
        Lang::Ja => (&JA, include_str!("weather/ja.txt")),
        Lang::Zh => (&ZH, include_str!("weather/zh.txt")),
        Lang::Fr => (&FR, include_str!("weather/fr.txt")),
        Lang::De => (&DE, include_str!("weather/de.txt")),
    };
    words.get_or_init(|| table(written))
}

fn table(written: &'static str) -> HashMap<String, Vec<Is>> {
    let mut words: HashMap<String, Vec<Is>> = HashMap::new();
    for (kind, ways) in rows(written).filter_map(|row| row.split_once(" | ")) {
        for way in ways.split(", ").flat_map(ways_of) {
            let its = words.entry(key(&way)).or_default();
            if !its.contains(&Is::read(kind)) {
                its.push(Is::read(kind));
            }
        }
    }
    words
}

#[cfg(test)]
mod tests;
