//! Acceptance tests of #1259 (VC-01): the usual names of the system commands parse in each of the
//! desk's six languages, the request words people wrap a command in do not hide it from the
//! grammar, and a line that parses as said is kept.

use desk_spoken::{Command, Context, Lang, Parsed, SystemOp, parse};

/// The order of every row's lines.
const LANGS: [Lang; 6] = [Lang::Ko, Lang::En, Lang::Ja, Lang::Zh, Lang::Fr, Lang::De];

fn command(line: &str, lang: Lang) -> Option<Command> {
    match parse(line, lang, &Context::default()) {
        Parsed::Command(command) => Some(command),
        _ => None,
    }
}

#[test]
fn other_names_of_a_system_command_parse_in_every_language() {
    let table: Vec<(Command, [&str; 6])> = vec![
        (
            Command::System(SystemOp::Screenshot),
            [
                "스크린샷",
                "Screenshot.",
                "スクショ撮って",
                "屏幕截图",
                "capture écran",
                "Screenshot",
            ],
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
            [
                "라이트 모드",
                "light mode",
                "ライトモード",
                "浅色模式",
                "mode clair",
                "Hellmodus",
            ],
        ),
        (
            Command::System(SystemOp::DarkMode(true)),
            [
                "다크 모드",
                "dark mode",
                "ダークモード",
                "深色模式",
                "mode sombre",
                "Dunkelmodus",
            ],
        ),
    ];
    for (want, lines) in table {
        for (lang, line) in LANGS.iter().zip(lines) {
            assert_eq!(command(line, *lang), Some(want.clone()), "{lang:?}: {line}");
        }
    }
}

#[test]
fn request_words_do_not_hide_a_command() {
    let shot = Command::System(SystemOp::Screenshot);
    let lock = Command::System(SystemOp::Lock);
    let down = Command::System(SystemOp::VolumeDown);
    let rows: [(&str, Lang, &Command); 16] = [
        ("스크린샷 찍어 줘", Lang::Ko, &shot),
        ("스크린샷 찍어주세요", Lang::Ko, &shot),
        ("화면 잠가 줄래?", Lang::Ko, &lock),
        ("소리 좀 줄여 주세요", Lang::Ko, &down),
        ("스크린샷 부탁해", Lang::Ko, &shot),
        ("Please lock the screen.", Lang::En, &lock),
        ("can you take a screenshot for me", Lang::En, &shot),
        ("volume down please", Lang::En, &down),
        ("スクショ撮ってください", Lang::Ja, &shot),
        ("画面をロックお願いします", Lang::Ja, &lock),
        ("请截屏", Lang::Zh, &shot),
        ("帮我锁屏吧", Lang::Zh, &lock),
        ("Verrouille l'écran, s'il te plaît.", Lang::Fr, &lock),
        ("peux-tu faire une capture d'écran", Lang::Fr, &shot),
        ("Bildschirm sperren, bitte.", Lang::De, &lock),
        ("kannst du bitte einen Screenshot machen", Lang::De, &shot),
    ];
    for (line, lang, want) in rows {
        assert_eq!(command(line, lang).as_ref(), Some(want), "{lang:?}: {line}");
    }
}

#[test]
fn a_line_that_matches_as_said_is_kept() {
    // A slot takes the words as said: the request word is part of what is typed.
    assert_eq!(
        command("입력 안녕 줘", Lang::Ko),
        Some(Command::Type("안녕 줘".into()))
    );
    // Softening only removes words; what is left must still be a phrase.
    for (line, lang) in [
        ("오늘 날씨 좀 알려 줘", Lang::Ko),
        ("please tell me a joke", Lang::En),
        ("bitte", Lang::De),
        ("줘", Lang::Ko),
    ] {
        assert_eq!(command(line, lang), None, "{lang:?}: {line}");
    }
}
