//! A line that only goes on from the weather she told: it leaves out what it asks for.

use serde_json::json;

use super::quick_desk::SYSTEM;
use super::rig::*;

#[test]
fn a_day_or_a_town_alone_asks_for_the_weather_right_after_she_told_it() {
    let rig = Rig::new("weather-next");
    let sky = sky("{place} 5");
    let seoul = Some((37.57, 126.98, "Asia/Seoul"));
    rig.does(
        "부산 날씨 알려 줘",
        &sky,
        asked("today", "ko", BUSAN),
        "부산 5",
    );
    for (line, args, said) in [
        // What it leaves out is what was asked before.
        ("내일은?", asked("tomorrow", "ko", BUSAN), "부산 5"),
        ("그럼 서울은?", asked("tomorrow", "ko", seoul), "서울 5"),
        ("주말은 어때?", asked("weekend", "ko", seoul), "서울 5"),
        ("여기는?", asked("weekend", "ko", None), "서울 5"),
        ("오늘은?", asked("today", "ko", None), "서울 5"),
        // One that says it is about the weather is a line of its own.
        ("부산은?", asked("today", "ko", BUSAN), "부산 5"),
        ("내일 날씨는?", asked("tomorrow", "ko", None), "서울 5"),
    ] {
        rig.does(line, &sky, args, said);
    }
}

#[test]
fn past_anything_else_it_is_the_brains() {
    let rig = Rig::new("weather-past");
    let sky = sky("{place} 5");
    let told = || rig.does("오늘 날씨", &sky, asked("today", "ko", None), "서울 5");
    // She told of no weather yet.
    rig.brains("내일은?");
    rig.brains("부산은?");
    told();
    let wifi = rig.say("와이파이 꺼 줘", &sky);
    assert_eq!(wifi.invoked[0].0, format!("{SYSTEM}.wifi"));
    rig.brains("내일은?");
    // The brain answered something in between.
    told();
    rig.brains("오늘 뭐 하지");
    rig.brains("내일은?");
    // It asks for more than the weather of a day.
    told();
    rig.brains("내일은 뭐 해?");
}

#[test]
fn the_town_she_asks_for_is_answered_with_its_name() {
    let rig = Rig::new("weather-which");
    let which = "어느 도시의 날씨인지 말해 주세요.";
    let unset = json!({ "result": { "day": "tomorrow", "weather": "unset", "said": which } });
    rig.does(
        "내일 날씨 알려 줘",
        &unset,
        asked("tomorrow", "ko", None),
        which,
    );
    let there = sky("{place} 5");
    rig.does("부산", &there, asked("tomorrow", "ko", BUSAN), "부산 5");
    rig.does(
        "모레는?",
        &there,
        asked("after-tomorrow", "ko", BUSAN),
        "부산 5",
    );
}
