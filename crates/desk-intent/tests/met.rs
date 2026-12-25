//! Whether a turn did all its line asked, one question with the work as context (ADR 0801).

use std::collections::BTreeMap;

use desk_intent::{
    ChoiceAnswer, Decided, Decision, MET, MET_NO, MET_YES, MOST_CONTEXT, met, met_request,
};

fn answered(choice: &str, confidence: f64) -> Decision {
    let answer = ChoiceAnswer {
        choice: choice.to_owned(),
        confidence: Some(confidence),
        probabilities: None,
    };
    Decision::Decided(Decided {
        decided: true,
        answers: BTreeMap::from([(MET.to_owned(), answer)]),
        model: "provider/model-1".to_owned(),
        ms: 80,
    })
}

#[test]
fn one_question_carries_the_work_as_context() {
    let steps = [("endue.notes.append", true), ("endue.mail.send", false)];
    let asked = met_request(
        "장보기 노트에 우유 넣고 메일 보내 줘",
        &steps,
        " 다 했어요. ",
    );
    assert_eq!(asked.text, "장보기 노트에 우유 넣고 메일 보내 줘");
    assert_eq!(asked.questions.len(), 1);
    let keys: Vec<&str> = asked.questions[MET]
        .criteria
        .keys()
        .map(String::as_str)
        .collect();
    assert_eq!(keys, vec![MET_NO, MET_YES]);
    let context = asked.context.unwrap();
    assert!(
        context.contains("- endue.notes.append: done\n"),
        "{context}"
    );
    assert!(context.contains("- endue.mail.send: failed\n"), "{context}");
    assert!(context.ends_with("Her answer: 다 했어요."), "{context}");
}

#[test]
fn the_context_fits_the_relay() {
    let names: Vec<String> = (0..30).map(|i| format!("endue.app.step{i}")).collect();
    let steps: Vec<(&str, bool)> = names.iter().map(|n| (n.as_str(), true)).collect();
    let answer = "끝났어요 ".repeat(1000);
    let context = met_request("do it all", &steps, &answer).context.unwrap();
    assert_eq!(context.chars().count(), MOST_CONTEXT);
    assert!(context.contains("(10 earlier)"));
    assert!(!context.contains("step9:"));
    assert!(context.contains("step29: done"));
}

#[test]
fn how_likely_it_was_met_is_read_either_way() {
    assert_eq!(met(&answered(MET_YES, 0.93)), Some(0.93));
    let no = met(&answered(MET_NO, 0.8)).unwrap();
    assert!((no - 0.2).abs() < 1e-9);
    assert_eq!(met(&answered("maybe", 0.9)), None);
}
