//! What she says of the weather, and what the desk's command is asked for it.

use desk_computer::apps::Installed;
use serde_json::json;

use super::desk::computer;
use super::rig::*;

#[test]
fn the_weather_is_told_with_no_brain_in_every_language() {
    let rig = Rig::new("weather-told");
    let day = sky("{place} 5");
    for (language, line, day_asked, lang, said) in [
        ("ko", "오늘 날씨 알려 줘", "today", "ko", "서울 5"),
        ("ko", "날씨 어때?", "today", "ko", "서울 5"),
        ("ko", "내일 날씨 알려줘~", "tomorrow", "ko", "서울 5"),
        ("ko", "이번 주 날씨 좀 알려 줄래?", "week", "ko", "서울 5"),
        ("ko", "토요일 날씨는?", "saturday", "ko", "서울 5"),
        ("ko", "여기 날씨 어때", "today", "ko", "서울 5"),
        (
            "en",
            "What's the weather like this weekend?",
            "weekend",
            "en",
            "Seoul 5",
        ),
        ("ja", "明日の天気を教えて", "tomorrow", "ja", "ソウル 5"),
        ("zh", "今天天气怎么样", "today", "zh", "首尔 5"),
        (
            "fr",
            "Quel temps fait-il demain ?",
            "tomorrow",
            "fr",
            "Séoul 5",
        ),
        (
            "de",
            "Wie wird das Wetter morgen?",
            "tomorrow",
            "de",
            "Seoul 5",
        ),
        // The answer is in the language of the line, not in the desk's.
        ("ko", "How's the weather today?", "today", "en", "Seoul 5"),
    ] {
        rig.speaks(language);
        rig.does(line, &day, asked(day_asked, lang, None), said);
    }
}

#[test]
fn a_town_is_found_with_no_word_of_the_line_sent_and_goes_by_its_name_there() {
    let rig = Rig::new("weather-town");
    let there = sky("{place} 5, {place}");
    let gangnam = Some((37.5, 127.04, "Asia/Seoul"));
    let new_york = Some((40.71, -74.01, "America/New_York"));
    for (line, args, said) in [
        (
            "부산 날씨 알려 줘",
            asked("today", "ko", BUSAN),
            "부산 5, 부산",
        ),
        (
            "내일 부산광역시 날씨는 어때?",
            asked("tomorrow", "ko", BUSAN),
            "부산광역시 5, 부산광역시",
        ),
        (
            "서울 강남 날씨 어때",
            asked("today", "ko", gangnam),
            "강남 5, 강남",
        ),
        (
            "뉴욕 주말 날씨",
            asked("weekend", "ko", new_york),
            "뉴욕 5, 뉴욕",
        ),
        (
            "busan weather tomorrow",
            asked("tomorrow", "en", BUSAN),
            "Busan 5, Busan",
        ),
    ] {
        rig.does(line, &there, args, said);
    }
}

#[test]
fn a_place_that_goes_by_no_other_name_keeps_the_one_it_was_found_by() {
    let rig = Rig::new("weather-place");
    let here =
        |place: &str| json!({ "result": { "day": "today", "place": place, "said": "{place} 5" } });
    let today = || asked("today", "ko", None);
    rig.does(
        "오늘 날씨",
        &here("Kleinstadt an der Au"),
        today(),
        "Kleinstadt an der Au 5",
    );
    rig.does("오늘 날씨", &here("서울특별시"), today(), "서울 5");
    rig.does(
        "오늘 날씨",
        &here("부산광역시 해운대구"),
        today(),
        "부산광역시 해운대구 5",
    );
}

#[test]
fn the_weather_is_the_last_thing_a_line_of_several_asks_for() {
    let rig = Rig::new("weather-several");
    let open = |app: &str| (OPEN.to_owned(), json!({ "app": app }));
    let tell = |args| (TELL.to_owned(), args);
    for (line, runs) in [
        (
            "메일 열고 날씨 알려 줘",
            vec![open("메일"), tell(asked("today", "ko", None))],
        ),
        (
            "메일 열고 내일 부산 날씨 알려 줘",
            vec![open("메일"), tell(asked("tomorrow", "ko", BUSAN))],
        ),
    ] {
        let turns = rig.desk.turns();
        let turn = rig.say(line, &sky("{place} 5"));
        assert_eq!(turn.invoked, runs, "{line}: {turn:?}");
        let said = if line.contains("부산") {
            "부산 5"
        } else {
            "서울 5"
        };
        assert_eq!((turn.said.as_str(), turn.completed), (said, true), "{line}");
        assert_eq!(rig.desk.turns(), turns, "{line}: no brain");
    }
    // Where the screen did not show that the rest was done, she says that too.
    let turn = rig.say_as("뒤로 가고 날씨 알려 줘", &sky("{place} 5"), "same");
    let unsure = "다 했는데, 그중 하나는 됐는지 화면으로 알 수 없어요. 서울 5";
    assert_eq!((turn.said.as_str(), turn.completed), (unsure, true));
    rig.does(
        "내일은?",
        &sky("{place} 5"),
        asked("tomorrow", "ko", None),
        "서울 5",
    );
    // What she says would be lost behind what comes after it.
    rig.brains("날씨 알려 주고 메일 열어 줘");
    rig.brains("오늘 날씨 알려 주고 내일 날씨 알려 줘");
}

#[test]
fn an_app_of_that_name_opens_where_the_line_opens_it() {
    let app = Installed::new("com.apple.weather", "Weather").also("날씨");
    let rig = Rig::on("weather-app", computer().with_listed(vec![app]));
    let sky = sky("{place} 5");
    for line in ["날씨 열어 줘", "날씨 앱 열어 줘", "Open Weather"] {
        let turn = rig.say(line, &sky);
        let runs = [(OPEN.to_owned(), json!({ "app": "com.apple.weather" }))];
        assert_eq!(turn.invoked, runs, "{line}: {turn:?}");
    }
    let today = |lang| asked("today", lang, None);
    rig.does("날씨 보여 줘", &sky, today("ko"), "서울 5");
    rig.does("Show me the weather", &sky, today("en"), "Seoul 5");
}
