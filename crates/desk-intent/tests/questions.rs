//! At most five questions; the app and on questions only when a row needs them and apps run;
//! the way and depth questions always (ADR 0799).

use desk_intent::{
    ACTION, APP, CHAT, Catalogue, DEPTH, DEPTHS, MOST_APPS, Need, ON, OPEN, Row, SITE, THINGS,
    There, WAY, WORDS, questions,
};
use desk_spoken::App;

/// The apps `running` and nothing else.
fn running(apps: &[&str]) -> There {
    There {
        running: apps.iter().map(|app| (*app).to_owned()).collect(),
        ..There::default()
    }
}

#[test]
fn a_line_asks_action_app_and_on() {
    let catalogue = Catalogue::builtin();
    let there = running(&["Safari", "Notes"]);
    let asked = questions(&catalogue, "put Safari on the left half", &there);
    assert_eq!(asked.text, "put Safari on the left half");
    let names: Vec<&str> = asked.questions.keys().map(String::as_str).collect();
    assert_eq!(names, vec![ACTION, APP, DEPTH, ON, WAY]);
    assert!(asked.questions.len() <= 5);
    let action = &asked.questions[ACTION].criteria;
    let needs_site = |row: &&Row| row.needs().contains(&Need::Site);
    let without = catalogue.rows.iter().filter(needs_site).count();
    assert_eq!(action.len(), catalogue.rows.len() - without + 1);
    assert!(action.contains_key(CHAT));
    assert_eq!(action["system.volume.down"], "Make the sound quieter");
    let app = &asked.questions[APP].criteria;
    assert_eq!(app["a1"], "Safari");
    assert_eq!(app["a2"], "Notes");
    // An app that is not here is not the one in front.
    assert_eq!(app["none"], "`message` names no app");
    assert!(app.contains_key("other"));
    assert_eq!(app.len(), 4);
    let on: Vec<&str> = asked.questions[ON]
        .criteria
        .keys()
        .map(String::as_str)
        .collect();
    assert_eq!(on, vec!["none", "off", "on"]);
}

#[test]
fn a_website_is_a_choice_only_for_a_line_that_names_one() {
    let told = |line: &str, lang: &str| {
        let there = There::of((line, lang), &[], &[]);
        let asked = questions(&Catalogue::builtin(), line, &there);
        let action = &asked.questions[ACTION].criteria;
        assert!(action.len() <= 64 && action.values().all(|when| !when.contains('$')));
        // The one or the other, never both.
        assert_ne!(
            action.contains_key(SITE),
            action.contains_key(OPEN),
            "{line}"
        );
        action.get(SITE).cloned()
    };
    for (line, lang, site) in [
        ("심심한데 유튜브나 좀 볼까", "ko", "YouTube (youtube.com)"),
        ("네이버 지도로 좀 볼까", "ko", "Naver Map (map.naver.com)"),
        ("is Amazon any good", "en", "Amazon (amazon.com)"),
        ("Amazonでも見ようかな", "ja", "Amazon (amazon.co.jp)"),
    ] {
        let when = told(line, lang).unwrap_or_default();
        assert!(when.starts_with(&format!("Open {site} ")), "{line}: {when}");
    }
    for (line, lang) in [
        ("소리 좀 줄여줄래", "ko"),
        ("유튜브랑 네이버 중에 뭐 볼까", "ko"),
        ("알리바이가 뭐야", "ko"),
        ("the youtubers I follow", "en"),
        ("", "en"),
        // A language the desk does not speak.
        ("algo en YouTube", "es"),
    ] {
        assert_eq!(told(line, lang), None, "{line}");
    }
}

#[test]
fn an_app_that_does_not_run_is_listed_before_those_that_do() {
    let there = There {
        closed: vec!["Photoshop".to_owned()],
        ..running(&["Safari"])
    };
    let asked = questions(&Catalogue::builtin(), "포토샵이나 좀 켜 볼까", &there);
    let app = &asked.questions[APP].criteria;
    assert_eq!(
        (app["a1"].as_str(), app["a2"].as_str()),
        ("Photoshop", "Safari")
    );
}

#[test]
fn no_app_to_name_asks_no_app_question() {
    let asked = questions(&Catalogue::builtin(), "too loud", &There::default());
    assert!(!asked.questions.contains_key(APP));
}

#[test]
fn the_app_question_stays_within_the_relays_caps() {
    let apps = (0..100).map(|i| format!("{i}{}", "x".repeat(300)));
    let there = There {
        closed: vec!["Photoshop".to_owned()],
        running: apps.collect(),
        ..There::default()
    };
    let asked = questions(&Catalogue::builtin(), "open it", &there);
    let app = &asked.questions[APP].criteria;
    assert_eq!(app.len(), MOST_APPS + 2);
    assert!(app.len() <= 64);
    assert!(app.values().all(|name| name.chars().count() <= 200));
    // The one the line names is never what is left out.
    assert_eq!(app["a1"], "Photoshop");
}

#[test]
fn the_request_holds_only_the_line_and_names() {
    let app = |bundle: &str, name: &str| App {
        bundle: bundle.to_owned(),
        names: vec![name.to_owned()],
    };
    let runs = [app("com.apple.Safari", "Safari")];
    let closed = [
        app("com.apple.Notes", "Notes"),
        app("com.apple.Mail", "Mail"),
    ];
    let there = There::of(("get Notes up", "en"), &runs, &closed);
    let asked = questions(&Catalogue::builtin(), "get Notes up", &there);
    let body = serde_json::to_value(&asked).unwrap();
    let keys: Vec<&String> = body.as_object().unwrap().keys().collect();
    assert_eq!(keys, vec!["questions", "text"]);
    let text = body.to_string();
    assert!(!text.contains("com.apple"), "no app id is sent");
    assert!(
        text.contains("Notes") && !text.contains("Mail"),
        "nor what else there is"
    );
}

#[test]
fn every_line_asks_which_way_it_goes_and_how_deep_it_is() {
    let asked = questions(
        &Catalogue::builtin(),
        "how are you today",
        &There::default(),
    );
    let way: Vec<&str> = asked.questions[WAY]
        .criteria
        .keys()
        .map(String::as_str)
        .collect();
    assert_eq!(way, vec![THINGS, WORDS]);
    let depth = &asked.questions[DEPTH].criteria;
    assert!(DEPTHS.iter().all(|key| depth.contains_key(*key)));
    for question in asked.questions.values() {
        assert!(question.instructions.chars().count() <= 240);
        assert!(question.criteria.values().all(|c| c.chars().count() <= 200));
    }
}
