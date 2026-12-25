//! What a line asks to open, whichever app that is: "크롬 열어 줘" names "크롬", "launch the Chrome app"
//! names "Chrome" (ADR 0984). The grammar opens the apps its caller lists; this gives the names to look
//! for among all others, and what tells an app from the thing it is named after ("사진", "음악").

use crate::Lang;
use crate::agents::agent_called;
use crate::apps::opened_as;
use crate::called::app_called;
use crate::grammar::opened;
use crate::soften::soften;

/// How a line asks for an app, which says what else its name may mean: one opens a photo and starts
/// some music, and not the other way round.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Opening {
    /// "크롬 열어", "open Chrome".
    Opens,
    /// "크롬 켜", "start Chrome".
    Starts,
    /// "launch Chrome", "Chromeを起動": only a program is launched.
    Launches,
    /// "打开Chrome" opens and starts.
    Either,
}

/// What a line that only opens something asks for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Opens {
    /// The names to look for: as said, then with one more word around it gone each time, and then those
    /// of the app that is called so only where it is opened ("커서").
    pub names: Vec<String>,
    /// Only an app can be meant: the line says so ("음악 앱 열어 줘"), or opens what has no article in
    /// a language where a thing has one ("open Photos").
    pub app: bool,
    /// The names to look for among the person's agents (ADR 1001), as said first: none where the line says
    /// that an app is meant.
    pub agents: Vec<String>,
    /// Only an agent can be meant: the line says so ("마케팅 에이전트 열어 줘").
    pub agent: bool,
    /// How it asks.
    pub asks: Opening,
}

/// Read `line` as one that only opens something, the request words around it aside; `None` for any
/// other. It says nothing of whether an app goes by the name.
pub fn opens(line: &str, lang: Lang) -> Option<Opens> {
    let soft = soften(line, lang);
    let (said, asks) = opened(soft.as_deref().unwrap_or(line), lang)?;
    let called = app_called(said, lang);
    let (agents, agent) = match called.app {
        true => (Vec::new(), false),
        false => agent_called(said, lang),
    };
    let articles = matches!(lang, Lang::En | Lang::Fr | Lang::De);
    let bare = articles && !called.article && asks == Opening::Opens;
    let mut names = called.names;
    let meant = names.iter().flat_map(|name| opened_as(name));
    names.extend(meant.map(str::to_owned).collect::<Vec<_>>());
    Some(Opens {
        names,
        app: called.app || bare,
        agents,
        agent,
        asks,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(line: &str, lang: Lang) -> (Vec<String>, bool, Opening) {
        let read = opens(line, lang).unwrap_or_else(|| panic!("{line} opens something"));
        (read.names, read.app, read.asks)
    }

    #[test]
    fn a_line_names_what_it_opens_however_it_is_put() {
        use Opening::{Either, Launches, Opens, Starts};
        for (lang, line, names, asks) in [
            (Lang::Ko, "크롬 열어 줘", &["크롬"][..], Opens),
            (Lang::Ko, "크롬 좀 열어 줄래?", &["크롬"], Opens),
            (Lang::Ko, "크롬을 열어주세요.", &["크롬을", "크롬"], Opens),
            (Lang::Ko, "크롬 열어 봐 줘", &["크롬"], Opens),
            (Lang::Ko, "크롬 띄워줘", &["크롬"], Opens),
            (Lang::Ko, "크롬 켜 줘", &["크롬"], Starts),
            (Lang::Ko, "크롬 실행해 줘", &["크롬"], Starts),
            (Lang::Ko, "크롬 실행시켜 줘", &["크롬"], Starts),
            (Lang::Ko, "시스템 설정 열어", &["시스템 설정"], Opens),
            (Lang::En, "Open Chrome.", &["Chrome."], Opens),
            (
                Lang::En,
                "could you open up Chrome for me",
                &["up Chrome", "Chrome"],
                Opens,
            ),
            (Lang::En, "launch VS Code", &["VS Code"], Launches),
            (Lang::En, "start Zoom please", &["Zoom"], Starts),
            (Lang::Ja, "Chromeを開いてください", &["Chrome"], Opens),
            (Lang::Ja, "Chromeを起動して", &["Chrome"], Launches),
            (
                Lang::Zh,
                "请帮我打开一下Chrome",
                &["一下Chrome", "Chrome"],
                Either,
            ),
            (Lang::Zh, "把Chrome打开", &["Chrome"], Either),
            (Lang::Fr, "peux-tu ouvrir Chrome", &["Chrome"], Opens),
            (
                Lang::Fr,
                "Ouvre-moi Chrome",
                &["-moi Chrome", "Chrome"],
                Opens,
            ),
            (Lang::Fr, "lance Chrome", &["Chrome"], Starts),
            (Lang::De, "Öffne bitte Chrome", &["Chrome"], Opens),
            (Lang::De, "Chrome starten", &["Chrome"], Starts),
        ] {
            let (said, _, how) = read(line, lang);
            let said: Vec<&str> = said.iter().map(String::as_str).collect();
            assert_eq!((said.as_slice(), how), (names, asks), "{line}");
        }
    }

    #[test]
    fn a_word_for_an_app_comes_off_and_says_that_one_is_meant() {
        for (lang, line, name) in [
            (Lang::Ko, "음악 앱 켜 줘", "음악"),
            (Lang::Ko, "음악앱을 켜줘", "음악"),
            (Lang::Ko, "크롬 브라우저 열어 줘", "크롬"),
            (Lang::Ko, "카톡 프로그램을 실행해 줘", "카톡"),
            (Lang::En, "start the Music app", "Music"),
            (Lang::En, "open the app Music", "Music"),
            (Lang::Ja, "ミュージックアプリを起動", "ミュージック"),
            (Lang::Zh, "打开音乐应用程序", "音乐"),
            (Lang::Zh, "打开Chrome浏览器", "Chrome"),
            (Lang::Fr, "lance l’application Musique", "Musique"),
            (Lang::De, "starte die Musik-App", "Musik"),
        ] {
            let (names, app, _) = read(line, lang);
            let last = names.last().unwrap().trim_end_matches('-');
            assert_eq!((last, app), (name, true), "{line}: {names:?}");
        }
        // The app store is found by its whole name first; an app's word alone is a name.
        assert_eq!(read("open the App Store", Lang::En).0[1], "App Store");
        assert_eq!(read("앱 열어 줘", Lang::Ko).0, ["앱"]);
        assert!(!read("앱 열어 줘", Lang::Ko).1);
    }

    #[test]
    fn a_word_that_is_an_apps_only_where_it_is_opened_brings_its_names() {
        assert_eq!(read("커서 켜 줘", Lang::Ko).0, ["커서", "Cursor"]);
        assert_eq!(read("カーソルを開いて", Lang::Ja).0[1..], ["Cursor"]);
        let line = ["라인 앱", "라인", "LINE", "네이버 라인", "라인 메신저"];
        assert_eq!(read("라인 앱 열어 줘", Lang::Ko).0, line);
        // It stands for the whole of what is opened, and no other name needs it.
        assert_eq!(read("커서 테마 열어 줘", Lang::Ko).0, ["커서 테마"]);
        assert_eq!(read("포토샵 열어 줘", Lang::Ko).0, ["포토샵"]);
    }

    #[test]
    fn a_name_that_may_be_a_thing_is_told_apart() {
        for (lang, line, app) in [
            (Lang::Ko, "사진 열어 줘", false),
            (Lang::Ko, "음악 켜 줘", false),
            (Lang::En, "open Photos", true),
            (Lang::En, "open the photos", false),
            (Lang::En, "start music", false),
            (Lang::Fr, "ouvre Photos", true),
            (Lang::Fr, "ouvre les photos", false),
            (Lang::De, "öffne die Fotos", false),
            (Lang::Zh, "打开照片", false),
        ] {
            assert_eq!(read(line, lang).1, app, "{line}");
        }
    }

    #[test]
    fn what_may_be_an_agent_is_looked_for_by_its_own_names() {
        for (lang, line, names, agent) in [
            (
                Lang::Ko,
                "마케팅 에이전트 열어 줘",
                &["마케팅 에이전트", "마케팅"][..],
                true,
            ),
            (
                Lang::Ko,
                "코덱스 창 띄워 줘",
                &["코덱스 창", "코덱스"],
                false,
            ),
            (Lang::Ko, "에이전트 열어 줘", &["에이전트"], false),
            // An app is meant: none of the agents is.
            (Lang::Ko, "코덱스 앱 열어 줘", &[], false),
            (Lang::Ko, "에이전트 앱 열어 줘", &[], false),
            (
                Lang::En,
                "open the marketing agent",
                &["the marketing agent", "the marketing", "marketing"],
                true,
            ),
            (Lang::En, "open Codex", &["Codex"], false),
            (Lang::En, "open the Codex app", &[], false),
            (
                Lang::Ja,
                "調査エージェントを開いて",
                &["調査エージェント", "調査"],
                true,
            ),
            (Lang::Zh, "打开调研智能体", &["调研智能体", "调研"], true),
            (
                Lang::Fr,
                "ouvre l'agent Recherche",
                &["l'agent Recherche", "'agent Recherche", "Recherche"],
                true,
            ),
            (Lang::De, "öffne Codex", &["Codex"], false),
        ] {
            let read = opens(line, lang).unwrap_or_else(|| panic!("{line} opens something"));
            let said: Vec<&str> = read.agents.iter().map(String::as_str).collect();
            assert_eq!((said.as_slice(), read.agent), (names, agent), "{line}");
        }
    }

    #[test]
    fn a_line_that_opens_nothing_or_only_part_of_it_does_is_none() {
        for (lang, line) in [
            (Lang::Ko, "열어 줘"),
            (Lang::Ko, "크롬"),
            (Lang::Ko, "크롬 열어서 뉴스 봐 줘"),
            (Lang::Ko, "크롬 닫아 줘"),
            (Lang::En, "open"),
            (Lang::En, "please open"),
            (Lang::En, "reopen Chrome"),
            (Lang::En, "is Chrome open"),
            (Lang::En, ""),
        ] {
            assert_eq!(opens(line, lang), None, "{line}");
        }
    }
}
