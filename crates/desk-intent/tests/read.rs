//! Reading an answer: a pick runs only when sure, complete and in time; anything else goes to the
//! brain with why.

use std::collections::BTreeMap;
use std::time::Duration;

use desk_intent::{
    Catalogue, Decision, Pick, Reason, Scored, There, Thresholds, Way, number_in, read,
};
use desk_spoken::{App, Lang, language_of};
use serde_json::json;

const MODEL: &str = "provider/model-1";
const IN_TIME: Duration = Duration::from_millis(200);
const DEADLINE: Duration = Duration::from_millis(600);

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

/// What `line` may mean where Safari and Notes run and Photoshop does not.
fn there(line: &str, lang: &str) -> There {
    let app = |names: &[&str]| App {
        bundle: names[0].to_owned(),
        names: names.iter().map(|name| (*name).to_owned()).collect(),
    };
    let running = [app(&["Safari"]), app(&["Notes"])];
    There::of(
        (line, lang),
        &running,
        &[app(&["Adobe Photoshop", "포토샵"])],
    )
}

/// What is done with `decision` about `line` on an English desk.
fn way(decision: &Decision, line: &str) -> Way {
    way_in(decision, line, language_of(line, Lang::En).unwrap().code())
}

fn way_in(decision: &Decision, line: &str, lang: &str) -> Way {
    read(
        decision,
        &Catalogue::builtin(),
        &thresholds(),
        (line, lang),
        &there(line, lang),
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
fn a_press_on_the_screen_carries_the_persons_own_words() {
    let press = ("action", "computer.press", 0.95);
    let line = "에어루프 프로 장바구니에 담아 줘";
    for (app, args) in [
        (None, json!({ "steps": [{ "press": line }] })),
        (
            Some(("app", "none", 0.9)),
            json!({ "steps": [{ "press": line }] }),
        ),
        (
            Some(("app", "a1", 0.9)),
            json!({ "app": "Safari", "steps": [{ "press": line }] }),
        ),
    ] {
        let answers: Vec<_> = [press].into_iter().chain(app).collect();
        let Way::Pick(pick) = way(&Decision::picked(MODEL, &answers), line) else {
            panic!("a sure pick runs");
        };
        assert_eq!(pick.command, "endue.computer.steps");
        assert_eq!(json!(pick.args), args);
        assert_eq!(pick.said, "눌렀어요.");
    }
    // Which app is not sure: it is not pressed in the one in front.
    // Nor where the line names one that is not here.
    for app in [
        ("app", "a1", 0.5),
        ("app", "none", 0.5),
        ("app", "a9", 0.9),
        ("app", "a0", 0.9),
        ("app", "a", 0.9),
        ("app", "other", 0.9),
    ] {
        let decision = Decision::picked(MODEL, &[press, app]);
        assert_eq!(
            way(&decision, line),
            Way::Brain(Reason::Missing("app")),
            "{app:?}"
        );
    }
}

#[test]
fn a_website_is_read_from_the_line() {
    let web = ("action", "web.open", 0.95);
    let line = "심심한데 유튜브나 좀 볼까";
    // Which browser it opens in is for the desk to read off the line, not for the model to say.
    for app in [None, Some(("app", "a1", 0.9)), Some(("app", "a1", 0.5))] {
        let answers: Vec<_> = [web].into_iter().chain(app).collect();
        let Way::Pick(pick) = way(&Decision::picked(MODEL, &answers), line) else {
            panic!("a sure pick runs");
        };
        assert_eq!(pick.command, "endue.computer.open");
        assert_eq!(
            json!(pick.args),
            json!({ "url": "https://www.youtube.com/" })
        );
        assert_eq!(pick.said, "열었어요.");
    }
    // The line names two of them, or none.
    for line in ["유튜브나 네이버 좀 볼까", "심심한데 뭐 볼까"] {
        let decision = Decision::picked(MODEL, &[web]);
        assert_eq!(way(&decision, line), Way::Brain(Reason::Missing("site")));
    }
}

#[test]
fn an_app_that_does_not_run_is_only_opened() {
    let act = |row: &str, line: &str| {
        let decision = Decision::picked(MODEL, &[("action", row, 0.95), ("app", "a1", 0.9)]);
        way(&decision, line)
    };
    let Way::Pick(pick) = act("computer.open", "포토샵이나 좀 켜 볼까") else {
        panic!("a sure pick runs");
    };
    assert_eq!(json!(pick.args), json!({ "app": "Adobe Photoshop" }));
    // What is asked of its window is not done to another's, and there is nothing to quit.
    for (row, line) in [
        ("computer.window.close", "포토샵 창 좀 닫아 줄래"),
        ("computer.place.left-half", "포토샵 좀 왼쪽에 놔 봐"),
        ("computer.quit", "포토샵 좀 꺼 줄래"),
    ] {
        assert_eq!(act(row, line), Way::Brain(Reason::Missing("app")), "{row}");
    }
    // One that runs comes after it.
    let decision = Decision::picked(
        MODEL,
        &[
            ("action", "computer.window.close", 0.95),
            ("app", "a2", 0.9),
        ],
    );
    let Way::Pick(pick) = way(&decision, "포토샵 말고 사파리 창 좀 닫아 줄래") else {
        panic!("a sure pick runs");
    };
    assert_eq!(pick.args["app"], "Safari");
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
        ("mute", "en"),
        &there("mute", "en"),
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
        &Thresholds::default(),
        ("mute", "en"),
        &there("mute", "en"),
        IN_TIME,
        DEADLINE,
    );
    assert_eq!(unscored, Way::Brain(Reason::Unscored));
}

#[test]
fn a_line_in_a_language_nothing_was_scored_in_is_never_a_pick() {
    // Korean and English are scored: how sure an answer about any other line must be, nobody knows.
    let decision = Decision::picked(MODEL, &[("action", "system.mute", 0.99)]);
    for (line, lang) in [
        ("ミュートにしてくれる？", "ja"),
        ("能不能安静一点", "zh"),
        ("tu peux couper le son ?", "fr"),
        ("mach das mal leise", "de"),
        ("выключи звук", "und"),
        ("mute", ""),
    ] {
        let unscored = way_in(&decision, line, lang);
        assert_eq!(unscored, Way::Brain(Reason::Unscored), "{line}");
    }
    assert!(matches!(way(&decision, "make it silent"), Way::Pick(_)));
    assert!(matches!(way(&decision, "조용히 시켜"), Way::Pick(_)));
}
