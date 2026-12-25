use super::*;

pub(super) fn browsers() -> Vec<App> {
    let app = |bundle: &str, names: &[&str]| App {
        bundle: bundle.to_owned(),
        names: names.iter().map(|name| (*name).to_owned()).collect(),
    };
    vec![
        app("com.google.Chrome", &["Google Chrome", "Chrome", "크롬"]),
        app("com.apple.Safari", &["Safari", "사파리", "サファリ"]),
        app(
            "com.microsoft.edgemac",
            &["Microsoft Edge", "Edge", "엣지", "Edge"],
        ),
        app("com.naver.Whale", &["Whale", "웨일"]),
    ]
}

/// What a line asks for in short: the page, or a site and the words it is asked to find, then the
/// browser it names, and "+" for a new tab. "-" where it asks for no page.
pub(super) fn asks(line: &str, desk: Lang) -> String {
    let Some(said) = visit(line, desk, &browsers) else {
        return "-".to_owned();
    };
    let host = |url: &str| url.split('/').nth(2).unwrap_or_default().to_owned();
    let mut short = match &said.words {
        Some(words) => format!("{}: {words}", host(&said.url)),
        None => said.url.clone(),
    };
    if let Some(browser) = &said.browser {
        short += &format!(" @ {}", browser.name);
    }
    if said.tab {
        short += " +";
    }
    short
}

fn all_ask(lang: Lang, wanted: &str, lines: &[&str]) {
    for line in lines {
        assert_eq!(asks(line, lang), wanted, "{lang:?}: {line}");
    }
}

fn each_asks(lang: Lang, lines: &[(&str, &str)]) {
    for (line, wanted) in lines {
        assert_eq!(asks(line, lang), *wanted, "{lang:?}: {line}");
    }
}

const YOUTUBE: &str = "https://www.youtube.com/";
const CATS: &str = "www.youtube.com: cats";

#[test]
fn a_site_is_opened_however_it_is_asked_for() {
    for (lang, lines) in [
        (
            Lang::Ko,
            &[
                "유튜브 열어 줘",
                "유튜브 좀 열어 줄래?",
                "에리스, 유튜브 켜 줘",
                "유튜브 들어가 봐",
                "유튜브로 가 줘",
                "유튜브에 접속해 줘",
                "유튜브 가자",
                "유튜브 사이트 열어 줘",
                "유튜브 홈페이지를 띄워 줘",
                "유튜브를 웹으로 열어 줘",
                "브라우저에서 유튜브 열어 줘",
            ][..],
        ),
        (
            Lang::En,
            &[
                "Open YouTube.",
                "can you open YouTube for me",
                "hey eris, open up YouTube now",
                "go to YouTube",
                "take me to YouTube",
                "open the YouTube website",
                "open YouTube's homepage",
                "open YouTube in the browser",
            ],
        ),
        (
            Lang::Ja,
            &[
                "YouTubeを開いて",
                "ユーチューブを開いてください",
                "YouTubeに行って",
                "YouTubeのサイトを開いて",
            ],
        ),
        (
            Lang::Zh,
            &[
                "打开YouTube",
                "请帮我打开YouTube",
                "去YouTube",
                "打开YouTube网站",
            ],
        ),
        (
            Lang::Fr,
            &[
                "Ouvre-moi YouTube, s'il te plaît",
                "peux-tu ouvrir YouTube ?",
                "va sur YouTube",
            ],
        ),
        (
            Lang::De,
            &[
                "Öffne bitte YouTube",
                "kannst du YouTube öffnen",
                "geh auf YouTube",
                "ruf YouTube auf",
                "öffne die Webseite von YouTube",
            ],
        ),
    ] {
        all_ask(lang, YOUTUBE, lines);
    }
}

#[test]
fn an_app_of_its_name_may_be_meant_unless_the_line_says_a_page() {
    let names = |line| visit(line, Lang::Ko, &browsers).map(|said| said.names);
    for line in ["디스코드 열어 줘", "open Discord", "디스코드로 가 줘"] {
        let names = names(line).unwrap_or_default();
        assert!(names.contains(&"Discord"), "{line}: {names:?}");
        assert!(names.contains(&"디스코드"), "{line}: {names:?}");
    }
    for line in [
        "디스코드 사이트 열어 줘",
        "디스코드 웹으로 열어 줘",
        "크롬에서 디스코드 열어 줘",
        "새 탭에서 디스코드 열어 줘",
        "discord.com 열어 줘",
        "유튜브에서 디스코드 검색해 줘",
    ] {
        assert_eq!(names(line), Some(Vec::new()), "{line}");
    }
    // An app is asked for, and which one is for whoever knows those there are.
    assert_eq!(names("디스코드 앱 열어 줘"), None);
    assert_eq!(names("open the Discord app"), None);
}

#[test]
fn a_browser_and_a_new_tab_are_read_wherever_they_stand() {
    let chrome = "https://www.youtube.com/ @ Google Chrome";
    all_ask(
        Lang::Ko,
        chrome,
        &[
            "크롬에서 유튜브 열어 줘",
            "유튜브 크롬에서 열어 줘",
            "유튜브를 크롬으로 열어 줘",
            "크롬 열어서 유튜브 들어가 줘",
            "크롬을 켜고 유튜브 열어 줘",
            "크롬에서유튜브열어줘",
        ],
    );
    all_ask(
        Lang::En,
        chrome,
        &[
            "open YouTube in Chrome",
            "open Chrome and go to YouTube",
            "in Chrome, open YouTube",
        ],
    );
    each_asks(
        Lang::Ko,
        &[
            ("새 탭에서 유튜브 열어 줘", "https://www.youtube.com/ +"),
            ("유튜브 새 탭으로 열어 줘", "https://www.youtube.com/ +"),
            (
                "크롬 새 탭에 네이버 열어 줘",
                "https://www.naver.com/ @ Google Chrome +",
            ),
            (
                "크롬에서 새 탭 열고 네이버 가 줘",
                "https://www.naver.com/ @ Google Chrome +",
            ),
            (
                "사파리 열고 네이버 가 줘",
                "https://www.naver.com/ @ Safari",
            ),
            // "에서" is no part of the site's name.
            (
                "크롬에 서치 콘솔 열어 줘",
                "https://search.google.com/search-console @ Google Chrome",
            ),
        ],
    );
    let tab = "https://www.youtube.com/ +";
    let its = "https://www.youtube.com/ @ Google Chrome +";
    for (lang, line, wanted) in [
        (Lang::En, "open YouTube in a new tab", tab),
        (Lang::En, "open YouTube in a new Chrome tab", its),
        (Lang::En, "open a new tab in Chrome and go to YouTube", its),
        (Lang::Ja, "ChromeでYouTubeを開いて", chrome),
        (Lang::Ja, "Chromeの新しいタブでYouTubeを開いて", its),
        (Lang::Zh, "在Chrome里打开YouTube", chrome),
        (Lang::Zh, "在新标签页打开YouTube", tab),
        (Lang::Fr, "ouvre YouTube dans Chrome", chrome),
        (Lang::Fr, "ouvre YouTube dans un nouvel onglet", tab),
        (Lang::De, "öffne YouTube in Chrome", chrome),
        (Lang::De, "öffne YouTube in einem neuen Tab", tab),
    ] {
        assert_eq!(asks(line, lang), wanted, "{line}");
    }
}

#[test]
fn an_address_is_a_page_and_a_file_only_where_the_line_goes_to_one() {
    each_asks(
        Lang::Ko,
        &[
            ("korail.com 열어 줘", "https://korail.com"),
            ("naver.com에 들어가 줘", "https://naver.com"),
            (
                "https://www.korail.com/ticket/main 열어 줘",
                "https://www.korail.com/ticket/main",
            ),
            (
                "크롬에서 korail.com 열어 줘",
                "https://korail.com @ Google Chrome",
            ),
            ("localhost:3000 열어 줘", "http://localhost:3000"),
            ("endue.ai 열어 줘", "https://endue.ai"),
            ("suno.ai 열어 줘", "-"),
            ("suno.ai 들어가 줘", "https://suno.ai"),
            ("main.rs로 가 줘", "-"),
            (
                "크롬에서 suno.ai 열어 줘",
                "https://suno.ai @ Google Chrome",
            ),
            // The dot ends the sentence.
            (
                "Open github.com/endue-ai/endue.",
                "https://github.com/endue-ai/endue",
            ),
            ("team@endue.ai 열어 줘", "-"),
        ],
    );
}

#[test]
fn a_site_finds_words_however_it_is_asked() {
    all_ask(
        Lang::Ko,
        "www.youtube.com: 아이유",
        &[
            "유튜브에서 아이유 검색해 줘",
            "유튜브에서 아이유를 검색해 줘",
            "유튜브에서아이유검색해줘",
            "유튜브에서 아이유 좀 검색해 줄래?",
            "유튜브에서 아이유 검색 좀 해 줘",
            "빨리 유튜브에서 아이유 검색해 줘",
            "유튜브 열어서 아이유 검색해 줘",
            "유튜브 들어가서 아이유 검색해 줘",
            "아이유 유튜브에서 검색해 줘",
            "유튜브 사이트에서 아이유 검색해 줘",
            "youtube.com에서 아이유 검색해 줘",
        ],
    );
    all_ask(
        Lang::En,
        CATS,
        &[
            "Search YouTube for cats, please.",
            "could you search YouTube for cats for me?",
            "search for cats on YouTube",
            "search on YouTube for cats",
            "go to YouTube and search for cats",
            "use YouTube to look up cats",
            "search YouTube for cats?",
        ],
    );
    each_asks(
        Lang::En,
        &[
            (
                "search Google for who won the game last night?",
                "www.google.com: who won the game last night",
            ),
            (
                "search for flights to Tokyo on Google",
                "www.google.com: flights to Tokyo",
            ),
            ("search Wikipedia for Seoul", "en.wikipedia.org: Seoul"),
        ],
    );
    for (lang, lines) in [
        (
            Lang::Ja,
            &[
                "YouTubeでcatsを検索して",
                "catsをYouTubeで検索してください",
                "YouTubeで「cats」と検索して",
                "ちょっとYouTubeでcatsを検索して",
            ][..],
        ),
        (
            Lang::Zh,
            &[
                "在YouTube上搜索cats",
                "帮我在YouTube上搜索一下cats",
                "打开YouTube搜索cats",
            ],
        ),
        (
            Lang::Fr,
            &[
                "cherche cats sur YouTube",
                "cherche sur YouTube cats",
                "ouvre YouTube et cherche cats",
            ],
        ),
        (
            Lang::De,
            &[
                "suche auf YouTube nach cats",
                "Such mal nach cats auf YouTube",
                "kannst du auf YouTube nach cats suchen",
                "öffne YouTube und suche nach cats",
            ],
        ),
    ] {
        all_ask(lang, CATS, lines);
    }
}

#[test]
fn a_browser_finds_words_where_it_does_by_itself() {
    each_asks(
        Lang::Ko,
        &[
            (
                "크롬에서 서울 날씨 검색해 줘",
                "www.google.com: 서울 날씨 @ Google Chrome",
            ),
            (
                "서울 날씨 엣지에서 검색해 줘",
                "www.bing.com: 서울 날씨 @ Microsoft Edge",
            ),
            (
                "웨일에서 서울 날씨 검색해 줘",
                "search.naver.com: 서울 날씨 @ Whale",
            ),
            // The site it names comes before the browser's own.
            (
                "엣지로 구글에서 맛집 검색해 줘",
                "www.google.com: 맛집 @ Microsoft Edge",
            ),
            (
                "크롬에서 유튜브에서 아이유 검색해 줘",
                "www.youtube.com: 아이유 @ Google Chrome",
            ),
            ("새 탭에서 맛집 검색해 줘", "www.google.com: 맛집 +"),
            (
                "크롬 새 탭에서 맛집 검색해 줘",
                "www.google.com: 맛집 @ Google Chrome +",
            ),
            (
                "유튜브에서 아이유 새 탭에서 검색해 줘",
                "www.youtube.com: 아이유 +",
            ),
            // Nothing says where.
            ("맛집 검색해 줘", "-"),
            ("파인더에서 보고서 검색해 줘", "-"),
        ],
    );
    each_asks(
        Lang::En,
        &[
            (
                "open Chrome and search for cats",
                "www.google.com: cats @ Google Chrome",
            ),
            (
                "search YouTube for cats in a new tab",
                "www.youtube.com: cats +",
            ),
            // "dark mode in Chrome" may be all that is searched for.
            ("search YouTube for cats in Chrome", "-"),
            ("search for cats", "-"),
        ],
    );
}
