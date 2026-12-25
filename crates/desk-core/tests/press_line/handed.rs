//! What the brain hears of a line that was not pressed, and what the decision model is asked.

use std::sync::Arc;

use desk_intent::Decision;
use desk_intent::fake::FakeDecisions;
use serde_json::json;

use super::desk::*;
use super::quick_desk::{MODEL, set_desk, thresholds};
use super::support::*;

#[test]
fn a_press_that_comes_to_nothing_is_the_brains_with_what_was_tried() {
    let desk = desk("press-handed", None);
    let line = "크롬에서 장바구니 눌러";
    let turn = desk.say(line, &missing());
    assert_eq!(turn.invoked, pressing("장바구니", Some("Google Chrome")));
    assert!(turn.completed && turn.said.contains(line), "{turn:?}");
    assert!(turn.tools.is_empty(), "no step of hers yet: {turn:?}");
    let told = desk.told();
    assert_eq!((told.len(), told[1].text.as_str()), (2, line));
    let words = &told[0].text;
    for part in [
        r#"endue_computer_steps {"app":"Google Chrome","steps":[{"press":"장바구니"}]}"#,
        "Nothing here is called that.",
        "2 Button “결제하기”",
        "with no look first",
    ] {
        assert!(words.contains(part), "{part}: {words}");
    }
    // The next line is another request.
    desk.went_to_brain("오늘 뭐 하지");
    // An app that shows nothing says why, and is looked at first.
    desk.say(line, &failed("no window to look at"));
    let words = desk.told()[0].text.clone();
    assert!(
        words.contains("no window to look at") && !words.contains("no look first"),
        "{words}"
    );
    // What a window shows goes with a line only as the person lets it.
    set_desk(&desk.core, "eris.context", json!(false));
    desk.say(line, &missing());
    assert_eq!(desk.told().len(), 1, "the line alone");
}

#[test]
fn a_picture_the_press_answered_with_goes_with_the_line() {
    let desk = desk("press-picture", None);
    let mut answer = missing();
    let pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    answer["result"]["image"] = json!(pixel);
    answer["result"]["mediaType"] = json!("image/png");
    desk.say("장바구니 눌러", &answer);
    let told = serde_json::to_value(desk.told()).unwrap();
    let told = told.as_array().unwrap();
    assert!(
        !told[0]["text"].as_str().unwrap().contains(pixel),
        "never as text"
    );
    let pictures: Vec<_> = told.iter().filter(|part| part["type"] == "image").collect();
    assert_eq!(pictures.len(), 1);
}

#[test]
fn the_desk_itself_and_the_apps_the_person_keeps_are_not_pressed_in() {
    let desk = desk("press-kept", None);
    let own = i32::try_from(std::process::id()).unwrap();
    for front in [own, SECRETS] {
        desk.computer.bring_to_front(front);
        desk.went_to_brain("저장 눌러");
    }
    desk.went_to_brain("1Password에서 복사 눌러");
    desk.computer.bring_to_front(MAIL);
    for list in ["eris.context-skip", "eris.seen-skip"] {
        set_desk(&desk.core, list, json!("com.apple.mail"));
        desk.went_to_brain("보내기 눌러");
        desk.went_to_brain("메일에서 보내기 눌러");
        set_desk(&desk.core, list, json!(""));
    }
    let turn = desk.say("보내기 눌러", &made("보내기", "changed"));
    assert_eq!(turn.invoked, pressing("보내기", None));
}

#[test]
fn what_only_points_asks_or_is_too_long_is_the_brains() {
    let desk = desk("press-other", None);
    let long = format!("“{}” 눌러", "아주 긴 이름 ".repeat(30));
    for line in [
        "이거 눌러",
        "저장 눌러?",
        "저장 누르지 마",
        "버튼이 뭐야",
        &long,
    ] {
        desk.went_to_brain(line);
    }
}

#[test]
fn a_desk_whose_computer_app_is_off_presses_nothing() {
    let desk = desk("press-off", None);
    set_enabled(&desk.core, COMPUTER, false);
    desk.went_to_brain("저장 눌러");
    desk.turn_on();
    let turn = desk.say("저장 눌러", &made("저장", "changed"));
    assert_eq!(turn.said, "‘저장’ 눌렀어요.");
}

/// Whether the decision model is asked which control is meant, once per invocation.
fn choosing(desk: &Desk, line: &str) -> (Vec<(String, serde_json::Value)>, serde_json::Value) {
    let mut chosen = json!(null);
    let turn = desk.say_to(line, &mut |invoked| {
        let params = json!({ "step": "보내기", "around": "The app in front is Chrome.",
            "controls": ["Button: 로그인", "Button: 전송"], "invocationId": invoked["invocationId"],
            "scope": { "permission": "computer:see" } });
        chosen = call(&desk.core, COMPUTER, "computer.choose", params).unwrap();
        made("전송", "changed")
    });
    (turn.invoked, chosen)
}

#[test]
fn words_that_may_ask_for_more_press_only_what_is_called_just_that() {
    let answer = Decision::picked(MODEL, &[("control_1", "c002", 0.99)]);
    let decisions = Arc::new(FakeDecisions::answering(answer));
    let desk = tuned("press-named", Some(Arc::clone(&decisions)), |core| {
        core.with_control_thresholds(thresholds())
    });
    grant(
        &desk.core,
        COMPUTER,
        json!({ "permission": "computer:see" }),
    );
    // A plain press: the model says which control is meant, and is asked nothing before.
    let (invoked, chosen) = choosing(&desk, "보내기 눌러");
    assert_eq!(
        (invoked, chosen),
        (pressing("보내기", None), json!({ "chosen": 1 }))
    );
    assert_eq!(decisions.asked().len(), 1);
    // One that may ask for two things: the model is asked about the line, picks nothing it knows,
    // and is not asked which control the words mean.
    let (invoked, chosen) = choosing(&desk, "저장하고 닫기 눌러");
    assert_eq!(
        (invoked, chosen),
        (pressing("저장하고 닫기", None), json!({ "why": "off" }))
    );
    assert_eq!(decisions.asked().len(), 2);
    // Nothing is called that: the line is the brain's, for both things.
    let turn = desk.say("저장하고 닫기 눌러", &missing());
    assert!(turn.said.contains("저장하고 닫기 눌러"), "{turn:?}");
    assert_eq!(desk.turns(), 1);
}

#[test]
fn the_decision_model_says_what_the_grammar_does_not_read() {
    let press = ("action", "computer.press", 0.95);
    let decisions = Arc::new(FakeDecisions::failing());
    let desk = desk("press-picked", Some(Arc::clone(&decisions)));
    for (line, app, name, runs_in) in [
        // The line itself says which control is meant.
        (
            "이 상품 장바구니에 담아 줘",
            None,
            "이 상품 장바구니에 담아 줘",
            None,
        ),
        (
            "go on to the next page",
            Some("a1"),
            "go on to the next page",
            Some("Google Chrome"),
        ),
        // The name the grammar reads in it is nearer to the control's.
        (
            "약관에 동의하고 계속 눌러",
            Some("none"),
            "약관에 동의하고 계속",
            None,
        ),
    ] {
        let app = app.map(|app| ("app", app, 0.9));
        let answers: Vec<_> = [press].into_iter().chain(app).collect();
        decisions.set(Decision::picked(MODEL, &answers));
        let turn = desk.say(line, &made("계속", "changed"));
        assert_eq!(turn.invoked, pressing(name, runs_in), "{line}");
        assert!(turn.completed, "{line}: {turn:?}");
    }
    assert_eq!(desk.turns(), 0);
    // Sure of a press and not of the app it is in: the brain's.
    decisions.set(Decision::picked(MODEL, &[press, ("app", "a1", 0.4)]));
    desk.went_to_brain("이 상품 장바구니에 담아 줘");
}

#[test]
fn an_app_is_opened_by_what_people_call_it_and_music_is_no_app() {
    let desk = desk("press-apps", None);
    let open = json!({ "id": "endue.computer.open", "title": "open" });
    call(&desk.core, COMPUTER, "cmd.register", open).unwrap();
    let opened = (
        "endue.computer.open".to_owned(),
        json!({ "app": "Google Chrome" }),
    );
    // The line right after hears of none still going, however soon it is said.
    for _ in 0..8 {
        let turn = desk.say("크롬 열어 줘", &json!({ "result": { "ok": true } }));
        assert_eq!(turn.invoked, std::slice::from_ref(&opened));
        // "Music" asks for music, whatever its app is called in another language.
        desk.went_to_brain("Music 켜 줘");
    }
}
