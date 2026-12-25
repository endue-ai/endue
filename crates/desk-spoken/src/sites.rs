//! The sites people name aloud, each with its address and the one where it finds words (ADR 0987):
//! `sites/known.txt`. A site that has an address of its own in a language, or goes by its name only
//! there, is found by lines in that language.

use std::collections::HashMap;
use std::sync::OnceLock;

use crate::Lang;
use crate::address::escaped;
use crate::text::{normalize, rows, squeeze};

pub(crate) mod named;

/// A site people name.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Site {
    /// The one language its line is for.
    lang: Option<Lang>,
    /// Its first page.
    pub home: &'static str,
    /// Where it finds words, `{}` standing for them.
    search: Option<&'static str>,
    /// Every name it goes by, whatever the language.
    pub names: Vec<&'static str>,
}

impl Site {
    /// `ja https://home | https://search?q={} | its, names`.
    fn read(line: &'static str) -> Option<Self> {
        let mut parts = line.split(" | ");
        let (home, search, names) = (parts.next()?, parts.next()?, parts.next()?);
        let (lang, home) = match home.split_once(' ') {
            Some((lang, home)) => (Some(Lang::from_code(lang)?), home),
            None => (None, home),
        };
        Some(Self {
            lang,
            home,
            search: Some(search).filter(|search| *search != "-"),
            names: names.split(", ").collect(),
        })
    }

    fn host(&self) -> &'static str {
        let place = self.home.split("://").nth(1).unwrap_or_default();
        let host = place.split('/').next().unwrap_or_default();
        host.trim_start_matches("www.")
    }

    /// The page on which it has found `words`, if it has one.
    pub fn found(&self, words: &str) -> Option<String> {
        let words = escaped(words, |c| {
            c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | '_' | '~')
        });
        self.search.map(|search| search.replace("{}", &words))
    }
}

/// Every site, and those that go by a name, without its case, spaces and punctuation.
struct Known {
    sites: Vec<Site>,
    named: HashMap<String, Vec<usize>>,
}

fn known() -> &'static Known {
    static KNOWN: OnceLock<Known> = OnceLock::new();
    KNOWN.get_or_init(|| {
        let lines = rows(include_str!("sites/known.txt"));
        let sites: Vec<Site> = lines.filter_map(Site::read).collect();
        let mut named: HashMap<String, Vec<usize>> = HashMap::new();
        for (at, site) in sites.iter().enumerate() {
            for name in &site.names {
                let its = named.entry(squeeze(&normalize(name))).or_default();
                its.push(at);
            }
        }
        Known { sites, named }
    })
}

/// The site that goes by `name` in `lang`, case, spaces and punctuation aside.
pub(crate) fn site(name: &str, lang: Lang) -> Option<&'static Site> {
    let known = known();
    let its = known.named.get(&squeeze(&normalize(name)))?;
    let its = || its.iter().map(|at| &known.sites[*at]);
    let own = its().find(|site| site.lang == Some(lang));
    own.or_else(|| its().find(|site| site.lang.is_none()))
}

/// Every name of the sites that go by `name`, whatever the language.
pub(crate) fn names(name: &str) -> impl Iterator<Item = &'static str> {
    let its = known().named.get(&squeeze(&normalize(name)));
    let its = its.into_iter().flatten().map(|at| &known().sites[*at]);
    its.flat_map(|site| site.names.iter().copied())
}

/// The site whose first page is at `host`.
pub(crate) fn at(host: &str) -> Option<&'static Site> {
    let host = host.trim_start_matches("www.");
    known().sites.iter().find(|site| site.host() == host)
}

/// Whether the name of a site may be in `line`, which has no spaces and no punctuation.
pub(crate) fn may_name(line: &str) -> bool {
    known().named.keys().any(|name| line.contains(name))
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;
    use crate::address::{Meant, address};

    #[test]
    fn every_line_of_the_table_is_a_site_with_sure_addresses() {
        let lines = rows(include_str!("sites/known.txt"));
        let sites = &known().sites;
        assert_eq!(sites.len(), lines.count(), "a line does not read");
        for site in sites {
            let Site { home, search, .. } = site;
            assert!(home.starts_with("https://"), "{home}");
            assert_eq!(address(home, Meant::Page).as_deref(), Some(*home));
            assert!(home["https://".len()..].contains('/'), "{home} has a path");
            for search in search.iter() {
                assert!(search.starts_with("https://"), "{search}");
                assert_eq!(search.matches("{}").count(), 1, "{search}");
                let found = search.replace("{}", "a");
                assert_eq!(address(&found, Meant::Page), Some(found));
            }
        }
    }

    #[test]
    fn a_name_is_one_sites_in_a_language() {
        let mut seen = HashSet::new();
        for site in &known().sites {
            assert!(!site.names.is_empty(), "{}", site.home);
            for name in &site.names {
                assert_eq!(*name, name.trim(), "{}", site.home);
                let said = squeeze(&normalize(name));
                assert!(!said.is_empty(), "{}", site.home);
                assert!(seen.insert((site.lang, said)), "{name} is two sites'");
            }
        }
    }

    #[test]
    fn a_site_goes_by_every_way_its_name_is_written() {
        for (name, lang, home) in [
            ("유튜브", Lang::Ko, "https://www.youtube.com/"),
            ("youtube", Lang::Ko, "https://www.youtube.com/"),
            ("You Tube", Lang::En, "https://www.youtube.com/"),
            ("구글지도", Lang::Ko, "https://www.google.com/maps"),
            ("Booking.com", Lang::En, "https://www.booking.com/"),
            ("Yahoo!", Lang::En, "https://www.yahoo.com/"),
            ("Yahoo!", Lang::Ja, "https://www.yahoo.co.jp/"),
            ("아마존", Lang::Ko, "https://www.amazon.com/"),
            ("Amazon", Lang::Fr, "https://www.amazon.fr/"),
            ("위키백과", Lang::Ko, "https://ko.wikipedia.org/"),
            ("Wikipédia", Lang::Fr, "https://fr.wikipedia.org/"),
        ] {
            assert_eq!(site(name, lang).map(|its| its.home), Some(home), "{name}");
        }
        // Another language's own, a name that may mean something else, and a bank.
        for name in ["Leboncoin", "다음", "스레드", "숲", "국민은행", "", "."] {
            assert_eq!(site(name, Lang::Ko), None, "{name}");
        }
    }

    #[test]
    fn words_go_into_an_address_whatever_is_in_them() {
        let found = |name, words| site(name, Lang::Ko).and_then(|its| its.found(words));
        for (name, words, url) in [
            (
                "구글",
                "서울 날씨",
                "https://www.google.com/search?q=%EC%84%9C%EC%9A%B8%20%EB%82%A0%EC%94%A8",
            ),
            (
                "유튜브",
                "a&b=c #1?",
                "https://www.youtube.com/results?search_query=a%26b%3Dc%20%231%3F",
            ),
            (
                "카카오맵",
                "../a/b",
                "https://map.kakao.com/link/search/..%2Fa%2Fb",
            ),
        ] {
            assert_eq!(found(name, words).as_deref(), Some(url), "{name}");
        }
        assert_eq!(found("인스타그램", "고양이"), None);
    }

    #[test]
    fn a_site_is_known_by_its_host() {
        for host in ["claude.ai", "www.claude.ai", "x.com", "naver.com"] {
            assert!(at(host).is_some(), "{host}");
        }
        for host in ["ai", "notclaude.ai", "claude.ai.evil.com", ""] {
            assert!(at(host).is_none(), "{host}");
        }
    }
}
