//! Where a line may be cut in two, by what its language joins two requests or two names with: "닫고",
//! "닫은 다음에", "이랑", "and then", "그리고". Every such place is given, also one that only looks like it
//! ("광고"): what stands on its two sides then asks for nothing.

use super::asked::{asked, closed, stems};
use super::run_on;
use crate::Lang;
use crate::text::normalize;

/// A place where a line may be cut in two.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Cut {
    /// Where the words before it end as they were said, and where the ones after it begin.
    pub before: usize,
    pub after: usize,
    /// Where a name before it ends, if two names may be joined here: "크롬이랑 슬랙".
    pub name: Option<usize>,
    /// How the words before it ask for something of their own: up to where they stay as they were said,
    /// and what they end with then. "닫고" is "닫아".
    pub asks: Vec<(usize, String)>,
}

impl Cut {
    /// Between two parts that stay as they were said.
    pub(super) fn plain(before: usize, after: usize) -> Self {
        Self {
            before,
            after,
            name: Some(before),
            asks: vec![(before, String::new())],
        }
    }
}

/// Punctuation that ends a request, or parts one name from the next. A question mark is none of it.
pub(super) fn ends_a_part(c: char) -> bool {
    matches!(
        c,
        ',' | '.' | '!' | ';' | '、' | '。' | '，' | '．' | '！' | '；'
    )
}

/// Words that join what follows them to what came before, or only lead to it; the longest first.
pub(super) fn joins(lang: Lang) -> &'static [&'static str] {
    match lang {
        Lang::Ko => &[
            "그리고 나서",
            "그러고 나서",
            "그런 다음에",
            "그런 다음",
            "그 다음에",
            "그 다음",
            "그다음에",
            "그다음",
            "그리고",
            "이어서",
            "및",
        ],
        Lang::En => &[
            "and after that",
            "and also",
            "and then",
            "after that",
            "as well as",
            "and",
            "then",
        ],
        Lang::Fr => &[
            "et après ça",
            "et ensuite",
            "et aussi",
            "et puis",
            "après ça",
            "ainsi que",
            "ensuite",
            "puis",
            "et",
        ],
        Lang::De => &[
            "und anschließend",
            "und danach",
            "und dann",
            "und auch",
            "anschließend",
            "danach",
            "sowie",
            "dann",
            "und",
        ],
        Lang::Ja => &[
            "それから",
            "そのあと",
            "その後で",
            "その後",
            "そして",
            "次に",
        ],
        Lang::Zh => &[
            "然后再",
            "接着再",
            "之后再",
            "然后",
            "接着",
            "并且",
            "以及",
            "还有",
            "再",
            "并",
            "和",
            "跟",
            "与",
        ],
    }
}

/// Words that only say what is done first: "먼저 크롬 닫고", "first close Chrome".
pub(super) fn first(lang: Lang) -> &'static [&'static str] {
    match lang {
        Lang::Ko => &["먼저", "우선"],
        Lang::En => &["first"],
        Lang::Fr => &["d abord"],
        Lang::De => &["zuerst", "erst"],
        Lang::Ja => &["まず", "最初に"],
        Lang::Zh => &["首先", "先"],
    }
}

/// The places where `line`, which is in `lang`, may be cut in two, the first one first.
pub(super) fn cuts(line: &str, lang: Lang) -> Vec<Cut> {
    match lang {
        Lang::Ko => Words::of(line, lang).korean(),
        Lang::En | Lang::Fr | Lang::De => Words::of(line, lang).joined(),
        Lang::Ja | Lang::Zh => run_on::cuts(line, lang),
    }
}

/// A line by its words, in a language that puts spaces between them.
struct Words<'a> {
    line: &'a str,
    /// Where each word begins, and it, without what ends a part.
    all: Vec<(usize, &'a str)>,
    /// Whether something ends a part after it.
    ends: Vec<bool>,
    joins: &'static [&'static str],
}

impl<'a> Words<'a> {
    fn of(line: &'a str, lang: Lang) -> Self {
        let (mut all, mut ends) = (Vec::new(), Vec::new());
        let mut from = 0;
        for word in line.split_whitespace() {
            let begin = from + line[from..].find(word).unwrap_or_default();
            let bare = word.trim_end_matches(ends_a_part);
            all.push((begin, bare));
            ends.push(bare != word);
            from = begin + word.len();
        }
        Self {
            line,
            all,
            ends,
            joins: joins(lang),
        }
    }

    /// Where the word at `at` ends, what ends the part it is in aside.
    fn end(&self, at: usize) -> usize {
        self.all
            .get(at)
            .map_or(self.line.len(), |(begin, word)| begin + word.len())
    }

    /// Where the word at `at` begins, or the line ends.
    fn begin(&self, at: usize) -> usize {
        self.all
            .get(at)
            .map_or(self.line.len(), |(begin, _)| *begin)
    }

    /// Whether the words from `at` on are `said`, one or more.
    fn are(&self, at: usize, said: &str) -> bool {
        let mut words = self.all.iter().skip(at).map(|(_, word)| normalize(word));
        said.split(' ')
            .all(|said| words.next().is_some_and(|word| word == said))
    }

    /// The first word from `at` on that joins nothing.
    fn past(&self, at: usize) -> usize {
        let mut at = at;
        while let Some(joint) = self.joins.iter().find(|joint| self.are(at, joint)) {
            at += joint.split(' ').count();
        }
        // "Slack & Notion", and a comma that stands by itself.
        while self
            .all
            .get(at)
            .is_some_and(|(_, word)| word.is_empty() || *word == "&")
        {
            at = self.past(at + 1);
        }
        at
    }

    /// Between words that join, and after what ends a part.
    fn joined(&self) -> Vec<Cut> {
        let mut found = Vec::new();
        let mut at = 1;
        while at < self.all.len() {
            let next = self.past(at);
            if (next > at || self.ends[at - 1]) && next < self.all.len() {
                found.push(Cut::plain(self.end(at - 1), self.begin(next)));
            }
            at = next.max(at) + 1;
        }
        found
    }

    /// As `joined`, and after the words that join by how they end: "닫고", "열어서", "크롬이랑".
    fn korean(&self) -> Vec<Cut> {
        let mut found = Vec::new();
        let mut at = 0;
        while at + 1 < self.all.len() {
            let ending = self.ending(at);
            let after = ending.as_ref().map_or(at + 1, |ending| ending.after);
            let next = self.past(after);
            let plain = Cut::plain(self.end(at), self.begin(next));
            let cut = match ending {
                Some(Ending { name, asks, .. }) => Some(Cut {
                    name,
                    asks,
                    ..plain
                }),
                None => (next > after || self.ends[at] || self.requests(at)).then_some(plain),
            };
            found.extend(cut.filter(|_| next < self.all.len()));
            at = next;
        }
        found
    }

    /// Whether the word at `at` ends a request by itself: "닫아 줘 슬랙 열어 줘".
    fn requests(&self, at: usize) -> bool {
        let says = ["줘", "줘요", "주세요", "줄래", "줄래요", "주라", "주십시오"];
        says.iter().any(|end| self.all[at].1.ends_with(end))
    }

    /// How the word at `at` joins what follows it, if it does so by how it ends.
    fn ending(&self, at: usize) -> Option<Ending> {
        let (begin, word) = *self.all.get(at)?;
        // "크롬 먼저 닫고" asks for what "크롬 닫고" does.
        let before = at.checked_sub(1).map(|before| self.all[before]);
        let before = before.filter(|(_, word)| first(Lang::Ko).contains(word));
        let kept = before.map_or(begin, |(begin, _)| begin);
        let after = |words: &[&str]| {
            let said = words.iter().find(|said| self.are(at + 1, said));
            said.map(|said| at + 1 + said.split(' ').count())
        };
        let named = |end: &str| {
            let name = word.strip_suffix(end).filter(|name| !name.is_empty())?;
            Some(begin + name.len())
        };
        let verb = |after: usize, name: Option<usize>, stems: &[String]| {
            let asks = stems.iter().filter_map(|stem| Some((kept, asked(stem)?)));
            let asks: Vec<_> = asks.collect();
            Ending { after, name, asks }
        };
        // "닫은 다음에", "연 뒤에".
        let done = after(&["다음에", "다음", "뒤에", "뒤", "후에", "후"]);
        let done = done.map(|after| verb(after, None, &stems(word)));
        if let Some(done) = done.filter(|done| !done.asks.is_empty()) {
            return Some(done);
        }
        let joined = word
            .strip_suffix("고")
            .or_else(|| word.strip_suffix("고서"));
        if let Some(stem) = joined {
            let on = [
                "나서",
                "난 다음에",
                "난 다음",
                "난 뒤에",
                "난 뒤",
                "난 후에",
                "난 후",
            ];
            let after = after(&on).unwrap_or(at + 1);
            return Some(verb(after, named("하고"), &[stem.to_owned()]));
        }
        let after = at + 1;
        // "열어서"; "크롬에서" is a place.
        let place = word.ends_with("에서");
        let so = word
            .strip_suffix("서")
            .filter(|so| !so.is_empty() && !place);
        if let Some(said) = so {
            let asks = vec![(kept, said.to_owned())];
            return Some(Ending {
                after,
                name: None,
                asks,
            });
        }
        // "크롬이랑" has "크롬", and "와이파이랑" has "와이파이".
        let whole = |end: &&str| *end != "이랑" || word.strip_suffix(end).is_some_and(closed);
        let mut names = ["이랑", "랑", "와", "과"].into_iter().filter(whole);
        let name = Some(names.find_map(named)?);
        Some(Ending {
            after,
            name,
            asks: Vec::new(),
        })
    }
}

/// How a Korean word joins what follows it.
struct Ending {
    /// The first word after it and what belongs to it: "닫고 나서".
    after: usize,
    /// As a cut's.
    name: Option<usize>,
    asks: Vec<(usize, String)>,
}
