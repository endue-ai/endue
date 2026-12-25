use super::*;

const LEFT: &str = "https://news.example/today";
const ASKED: &str = "https://www.korail.com/";
const CHROME: i32 = 501;
const SAFARI: i32 = 502;

fn shows(window: &str, address: &str) -> Shows {
    let told = |text: &str| (!text.is_empty()).then(|| text.to_owned());
    Shows {
        window: told(window),
        address: told(address),
    }
}

fn to(to: To) -> Way {
    // Chrome showed the news before the act, and Safari's pages cannot be read.
    let left = vec![(CHROME, Some(LEFT.to_owned())), (SAFARI, None)];
    Way { to, left }
}

fn page_asked() -> Way {
    to(To::Page(ASKED.to_owned()))
}

#[test]
fn an_address_is_the_same_however_it_is_written() {
    for one in [
        "https://www.korail.com/",
        "http://korail.com",
        "  KORAIL.com/#top ",
        "www.korail.com",
        "https://WWW.Korail.com/#",
    ] {
        assert!(same(one, ASKED) && same(ASKED, one), "{one}");
    }
    for other in [
        "",
        "korail",
        "https://www.korail.com/ticket",
        "https://m.korail.com/",
        "https://korail.com.example/",
        "https://www.korail.com/?from=mail",
        "날씨",
    ] {
        assert!(!same(other, ASKED), "{other}");
    }
    // Korean in an address, as people write it and as a browser tells it.
    let told = "https://ko.example/wiki/%EC%84%9C%EC%9A%B8/";
    assert!(same("ko.example/wiki/서울", told));
    assert!(!same("ko.example/wiki/부산", told));
    // Escapes that are cut short or are no text.
    assert!(same("https://a.example/%", "a.example/%") && !same("a.example/%ff", "a.example/%fe%"));
}

#[test]
fn a_page_rests_where_nothing_more_is_to_come() {
    let news = shows("뉴스", LEFT);
    for (what, pid, now, moved, rests) in [
        (
            "the page asked for",
            CHROME,
            shows("코레일", ASKED),
            true,
            AGAIN,
        ),
        (
            "it, in one just started",
            9,
            shows("", "http://korail.com"),
            false,
            AGAIN,
        ),
        (
            "another page",
            CHROME,
            shows("로그인", "https://a.example/?q=1"),
            true,
            LED_ON,
        ),
        (
            "another place in the page left",
            CHROME,
            shows("뉴스", "https://news.example/today#2"),
            true,
            LED_ON,
        ),
        ("the page left", CHROME, news, false, MOST),
        (
            "the page left, once it was left",
            CHROME,
            shows("뉴스", LEFT),
            true,
            LED_ON,
        ),
        (
            "an empty tab",
            CHROME,
            shows("새 탭", "chrome://newtab/"),
            true,
            MOST,
        ),
        (
            "no address where it told one",
            CHROME,
            shows("코레일", ""),
            true,
            MOST,
        ),
        ("nothing", CHROME, Shows::default(), true, MOST),
        (
            "pages never told",
            SAFARI,
            shows("코레일", ""),
            false,
            UNSURE,
        ),
        (
            "pages told from now on",
            SAFARI,
            shows("뉴스", LEFT),
            true,
            LED_ON,
        ),
        ("no window either", SAFARI, Shows::default(), false, MOST),
        ("one just started", 9, shows("뉴스", LEFT), false, UNSURE),
        (
            "one just started that tells none",
            9,
            shows("코레일", ""),
            false,
            UNSURE,
        ),
        (
            "one just started, on an empty tab",
            9,
            shows("새 탭", "about:blank"),
            false,
            MOST,
        ),
    ] {
        assert_eq!(page_asked().rests(pid, &now, moved), rests, "{what}");
    }
}

#[test]
fn going_back_rests_on_another_page() {
    let back = to(To::Another);
    assert_eq!(back.rests(CHROME, &shows("뉴스", LEFT), false), MOST);
    assert_eq!(back.rests(CHROME, &shows("코레일", ASKED), true), LED_ON);
    assert!(back.pages() && page_asked().pages());
    // Words that name nothing are no page that is asked for.
    let nowhere = to(To::Page(String::new()));
    assert_eq!(nowhere.rests(CHROME, &shows("뉴스", LEFT), false), MOST);
}

#[test]
fn a_window_rests_once_it_is_there() {
    let window = to(To::Window);
    assert_eq!(window.rests(SAFARI, &Shows::default(), false), UNSURE);
    assert_eq!(window.rests(SAFARI, &shows("general", ""), false), AGAIN);
    let here = to(To::Here);
    assert!(!here.pages() && !window.pages());
    for now in [Shows::default(), shows("뉴스", LEFT)] {
        assert_eq!(here.rests(CHROME, &now, false), Duration::ZERO);
    }
}
