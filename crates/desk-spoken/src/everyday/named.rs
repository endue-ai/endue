//! Lines that say which app a small act is in: where they may say it, and which app a name is.

use super::tests::asked;
use super::*;

#[test]
fn a_line_says_which_app_it_is_in_before_the_request_after_it_or_in_it() {
    for (lang, line, act) in [
        (
            Lang::Ko,
            "크롬에서 새 탭 열어 줘",
            "computer.tab.new in Google Chrome",
        ),
        (
            Lang::Ko,
            "크롬 새 탭 열어 줘",
            "computer.tab.new in Google Chrome",
        ),
        (
            Lang::Ko,
            "크롬 창 닫아 줘",
            "computer.window.close in Google Chrome",
        ),
        (
            Lang::Ko,
            "크롬 닫아 줘",
            "computer.window.close 1 in Google Chrome",
        ),
        (
            Lang::Ko,
            "크롬 좀 꺼 줄래?",
            "computer.quit in Google Chrome",
        ),
        (Lang::Ko, "크롬으로 가 줘", "computer.open in Google Chrome"),
        (
            Lang::Ko,
            "크롬 왼쪽에 둬",
            "computer.place.left-half in Google Chrome",
        ),
        (
            Lang::En,
            "open a new tab in VS Code",
            "computer.tab.new in Code",
        ),
        (
            Lang::En,
            "in Chrome, go back",
            "computer.back in Google Chrome",
        ),
        (
            Lang::En,
            "close the Chrome window",
            "computer.window.close in Google Chrome",
        ),
        (
            Lang::En,
            "quit the Chrome app",
            "computer.quit in Google Chrome",
        ),
        (Lang::En, "switch to Finder", "computer.open in Finder"),
        (
            Lang::Ja,
            "Chromeで新しいタブを開いて",
            "computer.tab.new in Google Chrome",
        ),
        (
            Lang::Ja,
            "Chromeを終了して",
            "computer.quit in Google Chrome",
        ),
        (Lang::Zh, "在访达里后退", "computer.back in Finder"),
        (Lang::Zh, "退出Chrome", "computer.quit in Google Chrome"),
        (
            Lang::Fr,
            "ouvre un nouvel onglet dans Chrome",
            "computer.tab.new in Google Chrome",
        ),
        (Lang::Fr, "quitte Chrome", "computer.quit in Google Chrome"),
        (
            Lang::De,
            "öffne einen neuen Tab in Chrome",
            "computer.tab.new in Google Chrome",
        ),
        (Lang::De, "Chrome beenden", "computer.quit in Google Chrome"),
        (
            Lang::Ko,
            "크롬에 붙여넣어 줘",
            "computer.paste in Google Chrome",
        ),
        (
            Lang::Ko,
            "크롬에다가 붙여넣기 해 줘",
            "computer.paste in Google Chrome",
        ),
        (
            Lang::En,
            "paste it into Chrome",
            "computer.paste in Google Chrome",
        ),
        (
            Lang::Ja,
            "Chromeに貼り付けて",
            "computer.paste in Google Chrome",
        ),
        (
            Lang::Zh,
            "粘贴到Chrome里",
            "computer.paste in Google Chrome",
        ),
        (
            Lang::Fr,
            "colle ça dans Chrome",
            "computer.paste in Google Chrome",
        ),
        (
            Lang::De,
            "füge es in Chrome ein",
            "computer.paste in Google Chrome",
        ),
        (
            Lang::Ko,
            "크롬은 왼쪽에 놔 줘",
            "computer.place.left-half in Google Chrome",
        ),
        (
            Lang::Ja,
            "Chromeは右に置いて",
            "computer.place.right-half in Google Chrome",
        ),
    ] {
        assert_eq!(asked(line, lang), act, "{line}");
    }
    // What the whole computer does is in no app: her brain says so.
    assert_eq!(asked("크롬에서 음소거해 줘", Lang::Ko), "none");
    assert_eq!(asked("take a screenshot in Chrome", Lang::En), "none");
}

#[test]
fn a_name_is_one_running_apps_and_plainly_an_app_only_where_the_line_says_so() {
    let app = |bundle: &str, names: &[&str]| App {
        bundle: bundle.to_owned(),
        names: names.iter().map(|name| (*name).to_owned()).collect(),
    };
    let mut context = Context {
        apps: vec![
            app("com.apple.Music", &["Music", "음악"]),
            app("com.apple.Photos", &["Photos", "사진"]),
        ],
        ..Context::default()
    };
    let read = |context: &Context, line, lang| {
        let said = everyday(line, lang, context)?;
        Some((said.act, said.app.map(|app| app.bundle), said.plainly))
    };
    let music = || Some("com.apple.Music".to_owned());
    let photos = || Some("com.apple.Photos".to_owned());
    for (line, lang, said) in [
        // "음악 꺼 줘" stops what plays; the app's own word means the app.
        ("음악 꺼 줘", Lang::Ko, ("system.play-pause", None, false)),
        ("음악 앱 꺼 줘", Lang::Ko, ("computer.quit", music(), true)),
        ("사진 꺼 줘", Lang::Ko, ("computer.quit", photos(), false)),
        (
            "사진에서 뒤로 가 줘",
            Lang::Ko,
            ("computer.back", photos(), true),
        ),
        (
            "quit the Music app",
            Lang::En,
            ("computer.quit", music(), true),
        ),
    ] {
        assert_eq!(read(&context, line, lang), Some(said), "{line}");
    }
    // One that does not run is no app to do it in, and two of one name are her brain's to ask about.
    assert_eq!(read(&context, "크롬 꺼 줘", Lang::Ko), None);
    context
        .apps
        .push(app("com.apple.Photos", &["Photos", "사진"]));
    assert_eq!(read(&context, "사진 꺼 줘", Lang::Ko), None);
}
