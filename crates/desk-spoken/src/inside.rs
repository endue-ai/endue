//! A name somewhere in a line (ADR 0988): "심심한데 유튜브나 좀 볼까" has YouTube's in it, and "알리바이"
//! not AliExpress's. A name stands by itself: letters of its own script right beside it make it
//! another word, but for what Korean puts after one.

use std::cmp::Reverse;
use std::ops::Range;

use crate::text::{normalize, squeeze};
use crate::{App, Lang};

/// What Korean puts right after a name.
const AFTER: &[&str] = &[
    "가",
    "이",
    "을",
    "를",
    "은",
    "는",
    "의",
    "도",
    "만",
    "나",
    "이나",
    "라도",
    "이라도",
    "로",
    "으로",
    "로도",
    "로나",
    "에",
    "에는",
    "에도",
    "에나",
    "에라도",
    "에서",
    "에서는",
    "에서도",
    "에다",
    "에다가",
    "부터",
    "까지",
    "랑",
    "이랑",
    "하고",
    "와",
    "과",
    "사이트",
    "홈페이지",
];

/// The letters that a name in one of them runs on with.
#[derive(PartialEq)]
enum Script {
    Latin,
    Hangul,
    Katakana,
    /// Of these none tells where a word ends: "打开京东看看".
    Other,
}

fn script(letter: char) -> Script {
    match letter {
        '0'..='9' | 'a'..='z' | 'à'..='ɏ' => Script::Latin,
        '가'..='힣' => Script::Hangul,
        'ァ'..='ヺ' | 'ー' => Script::Katakana,
        _ => Script::Other,
    }
}

/// The letters of a line, each with whether a word begins at it.
pub(crate) struct Letters(Vec<(char, bool)>);

impl Letters {
    pub(crate) fn of(line: &str) -> Self {
        let said = normalize(line);
        let words = said.split(' ');
        let letters = words.flat_map(|word| word.chars().enumerate());
        Self(letters.map(|(at, letter)| (letter, at == 0)).collect())
    }

    /// Where `name`, in small letters with no spaces and no punctuation, stands by itself in the line,
    /// which is in `lang`: spaces do not count.
    pub(crate) fn places(&self, name: &str, lang: Lang) -> Vec<Range<usize>> {
        let name: Vec<char> = name.chars().collect();
        let windows = self.0.windows(name.len().max(1)).enumerate();
        let same = windows.filter(|(_, letters)| letters.iter().map(|(c, _)| c).eq(name.iter()));
        let places = same.map(|(at, _)| at..at + name.len());
        places.filter(|place| self.alone(place, lang)).collect()
    }

    fn alone(&self, place: &Range<usize>, lang: Lang) -> bool {
        let Self(letters) = self;
        // Whether a word may begin at `at`, by the space before it or by what its letters are.
        let begins = |at: usize| match (at.checked_sub(1).map(|at| letters[at]), letters.get(at)) {
            (Some((before, _)), Some((letter, first))) => {
                *first || script(before) != script(*letter) || script(*letter) == Script::Other
            }
            _ => true,
        };
        let rest = || {
            let rest = letters[place.end..].iter();
            let rest = rest.take_while(|(_, first)| !first);
            rest.map(|(letter, _)| letter).collect::<String>()
        };
        begins(place.start)
            && match lang {
                Lang::Ko => {
                    let rest = rest();
                    rest.is_empty() || AFTER.contains(&rest.as_str())
                }
                _ => begins(place.end),
            }
    }
}

/// Of `found`, each at its place in one line, those of which no longer one holds a part, in the
/// line's order: "네이버 지도" is not Naver. All that stand at one place stay.
pub(crate) fn longest<T>(mut found: Vec<(Range<usize>, T)>) -> Vec<(Range<usize>, T)> {
    found.sort_by_key(|(place, _)| (Reverse(place.len()), place.start));
    let mut taken: Vec<(Range<usize>, T)> = Vec::new();
    for (place, its) in found {
        let stays = |(other, _): &(Range<usize>, T)| {
            place == *other || place.end <= other.start || other.end <= place.start
        };
        if taken.iter().all(stays) {
            taken.push((place, its));
        }
    }
    taken.sort_by_key(|(place, _)| place.start);
    taken
}

/// Where each of `apps` stands in the line, in `lang`, by any of its names.
pub(crate) fn apps_in<'a>(
    letters: &Letters,
    lang: Lang,
    apps: impl IntoIterator<Item = &'a App>,
) -> Vec<(Range<usize>, &'a App)> {
    let names = apps.into_iter().flat_map(|app| {
        let names = app.names.iter().map(|name| squeeze(&normalize(name)));
        names.map(move |name| (name, app))
    });
    let places = names.flat_map(|(name, app)| {
        let places = letters.places(&name, lang).into_iter();
        places.map(move |place| (place, app))
    });
    places.collect()
}

/// Those of `apps` that `line`, in `lang`, names, wherever in it: "포토샵이나 좀 켜 볼까". Two of one
/// name are both named.
pub fn apps_named<'a>(
    line: &str,
    lang: Lang,
    apps: impl IntoIterator<Item = &'a App>,
) -> Vec<&'a App> {
    let found = apps_in(&Letters::of(line), lang, apps);
    longest(found).into_iter().map(|(_, app)| app).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn has(line: &str, name: &str, lang: Lang) -> bool {
        !Letters::of(line).places(name, lang).is_empty()
    }

    #[test]
    fn a_name_is_found_anywhere_it_stands_by_itself() {
        for (line, name, lang) in [
            ("유튜브", "유튜브", Lang::Ko),
            ("심심한데 유튜브나 좀 볼까", "유튜브", Lang::Ko),
            ("유튜브에서도 봤어", "유튜브", Lang::Ko),
            ("유튜브사이트 좀", "유튜브", Lang::Ko),
            ("YouTube로 가자", "youtube", Lang::Ko),
            ("네이버 지도를 보자", "네이버지도", Lang::Ko),
            ("네이버지도 보자", "네이버지도", Lang::Ko),
            ("let's see YouTube.", "youtube", Lang::En),
            ("You Tube please", "youtube", Lang::En),
            ("“GitHub” it is", "github", Lang::En),
            ("ちょっとユーチューブでも見よう", "ユーチューブ", Lang::Ja),
            ("YouTubeを見たい", "youtube", Lang::Ja),
            ("想看看京东", "京东", Lang::Zh),
            ("un tour sur Wikipédia ?", "wikipédia", Lang::Fr),
        ] {
            assert!(has(line, name, lang), "{line}: {name}");
        }
    }

    #[test]
    fn a_longer_word_is_another_one() {
        for (line, name, lang) in [
            ("알리바이가 있어", "알리", Lang::Ko),
            ("구유튜브 보자", "유튜브", Lang::Ko),
            ("빙수 먹자", "빙", Lang::Ko),
            ("네이버tv 보자", "네이버", Lang::Ko),
            ("유튜브들 보자", "유튜브", Lang::Ko),
            ("the youtubers I follow", "youtube", Lang::En),
            ("my xbox", "x", Lang::En),
            ("システムを見る", "テム", Lang::Ja),
            ("インスタントラーメン", "インスタ", Lang::Ja),
            ("", "유튜브", Lang::Ko),
            ("유튜브", "", Lang::Ko),
        ] {
            assert!(!has(line, name, lang), "{line}: {name}");
        }
    }

    #[test]
    fn the_longest_name_is_meant() {
        let found = |line: &str, names: &[&'static str]| {
            let letters = Letters::of(line);
            let places = names.iter().flat_map(|name| {
                let places = letters.places(name, Lang::Ko).into_iter();
                places.map(|place| (place, *name))
            });
            let found = longest(places.collect()).into_iter();
            found.map(|(_, name)| name).collect::<Vec<_>>()
        };
        let names = ["네이버", "네이버지도", "지도", "유튜브"];
        assert_eq!(found("네이버 지도 보자", &names), ["네이버지도"]);
        assert_eq!(found("네이버랑 유튜브 보자", &names), ["네이버", "유튜브"]);
        assert_eq!(found("네이버 네이버", &names), ["네이버", "네이버"]);
        assert_eq!(found("유튜브", &["유튜브", "유튜브"]), ["유튜브", "유튜브"]);
        assert_eq!(found("아무것도 없어", &names), [""; 0]);
    }

    #[test]
    fn a_line_names_apps_by_any_of_their_names() {
        let app = |bundle: &str, names: &[&str]| App {
            bundle: bundle.to_owned(),
            names: names.iter().map(|name| (*name).to_owned()).collect(),
        };
        let apps = [
            app("photoshop", &["Adobe Photoshop", "포토샵"]),
            app("notes", &["메모", "Notes"]),
            app("one", &["Linear"]),
            app("two", &["Linear"]),
            app("none", &["", " "]),
        ];
        for (line, lang, named) in [
            ("포토샵이나 좀 켜 볼까", Lang::Ko, &["photoshop"][..]),
            ("포토샵 메모 좀", Lang::Ko, &["photoshop", "notes"]),
            ("메모리가 부족해", Lang::Ko, &[]),
            ("get Notes up", Lang::En, &["notes"]),
            ("footnotes, please", Lang::En, &[]),
            ("Linear로 가자", Lang::Ko, &["one", "two"]),
            ("", Lang::Ko, &[]),
        ] {
            let found = apps_named(line, lang, &apps);
            let found: Vec<&str> = found.iter().map(|app| app.bundle.as_str()).collect();
            assert_eq!(found, named, "{line}");
        }
    }
}
