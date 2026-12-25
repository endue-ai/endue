//! A line that only asks for a web page: "유튜브 열어 줘", "크롬에서 네이버 들어가", "search YouTube for
//! cats" (ADR 0987). The sites it may name are in `sites/known.txt`, and how people ask in
//! `visits/ko.txt` and its neighbours. A line is one of those only from end to end, so one that asks
//! for more, or that may mean something else, is none.

use std::cell::OnceCell;

use crate::address::{Meant, address};
use crate::called::bared;
use crate::everyday::{edges, forms};
use crate::grammar::{bare, opened};
use crate::sites::{Site, at, may_name, site};
use crate::text::{glued, normalize, squeeze, without_end};
use crate::within::app_ref;
use crate::{App, AppRef, Lang, languages};

use places::{Phrase, Placed};
use ways::{Way, Ways, ways};

pub(crate) use ways::says_page;

/// The most characters of what is searched for: more is a text.
const LONG: usize = 80;
/// The most characters of a line that searches: it says little more than what for.
const LINE: usize = 3 * LONG;
/// The site a browser finds words on where the line names none; any other's is Google.
const ENGINES: &[(&str, &str)] = &[
    ("com.microsoft.edgemac", "Bing"),
    ("com.naver.whale", "Naver"),
];
const GOOGLE: &str = "Google";

/// A page a line asks for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Visit {
    /// Its address.
    pub url: String,
    /// What a site is asked to find: the address holds it.
    pub words: Option<String>,
    /// What else may be meant: an app that goes by any of these names. None where the line says that
    /// it is a page.
    pub names: Vec<&'static str>,
    /// The browser it names, one of those its reader was told of.
    pub browser: Option<AppRef>,
    /// It asks for a new tab.
    pub tab: bool,
    /// The language it was said in.
    pub lang: Lang,
}

/// The page `line` asks for and nothing else, `desk` being the language the desk speaks. `browsers`
/// lists those the line may name, and is asked only where one may matter.
pub fn visit(line: &str, desk: Lang, browsers: &dyn Fn() -> Vec<App>) -> Option<Visit> {
    let listed = OnceCell::new();
    let mut langs = languages(line, desk).iter();
    langs.find_map(|lang| {
        let reader = Reader {
            line,
            lang: *lang,
            ways: ways(*lang),
            browsers: &|| listed.get_or_init(browsers),
            phrases: OnceCell::new(),
        };
        reader.read()
    })
}

/// Reads one line in one language.
struct Reader<'a> {
    line: &'a str,
    lang: Lang,
    ways: &'static Ways,
    browsers: &'a dyn Fn() -> &'a Vec<App>,
    phrases: OnceCell<Vec<Phrase>>,
}

impl Reader<'_> {
    fn read(&self) -> Option<Visit> {
        let whole = |said: &String| Placed {
            rest: said.clone(),
            ..Placed::default()
        };
        let asked = forms(self.line, self.lang);
        let open = asked.as_deref().unwrap_or_default();
        let plain = open.iter().find_map(|said| self.opens(&whole(said)));
        if plain.is_some() || !self.may_ask() {
            return plain;
        }
        let mut find = Vec::new();
        if self.line.chars().nth(LINE).is_none() {
            find = edges(self.line, self.lang);
            find.extend_from_slice(open);
        }
        let asked = asked.is_some();
        (find.iter().find_map(|said| self.finds(&whole(said), asked)))
            .or_else(|| {
                let mut placed = open.iter().flat_map(|said| self.placed(said, false));
                placed.find_map(|said| self.opens(&said))
            })
            .or_else(|| {
                let mut placed = find.iter().flat_map(|said| self.placed(said, true));
                placed.find_map(|said| self.finds(&said, asked))
            })
            .or_else(|| {
                let own = find.iter().map(whole);
                let placed = find.iter().flat_map(|said| self.placed(said, true));
                own.chain(placed).find_map(|said| self.looks(&said, asked))
            })
    }

    /// Whether the line has a site, an address or a search in it: nothing more is looked at, and no
    /// app listed, for one that has none.
    fn may_ask(&self) -> bool {
        let said = squeeze(&normalize(self.line));
        let has = |way: &Way| way.parts().iter().all(|part| said.contains(&squeeze(part)));
        let dotted = |word: &str| bare(word.to_owned()).contains(['.', ':']);
        may_name(&said)
            || self.line.split_whitespace().any(dotted)
            || self.ways.words.iter().chain(&self.ways.google).any(has)
    }

    /// The page `said` only opens or goes to.
    fn opens(&self, said: &Placed) -> Option<Visit> {
        let there = said.browser.is_some() || said.tab;
        let opened = opened(&said.rest, self.lang).map(|(name, _)| (name, Meant::Opened));
        let gone = self.fits(self.ways.go.iter(), &said.rest);
        let gone = gone.map(|(name, _)| (name, Meant::GoneTo));
        opened.into_iter().chain(gone).find_map(|(name, meant)| {
            let (url, names) = self.page(name, if there { Meant::Page } else { meant })?;
            Some(Visit {
                url,
                words: None,
                names,
                browser: said.browser.clone(),
                tab: said.tab,
                lang: self.lang,
            })
        })
    }

    /// The page on which the site `said` names has found the words it asks for. `asked` is false for
    /// a question, which only words at its end may be: "search Google for who won?".
    fn finds(&self, said: &Placed, asked: bool) -> Option<Visit> {
        let sites = self
            .ways
            .search
            .iter()
            .filter(|way| asked || way.ends_in_words());
        let sites = self.fits(sites, &said.rest);
        let mut sites = sites.filter_map(|(name, words)| Some((self.site(name)?, words)));
        let google = || {
            let ways = self
                .ways
                .google
                .iter()
                .filter(|way| asked || way.ends_in_words());
            let (_, words) = self.fits(ways, &said.rest).next()?;
            Some((
                site(GOOGLE, self.lang).filter(|_| !self.names_one(&said.rest))?,
                words,
            ))
        };
        let (site, words) = sites.next().or_else(google)?;
        self.found(site, words, said.clone())
    }

    /// The page on which a browser that `said` names has found the words it asks for, on the site it
    /// finds them on by itself.
    fn looks(&self, said: &Placed, asked: bool) -> Option<Visit> {
        let ways = self
            .ways
            .words
            .iter()
            .filter(|way| asked || way.ends_in_words());
        let (browser, words) = self.fits(ways, &said.rest).find_map(|(name, words)| {
            let placed = said.browser.is_some() || said.tab;
            match name.is_empty() {
                true => placed.then(|| (said.browser.clone(), words)),
                false => {
                    let mut all = (self.browsers)().iter();
                    let named = all.find(|app| app.goes_by(name))?;
                    Some((Some(app_ref(named)), words))
                }
            }
        })?;
        let its = |app: &AppRef| {
            let own = ENGINES
                .iter()
                .find(|(id, _)| app.bundle.eq_ignore_ascii_case(id));
            own.map(|(_, name)| *name)
        };
        let engine = browser.as_ref().and_then(its).unwrap_or(GOOGLE);
        let place = Placed {
            browser,
            ..said.clone()
        };
        self.found(site(engine, self.lang)?, words, place)
    }

    /// The page on which `site` has found `words`, opened where the line says.
    fn found(&self, site: &'static Site, words: &str, place: Placed) -> Option<Visit> {
        let (words, place) = self.sought(words, place)?;
        Some(Visit {
            url: site.found(&words)?,
            words: Some(words),
            names: Vec::new(),
            browser: place.browser,
            tab: place.tab,
            lang: self.lang,
        })
    }

    /// The words to search for in `said`, and where the page opens where they end with that. None
    /// where they ask for more than a search of just them.
    fn sought(&self, said: &str, place: Placed) -> Option<(String, Placed)> {
        let glued = glued(self.lang);
        let mut place = place;
        let mut words = said;
        let mut last = self.phrases().iter();
        if let Some((phrase, rest)) =
            last.find_map(|phrase| Some((phrase, without_end(words, &phrase.said, glued)?)))
        {
            // "search MDN for dark mode in Chrome" may be all of it.
            if phrase.browser.is_some() && !glued {
                return None;
            }
            words = rest;
            place.browser = phrase.browser.clone().or(place.browser);
            place.tab |= phrase.tab;
        }
        let more = |words: &str| self.ways.says_more(words, self.lang);
        let whole = !more(words);
        while let Some(less) = (self.ways.about.iter())
            .filter_map(|word| without_end(words, word, glued))
            .find(|less| !normalize(less).is_empty())
        {
            words = less;
        }
        let words = bare(without_object(words, self.lang).to_owned());
        let some = !normalize(&words).is_empty() && words.chars().count() <= LONG;
        (some && whole && !more(&words)).then_some((words, place))
    }

    /// The page `said` names, and the names its site goes by where an app may be meant as well.
    fn page(&self, said: &str, meant: Meant) -> Option<(String, Vec<&'static str>)> {
        let (names, gone) = self.barer(said);
        names.iter().enumerate().find_map(|(at, name)| {
            let called = gone[..at].iter().any(|word| self.ways.page.contains(word));
            let meant = if called { Meant::Page } else { meant };
            if let Some(url) = address(name, meant) {
                return Some((url, Vec::new()));
            }
            let site = site(name, self.lang)?;
            let names = match meant {
                Meant::Page => Vec::new(),
                _ => site.names.clone(),
            };
            Some((site.home.to_owned(), names))
        })
    }

    /// The site `said` names, by its name or its address.
    fn site(&self, said: &str) -> Option<&'static Site> {
        let (names, _) = self.barer(said);
        let mut names = names.iter();
        names.find_map(|name| site(name, self.lang).or_else(|| at(&name.to_ascii_lowercase())))
    }

    /// `said` as a page may be called, then with one more of the words round it gone each time, and
    /// those words.
    fn barer(&self, said: &str) -> (Vec<String>, Vec<&'static str>) {
        let before = [&self.ways.page[..], &self.ways.before].concat();
        let after = [&self.ways.page[..], &self.ways.after].concat();
        let (names, gone) = bared(said, self.lang, &before, &after);
        (names.into_iter().map(bare).collect(), gone)
    }

    /// Whether `said` begins with Google's name, or with that of a thing of theirs, and not with the
    /// verb: "Google Docs is slow", "Google Earth", "Google is down".
    fn names_one(&self, said: &str) -> bool {
        let words: Vec<&str> = said.split_whitespace().collect();
        let Some(first) = words.first().map(|word| normalize(word)) else {
            return false;
        };
        let capital = |word: &&str| word.starts_with(char::is_uppercase);
        let known = |name: &str| {
            site(name, self.lang).is_some() || (self.browsers)().iter().any(|app| app.goes_by(name))
        };
        // No letter tells a German line from an English one, so each is read in both.
        let latin = [Lang::En, Lang::Fr, Lang::De];
        let noun = |word: &str| latin.iter().any(|lang| ways(*lang).noun.contains(&word));
        first.starts_with("goog")
            && (first.contains(' ')
                || words.iter().take(2).all(capital)
                || words.get(1).is_some_and(|word| noun(&normalize(word)))
                || (2..=words.len()).any(|end| known(&words[..end].join(" "))))
    }

    /// What `text` has in each of `ways` it fits.
    fn fits<'t>(
        &self,
        ways: impl Iterator<Item = &'static Way> + Clone,
        text: &'t str,
    ) -> impl Iterator<Item = (&'t str, &'t str)> {
        let glued = glued(self.lang);
        let passes = [true, false]
            .into_iter()
            .filter(move |apart| *apart || glued);
        passes.flat_map(move |apart| {
            let ways = ways.clone();
            ways.flat_map(move |way| way.fits(text, glued, apart))
        })
    }
}

/// `said` without the Korean particle of an object, where it ends in one: "아이유를" does, and "마을"
/// is a word.
fn without_object(said: &str, lang: Lang) -> &str {
    let mut letters = said.chars().rev();
    let (Some(last), Some(before), Lang::Ko) = (letters.next(), letters.next(), lang) else {
        return said;
    };
    // A syllable that ends in a consonant takes 을, any other 를; what is no Hangul takes either.
    let closed = ('가'..='힣')
        .contains(&before)
        .then(|| !(u32::from(before) - u32::from('가')).is_multiple_of(28));
    let particle = match last {
        '을' => closed != Some(false),
        '를' => closed != Some(true),
        _ => false,
    };
    match particle && !before.is_whitespace() {
        true => &said[..said.len() - last.len_utf8()],
        false => said,
    }
}

mod places;
mod ways;

#[cfg(test)]
mod odd;
#[cfg(test)]
mod tests;
