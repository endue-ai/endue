//! What people call the apps they use, whatever the system calls them (ADR 0989): "포토샵" is Adobe
//! Photoshop 2026, "디스코드" Discord, and "계산기" Calculator on a computer that speaks English. The names
//! are in `apps/known.txt`, those of an app that is a site too in `sites/known.txt`.

use std::collections::{HashMap, HashSet};
use std::iter::once;
use std::sync::OnceLock;

use crate::sites;
use crate::text::{normalize, rows, squeeze};

/// An app people name.
struct Known {
    /// What it goes by wherever a line names it.
    names: Vec<&'static str>,
    /// What it goes by only where a line opens something: a word that means something else too.
    opened: Vec<&'static str>,
}

impl Known {
    /// `every, name | those only where it is opened`.
    fn read(line: &'static str) -> Self {
        let (names, opened) = line.split_once(" | ").unwrap_or((line, ""));
        let each =
            |names: &'static str| names.split(", ").filter(|name| !name.is_empty()).collect();
        Self {
            names: each(names),
            opened: each(opened),
        }
    }
}

/// Every app of the list, and those that go by a name, as `plain` makes it: two do by "Acrobat".
struct Table {
    apps: Vec<Known>,
    named: HashMap<String, Vec<usize>>,
}

fn table() -> &'static Table {
    static TABLE: OnceLock<Table> = OnceLock::new();
    TABLE.get_or_init(|| {
        let lines = rows(include_str!("apps/known.txt"));
        let apps: Vec<Known> = lines.map(Known::read).collect();
        let mut named: HashMap<String, Vec<usize>> = HashMap::new();
        for (at, app) in apps.iter().enumerate() {
            for name in app.names.iter().chain(&app.opened) {
                named.entry(plain(name)).or_default().push(at);
            }
        }
        Table { apps, named }
    })
}

/// A name without its case, spaces and punctuation.
fn plain(name: &str) -> String {
    squeeze(&normalize(name))
}

fn known(name: &str) -> impl Iterator<Item = &'static Known> {
    let its = table().named.get(&plain(name)).into_iter().flatten();
    its.map(|at| &table().apps[*at])
}

/// The names of the app that `said` means only where a line opens something: Cursor's for "커서".
pub(crate) fn opened_as(said: &str) -> impl Iterator<Item = &'static str> {
    let word = plain(said);
    let its = known(said).filter(move |app| app.opened.iter().any(|name| plain(name) == word));
    its.flat_map(|app| app.names.iter().copied())
}

/// `name` without the version at its end: "Adobe Photoshop" for "Adobe Photoshop 2026". The number that
/// a name of the list ends with is no version.
fn unversioned(name: &str) -> &str {
    let apart = |c: char| matches!(c, ' ' | '-' | '_');
    let mut rest = name.trim();
    if known(rest).next().is_some() {
        return rest;
    }
    while let Some((before, last)) = rest.rsplit_once(apart) {
        let number = !last.is_empty() && last.chars().all(|c| c.is_ascii_digit() || c == '.');
        if !(number || last == "CC") || !before.contains(char::is_alphabetic) {
            break;
        }
        rest = before.trim_end_matches(apart);
    }
    rest
}

/// Adds to the names of each app what people call it besides. A name that is another app's own is left
/// to that one: beside Xcode, "Xcode 16" is not meant by "엑스코드".
pub fn nicknamed<'a>(apps: impl IntoIterator<Item = &'a mut Vec<String>>) {
    let apps: Vec<&mut Vec<String>> = apps.into_iter().collect();
    let each = |names: &[String]| -> HashSet<String> { names.iter().map(|n| plain(n)).collect() };
    let own: HashSet<String> = apps.iter().flat_map(|names| each(names)).collect();
    for names in apps {
        let mut its = each(names);
        let bare = names.iter().map(|name| unversioned(name).to_owned());
        let bare = bare.filter(|name| {
            let name = plain(name);
            its.contains(&name) || !own.contains(&name)
        });
        for name in bare.collect::<Vec<_>>() {
            let given = known(&name).flat_map(|app| app.names.iter().copied());
            let given = given.chain(sites::names(&name)).map(str::to_owned);
            for name in once(name.clone()).chain(given) {
                let said = plain(&name);
                if !own.contains(&said) && its.insert(said) {
                    names.push(name);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{App, Command, Context, Lang, Parsed, builtin, parse};

    /// What the apps of these names are called after it.
    fn named<const N: usize>(apps: [&[&str]; N]) -> [Vec<String>; N] {
        let mut apps = apps.map(|names| names.iter().map(|name| (*name).to_owned()).collect());
        nicknamed(&mut apps);
        apps
    }

    fn goes_by(app: &[&str], name: &str) -> bool {
        let [names] = named([app]);
        let bundle = String::new();
        App { bundle, names }.goes_by(name)
    }

    #[test]
    fn every_line_of_the_list_reads() {
        let mut seen = HashSet::new();
        for Known { names, opened } in &table().apps {
            let first = names.first().expect("an app has a name");
            assert!(seen.insert(plain(first)), "{first} has two lines");
            let mut its = HashSet::new();
            for name in names.iter().chain(opened) {
                assert_eq!(*name, name.trim(), "{first}");
                assert!(!name.contains('|'), "{name}");
                assert!(its.insert(plain(name)), "{first}: {name} is there twice");
                assert!(!plain(name).is_empty(), "{first}");
            }
        }
        assert!(seen.len() > 200, "{}", seen.len());
    }

    #[test]
    fn a_name_is_two_apps_only_where_both_are_called_so() {
        let shared = table().named.iter().filter(|(_, its)| its.len() > 1);
        let mut shared: Vec<&str> = shared.map(|(name, _)| name.as_str()).collect();
        shared.sort_unstable();
        let both = [
            "acrobat",
            "lightroom",
            "アクロバット",
            "ライトルーム",
            "라이트룸",
            "아크로뱃",
            "어도비라이트룸",
            "어도비아크로뱃",
        ];
        assert_eq!(shared, both);
    }

    #[test]
    fn an_app_that_is_named_elsewhere_is_not_in_the_list() {
        let connectors = builtin().unwrap().apps();
        for name in connectors.iter().flat_map(|app| &app.names) {
            assert_eq!(known(name).count(), 0, "{name} has a connector");
        }
        for app in &table().apps {
            for name in app.names.iter().chain(&app.opened) {
                assert_eq!(sites::names(name).count(), 0, "{name} is a site's");
            }
        }
    }

    #[test]
    fn an_app_goes_by_what_people_call_it() {
        for (app, names) in [
            (
                &["Adobe Photoshop 2026"][..],
                &[
                    "포토샵",
                    "Photoshop",
                    "어도비 포토샵",
                    "フォトショップ",
                    "Adobe Photoshop",
                ][..],
            ),
            (&["Adobe Photoshop CC 2019"], &["포토샵"]),
            (
                &["Adobe Premiere 2026"],
                &["프리미어 프로", "Adobe Premiere Pro"],
            ),
            (&["GIMP-2.10"], &["김프", "GIMP"]),
            (&["CleanMyMac_5"], &["클린 마이맥"]),
            (&["Cinema 4D 2025"], &["시네마 4D", "Cinema 4D"]),
            (&["Autodesk Fusion 360"], &["퓨전 360", "Autodesk Fusion"]),
            (&["Firefox"], &["파이어폭스", "火狐浏览器"]),
            // By the name the system shows in one language, those of the others.
            (&["계산기"], &["Calculator", "計算機", "Taschenrechner"]),
            (&["활성 상태 보기", "Activity Monitor"], &["활동 모니터"]),
            (&["지도"], &["Maps", "Apple Maps"]),
            // By a site's.
            (&["Discord"], &["디스코드", "디코"]),
            (&["Yahoo"], &["야후", "ヤフー"]),
            // By nobody's but its own, less its version.
            (&["Jot 3"], &["Jot", "Jot 3"]),
        ] {
            for name in names {
                assert!(goes_by(app, name), "{app:?}: {name}");
            }
        }
    }

    #[test]
    fn a_word_that_means_something_else_is_no_name_of_the_app() {
        for (app, word) in [
            ("Cursor", "커서"),
            ("LINE", "라인"),
            ("Maps", "지도"),
            ("Adobe Illustrator 2026", "일러스트"),
            ("League of Legends", "롤"),
        ] {
            assert!(!goes_by(&[app], word), "{app}: {word}");
            let mut names = opened_as(word);
            assert!(names.any(|name| goes_by(&[app], name)), "{app}: {word}");
        }
        for name in ["Cursor", "포토샵", "디스코드", "없는 앱", "", " "] {
            assert_eq!(opened_as(name).count(), 0, "{name}");
        }
    }

    #[test]
    fn a_version_is_what_ends_a_name_in_digits() {
        for (name, bare) in [
            ("Adobe Photoshop 2026", "Adobe Photoshop"),
            ("Adobe Photoshop CC 2019", "Adobe Photoshop"),
            ("Blender 4.2", "Blender"),
            ("GIMP-2.10", "GIMP"),
            ("Half-Life 2", "Half-Life"),
            ("  Bear 2 ", "Bear"),
            ("Cinema 4D", "Cinema 4D"),
            ("1Password", "1Password"),
            ("iTerm2", "iTerm2"),
            ("Studio 3T", "Studio 3T"),
            ("Fusion 360", "Fusion 360"),
            ("2048", "2048"),
            ("2048 2", "2048 2"),
            ("한글 2024", "한글"),
            ("CC", "CC"),
            ("-", "-"),
            ("", ""),
        ] {
            assert_eq!(unversioned(name), bare.trim(), "{name}");
        }
    }

    #[test]
    fn what_is_another_apps_own_name_is_left_to_it() {
        let [old, new] = named([&["Xcode 16"], &["Xcode"]]);
        assert_eq!(old, ["Xcode 16"]);
        assert_eq!(new[..2], ["Xcode", "엑스코드"]);
        // Two of one app both go by its names, and one of them by neither of what the other is.
        let [one, two] = named([&["Adobe Photoshop 2025"], &["Adobe Photoshop 2026"]]);
        assert_eq!(one[1..], two[1..]);
        assert!(one.contains(&"포토샵".to_owned()));
        let [reader, acrobat] = named([&["Adobe Acrobat Reader"], &["Adobe Acrobat"]]);
        assert!(
            reader.contains(&"아크로뱃".to_owned()) && acrobat.contains(&"아크로뱃".to_owned())
        );
        assert!(!reader.contains(&"Adobe Acrobat".to_owned()), "{reader:?}");
        // An app whose own name is what people call another.
        let [figma, own] = named([&["Figma"], &["피그마"]]);
        assert!(!figma.contains(&"피그마".to_owned()), "{figma:?}");
        assert_eq!(own[0], "피그마");
    }

    #[test]
    fn a_line_names_an_app_by_it_and_not_by_a_word_near_it() {
        let app = |name: &str| App {
            bundle: name.to_owned(),
            names: vec![name.to_owned()],
        };
        let names = ["Keynote", "Claude", "Adobe Photoshop 2026", "Cursor"];
        let context = Context {
            apps: names.map(app).to_vec(),
            ..Context::default()
        };
        for (line, name) in [
            ("키노트 열어", "Keynote"),
            ("포토샵 열어 줘", "Adobe Photoshop 2026"),
            ("클로드로", "Claude"),
        ] {
            let parsed = parse(line, Lang::Ko, &context);
            let Parsed::Command(Command::OpenApp(app) | Command::SwitchApp(app)) = &parsed else {
                panic!("{line}: {parsed:?}");
            };
            assert_eq!(app.name, name, "{line}");
        }
        for line in ["키보드 열어", "블로그 열어", "포토샷 열어", "커서 열어"] {
            assert_eq!(parse(line, Lang::Ko, &context), Parsed::Unknown, "{line}");
        }
    }

    #[test]
    fn a_name_is_added_once_and_the_apps_own_come_first() {
        let [names] = named([&["Visual Studio Code", "VS Code"]]);
        assert_eq!(names, ["Visual Studio Code", "VS Code"]);
        let [names] = named([&["포토샵", "Adobe Photoshop 2026", "포토샵", ""]]);
        assert_eq!(names[..4], ["포토샵", "Adobe Photoshop 2026", "포토샵", ""]);
        let mut said: Vec<String> = names[4..].iter().map(|name| plain(name)).collect();
        let all = said.len();
        said.sort_unstable();
        said.dedup();
        assert_eq!(
            (said.len(), said.contains(&"포토샵".to_owned())),
            (all, false)
        );
        let again = |names: Vec<String>| {
            let mut apps = [names.clone()];
            nicknamed(&mut apps);
            assert_eq!(apps[0], names);
        };
        again(names);
        nicknamed([]);
        assert_eq!(named([&[]]), [Vec::<String>::new()]);
        assert_eq!(Lang::ALL.len(), 6, "the list has names in each language");
    }
}
