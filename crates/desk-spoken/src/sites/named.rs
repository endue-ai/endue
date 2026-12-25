//! The site a line names, wherever in it (ADR 0988): "심심한데 유튜브나 좀 볼까", "put YouTube up for
//! me". Which one is meant is read off the words; what the line asks of it is for the decision model
//! to say, and this tells it what to ask about.

use super::{Site, known, site};
use crate::inside::{Letters, apps_in, longest};
use crate::visits::says_page;
use crate::{App, Lang, Visit};

/// A site that a line names.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SiteNamed {
    /// What it is called and where it is: "YouTube (youtube.com)".
    pub called: String,
    /// Its first page, as a line that only asks for that would, but for the browser.
    pub visit: Visit,
    /// The apps that the line names besides, one that goes by the site's own name aside.
    pub apps: Vec<App>,
}

/// What stands somewhere in a line.
#[derive(Clone, Copy)]
enum Its<'a> {
    Site(&'static Site),
    App(&'a App),
}

/// The site that `line`, in `lang`, names, where it names just one, and which of `apps` it names
/// besides: "사파리로 유튜브 좀 보자".
pub fn site_named<'a>(
    line: &str,
    lang: Lang,
    apps: impl IntoIterator<Item = &'a App>,
) -> Option<SiteNamed> {
    let letters = Letters::of(line);
    let sites = known().named.keys().filter_map(|name| {
        let its = Its::Site(site(name, lang)?);
        let places = letters.places(name, lang).into_iter();
        Some(places.map(move |place| (place, its)))
    });
    let apps = apps_in(&letters, lang, apps).into_iter();
    let apps = apps.map(|(place, app)| (place, Its::App(app)));
    let found = longest(sites.flatten().chain(apps).collect());
    let sites = found.iter().filter_map(|(place, its)| match its {
        Its::Site(site) => Some((place, *site)),
        Its::App(_) => None,
    });
    let sites: Vec<_> = sites.collect();
    let (_, first) = sites.first()?;
    if sites.iter().any(|(_, other)| other.home != first.home) {
        return None;
    }
    let besides = found.iter().filter_map(|(place, its)| match its {
        Its::App(app) if sites.iter().all(|(own, _)| *own != place) => Some(*app),
        _ => None,
    });
    let mut apps: Vec<App> = Vec::new();
    for app in besides {
        if !apps.contains(app) {
            apps.push(app.clone());
        }
    }
    let names = match says_page(&letters, lang) {
        true => Vec::new(),
        false => first.names.clone(),
    };
    Some(SiteNamed {
        called: format!("{} ({})", first.names.first()?, first.host()),
        visit: Visit {
            url: first.home.to_owned(),
            words: None,
            names,
            browser: None,
            tab: false,
            lang,
        },
        apps,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_names_the_one_site_that_is_in_it() {
        for (line, lang, called) in [
            (
                "심심한데 유튜브나 좀 볼까",
                Lang::Ko,
                "YouTube (youtube.com)",
            ),
            ("유튜브 켜서 유튜브 보자", Lang::Ko, "YouTube (youtube.com)"),
            (
                "네이버 지도 좀 띄워 봐",
                Lang::Ko,
                "Naver Map (map.naver.com)",
            ),
            (
                "구글 독스에서 쓰던 거",
                Lang::Ko,
                "Google Docs (docs.google.com)",
            ),
            ("위키백과 가 볼까", Lang::Ko, "Wikipedia (ko.wikipedia.org)"),
            (
                "I feel like some YouTube",
                Lang::En,
                "YouTube (youtube.com)",
            ),
            ("is Amazon any good?", Lang::En, "Amazon (amazon.com)"),
            ("Amazonでも見ようかな", Lang::Ja, "Amazon (amazon.co.jp)"),
            ("我想逛逛淘宝", Lang::Zh, "Taobao (taobao.com)"),
            (
                "un petit tour sur Wikipédia",
                Lang::Fr,
                "Wikipedia (fr.wikipedia.org)",
            ),
            ("Lust auf YouTube", Lang::De, "YouTube (youtube.com)"),
        ] {
            let named = site_named(line, lang, &[]);
            assert_eq!(
                named.map(|its| its.called).as_deref(),
                Some(called),
                "{line}"
            );
        }
    }

    #[test]
    fn a_line_with_two_sites_or_none_names_none() {
        for (line, lang) in [
            ("유튜브랑 네이버 중에 뭐가 좋아", Lang::Ko),
            ("알리바이가 뭐야", Lang::Ko),
            ("오늘 날씨 어때", Lang::Ko),
            ("", Lang::Ko),
            ("the youtubers I follow", Lang::En),
            ("compare Amazon and eBay", Lang::En),
        ] {
            assert_eq!(site_named(line, lang, &[]), None, "{line}");
        }
    }

    #[test]
    fn an_app_may_be_meant_unless_a_page_is_said() {
        let names = |line| site_named(line, Lang::Ko, &[]).unwrap().visit.names;
        assert!(names("디스코드나 좀 볼까").contains(&"Discord"));
        assert!(names("디스코드 사이트나 좀 볼까").is_empty());
        assert!(names("웹으로 디스코드 좀 볼까").is_empty());
    }

    #[test]
    fn the_apps_a_line_names_besides_are_told() {
        let app = |bundle: &str, names: &[&str]| App {
            bundle: bundle.to_owned(),
            names: names.iter().map(|name| (*name).to_owned()).collect(),
        };
        let apps = [
            app(
                "chrome",
                &[
                    "Google Chrome",
                    "Chrome",
                    "google chrome",
                    "크롬",
                    "구글 크롬",
                ],
            ),
            app("canary", &["Google Chrome Canary", "크롬 카나리아"]),
            app("safari", &["Safari", "사파리"]),
            app("discord", &["Discord", "디스코드"]),
            app("maps", &["지도", "Maps"]),
            app("one", &["Things", "띵스"]),
            app("two", &["Things"]),
            app("none", &["", " "]),
        ];
        for (line, lang, named) in [
            ("심심한데 유튜브나 좀 볼까", Lang::Ko, &[][..]),
            ("크롬으로 유튜브 좀 보자", Lang::Ko, &["chrome"]),
            ("구글 크롬에서 유튜브 좀 보자", Lang::Ko, &["chrome"]),
            ("크롬 카나리아로 유튜브 좀 보자", Lang::Ko, &["canary"]),
            (
                "크롬 말고 사파리로 유튜브 좀",
                Lang::Ko,
                &["chrome", "safari"],
            ),
            ("유튜브로 크롬북 리뷰 좀 보자", Lang::Ko, &[]),
            // An app inside the site's name, or of just that name, is none besides.
            ("네이버 지도 좀 보자", Lang::Ko, &[]),
            ("디스코드나 좀 볼까", Lang::Ko, &[]),
            ("Things로 유튜브 좀", Lang::Ko, &["one", "two"]),
            ("I want YouTube up in Safari", Lang::En, &["safari"]),
            // Each once, whichever of its names it goes by twice.
            ("I want YouTube up in Google Chrome", Lang::En, &["chrome"]),
            ("크롬 켜서 크롬으로 유튜브 좀 보자", Lang::Ko, &["chrome"]),
        ] {
            let found = site_named(line, lang, &apps).unwrap().apps;
            let found: Vec<&str> = found.iter().map(|app| app.bundle.as_str()).collect();
            assert_eq!(found, named, "{line}");
        }
    }
}
