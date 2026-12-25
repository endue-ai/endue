//! A line still being said asks one more question, whether it is finished (ADR 0800), and its
//! final words match the words heard before by letters and digits alone.

use std::collections::BTreeMap;

use desk_intent::{
    ACTION, Catalogue, ChoiceAnswer, DONE, Decided, Decision, FINISHED, MORE, There, Undecided,
    WAY, finished, foresight, line_key, questions,
};

fn answered(choice: &str, confidence: Option<f64>, done: Option<f64>) -> Decision {
    let answer = ChoiceAnswer {
        choice: choice.to_owned(),
        confidence,
        probabilities: done
            .map(|done| BTreeMap::from([(DONE.to_owned(), done), (MORE.to_owned(), 1.0 - done)])),
    };
    Decision::Decided(Decided {
        decided: true,
        answers: BTreeMap::from([(FINISHED.to_owned(), answer)]),
        model: "provider/model-1".to_owned(),
        ms: 80,
    })
}

#[test]
fn a_line_still_said_asks_whether_it_is_finished_too() {
    let catalogue = Catalogue::builtin();
    let there = There {
        running: vec!["Safari".to_owned()],
        ..There::default()
    };
    let line = "put Safari on the left";
    let asked = foresight(&catalogue, line, &there);
    let usual = questions(&catalogue, line, &there);
    assert_eq!(asked.text, line);
    assert_eq!(asked.questions.len(), usual.questions.len() + 1);
    assert!(asked.questions.len() <= 6);
    for name in usual.questions.keys() {
        assert_eq!(asked.questions[name], usual.questions[name], "{name}");
    }
    let keys: Vec<&str> = asked.questions[FINISHED]
        .criteria
        .keys()
        .map(String::as_str)
        .collect();
    assert_eq!(keys, vec![DONE, MORE]);
    assert!(asked.questions.contains_key(ACTION) && asked.questions.contains_key(WAY));
}

#[test]
fn how_likely_the_line_is_finished_is_read_either_way() {
    // The probabilities win when the relay gives them.
    assert_eq!(finished(&answered(MORE, Some(0.6), Some(0.92))), Some(0.92));
    assert_eq!(finished(&answered(DONE, Some(0.95), None)), Some(0.95));
    let more = finished(&answered(MORE, Some(0.9), None)).unwrap();
    assert!((more - 0.1).abs() < 1e-9);
    // No answer, an unknown key or no decision say nothing.
    assert_eq!(finished(&answered("maybe", Some(0.9), None)), None);
    assert_eq!(finished(&answered(DONE, None, None)), None);
    let undecided = Decision::Undecided(Undecided {
        decided: false,
        reason: "timeout".to_owned(),
        ms: 500,
    });
    assert_eq!(finished(&undecided), None);
}

#[test]
fn the_final_words_match_the_words_heard_before() {
    assert_eq!(line_key("Mute the sound."), line_key("mute  the sound"));
    assert_eq!(line_key("메일 보내 줘"), line_key("메일 보내줘."));
    assert_eq!(line_key("음소거해줘!"), "음소거해줘");
    assert_ne!(line_key("mute the sound"), line_key("mute the sound now"));
    assert_eq!(line_key(" ... "), "");
}
