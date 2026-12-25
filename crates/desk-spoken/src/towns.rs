//! The towns people name aloud when they ask for the weather (ADR 1002): `towns/*.txt`, each with where it
//! is and every name it goes by in the desk's languages. A town that a line names is known at once, with no
//! word of the line sent anywhere.

use std::collections::HashMap;
use std::sync::OnceLock;

use crate::Lang;
use crate::letters::{han, hangul, kana};
use crate::text::{normalize, rows, squeeze, unaccented};

/// The tables, as they are written.
const WRITTEN: [&str; 2] = [
    include_str!("towns/east-asia.txt"),
    include_str!("towns/world.txt"),
];

/// A town.
#[derive(Debug, PartialEq)]
pub struct Town {
    /// Where it is, in degrees at two decimals: about a kilometre.
    pub lat: f64,
    pub lon: f64,
    /// Its time zone, `Asia/Seoul`.
    pub zone: &'static str,
    /// The town it is a part of, by one of its names.
    part_of: Option<&'static str>,
    names: Vec<Name>,
}

/// A name of a town, as it is written.
#[derive(Debug, PartialEq)]
struct Name {
    said: &'static str,
    /// The one language it goes by it in.
    only: Option<Lang>,
    /// The language it is the town's name in, before any other.
    first: Option<Lang>,
}

impl Name {
    /// `Seoul`, `fr:Nice` or `ja=東京`.
    fn read(written: &'static str) -> Self {
        let of = |mark: char| {
            let (lang, said) = written.split_once(mark)?;
            Some((Lang::from_code(lang)?, said))
        };
        let (only, first) = (of(':'), of('='));
        let said = only.or(first).map_or(written, |(_, said)| said);
        let lang = |marked: Option<(Lang, _)>| marked.map(|(lang, _)| lang);
        Self {
            said,
            only: lang(only),
            first: lang(first),
        }
    }

    /// Whether it is written in the letters of `lang`, where no other language shares them all.
    fn in_letters_of(&self, lang: Lang) -> bool {
        let has = |script: fn(char) -> bool| self.said.chars().any(script);
        match lang {
            Lang::Ko => has(hangul),
            Lang::Ja => has(kana) || has(han),
            Lang::Zh => has(han) && !has(kana),
            Lang::En | Lang::Fr | Lang::De => false,
        }
    }
}

impl Town {
    /// `37.57 126.98 Asia/Seoul | its, names`, or `37.50 127.04 Asia/Seoul in Seoul | its, names`.
    fn read(line: &'static str) -> Option<Self> {
        let (place, names) = line.split_once(" | ")?;
        let (place, part_of) = match place.split_once(" in ") {
            Some((place, whole)) => (place, Some(whole)),
            None => (place, None),
        };
        let mut place = place.split(' ');
        Some(Self {
            lat: place.next()?.parse().ok()?,
            lon: place.next()?.parse().ok()?,
            zone: place.next()?,
            part_of,
            names: names.split(", ").map(Name::read).collect(),
        })
    }

    /// Whether it is a part of `other`, as Gangnam is of Seoul.
    pub(crate) fn is_in(&self, other: &Self) -> bool {
        let whole = |of| other.names.iter().any(|name| name.said == of);
        self.part_of.is_some_and(whole)
    }

    /// What it is called in `lang`, where one name is that language's before the others.
    fn called(&self, lang: Lang) -> Option<&'static str> {
        let mut names = self.names.iter();
        let first = names.clone().find(|name| name.first == Some(lang));
        let its = first.or_else(|| {
            names.find(|name| name.in_letters_of(lang) && name.only.is_none_or(|only| only == lang))
        });
        its.map(|name| name.said)
    }
}

/// Every town, and which goes by a name, as `key` has it.
struct Known {
    towns: Vec<Town>,
    /// The town's place among them, and that of the name among its own.
    named: HashMap<String, Vec<(usize, usize)>>,
}

/// A name without its case, spaces, punctuation and accents.
pub(crate) fn key(name: &str) -> String {
    unaccented(&squeeze(&normalize(name)))
}

fn known() -> &'static Known {
    static KNOWN: OnceLock<Known> = OnceLock::new();
    KNOWN.get_or_init(|| {
        let lines = WRITTEN.into_iter().flat_map(rows);
        let towns: Vec<Town> = lines.filter_map(Town::read).collect();
        let mut named: HashMap<String, Vec<(usize, usize)>> = HashMap::new();
        for (at, town) in towns.iter().enumerate() {
            for (nth, name) in town.names.iter().enumerate() {
                named.entry(key(name.said)).or_default().push((at, nth));
            }
        }
        Known { towns, named }
    })
}

/// The town that goes by `name`, a `key`, in a line in `lang`, and the name as it is written.
pub(crate) fn town(name: &str, lang: Lang) -> Option<(&'static Town, &'static str)> {
    let mut its = known().named.get(name)?.iter().map(|(at, nth)| {
        let town = &known().towns[*at];
        (town, &town.names[*nth])
    });
    let (town, name) = its.find(|(_, name)| name.only.is_none_or(|only| only == lang))?;
    Some((town, name.said))
}

/// What the town that goes by `name` in any language is called in `lang`: "서울" for "Seoul". None where no
/// town goes by it, or none of its names is that language's before the others.
pub fn town_in(name: &str, lang: Lang) -> Option<&'static str> {
    let whole = key(name);
    // "Seongnam-si", "Gangnam-gu": what a Korean town is comes after its name in Latin letters too.
    let kinds = ["si", "gu", "gun"].iter();
    let bare = kinds.filter_map(|kind| whole.strip_suffix(kind));
    let mut names = std::iter::once(whole.as_str()).chain(bare);
    let (town, _) = names.find_map(|name| town(name, Lang::En))?;
    town.called(lang)
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;

    #[test]
    fn every_line_of_the_tables_is_a_town_somewhere() {
        let lines = WRITTEN.into_iter().flat_map(rows).count();
        let towns = &known().towns;
        assert_eq!(towns.len(), lines, "a line does not read");
        assert!(towns.len() > 450, "{}", towns.len());
        for town in towns {
            let name = town.names[0].said;
            assert!((-60.0..=72.0).contains(&town.lat), "{name}: {}", town.lat);
            assert!((-180.0..=180.0).contains(&town.lon), "{name}: {}", town.lon);
            assert!(town.zone.contains('/'), "{name}: {}", town.zone);
            // One that is a part of another is near it.
            let Some(whole) = town.part_of else { continue };
            let (whole, _) = super::town(&key(whole), Lang::En).expect(whole);
            let far = (town.lat - whole.lat).hypot(town.lon - whole.lon);
            assert!(town.is_in(whole) && far < 0.5, "{name} is {far}° away");
            assert!(!whole.is_in(town));
        }
    }

    #[test]
    fn a_name_is_one_towns_in_a_language() {
        let mut seen: HashMap<(Lang, String), usize> = HashMap::new();
        for (at, town) in known().towns.iter().enumerate() {
            for name in &town.names {
                let key = key(name.said);
                assert!(!key.is_empty(), "{:?}", town.names);
                assert_eq!(name.said, name.said.trim(), "{:?}", town.names);
                assert!(!name.said.contains([':', '=']), "{}", name.said);
                for lang in name.only.map_or(Lang::ALL.to_vec(), |lang| vec![lang]) {
                    let before = seen.insert((lang, key.clone()), at);
                    assert!(before.is_none_or(|b| b == at), "{} is two", name.said);
                }
            }
        }
    }

    #[test]
    fn a_town_goes_by_every_way_its_name_is_written() {
        let zone = |name, lang| town(&key(name), lang).map(|(town, _)| town.zone);
        for (name, lang, its) in [
            ("서울", Lang::Ko, "Asia/Seoul"),
            ("서울특별시", Lang::Ko, "Asia/Seoul"),
            ("뉴욕", Lang::Ko, "America/New_York"),
            ("New York", Lang::Ko, "America/New_York"),
            ("NEW-YORK", Lang::Fr, "America/New_York"),
            ("sao paulo", Lang::En, "America/Sao_Paulo"),
            ("Düsseldorf", Lang::De, "Europe/Berlin"),
            ("Dusseldorf", Lang::En, "Europe/Berlin"),
            ("東京", Lang::Ja, "Asia/Tokyo"),
            ("东京", Lang::Zh, "Asia/Tokyo"),
            ("Nice", Lang::Fr, "Europe/Paris"),
            ("LA", Lang::En, "America/Los_Angeles"),
        ] {
            assert_eq!(zone(name, lang), Some(its), "{name}");
        }
        // Another word in that language, a district of many towns, and none.
        for (name, lang) in [
            ("Nice", Lang::En),
            ("la", Lang::Fr),
            ("Island", Lang::En),
            ("河内", Lang::Ja),
            ("중구", Lang::Ko),
            ("오늘", Lang::Ko),
            ("", Lang::En),
        ] {
            assert_eq!(zone(name, lang), None, "{name}");
        }
    }

    #[test]
    fn a_town_is_called_what_each_language_calls_it() {
        for (name, lang, said) in [
            ("Seoul", Lang::Ko, "서울"),
            ("Seoul", Lang::Ja, "ソウル"),
            ("Seoul", Lang::Zh, "首尔"),
            ("Seongnam-si", Lang::Ko, "성남"),
            ("Gangnam-gu", Lang::Ko, "강남"),
            ("Gwangju", Lang::Ko, "광주"),
            ("Gwangju-si", Lang::Ko, "경기도 광주"),
            ("Tokyo", Lang::Ja, "東京"),
            ("Tokyo", Lang::Zh, "东京"),
            ("Guangzhou", Lang::Zh, "广州"),
            ("Guangzhou", Lang::Ja, "広州"),
            ("Munich", Lang::De, "München"),
            ("London", Lang::Fr, "Londres"),
            ("Seoul", Lang::Fr, "Séoul"),
            ("Baghdad", Lang::De, "Bagdad"),
        ] {
            assert_eq!(town_in(name, lang), Some(said), "{name} in {lang:?}");
        }
        for (name, lang) in [
            ("Seoul", Lang::En),
            ("Berlin", Lang::De),
            ("Jung-gu", Lang::Ko),
            ("Nowhere", Lang::Ko),
            ("", Lang::Ko),
        ] {
            assert_eq!(town_in(name, lang), None, "{name} in {lang:?}");
        }
    }
}
