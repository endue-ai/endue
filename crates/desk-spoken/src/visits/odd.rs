//! Lines that only look like one that asks for a page, and those at the edges of what is one.

use std::cell::Cell;

use super::tests::{asks, browsers};
use super::*;

fn none_ask(lang: Lang, lines: &[&str]) {
    for line in lines {
        assert_eq!(asks(line, lang), "-", "{lang:?}: {line}");
    }
}

#[test]
fn a_line_that_asks_for_more_is_none() {
    none_ask(
        Lang::Ko,
        &[
            "유튜브랑 네이버 열어 줘",
            "유튜브 열고 아이유 노래 틀어 줘",
            "유튜브에서 아이유 말고 아이브 검색해 줘",
            "유튜브에서 그 노래 검색해 줘",
            "유튜브에서 다시 검색해 줘",
            "네이버랑 구글에서 맛집 검색해 줘",
            "쿠팡에서 이어폰 검색해서 제일 싼 거 알려 줘",
            "쿠팡에서 무선 이어폰 낮은 가격순으로 검색해 줘",
            "구글에서 로그인하고 메일 검색해 줘",
        ],
    );
    none_ask(
        Lang::En,
        &[
            "open Gmail and Slack",
            "open YouTube tomorrow at nine",
            "search Google for cats and tell me what you find",
            "search YouTube for her new song",
            "search for it on YouTube",
            "look up my order on Amazon",
        ],
    );
    none_ask(Lang::Ja, &["YouTubeでこの曲を検索して"]);
    none_ask(Lang::Zh, &["在YouTube上搜索这个", "打开YouTube然后告诉我"]);
    none_ask(Lang::Fr, &["cherche-la sur YouTube"]);
    none_ask(Lang::De, &["suche auf YouTube nach etwas"]);
}

#[test]
fn a_line_that_asks_for_something_else_is_none() {
    none_ask(
        Lang::Ko,
        &[
            "유튜브",
            "유튜브 열어?",
            "유튜브 열지 마",
            "유튜브 닫아 줘",
            "유튜브 틀어 줘",
            "유튜브에서 아이유 검색했어?",
            "네이버 주가 알려 줘",
            "보고서 열어 줘",
            // Names that mean other things as well.
            "다음 열어 줘",
            "다음 페이지로 가 줘",
        ],
    );
    none_ask(
        Lang::En,
        &[
            "open YouTube?",
            "don't open YouTube",
            "go to the next page",
            "go to the top",
            "is YouTube down",
            "how do I search YouTube for cats?",
        ],
    );
    none_ask(Lang::Ja, &["YouTubeを閉じて", "YouTubeを開かないで"]);
    none_ask(Lang::Zh, &["上课", "搜索北京天气"]);
}

#[test]
fn nothing_to_search_for_is_none() {
    none_ask(
        Lang::Ko,
        &[
            "",
            " ",
            "?",
            "유튜브에서 검색해 줘",
            "유튜브에다가 검색해 줘",
            "유튜브에서 ... 검색해 줘",
            "크롬에서 검색해 줘",
            "네이버 검색해 줘",
        ],
    );
    none_ask(
        Lang::En,
        &["search YouTube", "search YouTube for", "google it"],
    );
    none_ask(Lang::Ja, &["YouTubeで検索して"]);
    none_ask(Lang::Zh, &["在YouTube上搜索一下", "搜索一下"]);
}

#[test]
fn what_is_searched_for_is_kept_as_it_was_said() {
    for (line, words) in [
        // A particle goes, and a word that ends like one stays.
        ("네이버에서 겨울을 검색해 줘", "겨울"),
        ("네이버에서 단풍 마을 검색해 줘", "단풍 마을"),
        ("구글에서 BTS를 검색해 줘", "BTS"),
        ("구글에서 강아지라고 검색해 줘", "강아지"),
        ("구글에서 인공지능에 대해 검색해 줘", "인공지능"),
        ("구글에서 “서울 날씨” 검색해 줘", "서울 날씨"),
        ("구글에서 C++ 검색해 줘", "C++"),
        // Where it ends, and what stands inside, is not always where it looks.
        ("네이버에 서울 날씨 검색해 줘", "서울 날씨"),
        ("유튜브에서 제발 검색해 줘", "제발"),
        ("유튜브에서 다시 만난 세계 검색해 줘", "다시 만난 세계"),
        (
            "구글에서 크롬에서 북마크 옮기는 법 검색해 줘",
            "크롬에서 북마크 옮기는 법",
        ),
        ("자, 맛집 네이버에서 검색해 줘", "맛집"),
        ("구글에서 유튜브 검색해 줘", "유튜브"),
        ("search Google for “Hello, World!”", "Hello, World"),
        ("search GitHub for wasmtime 25.0", "wasmtime 25.0"),
    ] {
        let said = visit(line, Lang::Ko, &browsers).and_then(|said| said.words);
        assert_eq!(said.as_deref(), Some(words), "{line}");
    }
    // "고양이라고" is "고양이" or "고양"; her brain knows which.
    none_ask(
        Lang::Ko,
        &[
            "구글에서 고양이라고 검색해 줘",
            "구글에서 맛집이라고 검색해 줘",
        ],
    );
}

#[test]
fn a_text_is_not_searched_for() {
    let found = |count: usize| {
        let line = format!("구글에서 {} 검색해 줘", "곡".repeat(count));
        visit(&line, Lang::Ko, &browsers).is_some()
    };
    assert!(found(1) && found(LONG));
    assert!(!found(LONG + 1));
    let line = "search Google for ".to_owned() + &"cats and dogs ".repeat(2000);
    assert_eq!(asks(&line, Lang::En), "-");
    // An address may be longer than what is searched for.
    let url = "https://example.com/".to_owned() + &"a".repeat(2000);
    let line = format!("크롬에서 {url} 열어 줘");
    assert_eq!(asks(&line, Lang::Ko), url + " @ Google Chrome");
}

#[test]
fn the_browsers_are_listed_only_where_one_may_matter() {
    let listed = Cell::new(0);
    let list = || {
        listed.set(listed.get() + 1);
        browsers()
    };
    for (line, times) in [
        ("오늘 할 일 정리해 줘", 0),
        ("보고서 열어 줘", 0),
        ("what is on my calendar?", 0),
        ("유튜브 열어 줘", 0),
        ("open github.com", 0),
        ("크롬에서 유튜브 열어 줘", 1),
        ("유튜브랑 네이버 열어 줘", 1),
    ] {
        listed.set(0);
        visit(line, Lang::Ko, &list);
        assert_eq!(listed.get(), times, "{line}");
    }
}

#[test]
fn a_browser_the_reader_was_not_told_of_is_none() {
    let none = |line| visit(line, Lang::Ko, &Vec::new);
    assert_eq!(none("파이어폭스에서 유튜브 열어 줘"), None);
    assert_eq!(none("크롬에서 맛집 검색해 줘"), None);
    // What the line says of the tab alone needs none.
    assert!(none("새 탭에서 유튜브 열어 줘").is_some_and(|said| said.tab));
}

#[test]
fn a_line_is_read_in_its_own_language_whatever_the_desk_speaks() {
    for desk in Lang::ALL {
        for (line, lang) in [
            ("유튜브 열어 줘", Lang::Ko),
            ("YouTubeを開いて", Lang::Ja),
            ("유튜브에서 cats 검색해 줘", Lang::Ko),
        ] {
            let said = visit(line, desk, &browsers);
            assert_eq!(said.map(|said| said.lang), Some(lang), "{desk:?}: {line}");
        }
        assert_ne!(asks("search YouTube for cats", desk), "-", "{desk:?}");
    }
}

#[test]
fn google_is_a_verb_where_no_name_begins_with_it() {
    let found = "www.google.com: ";
    for (lang, line, words) in [
        (Lang::En, "google best pizza near me", "best pizza near me"),
        (Lang::En, "Google Seoul weather", ""),
        (Lang::En, "google Seoul weather", "Seoul weather"),
        (Lang::En, "google usb c on sale", "usb c on sale"),
        (Lang::En, "Google is down", ""),
        (Lang::En, "google on a phone", ""),
        (Lang::En, "Google Docs shortcut", ""),
        (Lang::En, "google chrome", ""),
        (Lang::En, "Google", ""),
        (Lang::Ko, "BTS RM 구글링해 줘", "BTS RM"),
        (Lang::Ja, "東京の天気をググって", "東京の天気"),
        (Lang::Zh, "谷歌一下北京天气", "北京天气"),
        (Lang::Fr, "Google est en panne", ""),
        (Lang::De, "Google ist langsam", ""),
        (Lang::De, "google mal nach Katzen", "Katzen"),
        (Lang::De, "google Katzen", "Katzen"),
        (Lang::De, "Seoul Tower googeln", "Seoul Tower"),
    ] {
        let wanted = match words {
            "" => "-".to_owned(),
            words => format!("{found}{words}"),
        };
        assert_eq!(asks(line, lang), wanted, "{line}");
    }
}
