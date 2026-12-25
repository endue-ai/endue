//! A line that only asks to press something (ADR 0977): what is pressed, in which app, and whether the
//! words can mean only that press, in the desk's six languages.

use desk_spoken::{App, Context, Lang, Press, Pressed, press};

fn apps() -> Context {
    let app = |bundle: &str, names: &[&str]| App {
        bundle: bundle.into(),
        names: names.iter().map(|name| (*name).to_owned()).collect(),
    };
    Context {
        apps: vec![
            app("com.google.Chrome", &["Google Chrome", "Chrome", "크롬"]),
            app("com.apple.Safari", &["Safari", "사파리"]),
            app("com.apple.mail", &["메일", "Mail"]),
        ],
        ..Context::default()
    }
}

fn said(line: &str, desk: Lang) -> Option<Press> {
    press(line, desk, &apps())
}

/// What `line` presses: the name or the keys, the app's name, and whether it is plain.
fn seen(line: &str, desk: Lang) -> Option<(String, String, bool)> {
    let Press {
        what, app, plain, ..
    } = said(line, desk)?;
    let what = match what {
        Pressed::Control(name) => name,
        Pressed::Keys(keys) => format!("[{keys}]"),
    };
    Some((what, app.map_or(String::new(), |app| app.name), plain))
}

#[test]
fn a_line_that_names_a_button_is_a_plain_press_in_every_language() {
    for (lang, line, name) in [
        (Lang::Ko, "저장 눌러", "저장"),
        (Lang::Ko, "저장 버튼 좀 눌러 줄래?", "저장 버튼"),
        (Lang::Ko, "“새로 만들기” 클릭해 줘", "새로 만들기"),
        (Lang::Ko, "Send 눌러줘", "Send"),
        (Lang::Ko, "계속 눌러", "계속"),
        (Lang::Ko, "광고 닫기 눌러 줘", "광고 닫기"),
        (Lang::Ko, "화면 공유 눌러", "화면 공유"),
        (Lang::Ko, "사과 눌러", "사과"),
        (Lang::Ko, "신고 눌러", "신고"),
        (Lang::Ko, "재고 보기 눌러", "재고 보기"),
        (Lang::Ko, "환불 받는 부분 눌러", "환불 받는 부분"),
        (Lang::En, "press Save", "Save"),
        (
            Lang::En,
            "Could you click the Save button, please?",
            "the Save button",
        ),
        (Lang::En, "click Sign in", "Sign in"),
        (
            Lang::En,
            "click on Log in with Google",
            "Log in with Google",
        ),
        (Lang::Ja, "「保存」を押して", "保存"),
        (Lang::Ja, "すべて選択をクリックしてください", "すべて選択"),
        (Lang::Zh, "请点击保存", "保存"),
        (Lang::Zh, "点击时间设置", "时间设置"),
        (Lang::Fr, "Clique sur Envoyer, s’il te plaît", "Envoyer"),
        (Lang::Fr, "S’il te plaît, clique sur Envoyer", "Envoyer"),
        (
            Lang::De,
            "Klicke bitte auf Alle auswählen",
            "Alle auswählen",
        ),
    ] {
        let press = said(line, lang).unwrap_or_else(|| panic!("{line} is a press"));
        assert_eq!(press.what, Pressed::Control(name.into()), "{line}");
        assert_eq!(
            (press.app, press.plain, press.lang),
            (None, true, lang),
            "{line}"
        );
    }
}

#[test]
fn the_letters_say_the_language_whatever_the_desk_speaks() {
    for (line, desk, lang) in [
        ("저장 눌러", Lang::De, Lang::Ko),
        ("press Save", Lang::Ko, Lang::En),
        ("press Save", Lang::Fr, Lang::En),
        ("保存を押して", Lang::En, Lang::Ja),
        ("点击保存", Lang::Ja, Lang::Zh),
        ("clique sur Envoyer", Lang::Fr, Lang::Fr),
    ] {
        assert_eq!(
            said(line, desk).map(|press| press.lang),
            Some(lang),
            "{line}"
        );
    }
    // French on a desk that speaks none of it is no press the desk reads.
    assert_eq!(said("clique sur Envoyer", Lang::Ko), None);
}

#[test]
fn an_app_the_line_names_is_told_apart_from_the_button() {
    for (lang, line, name, app) in [
        (
            Lang::Ko,
            "크롬에서 로그인 눌러 줘",
            "로그인",
            "Google Chrome",
        ),
        (
            Lang::Ko,
            "크롬 창에서 로그인 버튼 눌러",
            "로그인 버튼",
            "Google Chrome",
        ),
        (Lang::Ko, "메일의 보내기 눌러", "보내기", "메일"),
        (Lang::Ko, "Safari에 있는 다음 눌러", "다음", "Safari"),
        (
            Lang::En,
            "click Sign in in Chrome",
            "Sign in",
            "Google Chrome",
        ),
        (
            Lang::En,
            "In Google Chrome, click Next",
            "Next",
            "Google Chrome",
        ),
        (Lang::Ja, "Safariで次へを押して", "次へ", "Safari"),
        (Lang::Zh, "在Safari里点击登录", "登录", "Safari"),
        (Lang::Zh, "点击Safari里的登录", "登录", "Safari"),
        (Lang::Fr, "clique sur Envoyer dans Mail", "Envoyer", "메일"),
        (Lang::De, "klicke auf Senden in Mail", "Senden", "메일"),
    ] {
        assert_eq!(
            seen(line, lang),
            Some((name.into(), app.into(), true)),
            "{line}"
        );
    }
    // An app that does not run may be anything: a place, a menu, a part of the button's name.
    assert_eq!(
        seen("슬랙에서 보내기 눌러", Lang::Ko),
        Some(("슬랙에서 보내기".into(), String::new(), false))
    );
    // The app alone is what is pressed.
    assert_eq!(
        seen("click on Chrome", Lang::En),
        Some(("Chrome".into(), String::new(), true))
    );
}

#[test]
fn words_that_may_say_more_than_one_press_now_are_not_plain() {
    for (lang, line) in [
        (Lang::Ko, "저장하고 닫기 눌러"),
        (Lang::Ko, "저장 누르고 닫기 눌러"),
        (Lang::Ko, "저장이랑 닫기 눌러"),
        (Lang::Ko, "뒤로 가고 로그인 눌러"),
        (Lang::Ko, "새 탭 열어서 로그인 눌러"),
        (Lang::Ko, "약관과 정책 눌러"),
        (Lang::Ko, "설정에서 알림 눌러"),
        (Lang::Ko, "다 되면 저장 눌러"),
        (Lang::Ko, "5분 뒤에 저장 눌러"),
        (Lang::Ko, "3시에 보내기 눌러 줘"),
        (Lang::Ko, "저장 나중에 눌러"),
        (Lang::Ko, "저장 말고 닫기 눌러"),
        (Lang::Ko, "저장 안 눌러"),
        (Lang::Ko, "저장 세 번 눌러"),
        (Lang::En, "click Save and Close"),
        (Lang::En, "press Send when John replies"),
        (Lang::En, "click Next three times"),
        (Lang::En, "click Alerts in Settings"),
        (Lang::Ja, "設定で通知を押して"),
        (Lang::Ja, "戻ってログインを押して"),
        (Lang::Zh, "点击保存然后关闭"),
        (Lang::Fr, "clique sur Enregistrer et fermer"),
        (Lang::De, "klicke auf Speichern und schließen"),
    ] {
        let press = said(line, lang).unwrap_or_else(|| panic!("{line} is a press"));
        assert!(!press.plain, "{line}: {press:?}");
    }
    // A name as long as a whole title is looked for as it is, and no other way.
    let long = format!("click {}", "Word ".repeat(13));
    assert_eq!(said(&long, Lang::En).map(|press| press.plain), Some(false));
}

#[test]
fn a_key_is_pressed_as_a_key_unless_it_reads_as_a_button() {
    for (lang, line, keys) in [
        (Lang::Ko, "엔터 눌러", "enter"),
        (Lang::Ko, "엔터 키를 눌러 줘", "enter"),
        (Lang::Ko, "스페이스바 눌러", "space"),
        (Lang::Ko, "삭제 키 눌러", "backspace"),
        (Lang::Ko, "커맨드 에스 눌러", "cmd+s"),
        (Lang::Ko, "커맨드 에스", "cmd+s"),
        (Lang::Ko, "Cmd+S 눌러", "cmd+s"),
        (Lang::En, "press Ctrl + Shift + T", "ctrl+shift+t"),
        (Lang::En, "press the Escape key", "escape"),
        (Lang::En, "press the delete key", "backspace"),
        (Lang::En, "press command shift z", "cmd+shift+z"),
        (Lang::Ja, "エンターキーを押して", "enter"),
        (Lang::Zh, "按下回车键", "enter"),
        (Lang::Fr, "appuie sur la touche entrée", "enter"),
        (Lang::De, "drücke die Eingabetaste", "enter"),
    ] {
        assert_eq!(
            seen(line, lang),
            Some((format!("[{keys}]"), String::new(), true)),
            "{line}"
        );
    }
    for (lang, line, name) in [
        (Lang::Ko, "삭제 눌러", "삭제"),
        (Lang::Ko, "왼쪽 눌러", "왼쪽"),
        (Lang::Ko, "옵션 눌러", "옵션"),
        (Lang::Ko, "C++ 눌러", "C++"),
        (Lang::Ko, "A+ 눌러", "A+"),
        (Lang::En, "press Delete", "Delete"),
        (Lang::Zh, "点击删除", "删除"),
        (Lang::Fr, "clique sur Supprimer", "Supprimer"),
        (Lang::De, "klicke auf Löschen", "Löschen"),
    ] {
        assert_eq!(
            seen(line, lang),
            Some((name.into(), String::new(), true)),
            "{line}"
        );
    }
}

#[test]
fn anything_else_is_no_press() {
    for (lang, line) in [
        // Asked about, not asked for.
        (Lang::Ko, "저장 눌러?"),
        (Lang::Ko, "저장 버튼 누르면 어떻게 돼?"),
        (Lang::Ko, "저장 버튼이 안 보여"),
        (Lang::En, "press Save?"),
        // Other acts, and none.
        (Lang::Ko, "보고서 더블 클릭"),
        (Lang::Ko, "3번 눌러"),
        (Lang::Ko, "저장 누르지 마"),
        (Lang::Ko, "눌러"),
        (Lang::En, "don't press Save"),
        (Lang::En, "type click Save"),
        (Lang::En, "click"),
        // A key's name alone may be an answer to her.
        (Lang::Ko, "왼쪽"),
        (Lang::Ko, "삭제"),
        (Lang::En, "enter"),
        (Lang::Ko, "크롬에서 엔터"),
        (Lang::Ko, "크롬 열어 줘"),
        (Lang::Ko, ""),
        (Lang::En, "?"),
    ] {
        assert_eq!(said(line, lang), None, "{line}");
    }
}
