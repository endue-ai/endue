//! Acceptance tests of #967 and #1127: one table of commands said in each of the desk's six
//! languages parses to the same commands; unknown lines and lines addressed to Eris route to her.

use desk_spoken::{
    Amount, Answer, App, AppRef, Command, Context, Dir, Lang, Parsed, Route, Router, SystemOp,
    WindowOp, parse, phrases,
};

/// The order of every row's lines.
const LANGS: [Lang; 6] = [Lang::Ko, Lang::En, Lang::Ja, Lang::Zh, Lang::Fr, Lang::De];

fn context() -> Context {
    let app = |bundle: &str, names: &[&str]| App {
        bundle: bundle.into(),
        names: names.iter().map(|name| (*name).to_owned()).collect(),
    };
    Context {
        apps: vec![
            app("com.apple.Safari", &["Safari", "사파리", "サファリ"]),
            app("com.tinyspeck.slackmacgap", &["Slack", "슬랙", "スラック"]),
            app("com.apple.stocks", &["Stocks", "주식", "株価"]),
        ],
    }
}

fn slack() -> AppRef {
    AppRef {
        bundle: "com.tinyspeck.slackmacgap".into(),
        name: "Slack".into(),
    }
}

/// Each row: the command, then the line that says it in ko, en, ja, zh, fr and de.
fn table() -> Vec<(Command, [&'static str; 6])> {
    let keys = |chord: &str| Command::Keys(chord.into());
    vec![
        (
            Command::OpenApp(slack()),
            [
                "슬랙 열어.",
                "Open Slack.",
                "スラックを開いて。",
                "打开 Slack。",
                "Ouvre Slack.",
                "Öffne Slack.",
            ],
        ),
        (
            Command::SwitchApp(slack()),
            [
                "슬랙으로",
                "switch to slack",
                "スラックに切り替えて",
                "切换到Slack",
                "passe à Slack",
                "wechsle zu Slack",
            ],
        ),
        (
            Command::QuitApp(Some(slack())),
            [
                "슬랙 종료",
                "quit slack",
                "スラックを終了",
                "退出Slack",
                "quitte Slack",
                "Slack beenden",
            ],
        ),
        (
            Command::QuitApp(None),
            [
                "이 앱 종료",
                "quit this app",
                "このアプリを終了",
                "退出这个应用",
                "quitte cette app",
                "diese App beenden",
            ],
        ),
        (
            Command::Window(WindowOp::LeftHalf),
            [
                "왼쪽절반",
                "left half",
                "左半分",
                "左半屏",
                "moitié gauche",
                "linke Hälfte",
            ],
        ),
        (
            Command::ShowNumbers,
            [
                "번호",
                "numbers",
                "番号",
                "显示编号",
                "affiche les numéros",
                "Nummern zeigen",
            ],
        ),
        (
            Command::Pick(14),
            ["십사", "fourteen", "十四", "十四", "quatorze", "vierzehn"],
        ),
        (
            Command::Pick(12),
            [
                "12번",
                "number 12",
                "12番",
                "第12个",
                "numéro 12",
                "Nummer 12",
            ],
        ),
        (
            Command::Pick(47),
            [
                "사십칠",
                "forty-seven",
                "四十七",
                "四十七",
                "quarante-sept",
                "siebenundvierzig",
            ],
        ),
        (
            Command::Pick(99),
            [
                "구십구",
                "ninety nine",
                "九十九",
                "九十九",
                "quatre-vingt-dix-neuf",
                "neunundneunzig",
            ],
        ),
        (
            Command::Pick(203),
            [
                "이백 삼",
                "two hundred and three",
                "二百三",
                "二百零三",
                "deux cent trois",
                "zweihundertdrei",
            ],
        ),
        (
            Command::Press("Send".into()),
            [
                "“Send” 눌러.",
                "Press “Send”.",
                "「Send」を押して。",
                "点击“Send”。",
                "Appuie sur « Send ».",
                "Drücke „Send“.",
            ],
        ),
        (
            Command::Scroll(Dir::Down, Amount::Keep),
            [
                "계속 내려",
                "keep scrolling down",
                "どんどん下へ",
                "一直往下",
                "continue de descendre",
                "weiter runter",
            ],
        ),
        (
            Command::Scroll(Dir::Up, Amount::End),
            [
                "맨 위로",
                "top",
                "一番上へ",
                "到顶部",
                "tout en haut",
                "ganz nach oben",
            ],
        ),
        (
            keys("cmd+s"),
            [
                "커맨드 에스",
                "command s",
                "コマンドエス",
                "命令键S",
                "commande s",
                "Befehl S",
            ],
        ),
        (
            keys("cmd+shift+z"),
            [
                "시프트 커맨드 제트",
                "shift command z",
                "シフト コマンド ゼット",
                "上档键命令键Z",
                "majuscule commande z",
                "Umschalt Befehl Z",
            ],
        ),
        (
            keys("enter"),
            ["엔터", "enter", "エンター", "回车", "entrée", "Eingabe"],
        ),
        (
            keys("cmd+c"),
            ["복사", "copy", "コピー", "复制", "copier", "kopieren"],
        ),
        (
            Command::Dictation(true),
            [
                "받아쓰기",
                "start dictation",
                "音声入力",
                "开始听写",
                "commence la dictée",
                "Diktat starten",
            ],
        ),
        (
            Command::Dictation(false),
            [
                "받아쓰기 끝",
                "end dictation",
                "音声入力終了",
                "结束听写",
                "fin de la dictée",
                "Diktat beenden",
            ],
        ),
        (
            Command::Type("endue".into()),
            [
                "입력 endue",
                "type endue",
                "endueと入力",
                "输入 endue",
                "écris endue",
                "schreibe endue",
            ],
        ),
        (
            Command::System(SystemOp::VolumeDown),
            [
                "소리 줄여",
                "volume down",
                "音量を下げて",
                "小声点",
                "baisse le son",
                "leiser",
            ],
        ),
        (
            Command::System(SystemOp::DoNotDisturb(true)),
            [
                "방해 금지 켜",
                "do not disturb on",
                "おやすみモードをオン",
                "打开勿扰模式",
                "active ne pas déranger",
                "nicht stören an",
            ],
        ),
        (
            Command::System(SystemOp::Lock),
            [
                "화면 잠가",
                "lock screen",
                "画面をロック",
                "锁屏",
                "Verrouille l’écran.",
                "Bildschirm sperren",
            ],
        ),
        (
            Command::Verb("tab.new".into(), None),
            [
                "새 탭",
                "new tab",
                "新しいタブ",
                "新标签页",
                "nouvel onglet",
                "neuer Tab",
            ],
        ),
        (
            Command::Verb("go".into(), Some("endue.ai".into())),
            [
                "주소 endue.ai.",
                "Go to endue.ai.",
                "endue.aiに移動",
                "前往 endue.ai。",
                "Va sur endue.ai.",
                "Gehe zu endue.ai.",
            ],
        ),
        // #1259: the usual ways people say the same system commands.
        (
            Command::System(SystemOp::Screenshot),
            ["스크린샷", "Screenshot.", "スクショ撮って", "屏幕截图", "capture écran", "Screenshot"],
        ),
        (
            Command::System(SystemOp::Screenshot),
            [
                "화면 캡처",
                "capture the screen",
                "画面キャプチャ",
                "截个图",
                "fais une capture d'écran",
                "mach einen Screenshot",
            ],
        ),
        (
            Command::System(SystemOp::Screenshot),
            [
                "캡처",
                "take screenshot",
                "スクリーンショットを撮って",
                "截一下屏",
                "copie d'écran",
                "Bildschirmfoto machen",
            ],
        ),
        (
            Command::System(SystemOp::VolumeUp),
            [
                "볼륨 올려",
                "turn up the volume",
                "ボリュームを上げて",
                "声音大一点",
                "augmente le volume",
                "mach lauter",
            ],
        ),
        (
            Command::System(SystemOp::VolumeDown),
            [
                "볼륨 낮춰",
                "turn down the volume",
                "ボリュームを下げて",
                "声音小一点",
                "baisse le volume",
                "mach leiser",
            ],
        ),
        (
            Command::System(SystemOp::Brighter),
            [
                "밝기 올려",
                "turn up the brightness",
                "画面を明るく",
                "屏幕调亮",
                "augmente la luminosité",
                "Helligkeit hoch",
            ],
        ),
        (
            Command::System(SystemOp::Dimmer),
            [
                "밝기 내려",
                "turn down the brightness",
                "画面を暗く",
                "屏幕调暗",
                "baisse la luminosité",
                "Helligkeit runter",
            ],
        ),
        (
            Command::System(SystemOp::Lock),
            [
                "화면 잠금",
                "lock the screen",
                "ロックして",
                "锁定屏幕",
                "verrouiller l'écran",
                "sperr den Bildschirm",
            ],
        ),
        (
            Command::System(SystemOp::DarkMode(false)),
            ["라이트 모드", "light mode", "ライトモード", "浅色模式", "mode clair", "Hellmodus"],
        ),
        (
            Command::System(SystemOp::DarkMode(true)),
            ["다크 모드", "dark mode", "ダークモード", "深色模式", "mode sombre", "Dunkelmodus"],
        ),
        (
            Command::Stop,
            ["멈춰!", "Stop!", "止めて！", "停！", "Arrête !", "Stopp!"],
        ),
        (
            Command::Undo,
            [
                "되돌려",
                "take that back",
                "取り消して",
                "撤回",
                "annule ça",
                "nimm das zurück",
            ],
        ),
    ]
}

#[test]
fn every_language_parses_the_same_table() {
    let context = context();
    for (command, lines) in table() {
        for (lang, line) in LANGS.iter().zip(lines) {
            assert_eq!(
                parse(line, *lang, &context),
                Parsed::Command(command.clone()),
                "{lang:?}: {line}"
            );
        }
    }
}

#[test]
fn dictated_words_are_typed_as_they_were_said() {
    let context = context();
    for (lang, line, typed) in [
        (Lang::Ko, "입력 내일 봬요.", "내일 봬요."),
        (Lang::En, "Type see you tomorrow.", "see you tomorrow."),
        (Lang::Ja, "明日行きますと入力", "明日行きます"),
        (Lang::Zh, "输入明天见。", "明天见。"),
        (Lang::Fr, "Écris à demain.", "à demain."),
        (Lang::De, "Schreibe Bis morgen.", "Bis morgen."),
    ] {
        assert_eq!(
            parse(line, lang, &context),
            Parsed::Command(Command::Type(typed.into())),
            "{lang:?}"
        );
    }
}

#[test]
fn every_language_routes_its_own_name_stop_and_answers() {
    let context = context();
    for (lang, named, rest, stop, yes, code) in [
        (
            Lang::Ko,
            "에리스, 오늘 일정 알려 줘",
            "오늘 일정 알려 줘",
            "멈춰",
            "응",
            "보내 사십칠",
        ),
        (
            Lang::En,
            "Eris, what's on my calendar?",
            "what's on my calendar?",
            "stop",
            "yes",
            "send forty seven",
        ),
        (
            Lang::Ja,
            "エリス、今日の予定は？",
            "今日の予定は？",
            "止めて",
            "はい",
            "送信四十七",
        ),
        (
            Lang::Zh,
            "艾瑞斯，今天有什么安排？",
            "今天有什么安排？",
            "停",
            "好的",
            "发送四十七",
        ),
        (
            Lang::Fr,
            "Eris, qu’est-ce que j’ai aujourd’hui ?",
            "qu’est-ce que j’ai aujourd’hui ?",
            "arrête",
            "oui",
            "envoie quarante-sept",
        ),
        (
            Lang::De,
            "Eris, was steht heute an?",
            "was steht heute an?",
            "stopp",
            "ja",
            "senden siebenundvierzig",
        ),
    ] {
        let mut router = Router::new(lang);
        assert_eq!(
            router.hear(named, true, &context),
            Route::Eris(rest.into()),
            "{lang:?}"
        );
        assert_eq!(
            router.hear(stop, false, &context),
            Route::Run(Command::Stop),
            "{lang:?}: stop runs before the line ends"
        );
        router.set_asking(true);
        assert_eq!(
            router.hear(yes, true, &context),
            Route::Answer(Answer::Yes),
            "{lang:?}"
        );
        assert_eq!(
            router.hear(code, true, &context),
            Route::Answer(Answer::Code(47)),
            "{lang:?}"
        );
    }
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
    for (lang, line) in [
        (Lang::Ko, "어제 지민이 보낸 견적서 찾아서 답장 초안 써 줘"),
        (Lang::Ko, "이 파일을 지민에게 메일로"),
        (Lang::Ko, "어제 지민이 보낸 견적서 열어"),
        (Lang::Ko, ""),
        (Lang::En, "open the quote jimin sent"),
        (Lang::Ja, "昨日届いた見積もりに返信を書いて"),
        (Lang::Zh, "帮我写一封回复昨天报价的邮件"),
        (Lang::Fr, "réponds au devis d’hier"),
        (Lang::De, "antworte auf das Angebot von gestern"),
    ] {
        assert_eq!(
            parse(line, lang, &context),
            Parsed::Unknown,
            "{lang:?}: {line}"
        );
    }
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
        router.hear("open slack", true, &context),
        Route::Run(Command::OpenApp(slack()))
    );
}

#[test]
fn every_language_has_the_phrases_to_show() {
    assert_eq!(Lang::ALL.len(), 6);
    for lang in Lang::ALL {
        assert_eq!(Lang::from_code(lang.code()), Some(lang));
        let phrases = phrases(lang);
        assert!(phrases.len() > 40, "{lang:?}");
        assert!(phrases.iter().all(|phrase| !phrase.contains("{}")));
    }
    assert_eq!(Lang::from_code("es"), None);
}
