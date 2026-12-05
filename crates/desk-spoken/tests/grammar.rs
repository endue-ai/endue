//! Acceptance tests of #967: Korean and English lines parse to the same commands; unknown
//! lines and lines addressed to Eris route to her.

use desk_spoken::{
    Amount, App, AppRef, Command, Context, Dir, Lang, Parsed, Route, Router, SystemOp, WindowOp,
    parse, phrases,
};

fn context() -> Context {
    let app = |bundle: &str, names: &[&str]| App {
        bundle: bundle.into(),
        names: names.iter().map(|name| (*name).to_owned()).collect(),
    };
    Context {
        apps: vec![
            app("com.apple.Safari", &["Safari", "사파리"]),
            app("com.tinyspeck.slackmacgap", &["Slack", "슬랙"]),
            app("com.apple.stocks", &["Stocks", "주식"]),
        ],
    }
}

fn slack() -> AppRef {
    AppRef {
        bundle: "com.tinyspeck.slackmacgap".into(),
        name: "Slack".into(),
    }
}

fn both(ko: &str, en: &str, command: Command) {
    let context = context();
    assert_eq!(
        parse(ko, Lang::Ko, &context),
        Parsed::Command(command.clone()),
        "{ko}"
    );
    assert_eq!(
        parse(en, Lang::En, &context),
        Parsed::Command(command),
        "{en}"
    );
}

#[test]
fn both_languages_parse_to_the_same_commands() {
    both("슬랙 열어.", "Open Slack.", Command::OpenApp(slack()));
    both("슬랙으로", "switch to slack", Command::SwitchApp(slack()));
    both("슬랙 종료", "quit slack", Command::QuitApp(Some(slack())));
    both("이 앱 종료", "quit this app", Command::QuitApp(None));
    both("왼쪽절반", "left half", Command::Window(WindowOp::LeftHalf));
    both("번호", "numbers", Command::ShowNumbers);
    both("십사", "fourteen", Command::Pick(14));
    both("12번", "number 12", Command::Pick(12));
    both(
        "보내기 눌러",
        "press 보내기",
        Command::Press("보내기".into()),
    );
    both(
        "계속 내려",
        "keep scrolling down",
        Command::Scroll(Dir::Down, Amount::Keep),
    );
    both("맨 위로", "top", Command::Scroll(Dir::Up, Amount::End));
    both("커맨드 에스", "command s", Command::Keys("cmd+s".into()));
    both("엔터", "enter", Command::Keys("enter".into()));
    both("복사", "copy", Command::Keys("cmd+c".into()));
    both(
        "입력 내일 봬요.",
        "Type 내일 봬요.",
        Command::Type("내일 봬요.".into()),
    );
    both(
        "“Send” 눌러.",
        "Press “Send”.",
        Command::Press("Send".into()),
    );
    both(
        "소리 줄여",
        "volume down",
        Command::System(SystemOp::VolumeDown),
    );
    both(
        "방해 금지 켜",
        "do not disturb on",
        Command::System(SystemOp::DoNotDisturb(true)),
    );
    both("새 탭", "new tab", Command::Verb("tab.new".into(), None));
    both(
        "주소 endue.ai.",
        "Go to endue.ai.",
        Command::Verb("go".into(), Some("endue.ai".into())),
    );
    both("멈춰!", "Stop!", Command::Stop);
    both("되돌려", "take that back", Command::Undo);
}

#[test]
fn a_slip_in_an_apps_name_offers_the_closest_apps() {
    let context = context();
    assert_eq!(
        parse("스택 열어", Lang::Ko, &context),
        Parsed::Choose("스택".into(), vec![slack()])
    );
    // Switching and quitting never guess: the name must be an app's.
    assert_eq!(parse("스택 종료", Lang::Ko, &context), Parsed::Unknown);
}

#[test]
fn what_the_grammar_does_not_cover_is_unknown() {
    let context = context();
    for line in [
        "어제 지민이 보낸 견적서 찾아서 답장 초안 써 줘",
        "이 파일을 지민에게 메일로",
        "어제 지민이 보낸 견적서 열어",
        "",
    ] {
        assert_eq!(parse(line, Lang::Ko, &context), Parsed::Unknown, "{line}");
    }
    assert_eq!(
        parse("open the quote jimin sent", Lang::En, &context),
        Parsed::Unknown
    );
}

#[test]
fn unknown_lines_and_lines_addressed_to_eris_go_to_her() {
    let context = context();
    let mut router = Router::new(Lang::Ko);
    let line = "이번 달 카드 지출을 한눈에 보고 싶어.";
    assert_eq!(router.hear(line, true, &context), Route::Eris(line.into()));
    assert_eq!(
        router.hear("에리스, 슬랙 열어 줄래?", true, &context),
        Route::Eris("슬랙 열어 줄래?".into())
    );
    let mut router = Router::new(Lang::En);
    assert_eq!(
        router.hear("Eris, what's on my calendar?", true, &context),
        Route::Eris("what's on my calendar?".into())
    );
    assert_eq!(
        router.hear("open slack", true, &context),
        Route::Run(Command::OpenApp(slack()))
    );
}

#[test]
fn the_phrases_to_show_have_no_slot() {
    for lang in [Lang::Ko, Lang::En] {
        let phrases = phrases(lang);
        assert!(phrases.len() > 40);
        assert!(phrases.iter().all(|phrase| !phrase.contains("{}")));
    }
}
