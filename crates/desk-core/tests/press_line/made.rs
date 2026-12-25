//! What is pressed with no turn of the brain, and what is said of it.

use std::thread;
use std::time::{Duration, Instant};

use desk_computer::fake::Call;
use serde_json::{Value, json};

use super::desk::*;
use super::quick_desk::{Turn, set_desk};
use super::support::*;

const ACT: &str = "computer.ax.perform";

fn button(name: &str) -> Value {
    json!([{ "press": name }])
}

/// A press of Chrome's `at`th button, as the computer app makes it for `invoked`.
fn act(at: u32, invoked: &Value) -> Value {
    let element = json!({ "pid": CHROME, "path": [0, at] });
    json!({ "element": element, "action": "press", "invocationId": invoked["invocationId"],
        "scope": { "permission": "computer:control" } })
}

#[test]
fn a_press_is_made_without_the_brain_and_said_in_the_lines_language() {
    let desk = desk("press-said", None);
    for (language, line, name, said) in [
        ("ko", "저장 눌러", "저장", "‘저장’ 눌렀어요."),
        ("ko", "press Save", "Save", "Pressed “Save”."),
        ("en", "「保存」を押して", "保存", "「保存」を押しました。"),
        ("en", "请点击保存", "保存", "已点按“保存”。"),
        (
            "fr",
            "Clique sur Envoyer",
            "Envoyer",
            "J’ai appuyé sur « Envoyer ».",
        ),
        ("de", "Klicke auf Senden", "Senden", "„Senden“ gedrückt."),
    ] {
        set_desk(&desk.core, "language", json!(language));
        let turn = desk.say(line, &made(name, "changed"));
        assert!(turn.completed, "{line}: {turn:?}");
        assert_eq!(turn.invoked, asked(button(name), None), "{line}");
        assert_eq!(turn.said, said, "{line}");
        let [step, result] = turn.tools.as_slice() else {
            panic!("{line}: the step and its result: {turn:?}");
        };
        assert_eq!(
            (&result["ok"], &result["gist"]),
            (&json!(true), &json!(name))
        );
        assert!(step.get("gist").is_none(), "{line}: {step}");
    }
    assert_eq!(desk.turns(), 0, "the brain heard none of them");
}

#[test]
fn what_came_of_it_is_said_and_by_the_name_on_the_screen() {
    let desk = desk("press-came", None);
    let line = "저장 버튼 좀 눌러 줄래?";
    for (answer, said) in [
        (made("저장", "changed"), "‘저장’ 눌렀어요."),
        (made("저장", "same"), "‘저장’ 눌렀는데 화면은 그대로예요."),
        (
            made("저장", "unsure"),
            "‘저장’ 눌렀는데, 됐는지는 화면으로 알 수 없어요.",
        ),
        // An act that says nothing of what it changed, on what has no name.
        (
            json!({ "result": { "done": ["pressed Button"] } }),
            "눌렀어요.",
        ),
        (
            json!({ "result": { "done": ["pressed Button"], "outcome": "same" } }),
            "눌렀는데 화면은 그대로예요.",
        ),
    ] {
        let turn = desk.say(line, &answer);
        assert_eq!(turn.invoked, asked(button("저장 버튼"), None));
        assert_eq!(turn.said, said, "{answer}");
        assert_eq!(turn.tools[1]["ok"], true);
    }
    assert_eq!(desk.turns(), 0);
}

#[test]
fn keys_and_an_app_by_any_of_its_names_are_read_from_the_line() {
    let desk = desk("press-where", None);
    let chrome = Some("Google Chrome");
    for (line, steps, app) in [
        ("엔터 눌러", json!([{ "keys": "enter" }]), None),
        (
            "press Cmd+Shift+T in Chrome",
            json!([{ "keys": "cmd+shift+t" }]),
            chrome,
        ),
        ("크롬에서 로그인 눌러 줘", button("로그인"), chrome),
        ("click Sign in in Google Chrome", button("Sign in"), chrome),
        ("메일에서 보내기 눌러", button("보내기"), Some("메일")),
    ] {
        let turn = desk.say(line, &made("", "changed"));
        assert_eq!(turn.invoked, asked(steps, app), "{line}");
        assert!(turn.completed && turn.tools.len() == 2, "{line}: {turn:?}");
    }
    // An app that is named is worked in from anywhere, the desk's own windows too.
    let own = i32::try_from(std::process::id()).unwrap();
    desk.computer.bring_to_front(own);
    let turn = desk.say("크롬에서 로그인 눌러 줘", &made("로그인", "changed"));
    assert_eq!(turn.invoked, asked(button("로그인"), chrome));
    assert_eq!(desk.turns(), 0);
}

#[test]
fn it_is_her_act_so_what_pays_asks_and_a_no_ends_the_turn() {
    let desk = desk("press-asks", None);
    grant(
        &desk.core,
        COMPUTER,
        json!({ "permission": "computer:control" }),
    );
    let press = |at: u32, answer: &'static str| -> (Turn, bool) {
        let mut asked = false;
        let turn = desk.say_to(&format!("{} 눌러", BUTTONS[at as usize]), &mut |invoked| {
            let act = || call(&desk.core, COMPUTER, ACT, act(at, invoked));
            let done = match answer {
                "" => act(),
                _ => {
                    asked = true;
                    held(&desk.core, &desk.deliveries, answer, act).1
                }
            };
            match done {
                Ok(_) => made(BUTTONS[at as usize], "changed"),
                Err(why) => failed(&why.message),
            }
        });
        (turn, asked)
    };
    // What costs nothing asks nothing.
    let (turn, _) = press(0, "");
    assert_eq!(
        (turn.said.as_str(), desk.computer.acts().len()),
        ("‘로그인’ 눌렀어요.", 1)
    );
    let (turn, asked) = press(1, "deny");
    assert!(asked && turn.completed);
    assert_eq!(turn.said, "누르지 않았어요.");
    assert_eq!((&turn.tools[1]["ok"], turn.tools.len()), (&json!(false), 2));
    assert_eq!(desk.computer.acts().len(), 1, "nothing was pressed");
    // A no in one request says nothing of the next.
    let (turn, _) = press(1, "once");
    assert_eq!(turn.said, "‘결제하기’ 눌렀어요.");
    let last = desk.computer.acts().pop();
    assert!(matches!(last, Some(Call::Perform(at, _)) if at.path == [0, 1]));
    assert_eq!(desk.turns(), 0, "no turn of hers follows a no");
}

#[test]
fn a_turn_that_is_stopped_says_nothing_more_and_is_not_the_brains() {
    let desk = desk("press-stopped", None);
    let start = Instant::now();
    let turn = desk.say_to("저장 눌러", &mut |invoked| {
        let params =
            json!({ "turnId": invoked["turn"], "scope": { "permission": "brain:converse" } });
        let stopped = call(&desk.core, "desk", "brain.stop", params).unwrap();
        assert_eq!(stopped["stopped"], true);
        failed("the person stopped this")
    });
    assert!(!turn.completed && turn.said.is_empty(), "{turn:?}");
    assert!(start.elapsed() < Duration::from_secs(5));
    thread::sleep(Duration::from_millis(300));
    let after = named(&desk.deliveries, "brain.turn");
    assert!(after.is_empty(), "nothing follows the stop: {after:?}");
    assert_eq!(desk.turns(), 0);
}
