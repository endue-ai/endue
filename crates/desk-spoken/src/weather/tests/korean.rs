//! How the weather is asked for in Korean.

use super::*;

#[test]
fn todays_weather_however_it_is_asked_for_in_korean() {
    let ways = [
        "오늘 날씨 알려 줘",
        "오늘 날씨 알려줘",
        "오늘날씨알려줘",
        "오늘 날씨 어때?",
        "오늘 날씨는 어때",
        "오늘 날씨가 어떤가요?",
        "에리스, 오늘 날씨 좀 알려 줄래?",
        "에리스 오늘 날씨 알려 줘.",
        "오늘 날씨 말해 줘",
        "오늘 날씨 뭐야?",
        "지금 날씨 알려 주세요",
        "지금 날씨 다시 알려 줘",
        "오늘은 날씨가 어때요?",
        "오늘 밖에 날씨 어때?",
        "오늘 기온 알려 줘",
        "오늘 일기 예보 보여 줘",
        "오늘 날씨 궁금해",
        "오늘 날씨 알고 싶어",
        "오늘 하루 날씨 어떻게 돼?",
        "날씨 오늘 어때",
    ];
    ways.iter()
        .for_each(|way| each(Lang::Ko, &[(way, "today", "-")]));
    each(
        Lang::Ko,
        &[
            ("날씨", "-", "-"),
            ("날씨 알려 줘", "-", "-"),
            ("날씨 어때?", "-", "-"),
            ("여기 날씨 어때", "-", "here"),
            ("오늘 우리 동네 날씨 알려 줘", "today", "here"),
            ("오늘 날씨 알려줘~", "today", "-"),
            ("에리스~ 오늘 날씨 알려줘요~~", "today", "-"),
            ("오늘 날씨 알려 줘 에리스", "today", "-"),
            ("오늘 기온은 몇 도야?", "today", "-"),
            ("지금 몇 도야?", "today", "-"),
            ("밖에 몇 도야?", "-", "-"),
            ("부산은 지금 몇 도예요?", "today", "부산"),
        ],
    );
}

#[test]
fn the_other_days_and_the_towns_in_korean() {
    each(
        Lang::Ko,
        &[
            ("내일 날씨 알려 줘", "tomorrow", "-"),
            ("내일 날씨는?", "tomorrow", "-"),
            ("모레 날씨 어때?", "after-tomorrow", "-"),
            ("내일모레 날씨 어때?", "after-tomorrow", "-"),
            ("내일 모레 날씨 알려 줘", "after-tomorrow", "-"),
            ("이번 주 날씨 알려 줘", "week", "-"),
            ("이번주 날씨 어때", "week", "-"),
            ("일주일 날씨 알려 줘", "week", "-"),
            ("주간 날씨 보여 줘", "week", "-"),
            ("주말 날씨 어때?", "weekend", "-"),
            ("이번 주 주말 날씨 알려 줘", "weekend", "-"),
            ("이번 주말에 날씨 어때?", "weekend", "-"),
            ("토요일 날씨 알려 줘", "saturday", "-"),
            ("이번 주 토요일 날씨 알려 줘", "saturday", "-"),
            ("이번 주 토욜 날씨", "saturday", "-"),
            ("토요일 일요일 날씨 알려 줘", "weekend", "-"),
            ("앞으로 7일 날씨", "week", "-"),
            ("7일간 날씨 알려 줘", "week", "-"),
            ("내일 부산 날씨", "tomorrow", "부산"),
            ("부산 내일 날씨 어때?", "tomorrow", "부산"),
            ("부산 날씨 알려 줘", "-", "부산"),
            ("부산은 날씨가 어때?", "-", "부산"),
            ("서울 강남구 날씨 알려 줘", "-", "강남구"),
            ("강남 날씨", "-", "강남"),
            ("제주도 이번 주 날씨 알려 줘", "week", "제주도"),
            ("경기도 수원 날씨 알려 줘", "-", "수원"),
            ("경기도 광주 날씨 알려 줘", "-", "경기도 광주"),
            ("광주 날씨 알려 줘", "-", "광주"),
            ("이천 날씨 알려 줘", "-", "이천"),
            ("뉴욕 날씨 어때?", "-", "뉴욕"),
            ("LA 날씨 알려 줘", "-", "LA"),
            ("도쿄 주말 날씨", "weekend", "도쿄"),
            ("부산 쪽 날씨는 어때?", "-", "부산"),
        ],
    );
}

#[test]
fn what_asks_for_more_than_the_weather_is_none_of_these_in_korean() {
    none(
        Lang::Ko,
        &[
            "",
            " ",
            "?",
            "알려 줘",
            "어때?",
            "오늘",
            "어제 날씨 어땠어?",
            "다음 주 날씨 알려 줘",
            "7일 날씨 알려 줘",
            "몇 도야?",
            "온도 알려 줘",
            "CPU 온도 알려 줘",
            "몇 도까지 올라가?",
            "날씨 좋네",
            "오늘 날씨 좋다",
            "날씨 알려 주지 마",
            "매일 아침 날씨 알려 줘",
            "한 시간 뒤에 날씨 알려 줘",
            "아침 9시에 날씨 알려 줘",
            "날씨 앱 열어 줘",
            "날씨 열어 줘",
            "서울이랑 부산 날씨 알려 줘",
            "서울 부산 날씨",
            "오늘 내일 날씨 알려 줘",
            "경기도 날씨 알려 줘",
            "오늘 우산 가져가야 해?",
            "오늘 비 와?",
            "오늘 추워?",
            "미세먼지 어때?",
            "오늘 날씨에 맞는 옷 추천해 줘",
            "오늘 날씨랑 일정 알려 줘",
            "날씨 알려 주고 메일 읽어 줘",
            "내일 아침 날씨 알려 줘",
            "날씨의 아이 틀어 줘",
            "홍길동 날씨 알려 줘",
            "엄마한테 오늘 날씨 알려 줘",
        ],
    );
}

/// "내일은?" says nothing of the weather: whether it asks for it depends on what was said before.
#[test]
fn a_line_with_only_a_day_or_a_place_says_that_it_does_not_name_the_weather() {
    let asked = |line: &str, desk| {
        let asked = weather(line, desk).unwrap_or_else(|| panic!("{line}"));
        (asked.day.unwrap_or("-"), place_of(&asked), asked.plain)
    };
    let lines = [
        ("내일은?", Lang::Ko, ("tomorrow", "-", false)),
        ("그럼 내일은 어때?", Lang::Ko, ("tomorrow", "-", false)),
        ("부산은?", Lang::Ko, ("-", "부산", false)),
        ("여기는?", Lang::Ko, ("-", "here", false)),
        (
            "주말에 제주도는 어때?",
            Lang::Ko,
            ("weekend", "제주도", false),
        ),
        ("and tomorrow?", Lang::En, ("tomorrow", "-", false)),
        ("What about Paris?", Lang::En, ("-", "Paris", false)),
        ("明日は？", Lang::Ja, ("tomorrow", "-", false)),
        ("那明天呢？", Lang::Zh, ("tomorrow", "-", false)),
        ("Et demain ?", Lang::Fr, ("tomorrow", "-", false)),
        ("Und morgen?", Lang::De, ("tomorrow", "-", false)),
        ("Und in München?", Lang::De, ("-", "München", false)),
    ];
    for (line, desk, expected) in lines {
        assert_eq!(asked(line, desk), expected, "{line}");
    }
    // One that asks for something else of a day or a town, or for nothing yet.
    for line in [
        "그럼 어때?",
        "부산 알려 줘",
        "내일 알려 줘",
        "내일 다시 알려 줘",
        "제주도 보여 줘",
        "서울 궁금해",
    ] {
        assert_eq!(weather(line, Lang::Ko), None, "{line}");
    }
    for line in [
        "what about it?",
        "tell me about Paris",
        "show me Tokyo",
        "tell me tomorrow",
        "what is today",
    ] {
        assert_eq!(weather(line, Lang::En), None, "{line}");
    }
}
