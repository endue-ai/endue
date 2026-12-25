//! Acceptance tests of #1318 (ADR 0696): a line that almost says a command or a name gets one short
//! question with at most two choices, answered in words; "그건 X라고 해" says what was meant.

use desk_spoken::{
    App, Choice, Command, Context, Lang, MAX_CHOICES, Parsed, Question, Route, Router,
    closest_word, corrected, name_spots, parse, replaced, skeleton,
};

fn app(bundle: &str, names: &[&str]) -> App {
    App {
        bundle: bundle.into(),
        names: names.iter().map(|name| (*name).to_owned()).collect(),
    }
}

/// Slack and Stocks installed; the agents Seed, Tin and Muse, a person and a project known.
fn context() -> Context {
    Context {
        apps: vec![
            app("com.tinyspeck.slackmacgap", &["Slack", "슬랙"]),
            app("com.apple.stocks", &["Stocks", "주식"]),
        ],
        names: ["Seed", "Tin", "Muse", "김민수", "endue"]
            .map(str::to_owned)
            .to_vec(),
        phrases: vec!["영화 모드".to_owned()],
        ..Context::default()
    }
}

fn asked(route: Route) -> Question {
    match route {
        Route::Unsure(question) => question,
        other => panic!("expected a question, got {other:?}"),
    }
}

fn labels(question: &Question) -> Vec<&str> {
    question.choices.iter().map(|c| c.label.as_str()).collect()
}

#[test]
fn a_misheard_app_gets_at_most_two_choices() {
    let context = context();
    let mut router = Router::new(Lang::Ko);
    let question = asked(router.hear("스택 열어", true, &context));
    assert_eq!(question.said, "스택");
    assert!(question.choices.len() <= MAX_CHOICES);
    assert_eq!(question.choices[0].label, "Slack");
    assert_eq!(question.choices[0].line, "Slack 열어");
    assert_eq!(router.question(), Some(&question));
}

#[test]
fn a_line_one_sound_off_a_command_is_asked_back() {
    let context = context();
    let mut router = Router::new(Lang::Ko);
    let question = asked(router.hear("화면 짝어", true, &context));
    assert_eq!(labels(&question), ["화면 찍어"]);
    assert_eq!(question.choices[0].line, "화면 찍어");
    assert_eq!(question.said, "화면 짝어");
    // The person's shortcut phrase, nearly said.
    let mut router = Router::new(Lang::Ko);
    assert_eq!(
        labels(&asked(router.hear("영화 모두", true, &context))),
        ["영화 모드"]
    );
    // Said as is, it goes to Eris, who runs the shortcut.
    let mut router = Router::new(Lang::Ko);
    assert_eq!(
        router.hear("영화 모드", true, &context),
        Route::Eris("영화 모드".into())
    );
    // Far from every command, a line goes to Eris; a short one is never a slip.
    for line in ["어제 받은 견적서 정리해 줘", "다은"] {
        let mut router = Router::new(Lang::Ko);
        assert_eq!(router.hear(line, true, &context), Route::Eris(line.into()));
    }
}

#[test]
fn a_name_heard_wrong_in_a_line_for_eris_is_asked_back() {
    let context = context();
    let mut router = Router::new(Lang::Ko);
    let question = asked(router.hear("씨드한테 보고서 부탁해", true, &context));
    assert_eq!(question.said, "씨드");
    assert_eq!(labels(&question), ["Seed"]);
    assert_eq!(question.choices[0].line, "Seed한테 보고서 부탁해");
    // Across scripts: the same consonants.
    assert_eq!(skeleton("시드"), skeleton("Seed"));
    assert_eq!(skeleton("뮤즈"), skeleton("Muse"));
    assert_eq!(skeleton("슬랙"), skeleton("Slack"));
    let mut router = Router::new(Lang::Ko);
    let question = asked(router.hear("뮤즈한테 로고 맡겨", true, &context));
    assert_eq!(labels(&question), ["Muse"]);
    // In English, after a verb that names someone.
    let mut router = Router::new(Lang::En);
    let question = asked(router.hear("Ask Sid to sum up the report", true, &context));
    assert_eq!(labels(&question), ["Seed"]);
    assert_eq!(question.choices[0].line, "Ask Seed to sum up the report");
    // A name said right, or a word where no name stands, is never asked about.
    for (lang, line) in [
        (Lang::Ko, "Seed한테 보고서 부탁해"),
        (Lang::Ko, "김민수한테 메일 보내"),
        (Lang::Ko, "시도해 볼게 문서 정리해 줘"),
        (Lang::En, "ask the team to sum up"),
    ] {
        let mut router = Router::new(lang);
        assert_eq!(
            router.hear(line, true, &context),
            Route::Eris(line.into()),
            "{line}"
        );
    }
    assert_eq!(name_spots("이서연 씨에게 전화해 줘", Lang::Ko), ["이서연"]);
    assert_eq!(name_spots("틴, 내일 브리핑 준비해", Lang::Ko), ["틴"]);
}

#[test]
fn two_names_near_one_word_make_two_choices() {
    let mut context = context();
    context.names.push("Sid".into());
    let mut router = Router::new(Lang::Ko);
    let question = asked(router.hear("시드한테 보고서 부탁해", true, &context));
    assert_eq!(labels(&question), ["Seed", "Sid"]);
}

fn picked(route: Route) -> (String, Choice) {
    match route {
        Route::Picked { said, choice } => (said, choice),
        other => panic!("expected a pick, got {other:?}"),
    }
}

#[test]
fn the_answer_is_taken_in_words() {
    let mut context = context();
    context.names.push("Sid".into());
    let ask = |router: &mut Router| {
        asked(router.hear("시드한테 보고서 부탁해", true, &context));
    };
    for (answer, label) in [
        ("Seed", "Seed"),
        ("Sid요", "Sid"),
        ("첫 번째", "Seed"),
        ("두 번째요", "Sid"),
        ("이 번", "Sid"),
        ("앞에 거", "Seed"),
    ] {
        let mut router = Router::new(Lang::Ko);
        ask(&mut router);
        let (said, choice) = picked(router.hear(answer, true, &context));
        assert_eq!(
            (said.as_str(), choice.label.as_str()),
            ("시드", label),
            "{answer}"
        );
        assert_eq!(router.question(), None);
    }
    // One choice: yes picks it.
    let one = self::context();
    let mut router = Router::new(Lang::Ko);
    asked(router.hear("씨드한테 보고서 부탁해", true, &one));
    let (_, choice) = picked(router.hear("응", true, &one));
    assert_eq!(choice.line, "Seed한테 보고서 부탁해");
    // No, or neither: what was heard was meant.
    for answer in ["아니", "둘 다 아니야"] {
        let mut router = Router::new(Lang::Ko);
        ask(&mut router);
        assert_eq!(
            router.hear(answer, true, &context),
            Route::AsSaid {
                said: "시드".into(),
                line: "시드한테 보고서 부탁해".into()
            }
        );
    }
    // "그건 X라고 해" names what was meant, even when it was not offered.
    let mut router = Router::new(Lang::Ko);
    ask(&mut router);
    let (said, choice) = picked(router.hear("그건 Tin이라고 해", true, &context));
    assert_eq!(
        (said.as_str(), choice.line.as_str()),
        ("시드", "Tin한테 보고서 부탁해")
    );
    // In English.
    let mut router = Router::new(Lang::En);
    asked(router.hear("Ask Sead to sum up the report", true, &context));
    let (_, choice) = picked(router.hear("the second one", true, &context));
    assert_eq!(choice.label, "Sid");
    // Another line drops the question and is heard as itself.
    let mut router = Router::new(Lang::Ko);
    ask(&mut router);
    assert_eq!(
        router.hear("볼륨 올려", true, &context),
        Route::Run(Command::System(desk_spoken::SystemOp::VolumeUp))
    );
    assert_eq!(router.question(), None);
}

#[test]
fn a_word_kept_as_said_is_not_asked_about_again() {
    let mut context = context();
    context.names.push("시드".into());
    let mut router = Router::new(Lang::Ko);
    assert_eq!(
        router.hear("시드한테 보고서 부탁해", true, &context),
        Route::Eris("시드한테 보고서 부탁해".into())
    );
    context.names.push("스택".into());
    assert_eq!(
        router.hear("스택 열어", true, &context),
        Route::Eris("스택 열어".into())
    );
}

#[test]
fn that_is_x_is_a_command() {
    let context = context();
    for (lang, line) in [
        (Lang::Ko, "그건 Seed라고 해"),
        (Lang::Ko, "그거 시드라고 해"),
        (Lang::Ko, "그건 김민준이라고 해"),
        (Lang::En, "I meant Seed."),
        (Lang::En, "No, I meant Seed"),
        (Lang::Ja, "それはSeedって言って"),
        (Lang::Zh, "我说的是Seed"),
        (Lang::Fr, "Je voulais dire Seed"),
        (Lang::De, "Ich meinte Seed"),
    ] {
        let Parsed::Command(Command::Meant(meant)) = parse(line, lang, &context) else {
            panic!("{line} is no command");
        };
        assert!(
            ["Seed", "시드", "김민준"].contains(&meant.as_str()),
            "{line}: {meant}"
        );
    }
}

#[test]
fn what_was_taught_is_put_right_before_the_line_is_read() {
    let taught = vec![
        ("씨드".to_owned(), "Seed".to_owned()),
        ("화면 짝어".to_owned(), "화면 찍어".to_owned()),
        ("시드".to_owned(), "시드".to_owned()),
    ];
    assert_eq!(
        corrected("씨드한테 보고서 부탁해", &taught),
        "Seed한테 보고서 부탁해"
    );
    assert_eq!(corrected("화면 짝어", &taught), "화면 찍어");
    assert_eq!(
        corrected("시드니 날씨 알려 줘", &taught),
        "시드니 날씨 알려 줘"
    );
    assert_eq!(corrected("씨드니 날씨", &taught), "씨드니 날씨");
    assert_eq!(
        replaced("ask sid, please", "sid", "Seed"),
        "ask Seed, please"
    );
    assert_eq!(
        closest_word("씨드한테 보고서 부탁해", "Seed", Lang::Ko),
        Some("씨드".to_owned())
    );
    assert_eq!(closest_word("볼륨 올려", "Seed", Lang::Ko), None);
}
