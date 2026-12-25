//! What is the brain's: a line that asks for more than the weather, and a forecast that does not come,
//! which it is told of.

use serde_json::{Value, json};

use super::desk::failed;
use super::rig::*;
use super::support::call;

#[test]
fn a_line_that_asks_for_more_is_the_brains() {
    let rig = Rig::new("weather-more");
    for line in [
        "내일 비 와?",
        "오늘 우산 챙겨야 해?",
        "어제 날씨 어땠어?",
        "다음 주 날씨 알려 줘",
        "부산이랑 서울 날씨 알려 줘",
        "없는동네 날씨 알려 줘",
        "날씨 앱 만들어 줘",
        "날씨 좋으면 산책 일정 잡아 줘",
        "오늘 날씨를 메일로 보내 줘",
        "Should I take an umbrella today?",
    ] {
        rig.brains(line);
    }
}

#[test]
fn a_forecast_that_does_not_come_is_the_brains_with_what_was_tried() {
    let rig = Rig::new("weather-tried");
    let line = "내일 부산 날씨 알려 줘";
    let offline = json!({ "result": { "day": "tomorrow", "weather": "offline" } });
    for (answer, why) in [
        (offline, "offline"),
        (failed("no such zone"), "no such zone"),
    ] {
        let turns = rig.desk.turns();
        let turn = rig.say(line, &answer);
        assert_eq!(
            turn.invoked,
            [(TELL.to_owned(), asked("tomorrow", "ko", BUSAN))]
        );
        assert!(turn.completed && turn.said.contains(line), "{turn:?}");
        assert_eq!(rig.desk.turns(), turns + 1, "{why}");
        let told = &rig.desk.told()[0].text;
        for part in ["desk_weather_tell", why] {
            assert!(told.contains(part), "{part}: {told}");
        }
        // There is no weather to go on from.
        rig.brains("모레는?");
    }
}

#[test]
fn what_was_done_before_it_is_told_with_it() {
    let rig = Rig::new("weather-half");
    let offline = json!({ "result": { "day": "today", "weather": "offline" } });
    let turn = rig.say("메일 열고 날씨 알려 줘", &offline);
    assert_eq!(turn.invoked.len(), 2, "{turn:?}");
    let told = &rig.desk.told()[0].text;
    for part in ["endue_computer_open", "desk_weather_tell", "offline"] {
        assert!(told.contains(part), "{part}: {told}");
    }
}

#[test]
fn with_no_command_that_tells_it_the_line_is_the_brains() {
    let rig = Rig::new("weather-none");
    let gone = json!({ "id": TELL });
    call(&rig.desk.core, "desk", "cmd.unregister", gone).unwrap();
    rig.brains("오늘 날씨 알려 줘");
    rig.tells();
    rig.does(
        "오늘 날씨 알려 줘",
        &sky("{place} 5"),
        asked("today", "ko", None),
        "서울 5",
    );
}

#[test]
fn an_answer_that_comes_once_the_turn_was_stopped_is_not_told() {
    let rig = Rig::new("weather-stopped");
    let core = &rig.desk.core;
    let turn = rig
        .desk
        .say_to("오늘 날씨 알려 줘", &mut |command: &Value| {
            let converse = json!({ "permission": "brain:converse" });
            let stop = json!({ "turnId": command["turn"], "scope": converse });
            let stopped = call(core, "desk", "brain.stop", stop).unwrap();
            assert_eq!(stopped["stopped"], true);
            sky("{place} 5")
        });
    assert_eq!(
        (turn.said.as_str(), turn.completed),
        ("", false),
        "{turn:?}"
    );
    // So there is no weather to go on from either.
    rig.brains("내일은?");
}
