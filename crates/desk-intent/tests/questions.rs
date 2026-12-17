//! At most five questions; the app and on questions only when a row needs them and apps run;
//! the way and depth questions always (ADR 0799).

use desk_intent::{
    ACTION, APP, CHAT, Catalogue, DEPTH, DEPTHS, MOST_APPS, ON, THINGS, WAY, WORDS, questions,
};

#[test]
fn a_line_asks_action_app_and_on() {
    let catalogue = Catalogue::builtin();
    let apps = vec!["Safari".to_owned(), "Notes".to_owned()];
    let asked = questions(&catalogue, "put Safari on the left half", &apps);
    assert_eq!(asked.text, "put Safari on the left half");
    let names: Vec<&str> = asked.questions.keys().map(String::as_str).collect();
    assert_eq!(names, vec![ACTION, APP, DEPTH, ON, WAY]);
    assert!(asked.questions.len() <= 5);
    let action = &asked.questions[ACTION].criteria;
    assert_eq!(action.len(), catalogue.rows.len() + 1);
    assert!(action.contains_key(CHAT));
    assert_eq!(action["system.volume.down"], "Make the sound quieter");
    let app = &asked.questions[APP].criteria;
    assert_eq!(app["a1"], "Safari");
    assert_eq!(app["a2"], "Notes");
    assert!(app.contains_key("none"));
    let on: Vec<&str> = asked.questions[ON]
        .criteria
        .keys()
        .map(String::as_str)
        .collect();
    assert_eq!(on, vec!["none", "off", "on"]);
}

#[test]
fn no_running_app_asks_no_app_question() {
    let asked = questions(&Catalogue::builtin(), "too loud", &[]);
    assert!(!asked.questions.contains_key(APP));
}

#[test]
fn the_app_question_stays_within_the_relays_caps() {
    let apps: Vec<String> = (0..100)
        .map(|i| format!("{}{i}", "x".repeat(300)))
        .collect();
    let asked = questions(&Catalogue::builtin(), "open it", &apps);
    let app = &asked.questions[APP].criteria;
    assert_eq!(app.len(), MOST_APPS + 1);
    assert!(app.len() <= 64);
    assert!(app.values().all(|name| name.chars().count() <= 200));
}

#[test]
fn the_request_holds_only_the_line_and_names() {
    let apps = vec!["Safari".to_owned()];
    let asked = questions(&Catalogue::builtin(), "too loud", &apps);
    let body = serde_json::to_value(&asked).unwrap();
    let keys: Vec<&String> = body.as_object().unwrap().keys().collect();
    assert_eq!(keys, vec!["questions", "text"]);
    let text = body.to_string();
    assert!(!text.contains("com.apple"), "no app id is sent");
}

#[test]
fn every_line_asks_which_way_it_goes_and_how_deep_it_is() {
    let asked = questions(&Catalogue::builtin(), "how are you today", &[]);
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
