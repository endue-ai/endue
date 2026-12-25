//! What the whole computer does for a line is the person's own act, as a key they press is: it asks
//! for nothing, wherever they are.

use serde_json::{Value, json};

use super::desk::*;
use super::quick_desk::set_desk;
use super::rig::*;

fn system(act: &str) -> String {
    format!("endue.system.{act}")
}

#[test]
fn what_the_whole_computer_does_runs_at_once_and_with_what_the_line_says() {
    let rig = Rig::new("everyday-own", None);
    let own = i32::try_from(std::process::id()).unwrap();
    for (line, act, args, said) in [
        (
            "와이파이 꺼 줘",
            "wifi",
            json!({ "on": false }),
            "Wi-Fi를 바꿨어요.",
        ),
        (
            "와이파이 다시 켜 줘",
            "wifi",
            json!({ "on": true }),
            "Wi-Fi를 바꿨어요.",
        ),
        (
            "turn the wifi off",
            "wifi",
            json!({ "on": false }),
            "Done with Wi-Fi.",
        ),
        (
            "볼륨 삼십으로 해 줘",
            "volume",
            json!({ "level": 30 }),
            "볼륨을 맞췄어요.",
        ),
        (
            "소리 최대로 올려 줘",
            "volume",
            json!({ "level": 100 }),
            "볼륨을 맞췄어요.",
        ),
        (
            "소리 좀 키워 줘",
            "volume",
            json!({ "change": 10 }),
            "소리를 키웠어요.",
        ),
        (
            "화면 밝기 50%로 해 줘",
            "brightness",
            json!({ "level": 50 }),
            "밝기를 맞췄어요.",
        ),
        (
            "음소거 풀어 줘",
            "mute",
            json!({ "muted": false }),
            "소리를 다시 켰어요.",
        ),
        (
            "방해금지 켜 줘",
            "focus",
            json!({ "on": true }),
            "방해 금지를 바꿨어요.",
        ),
        (
            "다음 곡 틀어 줘",
            "next",
            json!({}),
            "다음 곡으로 넘겼어요.",
        ),
        (
            "노래 멈춰 줘",
            "play-pause",
            json!({}),
            "재생/일시정지를 눌렀어요.",
        ),
        (
            "화면 캡처해 줘",
            "screenshot",
            json!({}),
            "스크린샷을 클립보드에 담았어요.",
        ),
    ] {
        // Whichever app is in front, the desk and one the person keeps to themselves too.
        for front in [CHROME, own, SECRETS] {
            rig.desk.computer.bring_to_front(front);
            rig.does(line, &system(act), args.clone(), said);
        }
    }
    // A switch between on and off says so in the line: without it her brain asks.
    for line in [
        "와이파이",
        "블루투스 연결해 줘",
        "볼륨 300으로 해 줘",
        "밝기 조금 올려 줘",
    ] {
        rig.brains(line);
    }
}

#[test]
fn in_a_call_mute_is_the_microphones() {
    let rig = Rig::new("everyday-call", None);
    rig.desk.computer.bring_to_front(ZOOM);
    for line in ["음소거해 줘", "음소거 해제해 줘", "mute", "unmute"] {
        rig.brains(line);
    }
    // The computer's own sound by its name is read by the same row: her brain asks which.
    rig.brains("소리 꺼 줘");
    rig.does(
        "소리 좀 줄여 줘",
        &system("volume"),
        json!({ "change": -10 }),
        "소리를 줄였어요.",
    );
    rig.desk.computer.bring_to_front(CHROME);
    rig.does(
        "음소거해 줘",
        &system("mute"),
        json!({ "muted": true }),
        "소리를 껐어요.",
    );
}

#[test]
fn a_window_is_placed_and_an_app_comes_forward() {
    let rig = Rig::new("everyday-place", None);
    let place = "endue.computer.place";
    let own = i32::try_from(std::process::id()).unwrap();
    let left = "왼쪽 반으로 옮겼어요.";
    rig.does(
        "이 창 왼쪽에 붙여 줘",
        place,
        json!({ "place": "left-half" }),
        left,
    );
    let mail = json!({ "place": "left-half", "app": "메일" });
    rig.does("메일 왼쪽에 둬", place, mail.clone(), left);
    // With the desk in front "this window" is the desk's, which the computer app does not place.
    rig.desk.computer.bring_to_front(own);
    rig.brains("이 창 왼쪽에 붙여 줘");
    rig.does("메일 왼쪽에 둬", place, mail, left);
    let open = "endue.computer.open";
    rig.does(
        "크롬으로 가 줘",
        open,
        json!({ "app": "Google Chrome" }),
        "열었어요.",
    );
    rig.does(
        "switch to Finder",
        open,
        json!({ "app": "Finder" }),
        "Opened it.",
    );
}

#[test]
fn what_the_computer_has_no_way_for_is_the_brains_which_is_told_so() {
    let rig = Rig::new("everyday-cannot", None);
    let line = "블루투스 꺼 줘";
    let cannot = json!({ "done": false, "unsupported": true, "pane": "bluetooth" });
    let turn = rig.say_as(line, cannot.clone(), || ());
    let ran = [(system("bluetooth"), json!({ "on": false }))];
    assert_eq!(turn.invoked, ran);
    let told: Vec<Value> = turn.tools.iter().map(|step| step["ok"].clone()).collect();
    assert_eq!(
        told,
        [json!(null), json!(false)],
        "the step it could not do: {turn:?}"
    );
    assert!(
        turn.completed && turn.said.contains(line),
        "her brain goes on: {turn:?}"
    );
    let parts = rig.desk.told();
    assert_eq!((parts.len(), parts[1].text.as_str()), (2, line));
    for part in [
        r#"endue_system_bluetooth {"on":false}"#,
        "\"pane\":\"bluetooth\"",
    ] {
        assert!(parts[0].text.contains(part), "{part}: {}", parts[0].text);
    }
    // Where it can, it is done, and the line before says nothing of this one.
    let turn = rig.say_as("블루투스 켜 줘", json!({ "done": true }), || ());
    assert_eq!(
        (turn.said.as_str(), turn.tools.len()),
        ("블루투스를 바꿨어요.", 2)
    );
    assert_eq!(rig.desk.turns(), 1);
    // The person keeps what they look at out of her lines: this is no such thing.
    set_desk(&rig.desk.core, "eris.context", json!(false));
    rig.say_as(line, cannot, || ());
    assert_eq!(rig.desk.told().len(), 2, "still told");
}
