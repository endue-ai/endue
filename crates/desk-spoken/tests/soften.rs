//! Acceptance tests of #1259 (VC-01): the request words people wrap a command in, in each of the
//! desk's six languages, do not hide it from the grammar; a line that parses as said is kept.

use desk_spoken::{Command, Context, Lang, Parsed, SystemOp, parse};

fn command(line: &str, lang: Lang) -> Option<Command> {
    match parse(line, lang, &Context::default()) {
        Parsed::Command(command) => Some(command),
        _ => None,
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
