//! How each language asks for a page, as `ko.txt` and its neighbours write it down.

use std::sync::OnceLock;

use crate::Lang;
use crate::everyday::ways_of;
use crate::inside::Letters;
use crate::text::{between, cuts, normalize, squeeze};

/// A way to ask, with a site or a browser at `{}` in it and the words to search for at `{w}`.
pub(super) struct Way {
    /// What stands before, between and after them, in lower case.
    parts: Vec<String>,
    words_first: bool,
    words_last: bool,
}

impl Way {
    fn read(way: &str) -> Self {
        let parts = way.split("{}").flat_map(|part| part.split("{w}"));
        let (words, name) = (way.find("{w}"), way.find("{}"));
        Self {
            parts: parts.map(normalize).collect(),
            words_first: words.is_some_and(|words| name.is_none_or(|name| words < name)),
            words_last: way.ends_with("{w}"),
        }
    }

    pub fn parts(&self) -> &[String] {
        &self.parts
    }

    /// Whether what it searches for ends it.
    pub fn ends_in_words(&self) -> bool {
        self.words_last
    }

    /// Each way `text` fits it, as the name and the words in it, the longest name first. One of the
    /// two is empty where the way does not have it. Where words run together (`glued`), what stands
    /// between them ends as a written word does, if it is `apart`: "네이버에 서울" has no "에서".
    pub fn fits<'a>(&self, text: &'a str, glued: bool, apart: bool) -> Vec<(&'a str, &'a str)> {
        let (Some(first), Some(last)) = (self.parts.first(), self.parts.last()) else {
            return Vec::new();
        };
        let Some(inner) = between(text, first, last, glued) else {
            return Vec::new();
        };
        let mut two = match self.parts.as_slice() {
            [_, middle, _] => {
                let some = |text: &str| !normalize(text).is_empty();
                let cuts = cuts(inner, middle, [!glued, !glued || apart]).into_iter();
                cuts.filter(|(a, b)| some(a) && some(b)).collect()
            }
            _ => vec![(inner, "")],
        };
        match self.words_first {
            true => two.iter_mut().for_each(|(a, b)| std::mem::swap(a, b)),
            false => two.reverse(),
        }
        two
    }
}

/// How one language asks.
#[derive(Default)]
pub(super) struct Ways {
    /// To go to a page.
    pub go: Vec<Way>,
    /// To search a site, to search with Google, and to search with a browser.
    pub search: Vec<Way>,
    pub google: Vec<Way>,
    pub words: Vec<Way>,
    /// What says where the page opens, a browser at `{}`, and whether in a new tab.
    pub places: Vec<(String, bool)>,
    /// Words round a name that say it is a page's, and those that say nothing.
    pub page: Vec<&'static str>,
    pub before: Vec<&'static str>,
    pub after: Vec<&'static str>,
    /// Words after what is searched for that say nothing.
    pub about: Vec<&'static str>,
    /// Words after "Google" that say it is a name and no verb.
    pub noun: Vec<&'static str>,
    /// Words that make a search more than one of its words: alone, at their beginning, anywhere in
    /// them, and as the end of any of them.
    alone: Vec<&'static str>,
    first: Vec<&'static str>,
    leave: Vec<&'static str>,
    ends: Vec<&'static str>,
}

impl Ways {
    fn read(written: &'static str) -> Self {
        let mut all = Self::default();
        let lines = written.lines().filter(|line| !line.starts_with('#'));
        for (key, said) in lines.filter_map(|line| line.split_once(" | ")) {
            let asks = match key {
                "go" => &mut all.go,
                "search" => &mut all.search,
                "google" => &mut all.google,
                "words" => &mut all.words,
                "browser" | "tab" => {
                    let ways = ways_of(said).into_iter();
                    all.places.extend(ways.map(|way| (way, key == "tab")));
                    continue;
                }
                _ => {
                    all.list(key).extend(said.split(", "));
                    continue;
                }
            };
            asks.extend(ways_of(said).iter().map(|way| Way::read(way)));
        }
        all
    }

    fn list(&mut self, key: &str) -> &mut Vec<&'static str> {
        match key {
            "page" => &mut self.page,
            "before" => &mut self.before,
            "after" => &mut self.after,
            "about" => &mut self.about,
            "noun" => &mut self.noun,
            "alone" => &mut self.alone,
            "first" => &mut self.first,
            "ends" => &mut self.ends,
            _ => &mut self.leave,
        }
    }

    /// Whether `words` in `lang` ask for more than a search of just them: "아이유 말고 아이브", "her
    /// new song".
    pub fn says_more(&self, words: &str, lang: Lang) -> bool {
        let said = normalize(words);
        // A word of a language that puts no spaces between them is found inside the rest.
        let spaced = |text: &str| match lang.unspaced() {
            true => squeeze(text),
            false => format!(" {text} "),
        };
        let whole = spaced(&said);
        let has = |list: &[&str], fits: fn(&str, &str) -> bool| {
            list.iter().any(|word| fits(&whole, &spaced(word)))
        };
        let ends = |word: &str| self.ends.iter().any(|end| word.ends_with(end));
        has(&self.alone, |whole, word| whole == word)
            || has(&self.first, |whole, word| whole.starts_with(word))
            || has(&self.leave, |whole, word| whole.contains(word))
            || said.split(' ').any(ends)
    }
}

/// How `lang` asks.
pub(super) fn ways(lang: Lang) -> &'static Ways {
    static KO: OnceLock<Ways> = OnceLock::new();
    static EN: OnceLock<Ways> = OnceLock::new();
    static JA: OnceLock<Ways> = OnceLock::new();
    static ZH: OnceLock<Ways> = OnceLock::new();
    static FR: OnceLock<Ways> = OnceLock::new();
    static DE: OnceLock<Ways> = OnceLock::new();
    let (ways, written) = match lang {
        Lang::Ko => (&KO, include_str!("ko.txt")),
        Lang::En => (&EN, include_str!("en.txt")),
        Lang::Ja => (&JA, include_str!("ja.txt")),
        Lang::Zh => (&ZH, include_str!("zh.txt")),
        Lang::Fr => (&FR, include_str!("fr.txt")),
        Lang::De => (&DE, include_str!("de.txt")),
    };
    ways.get_or_init(|| Ways::read(written))
}

/// Whether a line in `lang` says that it is a page it means: "디스코드 사이트".
pub(crate) fn says_page(line: &Letters, lang: Lang) -> bool {
    let mut words = ways(lang).page.iter().map(|word| squeeze(&normalize(word)));
    words.any(|word| !line.places(&word, lang).is_empty())
}
