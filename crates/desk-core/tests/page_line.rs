//! A line that only asks for a web page opens it with no turn of the brain (ADR 0987): a site by its
//! name, an address, what a site or a browser is asked to find. Which browser that is goes by the
//! line, then by where the person is; an app of the site's name comes before its page; and what the
//! line leaves open is the brain's.

mod common;
mod page_desk;
mod quick_desk;
mod support;

use desk_computer::fake::FakeComputer;
use page_desk::*;
use quick_desk::*;
use serde_json::{Value, json};
use support::*;

#[test]
fn a_site_opens_in_the_browser_in_front_in_every_language() {
    let desk = in_chrome("page-front");
    for (language, line, said) in [
        ("ko", "유튜브 열어 줘", "열었어요."),
        ("ko", "유튜브 들어가 줘", "열었어요."),
        ("ko", "Open YouTube, please.", "Opened it."),
        ("ko", "YouTubeを開いて", "開きました。"),
        ("ko", "打开YouTube", "已打开。"),
        ("fr", "ouvre YouTube", "C’est ouvert."),
        ("de", "öffne YouTube", "Geöffnet."),
    ] {
        desk.speaks(language);
        desk.runs(line, &theirs(YOUTUBE, Some(CHROME)), said);
    }
}

#[test]
fn past_another_app_a_page_opens_in_the_default_browser() {
    let desk = in_slack("page-default");
    desk.opens("네이버 열어 줘", &theirs(NAVER, None));
    desk.opens("korail.com 열어 줘", &theirs("https://korail.com", None));
    // It has a new tab anyway.
    desk.opens("새 탭에서 네이버 열어 줘", &theirs(NAVER, None));
    desk.opens("새 탭 열어서 네이버 가 줘", &theirs(NAVER, None));
    // The same again is another tab, as the person asked.
    desk.opens("네이버 열어 줘", &theirs(NAVER, None));
}

#[test]
fn at_the_desk_a_page_opens_in_the_desks_own_browser() {
    // Whatever is behind the desk is not what the person looks at.
    let desk = at_the_desk("page-ours", CHROMES);
    desk.opens("유튜브 열어 줘", &ours(YOUTUBE));
    desk.opens("naver.com 들어가 줘", &ours("https://naver.com"));
    // The desk's has no tabs, so a new one is in the browser behind it.
    desk.opens("새 탭에서 유튜브 열어 줘", &theirs(YOUTUBE, Some(CHROME)));
    desk.opens("크롬에서 유튜브 열어 줘", &theirs(YOUTUBE, Some(CHROME)));
    let desk = at_the_desk("page-ours-tab", SLACKS);
    desk.opens("새 탭에서 유튜브 열어 줘", &theirs(YOUTUBE, None));
}

#[test]
fn the_browser_a_line_names_opens_it_running_or_not() {
    let desk = in_slack("page-named");
    desk.opens("크롬에서 네이버 열어 줘", &theirs(NAVER, Some(CHROME)));
    desk.opens("네이버 사파리로 열어 줘", &theirs(NAVER, Some(SAFARI)));
    desk.opens("크롬 새 탭에 네이버 열어 줘", &theirs(NAVER, Some(CHROME)));
    // One with no connector, by what people call it (ADR 0989).
    desk.opens(
        "파이어폭스에서 네이버 열어 줘",
        &theirs(NAVER, Some(FIREFOX)),
    );
    // One that is not there, and an app that is no browser.
    desk.brains("웨일에서 네이버 열어 줘");
    desk.brains("슬랙에서 네이버 열어 줘");
}

#[test]
fn an_app_of_the_sites_name_comes_before_its_page() {
    let desk = in_chrome("page-app");
    let app = |app: &str| vec![(OPEN.to_owned(), json!({ "app": app }))];
    // The system knows it by its English name alone, and a line may go to it as to a site.
    desk.opens("디스코드 열어 줘", &app("com.hnc.Discord"));
    desk.opens("디스코드로 가 줘", &app("com.hnc.Discord"));
    let web = theirs("https://discord.com/app", Some(CHROME));
    desk.opens("디스코드 사이트 열어 줘", &web);
    desk.opens("크롬에서 디스코드 열어 줘", &web);
    // Two apps go by the name.
    desk.brains("리니어 열어 줘");
    desk.opens(
        "리니어 웹으로 열어 줘",
        &theirs("https://linear.app/", Some(CHROME)),
    );
}

#[test]
fn a_site_and_a_browser_find_what_they_are_asked_to() {
    let desk = in_slack("page-search");
    let found = |line: &str, url: &str, browser, said: &str| {
        desk.runs(line, &theirs(url, browser), said);
    };
    let iu = "https://www.youtube.com/results?search_query=%EC%95%84%EC%9D%B4%EC%9C%A0";
    found("유튜브에서 아이유 검색해 줘", iu, None, "검색했어요.");
    found(
        "크롬에서 유튜브에서 아이유 검색해 줘",
        iu,
        Some(CHROME),
        "검색했어요.",
    );
    let cats = "https://www.google.com/search?q=cats";
    found("google cats", cats, None, "Searched for it.");
    found("크롬에서 cats 검색해 줘", cats, Some(CHROME), "검색했어요.");
    let bing = "https://www.bing.com/search?q=cats";
    found("엣지에서 cats 검색해 줘", bing, Some(EDGE), "검색했어요.");
    for (language, line, said) in [
        ("ja", "グーグルでcatsを検索して", "検索しました。"),
        ("zh", "用谷歌搜索cats", "已搜索。"),
        ("fr", "cherche cats sur Google", "Recherche lancée."),
        ("de", "suche auf Google nach cats", "Suche gestartet."),
    ] {
        desk.speaks(language);
        found(line, cats, None, said);
    }
}

#[test]
fn a_line_that_leaves_something_open_is_the_brains() {
    let desk = in_chrome("page-brain");
    for line in [
        // What is pointed at, she has to see.
        "유튜브에서 이거 검색해 줘",
        "search Google for this",
        "구글에서 여기 검색해 줘",
        // More than a page.
        "유튜브 열고 아이유 노래 틀어 줘",
        "쿠팡에서 이어폰 검색해서 제일 싼 거 알려 줘",
        // No page at all.
        "네이버 주가 알려 줘",
        "유튜브 닫아 줘",
        "맛집 검색해 줘",
        "유튜브 앱 열어 줘",
    ] {
        desk.brains(line);
    }
}

#[test]
fn where_the_system_hands_no_page_over_the_desks_browser_shows_it() {
    let bare = || {
        let apps = vec![running(SLACKS, SLACKS, "Slack", SLACK)];
        let computer = FakeComputer::new().with_apps(apps).with_listed(Vec::new());
        computer.with_windows(vec![window(1, SLACKS)])
    };
    let desk = desk_on("page-unsupported", Some(bare()));
    desk.opens("유튜브 열어 줘", &ours(YOUTUBE));
    desk.opens("새 탭에서 유튜브 열어 줘", &ours(YOUTUBE));
    // A desk with no computer at all.
    desk_on("page-no-computer", None).opens("유튜브 열어 줘", &ours(YOUTUBE));
    // One with neither has nothing that opens a page.
    let gone = json!({ "id": GO });
    call(&desk.core, "endue.browser", "cmd.unregister", gone).unwrap();
    let tried = say(&desk.core, &desk.deliveries, "유튜브 열어 줘", None);
    assert_eq!(tried.invoked, theirs(YOUTUBE, None), "{tried:?}");
}

#[test]
fn without_the_desks_browser_a_page_opens_in_the_computers() {
    let desk = at_the_desk("page-no-browser", CHROMES);
    let gone = json!({ "id": GO });
    call(&desk.core, "endue.browser", "cmd.unregister", gone).unwrap();
    desk.opens("유튜브 열어 줘", &theirs(YOUTUBE, None));
    let gone = json!({ "id": OPEN });
    call(&desk.core, "endue.computer", "cmd.unregister", gone).unwrap();
    desk.brains("유튜브 열어 줘");
}

#[test]
fn a_computer_that_cannot_say_what_is_installed_leaves_a_name_to_the_brain() {
    let apps = vec![running(CHROMES, CHROMES, "Google Chrome", CHROME)];
    let computer = FakeComputer::new()
        .with_apps(apps)
        .with_browsers(&[CHROME])
        .with_windows(vec![window(1, CHROMES)]);
    let desk = desk_on("page-unlisted", Some(computer));
    // The app may well be there.
    desk.brains("디스코드 열어 줘");
    let web = theirs("https://discord.com/app", Some(CHROME));
    desk.opens("디스코드 사이트 열어 줘", &web);
    desk.opens(
        "naver.com 열어 줘",
        &theirs("https://naver.com", Some(CHROME)),
    );
}

#[test]
fn a_page_that_does_not_open_is_said_or_handed_on() {
    let desk = in_chrome("page-fails");
    let say_as = |line: &str, answer: Value| {
        let mut answer = |_: &Value| answer.clone();
        say_to(&desk.core, &desk.deliveries, line, None, &mut answer)
    };
    let error = json!({ "code": "failed", "message": "the browser did not start" });
    let turn = say_as("유튜브 열어 줘", json!({ "error": error }));
    assert_eq!(turn.invoked.len(), 1);
    assert!(!turn.completed, "{turn:?}");
    assert_eq!(turn.tools[1]["ok"], false, "{turn:?}");
    // What the desk has no way to do is the brain's, which has others.
    let turn = say_as(
        "유튜브 열어 줘",
        json!({ "result": { "unsupported": true } }),
    );
    assert_eq!(turn.invoked.len(), 1);
    assert!(
        turn.completed && turn.said.contains("유튜브 열어 줘"),
        "{turn:?}"
    );
}
