//! What is the brain's: a line that is not sure from end to end, of which nothing is done, and the rest
//! of one of which something came to nothing.

use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::desk::{failed, missing};
use super::page_desk::{CHROMES, SLACKS, me, window};
use super::quick_desk::{Turn, set_desk};
use super::rig::*;

/// What the brain was told of the last line before it: the desk's words.
fn told(rig: &Rig) -> String {
    let told = rig.desk.told();
    assert_eq!(told.len(), 2, "{told:?}");
    told[0].text.clone()
}

/// `line` ran `expected` and went on to the brain: what the brain was told of it.
fn handed(rig: &Rig, line: &str, turn: &Turn, expected: &str) -> String {
    assert_eq!(ran(turn), expected, "{line}: {turn:?}");
    assert!(turn.completed && turn.said.contains(line), "{turn:?}");
    told(rig)
}

#[test]
fn a_line_that_is_not_sure_from_end_to_end_is_the_brains_and_nothing_of_it_is_done() {
    let rig = Rig::new("several-brain");
    rig.brains(&[
        // A part of it is no plain act.
        "크롬 닫고 어제 보던 기사 찾아 줘",
        "와이파이 끄고 슬랙에서 온 메시지 요약해 줘",
        "close Chrome and tell me the time",
        // What is there after it, nobody can tell.
        "크롬 닫고 새로고침해 줘",
        "슬랙에서 스크롤 내리고 크롬에서 새로고침하고 맨 위로 올려 줘",
        "유튜브 열고 새로고침해 줘",
        // Only what moves about is done in what was just opened.
        "슬랙 열고 창 닫아 줘",
        "슬랙 열고 전체 선택해 줘",
        // Two windows in one place.
        "크롬 왼쪽에 놓고 슬랙 왼쪽에 놔 줘",
        // Nothing is done behind a locked screen.
        "화면 잠그고 와이파이 꺼 줘",
        // What was copied is for another place, and "save" is about the picture.
        "복사하고 붙여넣어 줘",
        "화면 캡처하고 저장해 줘",
        // Which app is meant, a request that ends with one does not say.
        "go back and reload in Slack",
        "copy and scroll down in Slack",
        // No app of that name runs, or can do it.
        "사파리에서 새 탭 열고 와이파이 꺼 줘",
        "와이파이 끄고 슬랙에서 새 탭 열어 줘",
        // Words to search for that ask for something themselves.
        "search YouTube for how to make tea and close the window",
        "search Google for my router and turn off the wifi",
        // No two things.
        "소금이랑 후추 검색해 줘",
        "크롬 닫고 슬랙 열었어?",
    ]);
    // Two windows, one of which may be meant.
    let windows = [(1, CHROMES), (2, CHROMES)].map(|(id, pid)| window(id, pid));
    rig.desk.computer.set_windows(windows.to_vec());
    rig.brains(&["크롬 닫고 슬랙 열어 줘", "와이파이 끄고 크롬 닫아 줘"]);
    // The desk is in front, and its windows did not come with the line.
    rig.desk.computer.bring_to_front(me());
    rig.brains(&["와이파이 끄고 창 닫아 줘", "새 탭 열고 새로고침해 줘"]);
}

#[test]
fn a_screen_is_locked_last() {
    let rig = Rig::new("several-lock");
    rig.all("다 했어요.", "소리 끄고 화면 잠가 줘 | mute true; lock");
}

#[test]
fn an_act_that_comes_to_nothing_leaves_the_rest_to_the_brain_which_is_told_what_is_done() {
    let rig = Rig::new("several-handed");
    let cannot = |act: &'static str, answer: Value| {
        move |command: &str, _: &Value| (command == act).then(|| answer.clone())
    };
    let done = "They are done: go on from there, and do none of them again.";

    // The person's own act that failed, on the way and at the end.
    let line = "와이파이 끄고 볼륨 삼십으로 하고 슬랙 열어 줘";
    let turn = rig.say_but(line, &mut cannot("volume", failed("no sound device")));
    let words = handed(&rig, line, &turn, "wifi false; volume 30");
    for part in [
        done,
        "\nendue_system_wifi {\"on\":false}\n",
        "Then the desk ran endue_system_volume {\"level\":30} for it, and that came to nothing.",
        "no sound device",
    ] {
        assert!(words.contains(part), "{part}: {words}");
    }
    assert!(!words.contains("Slack"), "it is not begun: {words}");
    // The one step that failed says so, and the one that is done stays.
    let ok: Vec<_> = turn
        .tools
        .iter()
        .filter_map(|step| step["ok"].as_bool())
        .collect();
    assert_eq!(ok, [true, false]);

    // A Mac cannot do it.
    let line = "와이파이랑 블루투스 꺼 줘";
    let unsupported = json!({ "result": { "unsupported": true, "why": "no way to turn it off" } });
    let turn = rig.say_but(line, &mut cannot("bluetooth", unsupported));
    let words = handed(&rig, line, &turn, "wifi false; bluetooth false");
    for part in [done, "endue_system_bluetooth", "no way to turn it off"] {
        assert!(words.contains(part), "{part}: {words}");
    }

    // The first one of all: nothing is done.
    let line = "로그인 누르고 새로고침해 줘";
    let turn = rig.say_but(line, &mut cannot("steps", missing()));
    let words = handed(&rig, line, &turn, "steps [{\"press\":\"로그인\"}]");
    assert!(
        words.starts_with("[Before you heard the line below, the desk ran endue_computer_steps")
    );
    assert!(!words.contains(done), "{words}");

    // One of several presses.
    let some = json!({ "result": { "about": "1 of 2 steps done", "done": ["1 pressed Button “로그인”, changed"],
        "outcome": "changed", "stopped": { "at": 2, "why": "Nothing here is called that." },
        "elements": ["1 Button “취소”"] } });
    let line = "와이파이 끄고 로그인 누르고 확인 눌러 줘";
    let turn = rig.say_but(line, &mut cannot("steps", some));
    let expected = "wifi false; steps [{\"press\":\"로그인\"},{\"press\":\"확인\"}]";
    let words = handed(&rig, line, &turn, expected);
    for part in [
        done,
        "endue_system_wifi",
        "stopped on the way",
        "1 pressed Button “로그인”",
        "with no look first",
    ] {
        assert!(words.contains(part), "{part}: {words}");
    }
    // What a window shows goes with a line only as the person lets it, and what is done always does.
    set_desk(&rig.desk.core, "eris.context", json!(false));
    let turn = rig.say_but(line, &mut cannot("steps", missing()));
    let words = handed(&rig, line, &turn, expected);
    assert!(
        words.contains("endue_system_wifi") && !words.contains("steps"),
        "{words}"
    );
    // The next line is another request.
    rig.brains(&["오늘 뭐 하지"]);
}

#[test]
fn an_app_that_asks_before_it_closes_keeps_what_follows_waiting() {
    let rig = Rig::new("several-open-still");
    let stays = |command: &str, _: &Value| {
        (command == "window").then(|| json!({ "result": { "outcome": "changed" } }))
    };
    let line = "와이파이 끄고 크롬 닫고 슬랙 열어 줘";
    let turn = rig.say_but(line, &mut { stays });
    let words = handed(&rig, line, &turn, "wifi false; window close 501");
    let open = "아직 닫히지 않았어요. 앱이 저장할지 묻고 있을 수 있어요.";
    for part in [
        "endue_system_wifi",
        "endue_computer_window {\"act\":\"close\",\"app\":\"Google Chrome\"}",
        open,
    ] {
        assert!(words.contains(part), "{part}: {words}");
    }
    // As the last one of all it is just what she says.
    let turns = rig.desk.turns();
    let turn = rig.say_but("슬랙 열고 크롬 닫아 줘", &mut { stays });
    assert_eq!(ran(&turn), "open Slack; window close 501");
    assert_eq!((turn.said.as_str(), rig.desk.turns()), (open, turns));
}

#[test]
fn what_the_screen_does_not_show_is_said_and_told() {
    let rig = Rig::new("several-unsure");
    let same = |act: &'static str| {
        move |command: &str, _: &Value| {
            (command == act).then(|| json!({ "result": { "outcome": "same" } }))
        }
    };
    let some = "다 했는데, 그중 하나는 됐는지 화면으로 알 수 없어요.";
    let line = "뒤로 가고 와이파이 꺼 줘";
    assert_eq!(rig.say_but(line, &mut same("do")).said, some);
    // The last one says itself what came of it.
    let line = "와이파이 끄고 뒤로 가 줘";
    let last = "그렇게 했는데 화면은 그대로예요.";
    assert_eq!(rig.say_but(line, &mut same("do")).said, last);
    let line = "새 탭 열고 스크롤 내려 줘";
    let end = "더는 움직이지 않아요.";
    assert_eq!(rig.say_but(line, &mut same("scroll")).said, end);
    // One of two presses, which run in one call.
    let press = |doubted: Value| {
        let about = "all steps done";
        json!({ "result": { "about": about, "done": ["1 pressed", "2 pressed"], "outcome": "changed",
            "doubted": doubted } })
    };
    for (doubted, said) in [
        (json!([1]), some),
        (json!([]), "다 했어요."),
        (json!(null), "다 했어요."),
    ] {
        let turn = rig.say_but("저장 누르고 닫기 눌러 줘", &mut |_, _| {
            Some(press(doubted.clone()))
        });
        assert_eq!(turn.said, said, "{doubted}");
    }
    assert_eq!(rig.desk.turns(), 0);
    // And the brain is told of it where it goes on.
    let line = "뒤로 가고 와이파이 꺼 줘";
    let turn = rig.say_but(line, &mut |command, _| match command {
        "do" => Some(json!({ "result": { "outcome": "unsure" } })),
        _ => Some(failed("no Wi-Fi here")),
    });
    let words = handed(&rig, line, &turn, "do 501 back; wifi false");
    let doubt = "\nendue_computer_do {\"app\":\"Google Chrome\",\"verb\":\"back\"} (the screen did not show \
                 whether it did anything)\n";
    assert!(words.contains(doubt), "{words}");
}

#[test]
fn an_answer_to_her_own_question_is_no_request() {
    let rig = Rig::before("several-answer", SLACKS, None);
    let line = "저장하고 창 닫아 줘";
    let once = |rig: &Rig| {
        rig.desk
            .computer
            .set_windows(vec![window(1, CHROMES), window(2, SLACKS)]);
        rig.say(line)
    };
    let turn = once(&rig);
    assert_eq!(ran(&turn), "keys 502 cmd+s; window close 502", "{turn:?}");
    // brain-echo says her question for her, and it is written down a moment after the turn ends.
    let until = Instant::now() + Duration::from_secs(5);
    loop {
        rig.brains(&["변경한 내용을 저장할까요?"]);
        thread::sleep(Duration::from_millis(50));
        let turn = once(&rig);
        if turn.invoked.is_empty() {
            assert!(turn.said.contains(line), "{turn:?}");
            break;
        }
        assert!(
            Instant::now() < until,
            "her question is not heard: {turn:?}"
        );
    }
}

#[test]
fn what_one_button_may_be_called_is_pressed_as_one() {
    let rig = Rig::new("several-button");
    let line = "저장하고 닫기 눌러 줘";
    let pressed = r#"steps [{"press":"저장하고 닫기"}]"#;
    let turn = rig.say(line);
    assert_eq!((ran(&turn).as_str(), rig.desk.turns()), (pressed, 0));
    // No button is called that, so the brain hears of both.
    let turn = rig.say_but(line, &mut |_, _| Some(missing()));
    let words = handed(&rig, line, &turn, pressed);
    assert!(words.contains("Nothing here is called that."), "{words}");
    // Nor are two meant where a part would have its verb from the other.
    for (line, name) in [
        ("이름이랑 주소 눌러 줘", "이름이랑 주소"),
        ("click Save and Cancel", "Save and Cancel"),
    ] {
        let pressed = format!(r#"steps [{{"press":"{name}"}}]"#);
        assert_eq!(ran(&rig.say(line)), pressed, "{line}");
    }
    // No button is called "뒤로 가고 로그인".
    rig.all(
        "다 했어요.",
        r#"뒤로 가고 로그인 눌러 줘 | do 501 back; steps Google Chrome [{"press":"로그인"}]"#,
    );
}
