//! A line that asks for one small act in everyday words: "새 탭 열어 줘", "크롬에서 뒤로 가", "turn the
//! wifi off" (ADR 0985). How people ask is written down per language in `everyday/ko.txt` and its
//! neighbours. A line is one of those only from end to end, the words around a request aside, so one
//! that says anything more, or that may mean something else, is none.

use std::collections::HashMap;
use std::sync::OnceLock;

use crate::called::app_called;
use crate::soften::{outer, soften};
use crate::text::{between, glued, normalize, rows, squeeze, without_end, without_start};
use crate::within::{app_ref, led, tailed};
use crate::{App, AppRef, Context, Lang, languages, number};

/// A small act a line asks for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Everyday {
    /// The act, by the key of its row in desk-intent's catalogue, `computer.tab.new`, or by that of the
    /// desk's own (ADR 0999), `desk.windows.tidy`.
    pub act: &'static str,
    /// On or off, for an act that is one of the two.
    pub on: Option<bool>,
    /// The number said, or the one the words stand for: "볼륨 최대로" is 100. For
    /// `computer.window.close`, how many windows the app may have: "크롬 닫아" is one window's.
    pub number: Option<u32>,
    /// The app the line says it is in, one of those its reader was told of; none is the one in front.
    pub app: Option<AppRef>,
    /// The line says that an app is meant ("음악 앱 꺼 줘", "사진에서 뒤로 가"): alone, the name of
    /// some may be the thing they are named after.
    pub plainly: bool,
    /// The language it was said in.
    pub lang: Lang,
}

/// The highest number an act takes: a volume and a brightness are in percent.
const MOST: u32 = 100;
/// Begins the acts of a window's, which a line may say the app of: "크롬에서 뒤로 가".
const COMPUTER: &str = "computer.";

/// The small act `line` asks for and nothing else, `desk` being the language the desk speaks.
/// `context` lists the apps it may say it is in.
pub fn everyday(line: &str, desk: Lang, context: &Context) -> Option<Everyday> {
    let langs = languages(line, desk).iter();
    langs.filter_map(|lang| read(line, *lang, context)).next()
}

/// `line` as it was said, then with one more of the words around its request gone each time. None for
/// one that only asks about it: "음소거?" does, and "음소거 해 줄래?" asks for it.
pub(crate) fn forms(line: &str, lang: Lang) -> Option<Vec<String>> {
    let (said, asked) = barer(line, lang);
    (asked || !line.trim_end().ends_with(['?', '？'])).then_some(said)
}

/// `line` as it was said, then with one more of the words around its request gone each time; and whether
/// it has one that says so, as "줘" does.
pub(crate) fn barer(line: &str, lang: Lang) -> (Vec<String>, bool) {
    let table = table(lang);
    let mut asked = false;
    let mut said = vec![line.to_owned()];
    while let Some(last) = said.last() {
        let soft = soften(last, lang);
        asked |= soft.is_some();
        match soft.or_else(|| table.barer(last, lang)) {
            Some(barer) => said.push(barer),
            None => break,
        }
    }
    (said, asked)
}

/// `line` without the words around its request at its two ends, then with one more of them there each
/// time, up to `line` itself: what stands inside may be what it asks for.
pub(crate) fn edges(line: &str, lang: Lang) -> Vec<String> {
    let before = &table(lang).before;
    let mut said = vec![line];
    while let Some(less) = said.last().and_then(|last| outer(last, lang, before)) {
        said.push(less);
    }
    said.into_iter().rev().map(str::to_owned).collect()
}

fn read(line: &str, lang: Lang, context: &Context) -> Option<Everyday> {
    let table = table(lang);
    let said = forms(line, lang)?;
    let whole = said
        .iter()
        .find_map(|said| table.whole(said, lang, context));
    // A name is read last, and with as few words around it as can be: "에리스, 크롬 닫아" is no
    // "에리스, 크롬" to close.
    let mut barest = said.iter().rev();
    whole.or_else(|| barest.find_map(|said| table.filled(said, lang, context)))
}

/// An act, as a table's line begins with it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Act {
    key: &'static str,
    on: Option<bool>,
    number: Option<u32>,
}

impl Act {
    /// `system.lock`, `system.wifi on` or `system.volume.set 100`.
    fn read(said: &'static str) -> Self {
        let (key, with) = said.split_once(' ').unwrap_or((said, ""));
        let on = match with {
            "on" => Some(true),
            "off" => Some(false),
            _ => None,
        };
        let number = with.parse().ok();
        Self { key, on, number }
    }

    /// Asked for in `lang`, of the app in front.
    fn said(self, lang: Lang) -> Everyday {
        Everyday {
            act: self.key,
            on: self.on,
            number: self.number,
            app: None,
            plainly: false,
            lang,
        }
    }
}

/// A way to ask with a name or a number in it, and what stands before and after that.
struct Slot {
    act: Act,
    before: String,
    after: String,
    number: bool,
}

impl Slot {
    /// What `text` has in the slot, if the rest of it is this way to ask.
    fn inner<'a>(&self, text: &'a str, lang: Lang) -> Option<&'a str> {
        // "30%" is two words nobody writes apart.
        between(text, &self.before, &self.after, self.number || glued(lang))
    }

    /// The act with `inner` said in the slot: a number it takes, or the name of an app of `context`.
    fn filled(&self, inner: &str, lang: Lang, context: &Context) -> Option<Everyday> {
        let said = self.act.said(lang);
        if self.number {
            let number = Some(number(inner, lang).filter(|n| *n <= MOST)?);
            return Some(Everyday { number, ..said });
        }
        let called = app_called(inner, lang);
        Some(Everyday {
            app: Some(app_ref(one(&called.names, context)?)),
            plainly: called.app,
            ..said
        })
    }
}

/// The letters a text begins and ends with; none where a name or a number stands there.
type Ends = [Option<char>; 2];

/// How one language asks, each way written out in full.
#[derive(Default)]
struct Table {
    /// Whole lines, without their spaces.
    lines: HashMap<String, Act>,
    /// The ways with a slot in them, by how they begin and end: there are thousands.
    slots: HashMap<Ends, Vec<Slot>>,
    /// Words that say nothing before a request, after it, and anywhere in it; the longest first.
    before: Vec<&'static str>,
    after: Vec<&'static str>,
    drop: Vec<&'static str>,
}

impl Table {
    fn read(written: &'static str) -> Self {
        let mut table = Self::default();
        for line in rows(written) {
            let (act, ways) = line.split_once(" | ").unwrap_or((line, ""));
            let list = match act {
                "before" => &mut table.before,
                "after" => &mut table.after,
                "drop" => &mut table.drop,
                _ => {
                    let act = Act::read(act);
                    ways_of(ways).iter().for_each(|way| table.add(act, way));
                    continue;
                }
            };
            list.extend(ways.split(", ").map(str::trim));
            list.sort_by_key(|word| std::cmp::Reverse(word.len()));
        }
        table
    }

    fn add(&mut self, act: Act, way: &str) {
        let name = way.split_once("{}").map(|around| (around, false));
        let slot = name.or_else(|| way.split_once("{n}").map(|around| (around, true)));
        match slot {
            Some(((before, after), number)) => {
                let (before, after) = (normalize(before), normalize(after));
                let ends = [before.chars().next(), after.chars().next_back()];
                self.slots.entry(ends).or_default().push(Slot {
                    act,
                    before,
                    after,
                    number,
                });
            }
            None => {
                self.lines.insert(squeeze(&normalize(way)), act);
            }
        }
    }

    /// What `text` asks for as it stands, with no name in its words but the app it may say it is in.
    fn whole(&self, text: &str, lang: Lang, context: &Context) -> Option<Everyday> {
        let whole = |text: &str| self.lines.get(&squeeze(&normalize(text))).copied();
        if let Some(act) = whole(text) {
            return Some(act.said(lang));
        }
        let (app, rest) = led(text, lang, context).or_else(|| tailed(text, lang, context))?;
        // What the whole computer does is in no app.
        let act = whole(rest).filter(|act| act.key.starts_with(COMPUTER))?;
        Some(Everyday {
            app: Some(app),
            plainly: true,
            ..act.said(lang)
        })
    }

    /// What `text` asks for with a name or a number in its words: the most of it in the words, and
    /// the least in the slot.
    fn filled(&self, text: &str, lang: Lang, context: &Context) -> Option<Everyday> {
        let said = normalize(text);
        let (first, last) = (said.chars().next()?, said.chars().next_back()?);
        let ends = [Some(first), None].map(|first| [[first, Some(last)], [first, None]]);
        let slots = ends
            .iter()
            .flatten()
            .filter_map(|ends| self.slots.get(ends));
        let mut fits: Vec<(&str, &Slot)> = slots
            .flatten()
            .filter_map(|slot| Some((slot.inner(text, lang)?, slot)))
            .collect();
        fits.sort_by_key(|(inner, _)| inner.len());
        fits.into_iter()
            .find_map(|(inner, slot)| slot.filled(inner, lang, context))
    }

    /// `text` with one more of the words that say nothing gone.
    fn barer(&self, text: &str, lang: Lang) -> Option<String> {
        let words = text.split_whitespace();
        let kept: Vec<&str> = words
            .filter(|word| !self.drop.contains(&normalize(word).as_str()))
            .collect();
        let kept = kept.join(" ");
        let glued = glued(lang);
        let less = if squeeze(&kept) != squeeze(text) {
            Some(kept.as_str())
        } else {
            let mut before = self.before.iter();
            let start = before.find_map(|word| without_start(text, word, glued));
            let mut after = self.after.iter();
            start.or_else(|| after.find_map(|word| without_end(text, word, glued)))
        };
        less.filter(|less| !normalize(less).is_empty())
            .map(str::to_owned)
    }
}

/// The one app of `context` that goes by the first of `names` any goes by.
fn one<'a>(names: &[String], context: &'a Context) -> Option<&'a App> {
    let by = |name: &String| -> Option<Vec<&'a App>> {
        let found = context.apps.iter().filter(|app| app.goes_by(name));
        Some(found.collect()).filter(|found: &Vec<_>| !found.is_empty())
    };
    match names.iter().find_map(by)?.as_slice() {
        [app] => Some(*app),
        _ => None,
    }
}

/// Each way `pattern` stands for: one choice out of every `(a|b)` in it.
pub(crate) fn ways_of(pattern: &str) -> Vec<String> {
    let Some((head, rest)) = pattern.split_once('(') else {
        return vec![pattern.to_owned()];
    };
    let (choices, rest) = rest.split_once(')').unwrap_or((rest, ""));
    let tails = ways_of(rest);
    let one = |choice: &str| -> Vec<String> {
        let whole = tails.iter().map(|tail| format!("{head}{choice}{tail}"));
        whole.collect()
    };
    choices.split('|').flat_map(one).collect()
}

fn table(lang: Lang) -> &'static Table {
    static KO: OnceLock<Table> = OnceLock::new();
    static EN: OnceLock<Table> = OnceLock::new();
    static JA: OnceLock<Table> = OnceLock::new();
    static ZH: OnceLock<Table> = OnceLock::new();
    static FR: OnceLock<Table> = OnceLock::new();
    static DE: OnceLock<Table> = OnceLock::new();
    let (table, written) = match lang {
        Lang::Ko => (&KO, include_str!("everyday/ko.txt")),
        Lang::En => (&EN, include_str!("everyday/en.txt")),
        Lang::Ja => (&JA, include_str!("everyday/ja.txt")),
        Lang::Zh => (&ZH, include_str!("everyday/zh.txt")),
        Lang::Fr => (&FR, include_str!("everyday/fr.txt")),
        Lang::De => (&DE, include_str!("everyday/de.txt")),
    };
    table.get_or_init(|| Table::read(written))
}

#[cfg(test)]
mod agents;
#[cfg(test)]
mod named;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod windows;
