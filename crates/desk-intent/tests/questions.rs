//! At most four questions; the app and on questions only when a row needs them and apps run.

use desk_intent::{ACTION, APP, CHAT, Catalogue, MOST_APPS, ON, questions};

#[test]
fn a_line_asks_action_app_and_on() {
    let catalogue = Catalogue::builtin();
    let apps = vec!["Safari".to_owned(), "Notes".to_owned()];
    let asked = questions(&catalogue, "put Safari on the left half", &apps);
    assert_eq!(asked.text, "put Safari on the left half");
    let names: Vec<&str> = asked.questions.keys().map(String::as_str).collect();
    assert_eq!(names, vec![ACTION, APP, ON]);
    assert!(asked.questions.len() <= 4);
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
