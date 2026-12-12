//! Acceptance tests of #1309 (JV-02c): after a cut-in, "계속해" goes on with her answer and
//! "다시 말해" says it again, in the desk's six languages; while everything is halted the go-on
//! words resume it all (JV-10), so the grammar reads them both ways.

use desk_spoken::{Command, Context, Facts, Lang, Mode, Parsed, Route, Router, Tier, parse, tier};

const GO_ON: [(&str, Lang); 9] = [
    ("계속해", Lang::Ko),
    ("이어서 말해", Lang::Ko),
    ("Go on.", Lang::En),
    ("carry on", Lang::En),
    ("続けて", Lang::Ja),
    ("接着说", Lang::Zh),
    ("Continue !", Lang::Fr),
    ("Mach weiter", Lang::De),
    ("weiter", Lang::De),
];

const SAY_AGAIN: [(&str, Lang); 7] = [
    ("다시 말해", Lang::Ko),
    ("다시 말해 줘", Lang::Ko),
    ("Say that again?", Lang::En),
    ("もう一度言って", Lang::Ja),
    ("再说一遍", Lang::Zh),
    ("Répète", Lang::Fr),
    ("Sag das noch mal", Lang::De),
];

fn halted(on: bool) -> Context {
    Context {
        halted: on,
        ..Context::default()
    }
}

#[test]
fn go_on_resumes_everything_only_while_halted() {
    for (line, lang) in GO_ON {
        assert_eq!(
            parse(line, lang, &halted(false)),
            Parsed::Command(Command::GoOn),
            "{line}"
        );
        assert_eq!(
            parse(line, lang, &halted(true)),
            Parsed::Command(Command::ResumeAll),
            "{line} while halted"
        );
    }
    // The words that only ever mean "resume" resume, halted or not.
    for (line, lang) in [
        ("재개해", Lang::Ko),
        ("resume", Lang::En),
        ("恢复", Lang::Zh),
    ] {
        for on in [false, true] {
            assert_eq!(
                parse(line, lang, &halted(on)),
                Parsed::Command(Command::ResumeAll),
                "{line}"
            );
        }
    }
    // "继续" is still "more".
    assert_eq!(
        parse("继续", Lang::Zh, &halted(false)),
        Parsed::Command(Command::More)
    );
}

#[test]
fn say_again_is_its_own_command() {
    for (line, lang) in SAY_AGAIN {
        for on in [false, true] {
            assert_eq!(
                parse(line, lang, &halted(on)),
                Parsed::Command(Command::SayAgain),
                "{line}"
            );
        }
    }
    // "Again" alone still does the last movement once more.
    assert_eq!(
        parse("again", Lang::En, &halted(false)),
        Parsed::Command(Command::More)
    );
    assert_eq!(
        parse("noch mal", Lang::De, &halted(false)),
        Parsed::Command(Command::More)
    );
}

#[test]
fn go_on_and_say_again_run_at_once() {
    assert_eq!(tier(&Command::GoOn, Facts::default()), Tier::Now);
    assert_eq!(tier(&Command::SayAgain, Facts::default()), Tier::Now);
    // They are lines for her, heard in command mode and after her name during a call.
    let context = halted(false);
    let mut router = Router::new(Lang::Ko);
    assert_eq!(
        router.hear("계속해", true, &context),
        Route::Eris("계속해".into())
    );
    assert_eq!(
        router.hear("다시 말해", true, &context),
        Route::Eris("다시 말해".into())
    );
    router.set_mode(Mode::Named);
    assert_eq!(router.hear("계속해", true, &context), Route::Ignore);
    assert_eq!(
        router.hear("에리스 계속해", true, &context),
        Route::Eris("계속해".into())
    );
    // While halted, "go on" resumes it all.
    router.set_mode(Mode::Command);
    assert_eq!(
        router.hear("계속해", true, &halted(true)),
        Route::Run(Command::ResumeAll)
    );
    // A partial never settles them: what "go on" means waits for the final words.
    assert_eq!(router.hear("계속해", false, &context), Route::Wait);
    assert_eq!(
        router.hear("계속해", true, &halted(true)),
        Route::Run(Command::ResumeAll)
    );
}
