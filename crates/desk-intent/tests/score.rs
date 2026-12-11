//! Scoring makes a language's threshold from recorded answers: the lowest confidence at which
//! false acts stay at or under 1% of the examples.

use desk_intent::{Decision, MAX_FALSE_ACTS, Recorded, score};

fn recorded() -> Vec<Recorded> {
    serde_json::from_str(include_str!("fixtures/recorded.json")).unwrap()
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
        .filter(|r| r.expect == "chat")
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
