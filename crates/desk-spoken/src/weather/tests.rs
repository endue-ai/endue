//! What asks for the weather and nothing else, and what does not: in Korean (`tests/korean.rs`), in the
//! desk's five other languages (`tests/others.rs`), and in all of them.

use super::*;

mod korean;
mod others;

/// The day and the place a line asks the weather of; no place is the person's own.
fn read_as(line: &str, desk: Lang) -> Option<(&'static str, &'static str)> {
    let asked = weather(line, desk).filter(|asked| asked.plain)?;
    Some((asked.day.unwrap_or("-"), place_of(&asked)))
}

fn place_of(asked: &Weather) -> &'static str {
    match asked.place {
        Some(Place::In(_, name)) => name,
        Some(Place::Here) => "here",
        None => "-",
    }
}

fn each(desk: Lang, lines: &[(&str, &str, &str)]) {
    for (line, day, place) in lines {
        assert_eq!(read_as(line, desk), Some((*day, *place)), "{line}");
    }
}

fn none(desk: Lang, lines: &[&str]) {
    for line in lines {
        assert_eq!(read_as(line, desk), None, "{line}");
    }
}

/// The words around a request, what the line's voice left out and what a hand types: none of it matters.
#[test]
fn case_spaces_marks_and_accents_do_not_matter() {
    each(
        Lang::En,
        &[
            ("WEATHER IN PARIS", "-", "Paris"),
            ("  weather   in  paris!! ", "-", "Paris"),
            ("weather, paris", "-", "Paris"),
        ],
    );
    each(
        Lang::Fr,
        &[("meteo a montreal", "-", "Montréal"), ("MÉTÉO", "-", "-")],
    );
    each(
        Lang::Ko,
        &[
            ("오 늘 날 씨", "today", "-"),
            ("오늘 날씨!!", "today", "-"),
            ("LA날씨", "-", "LA"),
            ("los angeles 날씨", "-", "Los Angeles"),
        ],
    );
}

/// A desk speaks one language and its person may say a line in another.
#[test]
fn a_line_is_read_in_the_language_it_is_said_in() {
    let said_in = |line: &str, desk| weather(line, desk).map(|asked| asked.lang);
    assert_eq!(
        said_in("what's the weather today?", Lang::Ko),
        Some(Lang::En)
    );
    assert_eq!(said_in("오늘 날씨 어때?", Lang::En), Some(Lang::Ko));
    assert_eq!(said_in("明日の天気は？", Lang::Ko), Some(Lang::Ja));
    assert_eq!(said_in("明天天气怎么样？", Lang::Ko), Some(Lang::Zh));
    assert_eq!(
        said_in("Wie wird das Wetter morgen?", Lang::De),
        Some(Lang::De)
    );
}

/// A long line is another's, and one made of these words alone is read without going round in circles.
#[test]
fn a_long_line_ends_quickly() {
    let started = std::time::Instant::now();
    let long = "오늘 날씨 알려 줘 ".repeat(400);
    assert_eq!(weather(&long, Lang::Ko), None);
    for line in [
        "오늘오늘오늘오늘오늘오늘오늘오늘오늘오늘오늘오늘오늘오늘오늘오늘오늘오늘오늘오늘내일",
        "the the the the the the the the the the the the the the the the the the the the the the the x",
        "이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이이",
        "今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今今",
    ] {
        let _ = weather(line, Lang::Ko);
    }
    assert!(started.elapsed().as_secs() < 2, "{:?}", started.elapsed());
}

/// Each line of each language's words says what its first word is, one the reader knows.
#[test]
fn every_line_of_the_words_reads() {
    let days = [
        "today",
        "tomorrow",
        "after-tomorrow",
        "week",
        "weekend",
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
        "sunday",
    ];
    for lang in [Lang::Ko, Lang::En, Lang::Ja, Lang::Zh, Lang::Fr, Lang::De] {
        let its: Vec<Is> = words(lang).values().flatten().copied().collect();
        for day in days {
            assert!(its.contains(&Is::Day(day)), "{lang:?} has no {day}");
        }
        for is in &its {
            if let Is::Day(day) = is {
                assert!(days.contains(day), "{lang:?}: {day}");
            }
        }
        assert!(
            its.contains(&Is::Weather) && its.contains(&Is::Here),
            "{lang:?}"
        );
        // What a word is about is one thing; only a small one may be several ("in", "für", "では").
        for (word, is) in words(lang) {
            assert!(!word.is_empty(), "{lang:?} has an empty word");
            let about = |is: &&Is| matches!(is, Is::Weather | Is::Degrees | Is::Day(_) | Is::Here);
            let about = is.iter().filter(about).count();
            assert!(about == 0 || is.len() == 1, "{lang:?} {word}: {is:?}");
        }
    }
}
