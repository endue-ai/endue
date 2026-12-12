//! Acceptance tests of #1280 (JV-10): "stop everything" is a command of its own, heard in every
//! mode "stop" is, settled at once, and run with no question; "resume" lets it all go on again.

use desk_spoken::{
    Command, Context, Facts, Lang, Mode, Parsed, Route, Router, SystemOp, Tier, parse, tier,
};

fn parsed(line: &str, lang: Lang) -> Parsed {
    parse(line, lang, &Context::default())
}

#[test]
fn stop_everything_is_its_own_command_in_every_language() {
    let stop_all = [
        ("전부 멈춰", Lang::Ko),
        ("다 멈춰", Lang::Ko),
        ("모두 그만.", Lang::Ko),
        ("Stop everything.", Lang::En),
        ("全部止めて", Lang::Ja),
        ("全部停止", Lang::Zh),
        ("Arrête tout !", Lang::Fr),
        ("Alles stoppen", Lang::De),
    ];
    for (line, lang) in stop_all {
        assert_eq!(
            parsed(line, lang),
            Parsed::Command(Command::StopAll),
            "{line}"
        );
    }
    let resume = [
        ("재개해", Lang::Ko),
        ("Resume everything", Lang::En),
        ("全部再開して", Lang::Ja),
        ("全部恢复", Lang::Zh),
        ("Reprends tout", Lang::Fr),
        ("Alles fortsetzen", Lang::De),
    ];
    for (line, lang) in resume {
        assert_eq!(
            parsed(line, lang),
            Parsed::Command(Command::ResumeAll),
            "{line}"
        );
    }
    // "계속해" and "carry on" resume it all only while it is halted (JV-02c).
    let halted = Context {
        halted: true,
        ..Context::default()
    };
    for (line, lang) in [("계속해", Lang::Ko), ("carry on", Lang::En)] {
        assert_eq!(parsed(line, lang), Parsed::Command(Command::GoOn), "{line}");
        assert_eq!(
            parse(line, lang, &halted),
            Parsed::Command(Command::ResumeAll),
            "{line}"
        );
    }
    // "Stop" alone still stops only what acts on the computer.
    assert_eq!(parsed("멈춰", Lang::Ko), Parsed::Command(Command::Stop));
    assert_eq!(parsed("stop", Lang::En), Parsed::Command(Command::Stop));
    // "다시 시작" is still the computer's restart, and "继续" still "more".
    assert_eq!(
        parsed("다시 시작", Lang::Ko),
        Parsed::Command(Command::System(SystemOp::Restart))
    );
    assert_eq!(parsed("继续", Lang::Zh), Parsed::Command(Command::More));
}

#[test]
fn stop_everything_is_heard_while_resting_dictating_and_named() {
    let context = Context::default();
    let mut router = Router::new(Lang::Ko);
    router.set_mode(Mode::Resting);
    assert_eq!(
        router.hear("전부 멈춰", true, &context),
        Route::Run(Command::StopAll)
    );
    router.set_mode(Mode::Dictation);
    assert_eq!(
        router.hear("전부 멈춰", true, &context),
        Route::Run(Command::StopAll)
    );
    // Dictation goes on: the words of other lines are still typed.
    assert_eq!(
        router.hear("재개해", true, &context),
        Route::Text("재개해".into())
    );
    // During a call every line needs her name, this one too.
    router.set_mode(Mode::Named);
    assert_eq!(router.hear("전부 멈춰", true, &context), Route::Ignore);
    assert_eq!(
        router.hear("에리스 전부 멈춰", true, &context),
        Route::Run(Command::StopAll)
    );
    // While a question waits, it is still a command, not an answer.
    router.set_mode(Mode::Command);
    router.set_asking(true);
    assert_eq!(
        router.hear("전부 멈춰", true, &context),
        Route::Run(Command::StopAll)
    );
}

#[test]
fn stop_settles_at_once_and_everything_upgrades_it() {
    let context = Context::default();
    let mut router = Router::new(Lang::En);
    // "Stop" may still become "stop everything", and it stops at once all the same.
    assert_eq!(
        router.hear("stop", false, &context),
        Route::Run(Command::Stop)
    );
    // Its final words say more: the longer command runs too.
    assert_eq!(
        router.hear("stop everything", true, &context),
        Route::Run(Command::StopAll)
    );
    // Said again in full, it is heard as itself.
    assert_eq!(
        router.hear("stop everything", true, &context),
        Route::Run(Command::StopAll)
    );
    assert_eq!(
        router.hear("stop", false, &context),
        Route::Run(Command::Stop)
    );
    assert_eq!(router.hear("stop", true, &context), Route::Ignore);
    // Said in Korean, the whole phrase settles on its own.
    let mut router = Router::new(Lang::Ko);
    router.set_asking(true);
    assert_eq!(
        router.hear("전부 멈춰", false, &context),
        Route::Run(Command::StopAll)
    );
    assert_eq!(router.hear("전부 멈춰", true, &context), Route::Ignore);
    let mut router = Router::new(Lang::De);
    assert_eq!(
        router.hear("halt", false, &context),
        Route::Run(Command::Stop)
    );
    assert_eq!(
        router.hear("halt alles an", true, &context),
        Route::Run(Command::StopAll)
    );
}

#[test]
fn both_run_now() {
    assert_eq!(tier(&Command::StopAll, Facts::default()), Tier::Now);
    assert_eq!(tier(&Command::ResumeAll, Facts::default()), Tier::Now);
}
