//! A window of more controls than one question takes (ADR 1007): the likeliest of all its parts and what
//! stands nearest to them go in one question once more, each under the key it had, whatever the parts
//! answered.

use std::collections::BTreeMap;

use desk_intent::{
    Decision, DecisionRequest, MOST_CONTROLS, NONE, picked_control, which_control,
    which_control_again,
};
use serde_json::{Value, json};

const STEP: &str = "고양이 영상 열어 줘";
const AROUND: &str = "The app in front is Google Chrome, its window “영상 모음”.";

fn links(count: usize) -> Vec<String> {
    (1..=count).map(|n| format!("Link: 영상 {n}")).collect()
}

/// An answer to several parts: for each the control it chose, or none, and how likely it holds which.
fn answered(parts: &[&[(&str, f64)]]) -> Decision {
    let answers = parts.iter().enumerate().map(|(part, likely)| {
        let (choice, sure) = likely[0];
        let likely: BTreeMap<&str, f64> = likely.iter().copied().collect();
        let answer = json!({ "choice": choice, "confidence": sure, "probabilities": likely });
        (format!("control_{}", part + 1), answer)
    });
    let answers: serde_json::Map<String, Value> = answers.collect();
    let decided = json!({ "decided": true, "model": "m", "answers": answers });
    serde_json::from_value(decided).unwrap()
}

/// The controls asked about in the one question of `request`, counted from 1 as their keys do.
fn asked(request: &DecisionRequest) -> Vec<usize> {
    assert_eq!(request.questions.len(), 1);
    let criteria = &request.questions["control_1"].criteria;
    assert!(criteria.contains_key(NONE));
    let keys = criteria.keys().filter(|key| *key != NONE);
    keys.map(|key| key[1..].parse().unwrap()).collect()
}

fn again(count: usize, first: &Decision) -> Option<Vec<usize>> {
    let request = which_control_again(STEP, AROUND, &links(count), first);
    request.as_ref().map(asked)
}

#[test]
fn the_likeliest_of_all_parts_and_what_stands_nearest_go_in_one_question() {
    let first = answered(&[
        &[("c010", 0.5), ("c012", 0.3), (NONE, 0.2)],
        &[(NONE, 0.9), ("c070", 0.1), ("c071", 0.0)],
        &[("c153", 0.6), (NONE, 0.4)],
    ]);
    let request = which_control_again(STEP, AROUND, &links(153), &first).unwrap();
    // Sixty of them: as far round each of the four as there is room, the earlier of two as near.
    let near: Vec<usize> = (1..=24).chain(58..=81).chain(142..=153).collect();
    assert_eq!(asked(&request), near);
    // All else is as it was asked before: the step, where it is, the words and each control's key.
    let before = which_control(STEP, AROUND, &links(153));
    assert_eq!(
        (&request.text, &request.context),
        (&before.text, &before.context)
    );
    let (once, more) = (&before.questions, &request.questions["control_1"]);
    assert_eq!(more.instructions, once["control_1"].instructions);
    for (key, what) in &more.criteria {
        let same = once
            .values()
            .filter(|part| part.criteria.get(key) == Some(what));
        assert!(same.count() >= 1, "{key}");
    }
    // So its answer reads back to a place in the window.
    let second = Decision::picked("m", &[("control_1", "c153", 0.95)]);
    let picked = picked_control(&second, 153).unwrap();
    assert_eq!((picked.at, picked.sure), (152, 0.95));
}

#[test]
fn only_a_window_of_several_questions_is_asked_about_again() {
    let first = answered(&[&[("c001", 0.6), (NONE, 0.4)], &[(NONE, 0.99)]]);
    for count in [1, 59, 60] {
        assert_eq!(again(count, &first), None, "{count}");
    }
    // One more than a question takes: the one farthest from what is likely is left out.
    assert_eq!(again(61, &first).unwrap(), (1..=60).collect::<Vec<_>>());
    let last = answered(&[&[(NONE, 0.99)], &[("c061", 0.6), (NONE, 0.4)]]);
    assert_eq!(again(61, &last).unwrap(), (2..=61).collect::<Vec<_>>());
}

#[test]
fn where_nothing_is_likely_nothing_is_asked() {
    let nothing: [&[&[(&str, f64)]]; 5] = [
        &[],
        &[&[(NONE, 1.0)], &[(NONE, 0.98)]],
        // Less than one in a hundred, a place the window does not have, a key that is no control's.
        &[&[(NONE, 0.99), ("c004", 0.009), ("c005", 0.0)]],
        &[&[(NONE, 0.5), ("c154", 0.5), ("c000", 0.4)]],
        &[&[(NONE, 0.5), ("t001", 0.5), ("c", 0.4)]],
    ];
    for first in nothing {
        assert_eq!(again(153, &answered(first)), None, "{first:?}");
    }
    assert_eq!(again(153, &Decision::undecided("timeout")), None);
    // One in a hundred is enough.
    let hardly = answered(&[&[(NONE, 0.99), ("c004", 0.01)]]);
    assert_eq!(again(153, &hardly).unwrap(), (1..=60).collect::<Vec<_>>());
}

#[test]
fn a_relay_that_tells_no_likelihoods_leaves_what_each_part_chose() {
    let parts = [
        ("control_1", NONE, 0.9),
        ("control_2", "c090", 0.6),
        ("control_3", "c121", 0.5),
    ];
    let near: Vec<usize> = (75..=105).chain(107..=135).collect();
    assert_eq!(again(180, &Decision::picked("m", &parts)), Some(near));
}

#[test]
fn it_fits_the_relay_whatever_the_window_holds() {
    let long = "가".repeat(900);
    // Eight parts with three likely ones each, of more controls than are asked about.
    let keys: Vec<[String; 3]> = (0..8)
        .map(|part| [1, 30, 60].map(|n| format!("c{:03}", part * 60 + n)))
        .collect();
    let parts: Vec<Vec<(&str, f64)>> = keys
        .iter()
        .map(|part| part.iter().map(|key| (key.as_str(), 0.3)).collect())
        .collect();
    let parts: Vec<&[(&str, f64)]> = parts.iter().map(Vec::as_slice).collect();
    let mut controls = vec![format!("Link: {long}"); MOST_CONTROLS + 40];
    controls[3] = "Button: 추가 작업".to_owned();
    let request =
        which_control_again(&long, &long.repeat(4), &controls, &answered(&parts)).unwrap();
    assert_eq!(request.text.chars().count(), 500);
    assert_eq!(request.context.as_ref().unwrap().chars().count(), 2000);
    let near = asked(&request);
    assert_eq!(near.len(), 60);
    for part in 0..8 {
        let likely = [1, 30, 60].map(|n| part * 60 + n);
        assert!(likely.iter().all(|at| near.contains(at)), "{part}");
    }
    let mut told = request.questions["control_1"].criteria.values();
    assert!(told.all(|what| (1..=200).contains(&what.chars().count())));
    // None past those that were asked about at first, however near it stands.
    let last = answered(&[&[("c480", 0.5), ("c481", 0.4)]]);
    let near = again(MOST_CONTROLS + 40, &last).unwrap();
    assert_eq!(near, (421..=480).collect::<Vec<_>>());
}
