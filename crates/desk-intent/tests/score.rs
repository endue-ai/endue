//! Scoring makes a language's threshold from recorded answers: the lowest confidence at which
//! false acts stay at or under 1% of the examples. What is an act, and which, is what the desk would
//! make of the answer.

use desk_intent::{
    ACTION, APP, CHAT, Catalogue, Decision, Example, MAX_FALSE_ACTS, ON, Recorded, Scored,
    questions,
};

fn score(lang: &str, recorded: &[Recorded]) -> Option<Scored> {
    desk_intent::score(lang, &Catalogue::builtin(), recorded)
}

fn recorded() -> Vec<Recorded> {
    serde_json::from_str(include_str!("fixtures/recorded.json")).unwrap()
}

/// The example `line` of the row `expect`, or of the chat, answered with each `(question, choice,
/// confidence)`.
fn answered(expect: &str, line: &str, answers: &[(&str, &str, f64)]) -> Recorded {
    let catalogue = Catalogue::builtin();
    let row = catalogue.row(expect).map(|row| &row.examples);
    let mut examples = row.unwrap_or(&catalogue.chat).iter();
    let example = examples.find(|example| example.line == line);
    Recorded {
        expect: expect.to_owned(),
        example: example
            .unwrap_or_else(|| panic!("no such line: {line}"))
            .clone(),
        answer: Decision::picked("provider/model-1", answers),
    }
}

/// Whether what the desk would do about it is wrong, and how sure the model was of that.
fn act(its: &Recorded) -> Option<(f64, bool)> {
    let act = its.act(&Catalogue::builtin())?;
    Some((act.sure, act.wrong))
}

#[test]
fn the_threshold_sits_above_every_false_act() {
    let recorded = recorded();
    let en = score("en", &recorded).unwrap();
    assert_eq!(en.model, "provider/model-1");
    assert_eq!(en.examples, 10);
    // The wrong answers came at 0.62 (another row) and 0.71 (on instead of off).
    assert!((en.threshold - 0.88).abs() < 1e-9, "{en:?}");
    assert!((en.stricter - 0.93).abs() < 1e-9);
    assert!(en.false_acts <= MAX_FALSE_ACTS);
    assert!(
        (en.acts - 0.6).abs() < 1e-9,
        "6 of 10 act at the threshold: {en:?}"
    );

    let ko = score("ko", &recorded).unwrap();
    assert_eq!(ko.examples, 4);
    assert!((ko.threshold - 0.81).abs() < 1e-9, "{ko:?}");
}

#[test]
fn chat_and_undecided_answers_never_act() {
    let recorded = recorded();
    let chat: Vec<Recorded> = recorded
        .iter()
        .filter(|r| r.expect == CHAT)
        .cloned()
        .collect();
    assert!(!chat.is_empty());
    let scored = score("en", &chat).unwrap();
    assert_eq!(scored.acts, 0.0);
    assert!(
        recorded
            .iter()
            .any(|r| matches!(r.answer, Decision::Undecided(_)))
    );
}

#[test]
fn no_recorded_answer_scores_nothing() {
    assert_eq!(score("ja", &recorded()), None);
}

/// `example` answered with just what it expects.
fn right(catalogue: &Catalogue, expect: &str, example: &Example) -> Recorded {
    let asked = questions(catalogue, &example.line, &example.there());
    let named = |(key, name): (&String, &String)| {
        let its = example.app.as_ref() == Some(name);
        its.then(|| key.clone())
    };
    let app = asked.questions[APP].criteria.iter().find_map(named);
    let app = app.unwrap_or_else(|| "none".to_owned());
    let on = example.on.as_deref().unwrap_or("on");
    let answers = [(ACTION, expect, 0.95), (APP, &app, 0.9), (ON, on, 0.92)];
    Recorded {
        expect: expect.to_owned(),
        example: example.clone(),
        answer: Decision::picked("provider/model-1", &answers),
    }
}

#[test]
fn a_model_that_is_right_about_every_example_does_nothing_wrong() {
    let catalogue = Catalogue::builtin();
    let rows = catalogue.rows.iter();
    let rows = rows.flat_map(|row| row.examples.iter().map(|its| (row.key.as_str(), its)));
    let chat = catalogue.chat.iter().map(|its| (CHAT, its));
    let answers = rows.chain(chat);
    let answers = answers.map(|(expect, its)| right(&catalogue, expect, its));
    let answers: Vec<Recorded> = answers.collect();
    for its in &answers {
        let acts = its.act(&catalogue);
        let wrong = acts.as_ref().is_some_and(|act| act.wrong);
        assert_eq!(acts.is_some(), its.expect != CHAT, "{its:?}");
        assert!(!wrong, "{acts:?} for {its:?}");
    }
    for lang in ["en", "ko"] {
        let scored = score(lang, &answers).unwrap();
        assert_eq!(scored.false_acts, 0.0, "{scored:?}");
        assert!(scored.acts > 0.7, "{scored:?}");
        assert!((0.9..=0.95).contains(&scored.threshold), "{scored:?}");
    }
}

#[test]
fn an_act_in_another_app_is_a_wrong_one() {
    let line = "크롬 창 이제 다 봤으니까 닫아 줘";
    let close = |app: &str, sure: f64| {
        let row = "computer.window.close";
        answered(row, line, &[(ACTION, row, 0.95), (APP, app, sure)])
    };
    assert_eq!(act(&close("a1", 0.9)), Some((0.9, false)));
    // Another that runs, and the one in front.
    assert_eq!(act(&close("a2", 0.8)), Some((0.8, true)));
    assert_eq!(act(&close("none", 0.8)), Some((0.8, true)));
    // One that is not here is the brain's.
    assert_eq!(act(&close("other", 0.8)), None);
    // However sure the model is of what is asked, the threshold keeps the wrong app out.
    let scored = score("ko", &[close("a1", 0.9), close("a2", 0.8)]).unwrap();
    assert!((scored.threshold - 0.9).abs() < 1e-9, "{scored:?}");
    assert_eq!((scored.false_acts, scored.acts), (0.0, 0.5));
}

#[test]
fn an_act_is_as_sure_as_the_least_sure_answer_that_it_takes() {
    let wifi = |on: &str| {
        // What is not asked of a row says nothing of it.
        let others = [(APP, "none", 0.2), ("way", "desk", 0.3)];
        let its = [(ACTION, "system.wifi", 0.99), (ON, on, 0.7)];
        act(&answered(
            "system.wifi",
            "와이파이 꺼 줘",
            &[its, others].concat(),
        ))
    };
    assert_eq!(wifi("off"), Some((0.7, false)));
    assert_eq!(wifi("on"), Some((0.7, true)));
}

#[test]
fn whatever_is_done_for_a_line_of_the_brains_is_wrong() {
    let close = |app: &str| {
        let asked = [(ACTION, "computer.window.close", 0.9), (APP, app, 0.95)];
        act(&answered(CHAT, "엣지 창 좀 치워 줄래", &asked))
    };
    assert_eq!(close("none"), Some((0.9, true)));
    assert_eq!(close("other"), None);
    let site = [(ACTION, "web.open", 0.8)];
    let site = act(&answered(CHAT, "네이버 주가 얼마야", &site));
    assert_eq!(site, Some((0.8, true)));
}
