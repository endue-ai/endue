//! The mouse, said (item of ADR 0900): the same clicks and drags in each of the desk's six
//! languages, a number read before a name, and what is close to them but no click.

use desk_spoken::{
    Click, Command, Context, Facts, Lang, Parsed, Route, Router, Spot, Tier, parse, phrases, tier,
};

/// The order of every row's lines.
const LANGS: [Lang; 6] = [Lang::Ko, Lang::En, Lang::Ja, Lang::Zh, Lang::Fr, Lang::De];

fn number(kind: Click, number: u32) -> Command {
    Command::Click(kind, Spot::Number(number))
}

fn here(kind: Click) -> Command {
    Command::Click(kind, Spot::Here)
}

fn named(kind: Click, name: &str) -> Command {
    Command::Click(kind, Spot::Named(name.into()))
}

fn said(line: &str, lang: Lang) -> Parsed {
    parse(line, lang, &Context::default())
}

#[test]
fn every_language_says_the_same_clicks_and_drags() {
    let rows: Vec<(Command, [&str; 6])> = vec![
        (
            here(Click::Once),
            [
                "클릭",
                "Click.",
                "クリックして",
                "点击",
                "Clique !",
                "Klick.",
            ],
        ),
        (
            here(Click::Double),
            [
                "더블클릭",
                "double-click",
                "ダブルクリック",
                "双击。",
                "double-clic",
                "Doppelklick",
            ],
        ),
        (
            here(Click::Right),
            [
                "우클릭 해 줘",
                "right click please",
                "右クリックしてください",
                "右键点击",
                "clic droit, s’il te plaît",
                "bitte Rechtsklick",
            ],
        ),
        (
            Command::Pick(7),
            [
                "7번 클릭해 줘",
                "click number seven",
                "七番をクリックして",
                "点击7号",
                "clique sur le 7",
                "Klicke auf die sieben",
            ],
        ),
        (
            number(Click::Double, 12),
            [
                "십이 번 더블 클릭해 줘.",
                "double click on twelve",
                "12番をダブルクリックして",
                "双击第十二个",
                "double clic sur le numéro douze",
                "Doppelklicke auf Nummer zwölf",
            ],
        ),
        (
            number(Click::Right, 3),
            [
                "3번에서 오른쪽 클릭",
                "Right-click 3",
                "３番を右クリック",
                "右键单击3号",
                "fais un clic droit sur le 3",
                "Rechtsklick auf die 3",
            ],
        ),
        (
            named(Click::Double, "Q3 Report"),
            [
                "“Q3 Report” 두 번 클릭",
                "double click on “Q3 Report”",
                "「Q3 Report」をダブルクリックして",
                "双击“Q3 Report”",
                "double clic sur « Q3 Report »",
                "Doppelklick auf „Q3 Report“",
            ],
        ),
        (
            named(Click::Right, "Q3 Report"),
            [
                "Q3 Report 오른쪽 클릭해",
                "right click Q3 Report",
                "Q3 Reportを右クリックして",
                "右击 Q3 Report",
                "clic droit sur Q3 Report",
                "Rechtsklick auf Q3 Report",
            ],
        ),
        (
            Command::Drag(3, 17),
            [
                "3번을 17번으로 끌어 줘",
                "drag three to seventeen",
                "3番を17番へドラッグして",
                "把3号拖到17号",
                "fais glisser le trois vers le dix-sept",
                "Ziehe die 3 auf die 17",
            ],
        ),
        (
            Command::Grab(3),
            [
                "3번 잡아",
                "grab number 3",
                "3番をつかんで",
                "抓住3号",
                "attrape le 3",
                "Nimm die 3",
            ],
        ),
        (
            Command::Drop(17),
            [
                "17번에 놓아 줘",
                "drop it on 17",
                "17番で離して",
                "放到17号",
                "lâche sur le 17",
                "Lass auf 17 los",
            ],
        ),
    ];
    for (command, lines) in rows {
        for (lang, line) in LANGS.into_iter().zip(lines) {
            assert_eq!(
                said(line, lang),
                Parsed::Command(command.clone()),
                "{lang:?}: {line}"
            );
        }
    }
}

#[test]
fn a_number_is_read_before_a_name_and_a_name_keeps_its_words() {
    assert_eq!(
        said("3번 두 번 눌러", Lang::Ko),
        Parsed::Command(number(Click::Double, 3))
    );
    // "Twice" with nothing named is a double click where the pointer is, not number two.
    assert_eq!(
        said("두 번 눌러", Lang::Ko),
        Parsed::Command(here(Click::Double))
    );
    assert_eq!(
        said("견적서 최종 (2).hwp 더블 클릭", Lang::Ko),
        Parsed::Command(named(Click::Double, "견적서 최종 (2).hwp"))
    );
    assert_eq!(
        said("click on Save", Lang::En),
        Parsed::Command(Command::Press("Save".into()))
    );
    // The request words are no part of the name, which keeps its spaces and its case.
    for (lang, line, name) in [
        (Lang::Ko, "새로 만들기 눌러 줘", "새로 만들기"),
        (Lang::Ko, "좀 새로 만들기 눌러", "새로 만들기"),
        (Lang::En, "Click New Folder, please.", "New Folder"),
        (Lang::En, "could you press Can Your Dog", "Can Your Dog"),
        (
            Lang::Fr,
            "Clique sur Tout Envoyer, s’il te plaît",
            "Tout Envoyer",
        ),
        (Lang::De, "Klicke bitte auf Neuer Ordner", "Neuer Ordner"),
    ] {
        let press = Parsed::Command(Command::Press(name.into()));
        assert_eq!(said(line, lang), press, "{lang:?}: {line}");
    }
    // A calculator's own "7" is still pressed by its name.
    assert_eq!(
        said("7 눌러", Lang::Ko),
        Parsed::Command(Command::Press("7".into()))
    );
}

#[test]
fn a_drag_needs_two_numbers_and_anything_else_is_for_eris() {
    for (lang, line) in [
        (Lang::Ko, "보고서를 휴지통으로 끌어"),
        (Lang::Ko, "3번을 휴지통으로 끌어"),
        (Lang::Ko, "3번을 1000번으로 끌어"),
        (Lang::En, "drag the report to the trash"),
        (Lang::En, "drag 3 to the trash"),
        (Lang::En, "drag to"),
        (Lang::Zh, "把报告拖到废纸篓"),
        (Lang::De, "Ziehe den Bericht auf den Papierkorb"),
    ] {
        assert_eq!(said(line, lang), Parsed::Unknown, "{lang:?}: {line}");
    }
    // The words between the numbers may be in a number's own words: only a split that reads counts.
    assert_eq!(
        said("drag twenty two to two", Lang::En),
        Parsed::Command(Command::Drag(22, 2))
    );
    assert_eq!(
        said("이십이 번을 이 번으로 끌어", Lang::Ko),
        Parsed::Command(Command::Drag(22, 2))
    );
}

#[test]
fn a_partial_click_waits_for_what_it_is_on_and_then_acts_once() {
    let mut router = Router::new(Lang::En);
    let context = Context::default();
    assert_eq!(router.hear("double click", false, &context), Route::Wait);
    assert_eq!(
        router.hear("double click report", true, &context),
        Route::Run(named(Click::Double, "report"))
    );
    // "Find" too may go on to what is looked for.
    assert_eq!(router.hear("click", false, &context), Route::Wait);
    assert_eq!(
        router.hear("click", true, &context),
        Route::Run(here(Click::Once))
    );
    let mut router = Router::new(Lang::Ko);
    assert_eq!(
        router.hear("더블 클릭", false, &context),
        Route::Run(here(Click::Double))
    );
    assert_eq!(router.hear("더블 클릭", true, &context), Route::Ignore);
}

#[test]
fn a_click_on_what_sends_or_pays_asks_as_a_press_does_and_a_right_click_never() {
    let asks = |command: &Command| tier(command, Facts::default());
    assert_eq!(asks(&named(Click::Double, "보내기")), Tier::Code);
    assert_eq!(asks(&named(Click::Double, "보고서")), Tier::Now);
    // It only opens a menu.
    assert_eq!(asks(&named(Click::Right, "보내기")), Tier::Now);
    assert_eq!(asks(&here(Click::Once)), Tier::Now);
}

#[test]
fn what_can_be_said_fits_the_list_the_desk_shows() {
    for lang in Lang::ALL {
        let lines = phrases(lang).len() + desk_spoken::examples(lang).len();
        assert!(lines <= 200, "{lang:?}: {lines}");
    }
}

#[test]
fn the_router_keeps_a_name_and_typed_words_as_they_were_said() {
    let context = Context::default();
    let mut router = Router::new(Lang::Ko);
    assert_eq!(
        router.hear("견적서 최종 (2).hwp 더블 클릭해 줘.", true, &context),
        Route::Run(named(Click::Double, "견적서 최종 (2).hwp"))
    );
    assert_eq!(
        router.hear("입력 안녕하세요, Jimin!", true, &context),
        Route::Run(Command::Type("안녕하세요, Jimin!".into()))
    );
    // A number alone still picks nothing while no numbers are on screen.
    assert_eq!(router.hear("7.", true, &context), Route::Ignore);
    assert_eq!(
        router.hear("7번 더블 클릭.", true, &context),
        Route::Run(number(Click::Double, 7))
    );
}
