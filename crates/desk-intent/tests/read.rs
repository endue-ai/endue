//! Reading an answer: a pick runs only when sure, complete and in time; anything else goes to the
//! brain with why.

use std::collections::BTreeMap;
use std::time::Duration;

use desk_intent::{
    Catalogue, Decision, Pick, Reason, Scored, Thresholds, Way, language_of, number_in, read,
};
use serde_json::json;

const MODEL: &str = "provider/model-1";
const IN_TIME: Duration = Duration::from_millis(200);
const DEADLINE: Duration = Duration::from_millis(1200);

fn thresholds() -> Thresholds {
    let scored = |lang: &str| Scored {
        model: MODEL.into(),
        threshold: if lang == "ko" { 0.8 } else { 0.7 },
        stricter: 0.9,
        false_acts: 0.0,
        acts: 0.8,
        examples: 40,
    };
    Thresholds(BTreeMap::from([
        ("ko".into(), Some(scored("ko"))),
        ("en".into(), Some(scored("en"))),
    ]))
}

fn apps() -> Vec<String> {
    vec!["Safari".into(), "Notes".into()]
}

fn way(decision: &Decision, line: &str) -> Way {
    read(
        decision,
        &Catalogue::builtin(),
        &thresholds(),
        line,
        &apps(),
        IN_TIME,
        DEADLINE,
    )
}

#[test]
fn a_sure_pick_runs_with_its_values() {
    let decision = Decision::picked(
        MODEL,
        &[
            ("action", "computer.place.left-half", 0.95),
            ("app", "a1", 0.9),
        ],
    );
    let Way::Pick(Pick {
        key,
        command,
        args,
        said,
    }) = way(&decision, "put Safari on the left half")
    else {
        panic!("a pick");
    };
    assert_eq!(key, "computer.place.left-half");
    assert_eq!(command, "endue.computer.place");
    assert_eq!(
        serde_json::Value::Object(args),
        json!({ "place": "left-half", "app": "Safari" })
    );
    assert!(!said.is_empty());

    let decision = Decision::picked(MODEL, &[("action", "system.volume.down", 0.85)]);
    let Way::Pick(pick) = way(&decision, "소리 좀 줄여줄래") else {
        panic!("a pick")
    };
    assert_eq!(pick.said, "소리를 줄였어요.", "said in the line's language");
}

#[test]
fn an_optional_app_may_be_left_out() {
    let decision = Decision::picked(
        MODEL,
        &[("action", "computer.place.fill", 0.9), ("app", "none", 0.9)],
    );
    let Way::Pick(pick) = way(&decision, "fill the screen") else {
        panic!("a pick")
    };
    assert_eq!(
        serde_json::Value::Object(pick.args),
        json!({ "place": "fill" })
    );
}

#[test]
fn chat_and_unknown_keys_go_to_the_brain() {
    let chat = Decision::picked(MODEL, &[("action", "chat", 0.99)]);
    assert_eq!(way(&chat, "what's the weather"), Way::Brain(Reason::Chat));
    let unknown = Decision::picked(MODEL, &[("action", "system.reboot", 0.99)]);
    assert_eq!(
        way(&unknown, "reboot"),
        Way::Brain(Reason::Unknown("system.reboot".into()))
    );
    let none = Decision::picked(MODEL, &[]);
    assert_eq!(way(&none, "too loud"), Way::Brain(Reason::Unsure));
}

#[test]
fn below_the_threshold_or_its_stricter_one_is_unsure() {
    let low = Decision::picked(MODEL, &[("action", "system.mute", 0.75)]);
    assert!(
        matches!(way(&low, "mute"), Way::Pick(_)),
        "en's threshold is 0.7"
    );
    assert_eq!(
        way(&low, "음소거 해 줘"),
        Way::Brain(Reason::Unsure),
        "ko's is 0.8"
    );
    let other = Decision::picked("provider/model-2", &[("action", "system.mute", 0.85)]);
    assert_eq!(
        way(&other, "mute"),
        Way::Brain(Reason::Unsure),
        "another model meets 0.9"
    );
    let sure = Decision::picked("provider/model-2", &[("action", "system.mute", 0.95)]);
    assert!(matches!(way(&sure, "mute"), Way::Pick(_)));
}

#[test]
fn missing_values_go_to_the_brain() {
    let no_app = Decision::picked(
        MODEL,
        &[("action", "computer.open", 0.95), ("app", "none", 0.95)],
    );
    assert_eq!(way(&no_app, "open it"), Way::Brain(Reason::Missing("app")));
    let unsure_app = Decision::picked(
        MODEL,
        &[("action", "computer.open", 0.95), ("app", "a1", 0.3)],
    );
    assert_eq!(
        way(&unsure_app, "open Safari"),
        Way::Brain(Reason::Missing("app"))
    );
    let no_on = Decision::picked(
        MODEL,
        &[("action", "system.wifi", 0.95), ("on", "none", 0.95)],
    );
    assert_eq!(way(&no_on, "wifi"), Way::Brain(Reason::Missing("on")));
    let no_number = Decision::picked(MODEL, &[("action", "system.brightness", 0.95)]);
    assert_eq!(
        way(&no_number, "brightness please"),
        Way::Brain(Reason::Missing("number"))
    );
}

#[test]
fn a_number_is_read_by_code() {
    let decision = Decision::picked(MODEL, &[("action", "system.volume.set", 0.95)]);
    let Way::Pick(pick) = way(&decision, "볼륨 40으로 해 줘") else {
        panic!("a pick")
    };
    assert_eq!(serde_json::Value::Object(pick.args), json!({ "level": 40 }));
    assert_eq!(number_in("set it to thirty", "en"), Some(30));
    assert_eq!(number_in("volume 250", "en"), None, "past 100 is no level");
    assert_eq!(number_in("louder", "en"), None);
}

#[test]
fn late_undecided_and_unscored_go_to_the_brain() {
    let decision = Decision::picked(MODEL, &[("action", "system.mute", 0.99)]);
    let catalogue = Catalogue::builtin();
    let late = read(
        &decision,
        &catalogue,
        &thresholds(),
        "mute",
        &apps(),
        DEADLINE * 2,
        DEADLINE,
    );
    assert_eq!(late, Way::Brain(Reason::Late));
    let undecided = Decision::undecided("timeout");
    assert_eq!(
        way(&undecided, "mute"),
        Way::Brain(Reason::Undecided("timeout".into()))
    );
    let unscored = read(
        &decision,
        &catalogue,
        &Thresholds::builtin(),
        "mute",
        &apps(),
        IN_TIME,
        DEADLINE,
    );
    assert_eq!(
        unscored,
        Way::Brain(Reason::Unscored),
        "no language is scored yet"
    );
}

#[test]
fn hangul_makes_a_line_korean() {
    assert_eq!(language_of("사파리 열어 줘"), "ko");
    assert_eq!(language_of("open Safari"), "en");
    assert_eq!(language_of("Safari 열어"), "ko");
}
